-- Pulsebay Command Centre — starting data. Run once after the migrations.

-- Who becomes Super Admin automatically on first sign-in (lower-case emails).
-- Super admin is never granted from inside the app (PRD 4.4).
insert into public.settings (key, value) values
  ('bootstrap_super_admins', '["sankar@pulsebay.in", "rajak@pulsebay.in"]'),
  ('app_url',                '"https://cc.pulsebay.in"'),
  ('portal_url',             '"https://onboard.pulsebay.in"')
on conflict (key) do update set value = excluded.value;

-- Same location codes as Pulsebay Hub
insert into public.locations (code, name, sort) values
  ('HQ',   'HQ — Shanmugapuram', 1),
  ('BLVD', 'Boulevard',          2),
  ('ECR',  'ECR — Lawspet',      3),
  ('MDP',  'Mudaliarpet',        4),
  ('WT',   'White Town',         5)
on conflict (code) do nothing;
