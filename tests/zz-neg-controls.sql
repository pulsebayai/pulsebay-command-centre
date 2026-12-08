grant usage on sequence public.lead_ref_seq to service_role;
grant execute on function public.norm_company(text) to service_role;
grant insert on public.holidays to anon;
grant delete on public.tariffs to service_role;
