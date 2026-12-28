-- Pulsebay Command Centre, release 1a: where a proposal's bounce goes (06c follow-up)
-- hello@pulsebay.in is a Google Group, and Amazon's bounce messages didn't arrive there (staging, 2026-12-28). They go to
-- an ordinary mailbox instead, which must be verified in Amazon SES. Replies still go to hello@.
-- One transaction, safe to run twice: a later choice of mailbox is left alone.

begin;

select set_config('pb.reason', 'Bounce messages don''t reach the hello@ group', true);
update public.settings set value = '"sankar@pulsebay.in"', updated_at = now()
 where key = 'proposal_bounce_to' and value = '"hello@pulsebay.in"';

commit;
