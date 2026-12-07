-- Unit fields become a flat catalog: a unit has at most one field (such as Algebra), like its type.
--
-- * content_fields rows are now the field values themselves; save_content_field and retire_content_field
--   (with no option) keep managing them. content_field_options and the option commands are no longer
--   used by the application; they stay in place, with any data, until a separate cleanup is approved.
-- * A unit's field lives in its working document as `fieldId`. content_unit_field_check validates every
--   draft write like the type: the field belongs to the unit's academy, and a new choice must be active.
--   The older `fields` map stays readable in documents that have it and is no longer written.
-- * Whole-unit copies start without a field.
-- * list_my_content_units takes p_fields as a list of field ids (any of them) and p_group_by_field, and
--   returns each unit's published `field` and `type` ({id, name} or null) and the fields present in the
--   scoped list before the field filter. Callers using only the first five arguments are unaffected.
begin;

create function edra_private.content_unit_field() returns trigger
language plpgsql security definer set search_path = '' as $$
declare chosen jsonb := new.draft -> 'fieldId'; prior text; active boolean;
begin
  if chosen is null then return new; end if;
  if tg_op = 'UPDATE' then prior := old.draft ->> 'fieldId'; end if;
  if jsonb_typeof(chosen) is distinct from 'string'
    or chosen #>> '{}' !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then raise exception 'validation'; end if;
  select f.retired_at is null into active from public.content_fields f
    where f.id = (chosen #>> '{}')::uuid and f.academy_id = new.academy_id for share;
  if not found then raise exception 'invalid_unit_field'; end if;
  if not active and prior is distinct from chosen #>> '{}' then raise exception 'unit_field_retired'; end if;
  return new;
end $$;
create trigger content_unit_field_check before insert or update of draft on public.content_units
  for each row execute function edra_private.content_unit_field();

do $$
declare definition text; updated text;
begin
  definition := pg_get_functiondef('edra_private.content_shape()'::regprocedure);
  updated := replace(definition, $r$array['title','description','items','accessDays','couponTypeId','prerequisites','fields','typeId']$r$,
    $r$array['title','description','items','accessDays','couponTypeId','prerequisites','fields','typeId','fieldId']$r$);
  if updated = definition then raise exception 'Content shape validator changed'; end if;
  execute updated;
  definition := pg_get_functiondef('public.copy_content_unit(uuid,uuid,uuid,text,uuid,uuid)'::regprocedure);
  updated := replace(definition, $r$(doc-array['couponTypeId','prerequisites','fields','typeId'])$r$, $r$(doc-array['couponTypeId','prerequisites','fields','typeId','fieldId'])$r$);
  if updated = definition then raise exception 'Content copy policy changed'; end if;
  execute updated;
end $$;

-- The student course list. p_scope 'courses' keeps units with active or expired access (My courses);
-- 'discover' keeps every eligible release. p_fields keeps units whose field is any of the ids (empty keeps
-- all). p_group_by_field orders by field name, units without one last, before the usual order: expiring
-- access first, soonest first, then newest publication. `fields` lists the fields present in the scoped
-- list before the field filter, so it can be changed.
drop function public.list_my_content_units(uuid, integer, integer, text, text, jsonb, uuid);
create function public.list_my_content_units(p_academy_id uuid, p_offset integer default 0, p_limit integer default 24, p_search text default '',
  p_scope text default 'discover', p_fields uuid[] default '{}', p_group_by_field boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare record_id uuid; year_id uuid; r public.annual_student_records; result jsonb; wanted text[] := coalesce(p_fields, '{}')::text[];
begin
  if edra_auth.session_allowed() is not true or auth.uid() is null then raise exception 'student_unavailable'; end if;
  if p_offset is null or p_offset not between 0 and 100000 or p_limit is null or p_limit not between 1 and 100 or char_length(coalesce(p_search, '')) > 100
    or p_scope is null or p_scope not in ('discover', 'courses') or cardinality(wanted) > 100 or p_group_by_field is null then raise exception 'validation'; end if;
  select id into year_id from public.academic_years where academy_id = p_academy_id and closed_at is null;
  record_id := edra_private.student_caller_record(p_academy_id, year_id);
  if record_id is null then raise exception 'student_unavailable'; end if;
  select * into strict r from public.annual_student_records where id = record_id;
  with candidates as (
    select u.id, v.document, v.published_at, v.document ->> 'fieldId' as field_key, edra_private.learning_state(record_id, u.id) as access
    from public.content_units u
    join public.content_programs p on p.id = u.program_id
    join public.content_revisions v on v.unit_id = u.id and v.revision = u.published_revision
    where u.academy_id = p_academy_id and u.state = 'published' and p.academic_year_id = year_id
      and p.level_id = r.level_id and (p.track_id is null or p.track_id = r.track_id)
      and (coalesce(p_search, '') = '' or position(lower(btrim(p_search)) in lower(v.document ->> 'title')) > 0)
  ), scoped as (
    select * from candidates where p_scope = 'discover' or access ->> 'status' in ('active', 'expired')
  ), choices as (
    select distinct f.id, f.name from scoped s join public.content_fields f on f.id::text = s.field_key and f.academy_id = p_academy_id
  ), ranked as (
    select s.*, f.id as field_id, f.name as field_name,
      row_number() over (order by (p_group_by_field and f.id is null), case when p_group_by_field then lower(f.name) end, case when p_group_by_field then f.id end,
        (s.access ->> 'expiresAt')::timestamptz asc nulls last, s.published_at desc, s.id) as rank_no
    from scoped s
    left join public.content_fields f on f.id::text = s.field_key and f.academy_id = p_academy_id
    where cardinality(wanted) = 0 or s.field_key = any(wanted)
  ), matches as (
    select * from ranked order by rank_no limit p_limit + 1 offset p_offset
  ), page as (
    select m.*, edra_private.content_unit_progress(m.id, record_id, m.document) as progress from matches m order by rank_no limit p_limit
  )
  select jsonb_build_object(
    'units', coalesce((select jsonb_agg(jsonb_build_object(
      'id', id, 'title', document ->> 'title', 'materialCount', jsonb_array_length(document -> 'items'), 'publishedAt', published_at,
      'access', access, 'progress', progress,
      'field', case when field_id is null then null else jsonb_build_object('id', field_id, 'name', field_name) end,
      'type', (select jsonb_build_object('id', t.id, 'name', t.name) from public.content_types t where t.id::text = document ->> 'typeId' and t.academy_id = p_academy_id),
      'contents', (select coalesce(jsonb_agg(jsonb_build_object('kind', c.kind, 'total', c.total, 'completed', c.completed) order by c.kind), '[]')
        from (
          select case d ->> 'kind' when 'explanation' then 'video' when 'document' then 'document'
            else case when d ->> 'assessmentKind' = 'quiz' then 'exam' else d ->> 'assessmentKind' end end kind,
            count(*)::integer total,
            count(*) filter (where exists (select 1 from jsonb_array_elements(coalesce(progress -> 'items', '[]')) pi
              where pi ->> 'itemId' = d ->> 'id' and (pi ->> 'completed')::boolean))::integer completed
          from jsonb_array_elements(coalesce(document -> 'items', '[]')) d
          where d ->> 'kind' in ('explanation', 'document') or (d ->> 'kind' = 'assessment' and d ->> 'assessmentKind' in ('assignment', 'quiz', 'exam'))
          group by 1
        ) c)
    ) order by rank_no) from page), '[]'::jsonb),
    'hasMore', (select count(*) > p_limit from matches),
    'fields', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by lower(name), id) from choices), '[]'::jsonb)
  ) into result;
  return result;
end $$;

revoke all on function public.list_my_content_units(uuid, integer, integer, text, text, uuid[], boolean) from public, anon;
grant execute on function public.list_my_content_units(uuid, integer, integer, text, text, uuid[], boolean) to authenticated;
revoke all on function edra_private.content_unit_field() from public, anon, authenticated;

commit;
