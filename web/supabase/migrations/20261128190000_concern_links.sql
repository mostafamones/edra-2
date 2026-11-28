-- Concern links: participants attach academy records (student, group, session, schedule, assignment,
-- content unit) to a concern. Rows are reached only through the functions below, which recheck live
-- concern access; every linked record must belong to the concern's academy.

create table public.concern_links (
  academy_id uuid not null,
  concern_id uuid not null,
  kind text not null check (kind in ('student', 'group', 'session', 'schedule', 'assignment', 'content_unit')),
  entity_id uuid not null,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default clock_timestamp(),
  primary key (concern_id, kind, entity_id),
  foreign key (academy_id, concern_id) references public.concerns(academy_id, id)
);
alter table public.concern_links enable row level security;
revoke all on public.concern_links from public, anon, authenticated;
grant all on public.concern_links to service_role;

-- Every linkable record in one academy with its display label. Students are named by their latest annual record.
create function edra_private.concern_linkables(p_academy_id uuid, p_kind text)
returns table (id uuid, label text) language sql stable security definer set search_path = '' as $$
  select r.academy_student_profile_id, r.full_name from (
    select distinct on (academy_student_profile_id) academy_student_profile_id, full_name
    from public.annual_student_records where academy_id = p_academy_id
    order by academy_student_profile_id, created_at desc) r where p_kind = 'student'
  union all select id, name from public.groups where p_kind = 'group' and academy_id = p_academy_id
  union all select id, schedule_title || ' · ' || to_char(started_at, 'YYYY-MM-DD') from public.sessions
    where p_kind = 'session' and academy_id = p_academy_id
  union all select id, title from public.schedules where p_kind = 'schedule' and academy_id = p_academy_id
  union all select id, title from public.assignments where p_kind = 'assignment' and academy_id = p_academy_id
  union all select id, draft->>'title' from public.content_units where p_kind = 'content_unit' and academy_id = p_academy_id;
$$;
revoke all on function edra_private.concern_linkables(uuid, text) from public, anon, authenticated;

create function edra_private.concern_links_json(p_academy_id uuid, p_concern_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('kind', l.kind, 'id', l.entity_id,
      'label', (select e.label from edra_private.concern_linkables(p_academy_id, l.kind) e where e.id = l.entity_id))
    order by l.created_at, l.kind, l.entity_id), '[]'::jsonb)
  from public.concern_links l where l.concern_id = p_concern_id;
$$;
revoke all on function edra_private.concern_links_json(uuid, uuid) from public, anon, authenticated;

-- Participant read; a label is null when the linked record no longer exists.
create function public.concern_links(p_academy_id uuid, p_concern_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform edra_private.require_concern_read(p_academy_id, p_concern_id);
  return edra_private.concern_links_json(p_academy_id, p_concern_id);
end $$;

-- Up to 20 not-yet-linked records of one kind whose label contains the query.
create function public.concern_link_candidates(p_academy_id uuid, p_concern_id uuid, p_kind text, p_query text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare pattern text := '%' || replace(replace(replace(coalesce(btrim(p_query), ''), '\', '\\'), '%', '\%'), '_', '\_') || '%';
begin
  perform edra_private.require_concern_read(p_academy_id, p_concern_id);
  if p_kind is null or p_kind not in ('student', 'group', 'session', 'schedule', 'assignment', 'content_unit')
    or char_length(coalesce(p_query, '')) > 200 then perform edra_private.concern_fail('validation'); end if;
  return coalesce((select jsonb_agg(jsonb_build_object('kind', p_kind, 'id', c.id, 'label', c.label) order by c.label) from (
    select e.id, e.label from edra_private.concern_linkables(p_academy_id, p_kind) e
    where e.label ilike pattern and not exists (select 1 from public.concern_links l
      where l.concern_id = p_concern_id and l.kind = p_kind and l.entity_id = e.id)
    order by e.label limit 20) c), '[]'::jsonb);
end $$;

-- Any participant, ongoing only. Linking twice changes nothing, so retries are safe.
create function public.link_concern_entity(p_academy_id uuid, p_concern_id uuid, p_kind text, p_entity_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform edra_private.require_concern(p_academy_id, p_concern_id, true);
  if not exists (select 1 from edra_private.concern_linkables(p_academy_id, p_kind) e where e.id = p_entity_id) then
    perform edra_private.concern_fail('validation');
  end if;
  if (select count(*) from public.concern_links where concern_id = p_concern_id) >= 50 then perform edra_private.concern_fail('validation'); end if;
  insert into public.concern_links (academy_id, concern_id, kind, entity_id, created_by)
    values (p_academy_id, p_concern_id, p_kind, p_entity_id, auth.uid()) on conflict do nothing;
  return edra_private.concern_links_json(p_academy_id, p_concern_id);
end $$;

-- Any participant, ongoing only. Unlinking a missing link changes nothing.
create function public.unlink_concern_entity(p_academy_id uuid, p_concern_id uuid, p_kind text, p_entity_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform edra_private.require_concern(p_academy_id, p_concern_id, true);
  delete from public.concern_links where concern_id = p_concern_id and kind = p_kind and entity_id = p_entity_id;
  return edra_private.concern_links_json(p_academy_id, p_concern_id);
end $$;

revoke all on function public.concern_links(uuid, uuid), public.concern_link_candidates(uuid, uuid, text, text),
  public.link_concern_entity(uuid, uuid, text, uuid), public.unlink_concern_entity(uuid, uuid, text, uuid) from public, anon;
grant execute on function public.concern_links(uuid, uuid), public.concern_link_candidates(uuid, uuid, text, text),
  public.link_concern_entity(uuid, uuid, text, uuid), public.unlink_concern_entity(uuid, uuid, text, uuid) to authenticated;
