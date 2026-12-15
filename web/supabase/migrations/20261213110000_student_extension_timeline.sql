-- Online Timeline: return when each lesson's access was extended through the student's 48-hour self-serve
-- extension (grant kind student_extension), so the timeline can mark the moment on the lesson's period.
-- Replaces public.staff_student_activity from 20261213100000_student_progress.sql; the rest is unchanged.

begin;

create or replace function public.staff_student_activity(p_academy_id uuid, p_record_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.annual_student_records; result jsonb;
begin
  r := edra_private.staff_progress_record(p_academy_id, p_record_id);
  with scope as materialized (
    select s.lesson_id, s.in_placement, s.regular, l.state, edra_private.staff_lesson_document(l.id) as document
    from edra_private.staff_progress_scope(r) s join public.content_lessons l on l.id = s.lesson_id
  ), described as materialized (
    select s.*, edra_private.staff_lesson_viewing(s.lesson_id, r.id, s.document) as viewing,
      edra_private.learning_state(r.id, s.lesson_id) as access,
      -- When the current explanation set was first published.
      (select min(v.published_at) from public.content_revisions v where v.lesson_id = s.lesson_id
        and edra_private.lesson_explanation_assets(v.document) = edra_private.lesson_explanation_assets(s.document)) as entered_at
    from scope s
  ), backlog as (
    select * from described where regular and state = 'published' and viewing->>'status' not in ('watched', 'unavailable')
  ), grants as (
    select g.*, (select min(n.issued_at) from public.content_access_grants n where n.previous_grant_id = g.id) as succeeded_at,
      (select min(x.revoked_at) from public.content_access_revocations x where x.grant_id = g.id) as revoked_at
    from public.content_access_grants g where g.annual_record_id = r.id and g.academy_id = r.academy_id
  ), candidates as (
    select * from described d
    where d.viewing->>'firstOpenedAt' is not null or jsonb_array_length(d.viewing->'finishes') > 0
      or exists (select 1 from backlog b where b.lesson_id = d.lesson_id) or exists (select 1 from grants g where g.lesson_id = d.lesson_id)
  ), shown as (
    select * from candidates order by entered_at desc nulls last, lesson_id limit 1000
  )
  select jsonb_build_object(
    'placedAt', (select placed_at from edra_private.student_placements where annual_record_id = r.id),
    'learningStartedAt', (select y.student_learning_started_at from public.academic_years y where y.id = r.academic_year_id),
    'backlog', jsonb_build_object('total', (select count(*) from backlog),
      'locked', (select count(*) from backlog where access->>'status' = 'locked'),
      'expired', (select count(*) from backlog where access->>'status' = 'expired'),
      'revoked', (select count(*) from backlog where access->>'status' = 'revoked'),
      'unavailable', (select count(*) from described where regular and state = 'published' and viewing->>'status' = 'unavailable')),
    'truncated', (select count(*) from candidates) > 1000,
    'lessons', coalesce((select jsonb_agg(jsonb_build_object('id', d.lesson_id, 'title', coalesce(d.document->>'title', ''),
        'state', d.state, 'inPlacement', d.in_placement, 'regular', d.regular, 'enteredAt', d.entered_at,
        'access', d.access, 'viewing', d.viewing,
        'expiries', (select coalesce(jsonb_agg(g.expires_at order by g.expires_at), '[]') from grants g where g.lesson_id = d.lesson_id
          and g.expires_at <= clock_timestamp() and (g.succeeded_at is null or g.succeeded_at > g.expires_at)
          and (g.revoked_at is null or g.revoked_at > g.expires_at)),
        -- When the student used a 48-hour self-serve extension (they can only take one after access expired).
        'extensions', (select coalesce(jsonb_agg(g.issued_at order by g.issued_at), '[]') from grants g where g.lesson_id = d.lesson_id
          and g.kind = 'student_extension'),
        'revocations', (select coalesce(jsonb_agg(g.revoked_at order by g.revoked_at), '[]') from grants g where g.lesson_id = d.lesson_id
          and g.revoked_at is not null and g.revoked_at < g.expires_at and (g.succeeded_at is null or g.succeeded_at > g.revoked_at)))
      order by d.entered_at desc nulls last, d.lesson_id) from shown d), '[]')) into result;
  return result;
end $$;

revoke all on function public.staff_student_activity(uuid, uuid) from public, anon, authenticated;
grant execute on function public.staff_student_activity(uuid, uuid) to authenticated;

commit;
