-- Developer data CLI: set or clear curriculum section artwork in a registered synthetic academy.
-- Scoped like the other dev_* operations: the grant, run and academy are revalidated in this transaction, a retry
-- with the same key replays the receipt. Only sections of the academy's open year are accepted, and every write is recorded in edra_private.dev_cli_writes. It replaces only
-- the named sections' artwork and color; each affected program's curriculum revision advances so open editors reload.
begin;

create function public.dev_section_artwork(
  p_grant_id uuid, p_token_hash text, p_project_ref text, p_key uuid, p_sections jsonb, p_apply boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  scope jsonb;
  receipt jsonb;
  replay jsonb;
  fingerprint text;
  total integer;
  found_count integer;
begin
  if p_apply is null or (p_apply and p_key is null) or p_sections is null or jsonb_typeof(p_sections) <> 'array' then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  total := jsonb_array_length(p_sections);
  if total not between 1 and 500
    or exists (select 1 from jsonb_array_elements(p_sections) x where jsonb_typeof(x) <> 'object'
      or (x->>'sectionId') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or (x->>'artwork' is not null and (x->>'artwork') !~ '^[a-z]+/[a-z0-9-]+$')
      or (x->>'color' is not null and (x->>'artwork' is null or (x->>'color') !~ '^#[0-9a-f]{6}$')))
    or (select count(distinct x->>'sectionId') from jsonb_array_elements(p_sections) x) <> total then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  scope := edra_private.dev_cli_scope(p_grant_id, p_token_hash, p_project_ref, p_apply);

  select count(*) into found_count from jsonb_array_elements(p_sections) x
    join public.content_curriculum_sections s on s.id = (x->>'sectionId')::uuid
    join public.content_programs p on p.id = s.program_id
    where s.academy_id = (scope->>'academy_id')::uuid and p.academic_year_id = (scope->>'year_id')::uuid;
  if found_count <> total then raise exception using errcode = 'P0001', message = 'not_found'; end if;

  fingerprint := md5(jsonb_build_array('section-artwork', (
    select jsonb_agg(jsonb_build_array(x->>'sectionId', x->>'artwork', x->>'color') order by x->>'sectionId')
    from jsonb_array_elements(p_sections) x))::text);
  receipt := jsonb_build_object('sections', total, 'outcome', case when p_apply then 'applied' else 'preview' end,
    'changes', (select jsonb_agg(jsonb_build_object('sectionId', s.id, 'name', s.name, 'from', jsonb_build_object('artwork', s.artwork, 'color', s.artwork_color),
      'to', jsonb_build_object('artwork', x->>'artwork', 'color', x->>'color')) order by s.name)
      from jsonb_array_elements(p_sections) x join public.content_curriculum_sections s on s.id = (x->>'sectionId')::uuid));
  if not p_apply then return receipt; end if;

  perform pg_advisory_xact_lock(hashtextextended('dev_cli:' || (scope->>'developer_id') || ':' || p_key, 0));
  replay := edra_private.dev_cli_replay(scope, p_key, 'section-artwork', fingerprint);
  if replay is not null then return replay; end if;
  update public.content_curriculum_sections s set artwork = x->>'artwork', artwork_color = x->>'color'
    from jsonb_array_elements(p_sections) x
    where s.id = (x->>'sectionId')::uuid and s.academy_id = (scope->>'academy_id')::uuid;
  perform edra_private.curriculum_bump(program_id) from (
    select distinct s.program_id from jsonb_array_elements(p_sections) x join public.content_curriculum_sections s on s.id = (x->>'sectionId')::uuid) p;
  return edra_private.dev_cli_record(scope, p_key, 'section-artwork',
    jsonb_build_object('sectionIds', (select jsonb_agg(x->>'sectionId') from jsonb_array_elements(p_sections) x)), fingerprint, receipt);
end $$;

revoke all on function public.dev_section_artwork(uuid, text, text, uuid, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.dev_section_artwork(uuid, text, text, uuid, jsonb, boolean) to service_role;

commit;
