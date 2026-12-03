-- Adds billedStudentCount to the customers currency totals: the confirmed student quantity summed over
-- academies billed per student (per-student or combined plans with an available estimate). These are
-- the students Edra bills academies for, kept separate from students who will later pay Edra directly.
-- billedStudentMonthlyMinor is those academies' monthly estimate, so the UI can show an average per student.

begin;

create or replace function public.admin_list_customers(
  p_search text default '',
  p_status text default 'all',
  p_plan text default 'all',
  p_limit integer default 25,
  p_offset integer default 0
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  now_ts timestamptz := pg_catalog.clock_timestamp();
  cairo_today date := (now_ts at time zone 'Africa/Cairo')::date;
  needle text := lower(btrim(coalesce(p_search, '')));
  total_count bigint;
  items_json jsonb;
  currency_totals_json jsonb;
begin
  perform edra_private.admin_require_read();
  if p_status is null or p_status not in ('all', 'prospect', 'trial', 'active', 'paused', 'churned')
    or p_plan is null or p_plan not in ('all', 'flat_monthly', 'per_student_monthly', 'combined_monthly', 'none', 'missing_quantity')
    or p_limit is null or p_limit not between 1 and 100
    or p_offset is null or p_offset < 0
    or char_length(coalesce(p_search, '')) > 200 then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;

  with base as (
    select
      a.id as academy_id,
      a.name,
      a.slug,
      a.created_at,
      coalesce(c.customer_status, 'prospect') as customer_status,
      c.business_contact_name,
      c.business_contact_phone,
      c.business_contact_email,
      c.follow_up_at,
      edra_private.academy_billing_estimate(a.id, cairo_today) as estimate,
      (
        select count(*) from public.annual_student_records r
        join public.academic_years y on y.id = r.academic_year_id and y.closed_at is null
        where r.academy_id = a.id and r.archived_at is null
      ) as active_students,
      (
        select count(distinct m.user_id) from public.academy_memberships m
        where m.academy_id = a.id and m.suspended_at is null
          and not exists (select 1 from edra_private.dev_accounts da where da.user_id = m.user_id)
      ) as active_staff
    from public.academies a
    left join edra_private.academy_customers c on c.academy_id = a.id
    where not edra_private.admin_hidden_academy(a.id)
  ),
  currency_agg as (
    select
      b.estimate ->> 'currency' as currency,
      coalesce(sum((b.estimate ->> 'monthlyMinor')::bigint) filter (where b.estimate ->> 'status' = 'available'), 0) as total_minor,
      count(*) filter (where b.estimate ->> 'status' = 'available') as estimated_count,
      count(*) filter (where b.estimate ->> 'reason' = 'missing_confirmed_quantity') as missing_quantity_count,
      coalesce(sum((b.estimate -> 'quantity' ->> 'quantity')::bigint) filter (
        where b.estimate ->> 'status' = 'available'
          and b.estimate -> 'term' ->> 'planKind' in ('per_student_monthly', 'combined_monthly')
      ), 0) as billed_student_count,
      coalesce(sum((b.estimate ->> 'monthlyMinor')::bigint) filter (
        where b.estimate ->> 'status' = 'available'
          and b.estimate -> 'term' ->> 'planKind' in ('per_student_monthly', 'combined_monthly')
      ), 0) as billed_student_minor
    from base b
    where b.estimate ->> 'currency' is not null
    group by b.estimate ->> 'currency'
  ),
  filtered as (
    select b.*
    from base b
    where (needle = ''
        or strpos(lower(b.name), needle) > 0
        or strpos(lower(b.slug), needle) > 0
        or strpos(lower(coalesce(b.business_contact_name, '')), needle) > 0
        or strpos(lower(coalesce(b.business_contact_email, '')), needle) > 0
        or strpos(lower(coalesce(b.business_contact_phone, '')), needle) > 0)
      and (p_status = 'all' or b.customer_status = p_status)
      and (
        p_plan = 'all'
        or (p_plan = 'none' and b.estimate ->> 'term' is null)
        or (p_plan = 'missing_quantity' and b.estimate ->> 'reason' = 'missing_confirmed_quantity')
        or (p_plan in ('flat_monthly', 'per_student_monthly', 'combined_monthly') and b.estimate -> 'term' ->> 'planKind' = p_plan)
      )
  ),
  paged as (
    select * from filtered
    order by lower(name), academy_id
    limit p_limit offset p_offset
  )
  select
    (select count(*) from filtered),
    (select coalesce(jsonb_agg(jsonb_build_object(
      'academyId', p.academy_id,
      'name', p.name,
      'slug', p.slug,
      'createdAt', p.created_at,
      'customerStatus', p.customer_status,
      'businessContactName', p.business_contact_name,
      'followUpAt', p.follow_up_at,
      'activeStudents', p.active_students,
      'activeStaff', p.active_staff,
      'estimate', p.estimate
    ) order by lower(p.name), p.academy_id), '[]'::jsonb) from paged p),
    (select coalesce(jsonb_agg(jsonb_build_object(
      'currency', ca.currency,
      'totalMonthlyMinor', ca.total_minor,
      'estimatedAcademyCount', ca.estimated_count,
      'missingQuantityCount', ca.missing_quantity_count,
      'billedStudentCount', ca.billed_student_count,
      'billedStudentMonthlyMinor', ca.billed_student_minor
    ) order by ca.currency), '[]'::jsonb) from currency_agg ca)
  into total_count, items_json, currency_totals_json;

  return jsonb_build_object(
    'total', coalesce(total_count, 0),
    'items', coalesce(items_json, '[]'::jsonb),
    'currencyTotals', coalesce(currency_totals_json, '[]'::jsonb),
    'asOfDate', cairo_today
  );
end;
$$;

revoke all on function public.admin_list_customers(text, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_list_customers(text, text, text, integer, integer) to authenticated;

commit;
