-- Pulsebay Command Centre, 10: super admins approve their own requests
-- Sankar's decision, 2026-12-28; it reverses 04's "never their own request".
--   * decide_approval no longer refuses the requester. A super admin, a fresh code, a reason and a waiting request are still needed
--   * Staff still decide nothing. The table refuses a decision by the person who asked unless they are an active super admin:
--     a trigger in place of the constraint, because a constraint can't look at a role
--   * The 9 am email counts a super admin's own waiting requests
--   * A super admin who decides their own request gets no email about it; the other super admins are told
-- Each function below is the earlier one with only these changes. One transaction, safe to run twice.

begin;

create or replace function public.approval_self_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from staff_users where user_id = new.decided_by and role = 'super_admin' and status = 'active') then
    raise exception 'Only a super admin can decide their own request.'
      using errcode = 'check_violation', constraint = 'approval_not_self_decided';
  end if;
  return new;
end $$;
drop trigger if exists approval_requests_self on public.approval_requests;
create trigger approval_requests_self before insert or update of decision, decided_by on public.approval_requests
  for each row when (new.decision in ('approved', 'rejected') and new.decided_by = new.requested_by)
  execute function public.approval_self_guard();
alter table public.approval_requests drop constraint if exists approval_not_self_decided;

-- Super admins only, their own requests included; a fresh authenticator code; the first decision wins.
-- Locks the lead row before the request, as 04 does
create or replace function public.decide_approval(p_request uuid, p_decision text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare r approval_requests; v_lead uuid; v_stage text; v_me text := public.staff_name(auth.uid());
begin
  perform require(public.is_super(), 'Only a super admin can approve or reject requests.');
  if not public.mfa_fresh(10) then
    perform refuse('code_not_fresh', 'Enter your authenticator code again to continue.');
  end if;
  perform require(p_decision in ('approved', 'rejected'), 'Choose approve or reject.');
  perform require(length(trim(coalesce(p_reason, ''))) between 3 and 1000,
                  'Add a reason to ' || case p_decision when 'approved' then 'approve' else 'reject' end || '.');
  select lead_id into v_lead from approval_requests where id = p_request;   -- lead_id never changes (guard)
  perform require(found, 'Request not found.');
  if v_lead is not null then
    select stage into v_stage from leads where id = v_lead for share;
  end if;
  select * into r from approval_requests where id = p_request for update;
  perform refuse_if_decided(r, 'decide');
  if v_lead is not null and not public.is_open_stage(v_stage) then
    perform refuse('approval_already_closed', format('This request closed because the lead was %s. Nothing was changed.',
                                                     case v_stage when 'won' then 'won' else 'lost' end));
  end if;
  if r.type = 'lead_extension' and p_decision = 'approved' and r.extend_until <= public.today_ist() then
    perform refuse('date_passed', 'The date asked for (' || ist_date_text(r.extend_until) || ') has passed, so approving it would change nothing. Reject it with a reason; '
                                  || staff_name(r.requested_by) || ' can ask again.');
  end if;
  perform set_reason(trim(p_reason));
  update approval_requests set decision = p_decision, decision_reason = trim(p_reason), decided_by = auth.uid(), decided_at = now()
   where id = p_request;
  if r.lead_id is not null then
    perform lead_note(r.lead_id,
      case when r.type = 'lead_extension' and p_decision = 'approved'
             then 'Extension until ' || ist_date_text(r.extend_until) || ' approved by ' || v_me
           when r.type = 'lead_extension'
             then 'Extension request rejected by ' || v_me
           when p_decision = 'approved'
             then approval_type_label(r.type) || ' approved by ' || v_me
           else approval_type_label(r.type) || ' request rejected by ' || v_me end
      || ': ' || trim(p_reason));
  end if;
  perform log_event(case p_decision when 'approved' then 'APPROVAL_APPROVED' else 'APPROVAL_REJECTED' end,
                    null, 'approval_request', p_request, jsonb_build_object('type', r.type, 'lead_id', r.lead_id));
end $$;

create or replace function public.email_payload(p_kind text, p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u staff_users; v_name text; v_today date := today_ist(); v_monday date := date_trunc('week', today_ist())::date; r jsonb;
begin
  select * into u from staff_users where user_id = p_user;
  v_name := split_part(trim(u.full_name), ' ', 1);
  if p_kind = 'daily_digest' then
    with mine as materialized (
      select a.*, row_number() over (partition by a.bucket order by a.due_on, a.key) as n from action_items a where a.owner_id = p_user),
    parts as (
      select b.bucket, count(m.key) as n,
             coalesce(jsonb_agg(jsonb_build_object('rule', m.rule, 'bucket', m.bucket, 'due_on', m.due_on, 'lead_id', m.lead_id, 'lead_ref', m.lead_ref,
               'contact', m.lead_contact_name, 'company', m.lead_company, 'proposal_id', m.proposal_id, 'proposal_ref', m.proposal_ref,
               'version_no', m.version_no, 'step_days', m.step_days, 'valid_until', m.valid_until) order by m.n) filter (where m.n <= 15), '[]') as rows
        from unnest(array['overdue', 'today']) b(bucket) left join mine m on m.bucket = b.bucket group by b.bucket)
    select jsonb_build_object('kind', p_kind, 'name', v_name, 'day', v_today,
             'overdue', (select jsonb_build_object('n', n, 'rows', rows) from parts where bucket = 'overdue'),
             'today', (select jsonb_build_object('n', n, 'rows', rows) from parts where bucket = 'today'),
             'week', (select count(*) from mine where bucket = 'week'),
             -- a super admin can decide any waiting request, their own included
             'approvals', case when u.role = 'super_admin' then
               (select count(*) from approval_requests where decision is null) end)
      into r;
  elsif p_kind = 'monday_summary' then
    select jsonb_build_object('kind', p_kind, 'name', v_name, 'day', v_today, 'weekly', v_today <> v_monday,
             'late_days', setting_int('escalation_working_days', 3),
             'late', (select coalesce(jsonb_agg(jsonb_build_object('owner', owner_name, 'active', owner_active, 'n', escalated, 'oldest', oldest_due_on)
                                                order by escalated desc, owner_name), '[]') from action_summary where escalated > 0),
             'first_contact', (select jsonb_build_object('in_time', count(*) filter (where state = 'in_time'), 'counted', count(*))
                                 from lead_first_contact where state in ('in_time', 'late', 'missed') and created_on > v_today - 30),
             'approvals', (select jsonb_build_object('n', count(*), 'oldest_days', max(working_days_between((requested_at at time zone 'Asia/Kolkata')::date, v_today)))
                             from approval_requests where decision is null),
             'failed_emails', (select count(*) from email_outbox where kind <> 'test' and status in ('failed', 'unsure') and finished_at > now() - interval '7 days'))
      into r;
  else
    raise exception 'Unknown kind of email: %', p_kind;
  end if;
  return r;
end $$;

create or replace function public.email_approval_payload(p_kind text, p_request uuid, p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r approval_requests; v_asked boolean := p_kind = 'approval_requested'; v jsonb;
begin
  select * into r from approval_requests where id = p_request;
  select jsonb_build_object('kind', p_kind, 'name', (select split_part(trim(full_name), ' ', 1) from staff_users where user_id = p_user),
           'hour', extract(hour from now() at time zone 'Asia/Kolkata')::int, 'ref', r.ref, 'type', r.type,
           'person', staff_name(case when v_asked then r.requested_by else r.decided_by end), 'reason', case when v_asked then r.reason else r.decision_reason end,
           'lead_id', l.id, 'lead_ref', l.ref, 'contact', l.contact_name, 'company', l.company,
           'proposal_id', p.id, 'proposal_ref', p.ref, 'version_no', r.target_version, 'extend_until', r.extend_until)
    into v from (select 1) one left join leads l on l.id = r.lead_id left join proposals p on r.target_type = 'proposal_version' and p.id = r.target_id;
  if v_asked then return v || jsonb_build_object('terms', r.terms); end if;
  if r.decided_by = r.requested_by then v := v || jsonb_build_object('own', true); end if;
  return v || jsonb_build_object('decision', r.decision, 'ready', r.decision = 'approved' and exists (
    select 1 from proposal_version_overview o where r.target_type = 'proposal_version' and o.proposal_id = r.target_id and o.version_no = r.target_version and o.send_blocker is null));
end $$;

create or replace function public.queue_approval_email() returns trigger
language plpgsql security definer set search_path = public as $$
declare u staff_users; v_kind text; v_payload jsonb; v_status text; v_reason text; v_asked boolean := tg_op = 'INSERT';
        v_own boolean := tg_op = 'UPDATE' and new.decided_by = new.requested_by;
begin
  v_kind := case when v_asked then 'approval_requested' else 'approval_decided' end;
  begin
    if not email_kind_on(v_kind) then return null; end if;
    for u in select * from staff_users s where s.status = 'active'
                and case when v_asked or v_own then s.role = 'super_admin' and s.user_id <> new.requested_by
                         else s.role in ('super_admin', 'staff') and s.user_id = new.requested_by end order by s.email loop
      v_payload := null; v_status := 'skipped'; v_reason := null;
      if is_made_up_address(u.email) then v_reason := 'test_address';
      elsif not address_allowed(lower(trim(u.email))) then v_reason := 'not_allowed';
      else
        begin
          v_payload := email_approval_payload(v_kind, new.id, u.user_id); v_status := 'queued';
        exception when others then
          v_status := 'failed'; v_reason := 'content_error';
        end;
      end if;
      insert into email_outbox (kind, key, about_id, for_day, user_id, to_email, payload, counts, status, reason, finished_at)
      values (v_kind, concat_ws(':', v_kind, new.id, case when v_asked or v_own then u.user_id end), new.id, today_ist(), u.user_id, lower(trim(u.email)), v_payload,
              jsonb_build_object('ref', new.ref), v_status, v_reason, case when v_status <> 'queued' then now() end)
      on conflict (key) do nothing;
    end loop;
  exception when others then
    raise warning 'An approval email could not be recorded (%).', sqlstate;
    return null;
  end;
  perform call_mailer();
  return null;
end $$;

revoke execute on function public.approval_self_guard() from public, anon, authenticated, service_role;

commit;
