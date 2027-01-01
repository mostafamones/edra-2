-- Incremental scalability benchmark (1,000 / 10,000 / 50,000 synthetic students) with EXPLAIN (ANALYZE, BUFFERS).
-- STRICT SAFETY GUARD: Refuses to run unless the disposable CI marker `edra_db_test.target` exists.
-- Never run against shared cloud Supabase projects. Everything runs inside a rolled-back transaction.
--
-- Usage on disposable CI runner:
--   psql "$EDRA_DB_TEST_URL" -X -v ON_ERROR_STOP=1 -v scale=10000 -f web/scripts/db-scale-bench.sql

\if :{?scale}
\else
  \set scale 10000
\endif

do $$ begin
  if to_regclass('edra_db_test.target') is null then
    raise exception 'REFUSED: db-scale-bench.sql may only run against a disposable CI database marked with edra_db_test.target';
  end if;
end $$;

begin;

create function public.edra_test_start_fixture_year() returns trigger language plpgsql as $fixture$
begin
  new.student_learning_started_at := coalesce(new.student_learning_started_at, now());
  new.student_learning_start_source := coalesce(new.student_learning_start_source, 'legacy');
  return new;
end $fixture$;
create trigger edra_test_fixture_year_started before insert on public.academic_years
for each row execute function public.edra_test_start_fixture_year();

insert into auth.users (id) values ('c1111111-1111-4111-8111-111111111111');
insert into auth.sessions (id, user_id, created_at, updated_at) values
  ('ca111111-1111-4111-8111-111111111111', 'c1111111-1111-4111-8111-111111111111', now(), now());
insert into public.academies (id, name, slug, icon, subject, created_by) values
  ('c8111111-1111-4811-8111-111111111111', 'Bench Academy', 'bench-acad', 'school', 'Physics', 'c1111111-1111-4111-8111-111111111111');
insert into public.academy_memberships (academy_id, user_id, role, created_by) values
  ('c8111111-1111-4811-8111-111111111111', 'c1111111-1111-4111-8111-111111111111', 'owner', 'c1111111-1111-4111-8111-111111111111')
  on conflict do nothing;
insert into public.academy_levels (academy_id, level_id, sort_order) values
  ('c8111111-1111-4811-8111-111111111111', 'preparatory-1', 1),
  ('c8111111-1111-4811-8111-111111111111', 'preparatory-2', 2),
  ('c8111111-1111-4811-8111-111111111111', 'secondary-1', 3);
update public.academic_years set id = 'c7111111-1111-4711-8111-111111111111', start_year = 2030
  where academy_id = 'c8111111-1111-4811-8111-111111111111';

\echo '--- Seeding synthetic students: scale =' :scale '---'
with series as (
  select g,
         ('c4000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid as profile_id,
         ('c3000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid as record_id
  from generate_series(1, :scale) g
), ins_profiles as (
  insert into public.academy_student_profiles (id, academy_id, created_by)
  select profile_id, 'c8111111-1111-4811-8111-111111111111', 'c1111111-1111-4111-8111-111111111111'
  from series
)
insert into public.annual_student_records (
  id, academy_id, academic_year_id, academy_student_profile_id, full_name,
  student_phone, parent_phone, level_id, participation_type, created_by
)
select
  record_id,
  'c8111111-1111-4811-8111-111111111111',
  'c7111111-1111-4711-8111-111111111111',
  profile_id,
  case when g = (:scale / 2) then 'Farida Benchmark Target' else 'Student Number ' || g end,
  '+2010' || lpad((10000000 + g)::text, 8, '0'),
  '+2012' || lpad((10000000 + g)::text, 8, '0'),
  (array['preparatory-1', 'preparatory-2', 'secondary-1'])[1 + (g % 3)],
  case when g % 2 = 0 then 'in_person'::public.student_participation_type else 'online_only'::public.student_participation_type end,
  'c1111111-1111-4111-8111-111111111111'
from series;

analyze public.annual_student_records;

grant usage on schema public, auth to authenticated, anon;
set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object(
  'sub', 'c1111111-1111-4111-8111-111111111111', 'role', 'authenticated',
  'session_id', 'ca111111-1111-4111-8111-111111111111',
  'amr', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', 1)))::text, true);
select set_config('edra.verified_session', '', true);
select set_config('edra.verified_claims_raw', '', true);
select edra_auth.check_request();

\echo '--- EXPLAIN 1: Trigram ILIKE search with InitPlan RLS ---'
explain (analyze, buffers)
select id, full_name, level_id
from public.annual_student_records
where academy_id = 'c8111111-1111-4811-8111-111111111111'
  and academic_year_id = 'c7111111-1111-4711-8111-111111111111'
  and archived_at is null
  and full_name ilike '%Benchmark Target%';

\echo '--- EXPLAIN 2: Directory pagination (offset 0, limit 50) ---'
explain (analyze, buffers)
select id, full_name, level_id
from public.annual_student_records
where academy_id = 'c8111111-1111-4811-8111-111111111111'
  and academic_year_id = 'c7111111-1111-4711-8111-111111111111'
  and archived_at is null
order by full_name, id
limit 50 offset 0;

\echo '--- EXPLAIN 3: Server-side get_level_student_counts aggregation ---'
explain (analyze, buffers)
select public.get_level_student_counts(
  'c8111111-1111-4811-8111-111111111111',
  'c7111111-1111-4711-8111-111111111111',
  array['preparatory-1', 'preparatory-2', 'secondary-1']
);

reset role;
rollback;
