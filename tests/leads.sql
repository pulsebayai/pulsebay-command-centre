-- Release 1a step 3: leads, contact attempts, duplicates, short-term enquiries. Runs after settings.sql. Run: ./tests/run.sh
\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\o /dev/null

set role authenticated;
select _as('meera@pulsebay.in', 'aal2');

-- ── Creating a lead ───────────────────────────────────────────────────────
select _fails($$select create_lead('{"source":"website","next_followup":"2099-01-01"}')$$, 'a lead needs at least a name, mobile, email or aggregator reference');
select _fails($$select create_lead(jsonb_build_object('contact_name','Arun','source','website'))$$, 'AC-01: a lead can''t be saved without a next follow-up date');
select _fails($$select create_lead(jsonb_build_object('contact_name','Arun','source','website','next_followup', today_ist() - 1))$$, 'the follow-up can''t be in the past');
select _fails($$select create_lead(jsonb_build_object('contact_name','Arun','source','aggregator','next_followup', today_ist()))$$, 'an aggregator lead needs the aggregator');
select _fails($$select create_lead(jsonb_build_object('contact_name','Arun','source','tv_advert','next_followup', today_ist()))$$, 'the source must be from the list');
select _fails($$select create_lead(jsonb_build_object('contact_name','Arun','mobile','12345','source','website','next_followup', today_ist()))$$, 'a short mobile number is refused');
select _fails($$select create_lead(jsonb_build_object('contact_name','Arun','source','website','kind','expansion','next_followup', today_ist()))$$, 'an expansion lead names the existing client');

select _t(create_lead(jsonb_build_object('contact_name', 'Arun Kumar', 'company', 'Zeta Analytics Pvt. Ltd.', 'mobile', '+91 98400 11111',
          'whatsapp_same', true, 'email', 'Arun@Zeta.in', 'source', 'website', 'service_codes', jsonb_build_array('closed_cabin'),
          'seats', 4, 'location_ids', jsonb_build_array((select id from locations where code = 'ECR')),
          'next_followup', today_ist() + 1)) is not null, 'staff add a lead with contact, requirement and follow-up');
select _t((select ref ~ '^LD-\d{5}$' and owner_id = auth.uid() and stage = 'new' and whatsapp = '+91 98400 11111' and email = 'arun@zeta.in'
             from leads where contact_name = 'Arun Kumar'), 'it gets an LD- reference, Meera as owner, stage New, WhatsApp copied from mobile');
select _t((select count(*) = 1 from business_events where type = 'LEAD_CREATED'), 'LEAD_CREATED is recorded');

-- ── Duplicate check ───────────────────────────────────────────────────────
select _t((select matched_on = 'mobile' from find_duplicate_leads('9840011111', '', '')), 'the same mobile in another format is a match');
select _t((select matched_on = 'email' from find_duplicate_leads('', 'arun@ZETA.in', '')), 'the email matches regardless of capitals');
select _t((select matched_on = 'company' from find_duplicate_leads('', '', 'ZETA ANALYTICS PRIVATE LIMITED')), 'the company matches without Pvt Ltd');
select _t((select count(*) = 0 from find_duplicate_leads('9840022222', 'other@x.in', 'Omega Labs')), 'a different lead has no matches');
select _fails($$select create_lead(jsonb_build_object('contact_name','Arun again','mobile','09840011111','source','phone','next_followup', today_ist()))$$,
              'a likely duplicate is stopped until someone checks the matches');
select _t(create_lead(jsonb_build_object('contact_name','Priya (Zeta HR)','mobile','9840011111','source','phone','next_followup', today_ist()), true) is not null,
          'after checking, staff can still add it');

-- ── Activities and follow-ups ─────────────────────────────────────────────
create temporary table t_lead as select id from leads where contact_name = 'Arun Kumar';
grant select on t_lead to authenticated;
select _fails($$select log_lead_activity((select id from t_lead), 'call', null, '', null)$$, 'a call needs an outcome');
select _fails($$select log_lead_activity((select id from t_lead), 'call', 'no_answer', '', today_ist() - 1)$$, 'the next follow-up can''t be in the past');
select log_lead_activity((select id from t_lead), 'call', 'no_answer', 'Rang twice', today_ist() + 2);
select _t((select next_followup = today_ist() + 2 from leads where id = (select id from t_lead)), 'logging a call moves the next follow-up');
select _t((select attempts = 1 and unanswered_attempts = 1 and not close_or_extend from lead_overview where id = (select id from t_lead)), 'one unanswered attempt is counted');
select log_lead_activity((select id from t_lead), 'whatsapp', null, 'Opened WhatsApp from Command Centre', null);
select log_lead_activity((select id from t_lead), 'email', null, 'Sent brochure', null);
select log_lead_activity((select id from t_lead), 'call', 'no_answer', '', null);
select _t((select unanswered_attempts = 4 and close_or_extend from lead_overview where id = (select id from t_lead)),
          'AC-04: four unanswered attempts flag the lead "close or extend"');
select _t((select stage = 'new' from leads where id = (select id from t_lead)), 'AC-04: the flagged lead stays open');
select log_lead_activity((select id from t_lead), 'call', 'reached', 'Wants a 4-seater cabin at ECR from January', null);
select _t((select unanswered_attempts = 0 and not close_or_extend from lead_overview where id = (select id from t_lead)), 'a reply clears the flag');
reset role;
update leads set created_at = now() - interval '40 days' where contact_name = 'Priya (Zeta HR)';
set role authenticated;
select _as('meera@pulsebay.in', 'aal2');
select _t((select close_or_extend and silent_days >= 30 from lead_overview where contact_name = 'Priya (Zeta HR)'), 'AC-04: 30 days of silence also flag it');
select _fails($$update lead_activities set note = 'changed'$$, 'the browser can''t edit activity');
reset role;
select _fails($$update lead_activities set note = 'changed'$$, 'even the database owner can''t rewrite activity history');
select _fails($$delete from lead_activities$$, 'activity history can''t be deleted');
set role authenticated;
select _as('meera@pulsebay.in', 'aal2');

-- ── Stages, owner, lost and won ───────────────────────────────────────────
select set_lead_stage((select id from t_lead), 'requirement_understood', 'Cabin for 4, ECR');
select _t((select stage = 'requirement_understood' from leads where id = (select id from t_lead)), 'staff move a lead to Requirement understood');
select _fails($$select set_lead_stage((select id from t_lead), 'proposal_sent', '')$$, '"Proposal sent" is only set by sending a proposal');
select _fails($$select set_lead_stage((select id from t_lead), 'won', '')$$, 'Won has its own action');
select _fails($$select set_lead_owner((select id from t_lead), (select user_id from staff_users where email = 'kumar@landlord.in'), '')$$, 'a landlord can''t own a lead');
select set_lead_owner((select id from t_lead), (select user_id from staff_users where email = 'kavitha@pulsebay.in'), 'ECR lead');
select _t((select owner_id = (select user_id from staff_users where email = 'kavitha@pulsebay.in') from leads where id = (select id from t_lead)), 'the owner can be changed');
reset role;
select _t((select count(*) = 1 from audit_events where entity = 'leads' and reason = 'ECR lead'), 'the owner change is in the audit log');
set role authenticated;
select _as('meera@pulsebay.in', 'aal2');

select _fails($$select close_lead_lost((select id from t_lead), 'chose_another_space', '', null)$$, 'losing to another space needs its name');
select _fails($$select close_lead_lost((select id from t_lead), 'made_up_reason', '', null)$$, 'the lost reason must be from the list');
select _fails($$select close_lead_lost((select id from t_lead), 'price_too_high', '', today_ist())$$, 'the check-back date must be in the future');
select close_lead_lost((select id from t_lead), 'chose_another_space', 'WeWork', today_ist() + 60);
select _t((select stage = 'lost' and next_followup is null and check_back_on = today_ist() + 60 and closed_at is not null from leads where id = (select id from t_lead)),
          'a lost lead keeps its reason and check-back date');
select _fails($$select set_lead_stage((select id from t_lead), 'in_discussion', '')$$, 'a closed lead must be reopened first');
select _fails($$select reopen_lead((select id from t_lead), null, '')$$, 'reopening needs a follow-up date');
select reopen_lead((select id from t_lead), today_ist() + 1, 'They called back');
select _t((select stage = 'in_discussion' and lost_reason is null and next_followup = today_ist() + 1 from leads where id = (select id from t_lead)), 'a lost lead can be reopened');
select _fails($$select mark_lead_won((select id from t_lead), '')$$, 'winning needs a note');
select mark_lead_won((select id from t_lead), '4-seater cabin at ECR from 1 Jan');
select _t((select stage = 'won' and next_followup is null from leads where id = (select id from t_lead)), 'staff mark the lead won');
select _t((select matched_on = 'mobile' from find_duplicate_leads('9840011111', '', '') where contact_name = 'Arun Kumar'), 'a won lead still counts for the duplicate check');
select _t((select count(*) = 5 from lead_activities where lead_id = (select id from t_lead) and kind = 'update'), 'stage, owner, lost, reopen and won are all in the lead''s history');

-- ── Who can see leads ─────────────────────────────────────────────────────
select _as('kumar@landlord.in', 'aal2');
select _t((select count(*) = 0 from leads) and (select count(*) = 0 from lead_overview) and (select count(*) = 0 from find_duplicate_leads('9840011111', '', '')),
          'a landlord sees no leads, not even through the duplicate check');
select _fails($$select create_lead(jsonb_build_object('contact_name','X','source','website','next_followup', today_ist()))$$, 'a landlord can''t add a lead');
select _as('meera@pulsebay.in', 'aal1');
select _t((select count(*) = 0 from leads), 'nothing is visible before the authenticator step');
select _as('sankar@pulsebay.in', 'aal2');
select _t((select count(*) = 2 from leads), 'super admins see every lead');

-- ── Short-term enquiries ──────────────────────────────────────────────────
select _as('celine@pulsebay.in', 'aal2');
select _fails($$select save_enquiry(null, '{"service_code":"meeting_room_8"}')$$, 'an enquiry needs a name, mobile or email');
select _t(save_enquiry(null, jsonb_build_object('name', 'Meena', 'mobile', '9840033333', 'service_code', 'meeting_room_8', 'on_date', today_ist() + 3,
          'location_id', (select id from locations where code = 'HQ'), 'headcount', 6, 'source', 'phone')) is not null, 'staff record a meeting-room enquiry');
select _t((select count(*) = 0 from leads where contact_name = 'Meena'), 'an enquiry doesn''t create a lead or customer by itself');
create temporary table t_enq as select id from short_term_enquiries where name = 'Meena';
grant select on t_enq to authenticated;
select save_enquiry((select id from t_enq), jsonb_build_object('name', 'Meena', 'mobile', '9840033333', 'service_code', 'meeting_room_8', 'source', 'phone', 'headcount', 6, 'outcome', 'booked'));
select _t((select outcome = 'booked' from short_term_enquiries where id = (select id from t_enq)), 'the outcome is recorded');
select _t(enquiry_to_lead((select id from t_enq), null, today_ist() + 2) is not null, 'an enquiry can be turned into a long-term lead');
select _t((select l.contact_name = 'Meena' and l.mobile = '9840033333' and l.source = 'phone' and l.owner_id = auth.uid()
             from short_term_enquiries e join leads l on l.id = e.lead_id where e.id = (select id from t_enq)), 'the lead keeps the enquiry''s contact and source');
select _fails($$select enquiry_to_lead((select id from t_enq), null, today_ist() + 2)$$, 'an enquiry becomes a lead only once');
reset role;
select _t(false,'negative control');
