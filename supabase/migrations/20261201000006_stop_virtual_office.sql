-- Pulsebay Command Centre — 1 Dec 2026
-- Pulsebay no longer offers the virtual office. It stays in the catalogue for history but is hidden
-- from new leads, enquiries and proposals, and can't be given a new price. Safe to run twice.
begin;
update public.services set active = false, description = 'No longer offered'
 where code = 'virtual_office' and active;
commit;
