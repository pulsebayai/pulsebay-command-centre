-- Pulsebay Command Centre, 11: the billing firm on every proposal
-- Sankar's decision, 2026-12-28: every proposal says which firm will bill.
--   * The firm is the one whose billing row (Settings, Entities & billing) is in force at the location on the day the
--     version is sent, so a later change of firm doesn't alter an earlier proposal
--   * A version can't be sent, by any route, while one of its locations has no billing firm
--   * The proposal email's content, and the sample email's, give each location's firm by name: no tax or bank details
-- email_client_payload and email_sample are 06c's with only that field added. One transaction, safe to run twice.

begin;

-- The legal name of the firm that bills a location on a day. Refuses when there is none
create or replace function public.billing_firm_on(p_location uuid, p_day date) returns text
language plpgsql stable security definer set search_path = public as $$
declare v_firm text;
begin
  select e.legal_name into v_firm from location_billing_models b join operating_entities e on e.id = b.operating_entity_id
   where b.location_id = p_location and b.effective_from <= p_day and (b.effective_to is null or b.effective_to >= p_day)
   order by b.effective_from desc limit 1;
  if v_firm is null then
    perform refuse('billing_firm_missing', format('%s has no billing firm on %s, so this proposal can''t go to a client. A super admin can set it in Settings, Entities & billing.',
                                                  (select name from locations where id = p_location), ist_date_text(p_day)));
  end if;
  return v_firm;
end $$;

-- Every way of sending writes sent_at once, so one trigger covers them all
create or replace function public.billing_firm_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform billing_firm_on(l.location_id, new.sent_on) from proposal_lines l where l.version_id = new.id order by l.position;
  return new;
end $$;
drop trigger if exists proposal_versions_firm on public.proposal_versions;
create trigger proposal_versions_firm before update of sent_at on public.proposal_versions
  for each row when (old.sent_at is null and new.sent_at is not null) execute function public.billing_firm_guard();

create or replace function public.email_client_payload(p_version uuid, p_sender uuid, p_note text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('kind', 'proposal', 'note', coalesce(trim(p_note), ''), 'ref', p.ref, 'version_no', v.version_no, 'sent_on', v.sent_on, 'valid_until', v.valid_until,
           'contact', l.contact_name, 'company', l.company, 'person', staff_name(v.created_by),
           'deposit_paise', v.deposit_paise, 'notice_months', v.notice_months, 'term_months', v.term_months, 'availability_note', v.availability_note, 'terms_text', v.terms_text,
           'monthly_paise', t.monthly, 'gst_paise', t.gst, 'total_paise', t.monthly + t.gst, 'lines', t.lines,
           'locations', (select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'address', c.address, 'amenities', to_jsonb(c.amenities), 'maps_url', c.maps_url, 'photos_url', c.photos_url,
                           'billed_by', billing_firm_on(c.id, coalesce(v.sent_on, today_ist()))) order by c.id)
                           from locations c where c.id in (select location_id from proposal_lines where version_id = v.id)),
           -- replies reach the person who sent it as well as the shared inbox
           'reply_to', (select jsonb_agg(a order by a = 'hello@pulsebay.in') from (select 'hello@pulsebay.in' as a
                          union select lower(trim(email)) from staff_users where user_id = p_sender and not is_made_up_address(email)) x),
           'bounce_to', (select value from settings where key = 'proposal_bounce_to'))
    from proposal_versions v join proposals p on p.id = v.proposal_id join leads l on l.id = p.lead_id
   cross join lateral (select sum(n.monthly_paise) as monthly, sum(n.gst_paise) as gst,
                              jsonb_agg(jsonb_build_object('service_name', n.service_name, 'location_id', n.location_id, 'location_name', n.location_name, 'per', n.per, 'quantity', n.quantity,
                                'price_paise', n.price_paise, 'monthly_paise', n.monthly_paise, 'gst_percent', n.gst_percent) order by n.position) as lines
                         from proposal_lines n where n.version_id = v.id) t
   where v.id = p_version
$$;

create or replace function public.email_sample(p_kind text) returns jsonb
language sql stable security definer set search_path = public as $$
  select case p_kind
    when 'proposal' then jsonb_build_object('kind', 'proposal', 'note', 'Good to meet you today. This is a sample note.', 'ref', 'PR-00000', 'version_no', 1, 'sent_on', today_ist(), 'valid_until', today_ist() + 30,
      'contact', 'Example Person', 'company', 'Example Co', 'person', 'Example Sender', 'deposit_paise', 4200000, 'notice_months', 2, 'term_months', 11, 'availability_note', '', 'terms_text', 'Sample terms.',
      'monthly_paise', 4200000, 'gst_paise', 756000, 'total_paise', 4956000,
      'lines', jsonb_build_array(jsonb_build_object('service_name', 'Custom space', 'location_id', 'example', 'location_name', 'Example Location', 'per', 'seat', 'quantity', 12, 'price_paise', 350000, 'monthly_paise', 4200000, 'gst_percent', 18)),
      'locations', jsonb_build_array(jsonb_build_object('id', 'example', 'name', 'Example Location', 'address', '1 Example Street', 'amenities', jsonb_build_array('Wi-Fi', 'Parking'), 'maps_url', null, 'photos_url', null, 'billed_by', 'Example Firm')),
      'reply_to', jsonb_build_array('hello@pulsebay.in'), 'bounce_to', (select value from settings where key = 'proposal_bounce_to'))
    when 'approval_requested' then a || jsonb_build_object('kind', p_kind, 'person', 'Example Staff', 'reason', '12 seats for 11 months',
      'terms', jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('service', 'Custom space', 'location', 'Example Location', 'per', 'seat', 'period', 'month', 'quantity', 12, 'tariff_paise', 400000, 'requested_paise', 350000))))
    when 'approval_decided' then a || jsonb_build_object('kind', p_kind, 'person', 'Example Admin', 'reason', 'Good term', 'decision', 'approved', 'ready', true)
  end
  from (select jsonb_build_object('name', '', 'hour', extract(hour from now() at time zone 'Asia/Kolkata')::int, 'ref', 'AP-00000', 'type', 'price_exception',
          'lead_id', '00000000-0000-0000-0000-000000000000', 'lead_ref', 'LD-00000', 'contact', 'Example Person', 'company', 'Example Co',
          'proposal_id', '00000000-0000-0000-0000-000000000000', 'proposal_ref', 'PR-00000', 'version_no', 1, 'extend_until', null) as a) x
$$;

revoke all on function public.billing_firm_on(uuid, date), public.billing_firm_guard() from public, anon, authenticated, service_role;

commit;
