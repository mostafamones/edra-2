-- Disposable-CI query plan & scalability regression test (2,500 synthetic student records).
-- Verifies InitPlan hoisting on rewritten RLS policies and accurate SQL aggregation under scale.
-- Everything runs inside a rolled-back transaction.

begin;

create function public.edra_test_start_fixture_year() returns trigger language plpgsql as $fixture$
begin
  new.student_learning_started_at := coalesce(new.student_learning_started_at, now());
  new.student_learning_start_source := coalesce(new.student_learning_start_source, 'legacy');
  return new;
end $fixture$;
create trigger edra_test_fixture_year_started before insert on public.academic_years
for each row execute function public.edra_test_start_fixture_year();

insert into auth.users (id) values ('b1111111-1111-4111-8111-111111111111');
insert into auth.sessions (id, user_id, created_at, updated_at) values
  ('ba111111-1111-4111-8111-111111111111', 'b1111111-1111-4111-8111-111111111111', now(), now());

insert into public.academies (id, name, slug, icon, subject, created_by) values
  ('b8111111-1111-4811-8111-111111111111', 'Scale Academy', 'scale-acad', 'school', 'Math', 'b1111111-1111-4111-8111-111111111111');

insert into public.academy_memberships (academy_id, user_id, role, created_by) values
  ('b8111111-1111-4811-8111-111111111111', 'b1111111-1111-4111-8111-111111111111', 'owner', 'b1111111-1111-4111-8111-111111111111')
  on conflict do nothing;

insert into public.academy_levels (academy_id, level_id, sort_order) values
  ('b8111111-1111-4811-8111-111111111111', 'preparatory-1', 1),
  ('b8111111-1111-4811-8111-111111111111', 'preparatory-2', 2);

update public.academic_years set id = 'b7111111-1111-4711-8111-111111111111', start_year = 2030
  where academy_id = 'b8111111-1111-4811-8111-111111111111';

insert into public.groups (id, academy_id, academic_year_id, level_id, name) values
  ('b6111111-1111-4611-8111-111111111111', 'b8111111-1111-4811-8111-111111111111', 'b7111111-1111-4711-8111-111111111111', 'preparatory-1', 'Scale G1');

-- Seed 2,500 synthetic student profiles and records.
with series as (
  select g,
         ('b4000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid as profile_id,
         ('b3000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid as record_id
  from generate_series(1, 2500) g
), ins_profiles as (
  insert into public.academy_student_profiles (id, academy_id, created_by)
  select profile_id, 'b8111111-1111-4811-8111-111111111111', 'b1111111-1111-4111-8111-111111111111'
  from series
)
insert into public.annual_student_records (
  id, academy_id, academic_year_id, academy_student_profile_id, full_name,
  student_phone, parent_phone, level_id, primary_group_id, participation_type, created_by
)
select
  record_id,
  'b8111111-1111-4811-8111-111111111111',
  'b7111111-1111-4711-8111-111111111111',
  profile_id,
  case when g = 1234 then 'Zeinab Unique Target' else 'Synthetic Student ' || g end,
  '+2010' || lpad((70000000 + g)::text, 8, '0'),
  '+2012' || lpad((70000000 + g)::text, 8, '0'),
  case when g % 2 = 0 then 'preparatory-1' else 'preparatory-2' end,
  case when g % 2 = 0 then 'b6111111-1111-4611-8111-111111111111'::uuid else null end,
  'in_person',
  'b1111111-1111-4111-8111-111111111111'
from series;

update public.annual_student_records set archived_at = now()
where academy_id = 'b8111111-1111-4811-8111-111111111111'
  and id in (
    select ('b3000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid
    from generate_series(50, 2500, 50) g
  );

analyze public.annual_student_records;

grant usage on schema public, auth to authenticated, anon;
set local role authenticated;

select set_config('request.jwt.claims', jsonb_build_object(
  'sub', 'b1111111-1111-4111-8111-111111111111', 'role', 'authenticated',
  'session_id', 'ba111111-1111-4111-8111-111111111111',
  'amr', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', 1)))::text, true);
select set_config('request.jwt.claim.sub', '', true);
select set_config('edra.verified_session', '', true);
select set_config('edra.verified_claims_raw', '', true);
select edra_auth.check_request();

do $$
declare
  plan_json jsonb;
  plan_text text;
  counts jsonb;
begin
  -- Verify InitPlan hoisting on RLS-protected SELECT over 2,500 rows.
  execute $q$
    explain (format json)
    select id, full_name
    from public.annual_student_records
    where academy_id = 'b8111111-1111-4811-8111-111111111111'
      and full_name ilike '%Unique Target%'
  $q$ into plan_json;
  plan_text := plan_json::text;
  if position('InitPlan' in plan_text) = 0 then
    raise exception 'Expected InitPlan hoisting for my_active_academy_ids() in RLS query plan: %', plan_text;
  end if;
  if position('is_academy_member' in plan_text) > 0 then
    raise exception 'Unexpected per-row is_academy_member call in RLS query plan: %', plan_text;
  end if;

  -- Verify server-side level counts exclude archived rows (50 archived out of 1,250 even rows -> 1,200 active).
  counts := public.get_level_student_counts(
    'b8111111-1111-4811-8111-111111111111',
    'b7111111-1111-4711-8111-111111111111',
    array['preparatory-1', 'preparatory-2']
  );
  if (counts->>'preparatory-1')::int <> 1200 or (counts->>'preparatory-2')::int <> 1250 then
    raise exception 'Unexpected level counts at 2,500 scale: %', counts;
  end if;
end $$;

\echo '=== EXPLAIN (ANALYZE, BUFFERS) @ 2,500 students: trigram ILIKE search with InitPlan RLS ==='
explain (analyze, buffers)
select id, full_name
from public.annual_student_records
where academy_id = 'b8111111-1111-4811-8111-111111111111'
  and full_name ilike '%Unique Target%';

\echo '=== EXPLAIN (ANALYZE, BUFFERS) @ 2,500 students: active directory page 1 ==='
explain (analyze, buffers)
select id, full_name, level_id
from public.annual_student_records
where academy_id = 'b8111111-1111-4811-8111-111111111111'
  and academic_year_id = 'b7111111-1111-4711-8111-111111111111'
  and archived_at is null
order by full_name, id
limit 50;

\echo '=== EXPLAIN (ANALYZE, BUFFERS) @ 2,500 students: get_level_student_counts ==='
explain (analyze, buffers)
select public.get_level_student_counts(
  'b8111111-1111-4811-8111-111111111111',
  'b7111111-1111-4711-8111-111111111111',
  array['preparatory-1', 'preparatory-2']
);

\echo '=== EXPLAIN (ANALYZE, BUFFERS) @ 2,500 students: get_group_dependencies ==='
explain (analyze, buffers)
select public.get_group_dependencies('b8111111-1111-4811-8111-111111111111');

-- Expand to 10,000 synthetic students inside the same rolled-back transaction to measure scaling slope.
reset role;
with series as (
  select g,
         ('b4000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid as profile_id,
         ('b3000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid as record_id
  from generate_series(2501, 10000) g
), ins_profiles as (
  insert into public.academy_student_profiles (id, academy_id, created_by)
  select profile_id, 'b8111111-1111-4811-8111-111111111111', 'b1111111-1111-4111-8111-111111111111'
  from series
)
insert into public.annual_student_records (
  id, academy_id, academic_year_id, academy_student_profile_id, full_name,
  student_phone, parent_phone, level_id, primary_group_id, participation_type, created_by
)
select
  record_id,
  'b8111111-1111-4811-8111-111111111111',
  'b7111111-1111-4711-8111-111111111111',
  profile_id,
  'Synthetic Student ' || g,
  '+2010' || lpad((70000000 + g)::text, 8, '0'),
  '+2012' || lpad((70000000 + g)::text, 8, '0'),
  case when g % 2 = 0 then 'preparatory-1' else 'preparatory-2' end,
  case when g % 2 = 0 then 'b6111111-1111-4611-8111-111111111111'::uuid else null end,
  'in_person',
  'b1111111-1111-4111-8111-111111111111'
from series;

update public.annual_student_records set archived_at = now()
where academy_id = 'b8111111-1111-4811-8111-111111111111'
  and id in (
    select ('b3000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid
    from generate_series(2550, 10000, 50) g
  );

analyze public.annual_student_records;

set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object(
  'sub', 'b1111111-1111-4111-8111-111111111111', 'role', 'authenticated',
  'session_id', 'ba111111-1111-4111-8111-111111111111',
  'amr', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', 1)))::text, true);
select set_config('edra.verified_session', '', true);
select set_config('edra.verified_claims_raw', '', true);
select edra_auth.check_request();

\echo '=== EXPLAIN (ANALYZE, BUFFERS) @ 10,000 students: trigram ILIKE search with InitPlan RLS ==='
explain (analyze, buffers)
select id, full_name
from public.annual_student_records
where academy_id = 'b8111111-1111-4811-8111-111111111111'
  and full_name ilike '%Unique Target%';

\echo '=== EXPLAIN (ANALYZE, BUFFERS) @ 10,000 students: get_level_student_counts ==='
explain (analyze, buffers)
select public.get_level_student_counts(
  'b8111111-1111-4811-8111-111111111111',
  'b7111111-1111-4711-8111-111111111111',
  array['preparatory-1', 'preparatory-2']
);

\echo '=== EXPLAIN (ANALYZE, BUFFERS) @ 10,000 students: get_group_dependencies ==='
explain (analyze, buffers)
select public.get_group_dependencies('b8111111-1111-4811-8111-111111111111');

reset role;
rollback;
