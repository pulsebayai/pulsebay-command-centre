-- Release 1a step 2: settings and reference data. Runs after tests/foundation.sql (same users). Run: ./tests/run.sh
\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\o /dev/null

-- An active landlord at ECR for the visibility checks
set role authenticated;
select _as('sankar@pulsebay.in', 'fresh');
select invite_staff('kumar@landlord.in', 'Kumar', 'landlord', false, array[(select id from locations where code = 'ECR')]);
reset role;
insert into auth.users (email) values ('kumar@landlord.in');
set role authenticated;

-- ── Starting data ─────────────────────────────────────────────────────────
select _as('meera@pulsebay.in', 'aal2');
select _t((select count(*) = 16 from current_tariffs), 'the 15 prices from the tariff sheet and the registration desk price are current');
select _t((select name = 'Meeting room, 5–8 people' from services where code = 'meeting_room_8'), 'meeting rooms are named by people attending, as on pulsebay.in');
select _t((select kind = 'proprietorship' from operating_entities where code = 'WTC'), 'White Town is a proprietorship');
select _t((select price_paise = 400000 and deposit_months = 1 from tariff_on('dedicated_workstation', (select id from locations where code = 'HQ'), 'month')),
          'a dedicated workstation is ₹4,000 a month with a 1-month deposit');
select _t((select price_paise = 500000 and min_quantity = 5 and min_commitment_months = 12 from tariff_on('custom_space', null, 'month')),
          'custom space is ₹5,000 a seat, minimum 5 seats, 1-year commitment');
select _t((select count(*) = 5 from current_billing_models), 'every location has a billing model');
select _t((select b.model = 'partner_billed' from current_billing_models b join locations l on l.id = b.location_id where l.code = 'WT'),
          'White Town is partner-billed');
select _t((select manager_name = 'Antony' and array_length(amenities, 1) = 8 from locations where code = 'WT'), 'location details came from the tariff sheet');
select _t((select count(*) from ref_items where list = 'lost_reason') = 9, 'the nine lost reasons are listed');
select _t((select needs_detail from ref_items where list = 'lost_reason' and code = 'other'), '"Other" asks for remarks');

-- ── Who can see it ────────────────────────────────────────────────────────
select _as('kumar@landlord.in', 'aal2');
select _t((select count(*) = 0 from tariffs) and (select count(*) = 0 from operating_entities) and (select count(*) = 0 from ref_items)
          and (select count(*) = 0 from landlords), 'a landlord sees no tariffs, entities, lists or landlords');
select _t((select count(*) = 1 from locations), 'a landlord still sees their own location');
select _t((select tariff_on('closed_cabin', null, 'month')) is null, 'a landlord gets no price through the lookup either');
select _as('meera@pulsebay.in', 'aal1');
select _t((select count(*) = 0 from tariffs), 'nothing is readable before the authenticator step');

-- ── Only super admins change things ───────────────────────────────────────
select _as('meera@pulsebay.in', 'fresh');
select _fails($$select set_tariff('closed_cabin', null, 'month', 1200000, 'months', 2, null, 2, 0, 1, '', 18, today_ist(), 'Cheaper')$$, 'staff cannot set a tariff');
select _fails($$select save_location((select id from locations where code = 'HQ'), null, 'HQ', '', null, null, '', '', '{}', true)$$, 'staff cannot change locations');
select _fails($$select save_ref_item('lost_reason', null, 'Too far', false, '', true)$$, 'staff cannot change the lists');
select _fails($$select set_setting('proposal_validity_days', '45', 'Longer')$$, 'staff cannot change follow-up settings');
select _fails($$update tariffs set price_paise = 1$$, 'nobody writes tables directly from the browser');

-- ── Tariffs are versioned ─────────────────────────────────────────────────
select _as('sankar@pulsebay.in', 'aal2');
select _fails($$select set_tariff('closed_cabin', null, 'month', 1400000, 'months', 2, null, 2, 0, 1, '', 18, today_ist(), 'New rate')$$,
              'a tariff change needs a fresh authenticator code');
select _as('sankar@pulsebay.in', 'fresh');
select _fails($$select set_tariff('closed_cabin', null, 'month', 1400000, 'months', 2, null, 2, 0, 1, '', 18, today_ist(), '')$$, 'a tariff change needs a reason');
select _fails($$select set_tariff('closed_cabin', null, 'month', 1400000, 'months', 2, null, 2, 0, 1, '', 18, today_ist() - 1, 'New rate')$$, 'a price can''t start in the past');
select _fails($$select set_tariff('closed_cabin', null, 'month', 1400000, 'months', null, null, 2, 0, 1, '', 18, today_ist(), 'New rate')$$, 'a months deposit needs the number of months');
select _t(set_tariff('closed_cabin', null, 'month', 1400000, 'months', 2, null, 2, 0, 1, '3 workstations', 18, today_ist(), 'New rate') is not null,
          'super admin sets a new cabin price from today');
select _t((select price_paise = 1400000 from tariff_on('closed_cabin', null, 'month')), 'the new price applies today');
select _t((select price_paise = 1300000 from tariff_on('closed_cabin', null, 'month', today_ist() - 1)), 'yesterday''s price is still ₹13,000');
select _t((select effective_to = today_ist() - 1 from tariffs where service_code = 'closed_cabin' and price_paise = 1300000), 'the old version ended yesterday');
select _fails($$select set_tariff('closed_cabin', null, 'month', 1500000, 'months', 2, null, 2, 0, 1, '', 18, today_ist(), 'Again')$$,
              'two versions can''t start on the same day');
select _t(set_tariff('closed_cabin', null, 'month', 1500000, 'months', 2, null, 2, 0, 1, '', 18, today_ist() + 30, 'Next month') is not null, 'a future price can be scheduled');
select _t((select price_paise = 1400000 from tariff_on('closed_cabin', null, 'month')) and
          (select price_paise = 1500000 from tariff_on('closed_cabin', null, 'month', today_ist() + 30)), 'today''s price holds until the scheduled one starts');
select _t((select count(*) = 3 from tariffs where service_code = 'closed_cabin'), 'every version is kept');

-- A location's own price wins over the all-locations price
select set_tariff('dedicated_workstation', (select id from locations where code = 'WT'), 'month', 450000, 'months', 1, null, 1, 0, 1, '', 18, today_ist(), 'White Town rate');
select _t((select price_paise = 450000 from tariff_on('dedicated_workstation', (select id from locations where code = 'WT'), 'month')), 'White Town has its own workstation price');
select _t((select price_paise = 400000 from tariff_on('dedicated_workstation', (select id from locations where code = 'HQ'), 'month')), 'other locations keep the standard price');
select _fails($$select end_tariff((select id from tariffs where location_id = (select id from locations where code = 'WT')), today_ist() - 1, 'Back')$$, 'a price can''t end in the past');
select end_tariff((select id from tariffs where location_id = (select id from locations where code = 'WT')), today_ist(), 'Back to standard');
select _t((select price_paise = 450000 from tariff_on('dedicated_workstation', (select id from locations where code = 'WT'), 'month'))
      and (select price_paise = 400000 from tariff_on('dedicated_workstation', (select id from locations where code = 'WT'), 'month', today_ist() + 1)),
          'ending the White Town price today brings back the standard one tomorrow');
select _fails($$select end_tariff((select id from tariffs where service_code = 'closed_cabin' and effective_from > today_ist()), today_ist() + 40, 'x')$$,
              'a price that hasn''t started is cancelled, not ended');
select cancel_scheduled_tariff((select id from tariffs where service_code = 'closed_cabin' and effective_from > today_ist()), 'Not going ahead');
select _t((select count(*) = 2 from tariffs where service_code = 'closed_cabin')
      and (select price_paise = 1400000 from tariff_on('closed_cabin', null, 'month', today_ist() + 60)), 'cancelling next month''s price keeps today''s price going');
select _fails($$select cancel_scheduled_tariff((select id from tariffs where service_code = 'closed_cabin' and effective_to is null), 'x')$$,
              'a price already in use can''t be cancelled');

-- A price can carry a fixed deposit (the registration desk's comes from pulsebay.in: ₹4,000 a month, ₹18,000 deposit)
select _t((select price_paise = 400000 and deposit_kind = 'fixed' and deposit_paise = 1800000 from tariff_on('registration_desk', null, 'month')),
          'the registration desk is ₹4,000 a month with a fixed ₹18,000 deposit');
select _t(set_tariff('registration_desk', null, 'month', 450000, 'fixed', null, 2000000, 1, 0, 1, '', 18, today_ist() + 10, 'Revision') is not null,
          'a new price can be scheduled with a fixed deposit');
select _t((select not active from services where code = 'virtual_office'), 'the virtual office is no longer offered');
select _fails($$select set_tariff('virtual_office', null, 'month', 150000, 'none', null, null, 1, 0, 1, '', 18, today_ist(), 'Price')$$,
              'a service that is no longer offered can''t get a new price');

reset role;
select _fails($$update tariffs set price_paise = 1 where service_code = 'closed_cabin' and effective_to is null$$, 'even the database owner can''t rewrite a saved price');
select _fails($$delete from tariffs where service_code = 'open_seating'$$, 'saved prices can''t be deleted');
select _t((select count(*) >= 2 from audit_events where entity = 'tariffs' and reason = 'New rate'), 'tariff changes are in the audit log with the reason');
select _t((select count(*) = 1 from audit_events where entity = 'tariffs' and action = 'delete' and reason = 'Not going ahead'), 'a cancelled price stays in the audit log');
set role authenticated;

-- ── Operating entities and billing ────────────────────────────────────────
select _as('sankar@pulsebay.in', 'fresh');
select _fails($$select save_operating_entity((select id from operating_entities where code = 'PBPL'), null, 'Pulsebay Private Limited', 'private_limited',
                'BADGSTIN', null, null, '', null, null, null, null, '', 'Add GSTIN')$$, 'a wrong GSTIN is refused');
select _fails($$select confirm_operating_entity((select id from operating_entities where code = 'PBPL'), 'ok')$$, 'an entity can''t be confirmed without GSTIN, PAN and bank details');
select save_operating_entity((select id from operating_entities where code = 'PBPL'), null, 'Pulsebay Private Limited', 'private_limited',
       '34aaacp1234a1z5', 'aaacp1234a', 'U72900PY2019PTC000001', '388 Vazhudavur Main Road, Shanmugapuram, Pondicherry 605009',
       'Pulsebay Private Limited', 'HDFC Bank', '5010 0123 4567 89', 'hdfc0001234', '', 'Particulars from the CA');
select _t((select gstin = '34AAACP1234A1Z5' and bank_account_no = '50100123456789' and bank_ifsc = 'HDFC0001234' from operating_entities where code = 'PBPL'),
          'GSTIN, PAN and IFSC are tidied to capitals and the account number loses its spaces');
select confirm_operating_entity((select id from operating_entities where code = 'PBPL'), 'Checked with CA');
select _t((select details_confirmed_at is not null from operating_entities where code = 'PBPL'), 'super admin confirms the entity');
select save_operating_entity((select id from operating_entities where code = 'PBPL'), null, 'Pulsebay Private Limited', 'private_limited',
       '34AAACP1234A1Z5', 'AAACP1234A', 'U72900PY2019PTC000001', '388 Vazhudavur Main Road, Shanmugapuram, Pondicherry 605009',
       'Pulsebay Private Limited', 'HDFC Bank', '50100123456789', 'HDFC0001234', 'Main company', 'Add a note');
select _t((select details_confirmed_at is not null from operating_entities where code = 'PBPL'), 'changing only the notes keeps the confirmation');
select save_operating_entity((select id from operating_entities where code = 'PBPL'), null, 'Pulsebay Private Limited', 'private_limited',
       '34AAACP1234A1Z5', 'AAACP1234A', 'U72900PY2019PTC000001', '388 Vazhudavur Main Road, Shanmugapuram, Pondicherry 605009',
       'Pulsebay Private Limited', 'ICICI Bank', '000101010101', 'ICIC0000001', 'Main company', 'New bank');
select _t((select details_confirmed_at is null from operating_entities where code = 'PBPL'), 'changing the bank details needs a fresh confirmation');

select _fails($$select set_billing_model((select id from locations where code = 'BLVD'), (select id from operating_entities where code = 'PBPL'),
                'pulsebay_billed', today_ist() + 1, null, '', 'Move to Pulsebay billing')$$, 'a location can''t move to an unconfirmed entity');
select confirm_operating_entity((select id from operating_entities where code = 'PBPL'), 'Checked again');
select _fails($$select set_billing_model((select id from locations where code = 'BLVD'), (select id from operating_entities where code = 'PBPL'),
                'pulsebay_billed', today_ist() - 1, null, '', 'Move')$$, 'a billing change can''t start in the past');
select _t(set_billing_model((select id from locations where code = 'BLVD'), (select id from operating_entities where code = 'PBPL'),
          'pulsebay_billed', today_ist() + 1, 'ZOHO-1', '', 'Boulevard moves to Pulsebay billing') is not null, 'Boulevard is switched from tomorrow');
select _t((select b.model = 'partner_billed' from current_billing_models b join locations l on l.id = b.location_id where l.code = 'BLVD'),
          'Boulevard is still partner-billed today');
select _t((select count(*) = 2 and count(*) filter (where effective_to = today_ist()) = 1 from location_billing_models b join locations l on l.id = b.location_id where l.code = 'BLVD'),
          'the old billing model ends today and both are kept');
select cancel_scheduled_billing_model((select b.id from location_billing_models b join locations l on l.id = b.location_id
                                        where l.code = 'BLVD' and b.effective_from > today_ist()), 'Partner asked to wait');
select _t((select count(*) = 1 and bool_and(effective_to is null) from location_billing_models b join locations l on l.id = b.location_id where l.code = 'BLVD'),
          'cancelling the scheduled switch leaves Boulevard partner-billed');
select _as('sankar@pulsebay.in', 'aal2');
select _fails($$select set_billing_model((select id from locations where code = 'ECR'), (select id from operating_entities where code = 'PBPL'),
                'partner_billed', today_ist() + 5, null, '', 'Test')$$, 'a billing change needs a fresh authenticator code');

-- ── Landlords, lists, aggregators ─────────────────────────────────────────
select _as('rajak@pulsebay.in', 'aal2');
select _t(save_landlord(null, 'Vignesh', 'Vignesh Towers', '9000000000', 'Vignesh@Example.com', '', array[(select id from locations where code = 'ECR')], true) is not null,
          'super admin adds a landlord for ECR');
select _t((select count(*) = 1 from landlord_locations ll join landlords d on d.id = ll.landlord_id where d.name = 'Vignesh'), 'the landlord is linked to ECR');
select _fails($$select save_landlord(null, 'X', '', '', 'not-an-email', '', '{}', true)$$, 'a landlord needs a proper name and email');

select _fails($$select save_ref_item('lost_reason', null, 'Too far away', true, '', true)$$, 'a reason that needs details must say what to ask');
select _t(save_ref_item('lost_reason', null, 'Too far away', false, '', true) = 'too_far_away', 'super admin adds a lost reason');
select _t(save_ref_item('lead_source', 'walk_in', 'Walk-in visit', false, '', true) = 'walk_in', 'a list label can be renamed');
select _t((select label = 'Walk-in visit' from ref_items where list = 'lead_source' and code = 'walk_in'), 'the renamed item keeps its code');
select _fails($$select save_aggregator(null, 'qdesq', 'aggregator', '', '', '', '', true)$$, 'aggregator names are unique');
select _t(save_aggregator(null, 'JLL', 'consultant', 'Priya', '', '', '', true) is not null, 'super admin adds a property consultant');

-- ── Working days and holidays ─────────────────────────────────────────────
select _t(add_working_days(date '2026-11-28', 1) = date '2026-11-30', 'Saturday + 1 working day skips Sunday');
select save_holiday(date '2026-11-30', 'Test holiday');
select _t(add_working_days(date '2026-11-28', 1) = date '2026-12-01', 'and skips a holiday');
select _t(not is_working_day(date '2026-11-30'), 'a holiday isn''t a working day');
select remove_holiday(date '2026-11-30');
select _t(is_working_day(date '2026-11-30'), 'removing the holiday makes it a working day again');

-- ── Follow-up settings ─────────────────────────────────────────────────────
select set_setting('followup_days_after_proposal', '[10, 3, 3, 21]', 'Tighter follow-up');
select _t((select value = '[3, 10, 21]'::jsonb from settings where key = 'followup_days_after_proposal'), 'follow-up days are sorted and repeats dropped');
select _fails($$select set_setting('followup_days_after_proposal', '[0, 400]', 'Bad')$$, 'follow-up days must be between 1 and 90');
select _fails($$select set_setting('proposal_validity_days', '"thirty"', 'Bad')$$, 'a day count must be a number');
select _fails($$select set_setting('bootstrap_super_admins', '["me@x.com"]', 'Sneaky')$$, 'the super admin list can''t be changed from the app');
select _fails($$select set_setting('proposal_validity_days', '45', '')$$, 'a settings change needs a reason');
select set_setting('proposal_validity_days', '45', 'Longer validity');
select _t((select value = '45'::jsonb from settings where key = 'proposal_validity_days'), 'super admin changes proposal validity');

-- ── Locations ─────────────────────────────────────────────────────────────
select _fails($$select save_location(null, 'h q', 'Bad', '', null, null, '', '', '{}', true)$$, 'a new location needs a proper short code');
select _fails($$select save_location((select id from locations where code = 'HQ'), null, 'HQ — Shanmugapuram', '388 Vazhudavur Main Road', 'http://maps', null, '', '', '{}', true)$$,
              'map links must be https');
select _t(save_location(null, 'ANX', 'Annex — Shanmugapuram', '392 Vazhudavur Main Road, Shanmugapuram, Pondicherry 605009', 'https://maps.app.goo.gl/x', null,
          'Meera', '9000000001', array['Air-conditioned'], true) is not null, 'super admin adds a location');
reset role;
