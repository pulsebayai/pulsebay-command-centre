-- Parity manifest: spec 00b FR-4 "What is compared". Tester-owned.
-- One text line per schema fact, sorted (collation "C"), so the same query run on the local
-- reference stack and on dev (as parity_reader, through psql -X -At) gives comparable files.
-- Read-only: catalogs plus supabase_migrations.schema_migrations (versions only). No row
-- data, no source text: bodies, view, policy, constraint, index and trigger definitions
-- are md5-hashed. Postgres 16 (CI shim) and 17 (local reference, dev).
--
-- Scope: schema public (objects not owned by an extension), triggers on auth.users whose
-- function is in public, and the migration history. Line shapes (a fixed interface with
-- web/e2e/helpers/parity.ts, which routes by the first word):
--   migration <version>
--   relation <name> kind=<relkind> owner=<role> rls=<t/f> force=<t/f>
--   column <table>.<column> <format_type> notnull=<t/f> default=<expr|none> identity=<a/d/-> generated=<s/->
--   constraint <table>.<name> md5=<md5>          index <table>.<name> md5=<md5>
--   view <name> md5=<md5>                        sequence <name> <type> start=<n> increment=<n> cycle=<t/f>
--   policy <table>.<name> cmd=<c> permissive=<t/f> roles=<sorted> using=<md5|none> check=<md5|none>
--   function <name>(<identity args>) returns <result> lang=<l> secdef=<t/f> volatility=<v> config=<proconfig|none> owner=<role> body=<md5>
--   trigger <schema>.<table>.<name> enabled=<tgenabled> md5=<md5>
--   type <name> kind=<typtype> labels=<enum labels in order|none>
--   grant <relation|sequence|function|schema> <name> to <grantee|PUBLIC>: <privilege>
--   default <tables|sequences|functions|types> in public for postgres to <grantee|PUBLIC>: <privilege>
--   platform-default <tables|sequences|functions|types> in public for <role> to <grantee|PUBLIC>: <privilege>
-- Grant and default lines skip the owner (or the defaults' own role) as grantee; a privilege
-- held with grant option ends " WITH GRANT OPTION".
--
-- QUIET hides the command tags of the set and transaction statements below, so the output
-- holds manifest lines only. search_path is pinned so every pg_get_* output is qualified the
-- same way whatever the connecting role's default is.
\set QUIET on
\set ON_ERROR_STOP on
begin transaction read only;
set local search_path = pg_catalog;

with
pub as (
  select oid from pg_namespace where nspname = 'public'
),
ext_class as (
  select objid from pg_depend where classid = 'pg_class'::regclass and deptype = 'e'
),
ext_proc as (
  select objid from pg_depend where classid = 'pg_proc'::regclass and deptype = 'e'
),
ext_type as (
  select objid from pg_depend where classid = 'pg_type'::regclass and deptype = 'e'
),
rel as (
  select c.oid, c.relname, c.relkind, c.relowner, c.relacl, c.relrowsecurity, c.relforcerowsecurity
  from pg_class c
  where c.relnamespace = (select oid from pub)
    and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
    and c.oid not in (select objid from ext_class)
),
fn as (
  select p.oid, p.proname, p.proowner, p.proacl
  from pg_proc p
  where p.pronamespace = (select oid from pub)
    and p.oid not in (select objid from ext_proc)
),
lines as (
  -- migrations
  select 'migration ' || m.version as line
  from supabase_migrations.schema_migrations m

  -- relations
  union all
  select format('relation %s kind=%s owner=%s rls=%s force=%s',
                r.relname, r.relkind, pg_get_userbyid(r.relowner),
                case when r.relrowsecurity then 't' else 'f' end,
                case when r.relforcerowsecurity then 't' else 'f' end)
  from rel r

  -- columns
  union all
  select format('column %s.%s %s notnull=%s default=%s identity=%s generated=%s',
                r.relname, a.attname, format_type(a.atttypid, a.atttypmod),
                case when a.attnotnull then 't' else 'f' end,
                coalesce(pg_get_expr(d.adbin, d.adrelid), 'none'),
                coalesce(nullif(a.attidentity::text, ''), '-'),
                coalesce(nullif(a.attgenerated::text, ''), '-'))
  from rel r
  join pg_attribute a on a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped
  left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
  where r.relkind in ('r', 'p', 'v', 'm', 'f')

  -- constraints on tables
  union all
  select format('constraint %s.%s md5=%s', r.relname, co.conname, md5(pg_get_constraintdef(co.oid)))
  from rel r
  join pg_constraint co on co.conrelid = r.oid

  -- indexes
  union all
  select format('index %s.%s md5=%s', r.relname, i.relname, md5(pg_get_indexdef(i.oid)))
  from rel r
  join pg_index x on x.indrelid = r.oid
  join pg_class i on i.oid = x.indexrelid
  where i.oid not in (select objid from ext_class)

  -- views
  union all
  select format('view %s md5=%s', r.relname, md5(pg_get_viewdef(r.oid, true)))
  from rel r
  where r.relkind in ('v', 'm')

  -- sequences
  union all
  select format('sequence %s %s start=%s increment=%s cycle=%s',
                r.relname, format_type(s.seqtypid, null), s.seqstart, s.seqincrement,
                case when s.seqcycle then 't' else 'f' end)
  from rel r
  join pg_sequence s on s.seqrelid = r.oid

  -- policies
  union all
  select format('policy %s.%s cmd=%s permissive=%s roles=%s using=%s check=%s',
                r.relname, po.polname, po.polcmd,
                case when po.polpermissive then 't' else 'f' end,
                (select string_agg(case when ro = 0 then 'PUBLIC' else pg_get_userbyid(ro) end, ','
                                   order by case when ro = 0 then 'PUBLIC' else pg_get_userbyid(ro)::text end collate "C")
                   from unnest(po.polroles) as ro),
                coalesce(md5(pg_get_expr(po.polqual, po.polrelid)), 'none'),
                coalesce(md5(pg_get_expr(po.polwithcheck, po.polrelid)), 'none'))
  from rel r
  join pg_policy po on po.polrelid = r.oid

  -- functions (and procedures and aggregates)
  union all
  select format('function %s(%s) returns %s lang=%s secdef=%s volatility=%s config=%s owner=%s body=%s',
                f.proname, pg_get_function_identity_arguments(p.oid),
                coalesce(pg_get_function_result(p.oid), 'none'), l.lanname,
                case when p.prosecdef then 't' else 'f' end, p.provolatile,
                coalesce(array_to_string(p.proconfig, ','), 'none'),
                pg_get_userbyid(p.proowner), md5(coalesce(p.prosrc, '')))
  from fn f
  join pg_proc p on p.oid = f.oid
  join pg_language l on l.oid = p.prolang

  -- triggers on public tables, and on auth.users when the function is in public
  union all
  select format('trigger %s.%s.%s enabled=%s md5=%s',
                n.nspname, c.relname, t.tgname, t.tgenabled, md5(pg_get_triggerdef(t.oid)))
  from pg_trigger t
  join pg_class c on c.oid = t.tgrelid
  join pg_namespace n on n.oid = c.relnamespace
  join pg_proc p on p.oid = t.tgfoid
  where not t.tgisinternal
    and (c.relnamespace = (select oid from pub)
         or (n.nspname = 'auth' and c.relname = 'users' and p.pronamespace = (select oid from pub)))

  -- types: enums, domains, composites, ranges (not array types, not table row types)
  union all
  select format('type %s kind=%s labels=%s', t.typname, t.typtype,
                coalesce((select string_agg(e.enumlabel, ',' order by e.enumsortorder)
                            from pg_enum e where e.enumtypid = t.oid), 'none'))
  from pg_type t
  left join pg_class c on c.oid = t.typrelid
  where t.typnamespace = (select oid from pub)
    and t.oid not in (select objid from ext_type)
    and not exists (select 1 from pg_type arr where arr.typarray = t.oid)
    and (t.typrelid = 0 or c.relkind = 'c')

  -- grants on relations and sequences
  union all
  select format('grant %s %s to %s: %s%s',
                case when r.relkind = 'S' then 'sequence' else 'relation' end, r.relname,
                case when g.grantee = 0 then 'PUBLIC' else pg_get_userbyid(g.grantee) end,
                g.privilege_type, case when g.is_grantable then ' WITH GRANT OPTION' else '' end)
  from rel r
  cross join lateral aclexplode(coalesce(r.relacl,
                                         acldefault(case when r.relkind = 'S' then 's' else 'r' end::"char", r.relowner))) g
  where g.grantee <> r.relowner

  -- grants on functions
  union all
  select format('grant function %s(%s) to %s: %s%s',
                f.proname, pg_get_function_identity_arguments(f.oid),
                case when g.grantee = 0 then 'PUBLIC' else pg_get_userbyid(g.grantee) end,
                g.privilege_type, case when g.is_grantable then ' WITH GRANT OPTION' else '' end)
  from fn f
  cross join lateral aclexplode(coalesce(f.proacl, acldefault('f', f.proowner))) g
  where g.grantee <> f.proowner

  -- grants on the schema itself
  union all
  select format('grant schema %s to %s: %s%s',
                n.nspname,
                case when g.grantee = 0 then 'PUBLIC' else pg_get_userbyid(g.grantee) end,
                g.privilege_type, case when g.is_grantable then ' WITH GRANT OPTION' else '' end)
  from pg_namespace n
  cross join lateral aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) g
  where n.oid = (select oid from pub)
    and g.grantee <> n.nspowner

  -- default privileges in public: postgres's are "default", every other role's "platform-default"
  union all
  select format('%s %s in public for %s to %s: %s%s',
                case when pg_get_userbyid(d.defaclrole) = 'postgres' then 'default' else 'platform-default' end,
                case d.defaclobjtype when 'r' then 'tables' when 'S' then 'sequences' when 'f' then 'functions'
                                     when 'T' then 'types' when 'n' then 'schemas' else d.defaclobjtype::text end,
                pg_get_userbyid(d.defaclrole),
                case when g.grantee = 0 then 'PUBLIC' else pg_get_userbyid(g.grantee) end,
                g.privilege_type, case when g.is_grantable then ' WITH GRANT OPTION' else '' end)
  from pg_default_acl d
  cross join lateral aclexplode(d.defaclacl) g
  where d.defaclnamespace = (select oid from pub)
    and g.grantee <> d.defaclrole
)
select line from lines order by line collate "C";

commit;
