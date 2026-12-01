-- Pulsebay Command Centre — reference data updates (28 Nov 2026)
--   * Prices follow pulsebay.in, not the older tariff PDF:
--       - registration desk ("Registration workstation"): ₹4,000 a month, ₹18,000 deposit
--       - meeting rooms are priced by people attending: 1–4, 5–8 and 9–20 people
--   * White Town's operating entity is a proprietorship
-- Only changes rows that are still as first seeded, so edits made in Settings are kept. Safe to run twice.

begin;

-- Registration desk: first price, unless one has already been set in Settings
insert into public.tariffs (service_code, location_id, unit, price_paise, deposit_kind, deposit_paise, min_commitment_months,
                            capacity_note, effective_from, reason)
select 'registration_desk', null, 'month', 400000, 'fixed', 1800000, 0,
       'Includes a Pondicherry business address for company and GST registration', public.today_ist(), 'Price from pulsebay.in'
 where not exists (select 1 from public.tariffs where service_code = 'registration_desk');

update public.services set description = 'Workstation with a Pondicherry business address for company and GST registration'
 where code = 'registration_desk' and description = 'Company registration at a Pulsebay address, with a desk';

-- Meeting rooms are charged by the number of people attending, not room size
update public.services s set name = v.new_name, description = 'Charged by the number of people attending'
  from (values ('meeting_room_4', '4-seater meeting room / cabin', 'Meeting room, 1–4 people'),
               ('meeting_room_8', '8-seater meeting room',         'Meeting room, 5–8 people'),
               ('meeting_room_20','20-seater meeting room',        'Meeting room, 9–20 people')) v(code, old_name, new_name)
 where s.code = v.code and s.name = v.old_name;

update public.operating_entities set kind = 'proprietorship',
       notes = 'Proprietorship. Partner-billed: pays Pulsebay commission.', updated_at = now()
 where code = 'WTC' and kind = 'other';

commit;
