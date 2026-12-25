-- Pulsebay Command Centre, release 1a: instant emails (PRD 6.3, 11.4)
--   * Approval requested: the super admins who can decide it are told at once. Approval decided: so is the person who asked
--   * Send by email: a ready proposal goes to the client from the app. The same step marks it sent and starts the follow-up plan
--   * Every version says how it was sent
-- They use 06b's outbox and mailer. The record is written in the same transaction as the change it is about, and the
-- mailer's call leaves only after the commit. The database builds what an email says; a browser sends only the note.
-- Both switches start off. One transaction, safe to run twice.

begin;

insert into public.settings (key, value) values
  ('approval_emails_on', 'false'), ('proposal_emails', '"off"'), ('proposal_bounce_to', '"hello@pulsebay.in"')
on conflict (key) do nothing;

-- ── The record: three more kinds, and what each email is about ──
-- about_id: the approval request, or the proposal version. No foreign key, as in 05
alter table public.email_outbox add column if not exists about_id uuid;
alter table public.email_outbox drop constraint if exists email_outbox_kind_check;
alter table public.email_outbox add constraint email_outbox_kind_check
  check (kind in ('daily_digest', 'monday_summary', 'test', 'approval_requested', 'approval_decided', 'proposal'));
alter table public.email_outbox drop constraint if exists email_about;
alter table public.email_outbox add constraint email_about
  check ((kind in ('approval_requested', 'approval_decided', 'proposal')) = (about_id is not null));
create index if not exists email_outbox_about_idx on public.email_outbox (about_id, created_at desc) where about_id is not null;

create or replace function public.email_outbox_guard() returns trigger
language plpgsql as $$
begin
  if tg_op in ('DELETE', 'TRUNCATE') then
    raise exception 'Email records are kept.' using errcode = '42501';
  end if;
  if (new.id, new.kind, new.key, new.about_id, new.for_day, new.to_email) is distinct from (old.id, old.kind, old.key, old.about_id, old.for_day, old.to_email) then
    raise exception 'An email record''s person, day, address and subject can''t be changed.' using errcode = '42501';
  end if;
  if new.user_id is distinct from old.user_id and new.user_id is not null then
    raise exception 'An email record can''t move to another person.' using errcode = '42501';
  end if;
  if old.finished_at is not null and (to_jsonb(new) - 'user_id') is distinct from (to_jsonb(old) - 'user_id') then
    raise exception 'A finished email record can''t be changed.' using errcode = '42501';
  end if;
  return new;
end $$;

-- ── Access ──
drop policy if exists email_outbox_proposals_read on public.email_outbox;
create policy email_outbox_proposals_read on public.email_outbox for select to authenticated
  using (kind = 'proposal' and (select public.is_staff()));

commit;
