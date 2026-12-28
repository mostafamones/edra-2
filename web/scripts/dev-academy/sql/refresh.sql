-- Empties one registered synthetic run's academy for an in-place refresh. refresh.mjs runs this inside the single
-- refresh transaction, before load.sql (mode 'refresh'), after defining:
--   setting edra.dev_run   the run UUID (transaction-local)
--   pg_temp.fx(doc jsonb)  {mode: 'refresh', lockToken, expectedHash, scenarioHash, projectRef, academySlug, scenario}
-- Every check repeats the dry-run's under the run row lock, so a preview, edit or refresh that started after the
-- dry-run refuses here. Any failure aborts the transaction and leaves the previous dataset untouched.
-- Kept: the academy row (ID, slug, name, icon), its open year, the run, its registered Auth accounts and contacts,
-- and the developer's membership role. Refused: a non-empty question bank, uploaded or provider-managed media,
-- external YouTube references or real student links not named for discard, a developer Owner.
-- Removed: every other row of the academy, with the same foreign-key walk as delete_academy; plain rows of other
-- tables that point at them (for example private progress, finish and placement history) go with them.
do $$
declare
  d jsonb := (select doc from pg_temp.fx);
  s jsonb := d->'scenario';
  r edra_private.dev_runs%rowtype;
  academy uuid;
  converting boolean := false;
  scoped regclass;
  leftover boolean;
  ref record;
begin
  if d->>'mode' is distinct from 'refresh' then raise exception 'dev-academy: refresh document expected'; end if;
  select * into r from edra_private.dev_runs where id = current_setting('edra.dev_run')::uuid for update;
  if not found then raise exception 'dev-academy: run is not registered'; end if;
  if r.project_ref is distinct from d->>'projectRef' then raise exception 'dev-academy: run belongs to another project'; end if;
  if r.state <> 'ready' or r.lock_token is distinct from (d->>'lockToken')::uuid or r.lock_expires_at <= now() then
    raise exception 'dev-academy: run is not locked for refresh';
  end if;
  if r.scenario_hash is distinct from d->>'expectedHash' then
    raise exception 'dev-academy: the registered scenario changed since the dry-run';
  end if;
  if r.scenario_hash = d->>'scenarioHash' then raise exception 'dev-academy: the run already has this scenario'; end if;
  academy := r.academy_id;
  if academy is null or not exists (select 1 from public.academies a where a.id = academy and a.slug = d->>'academySlug') then
    raise exception 'dev-academy: the run academy does not have the requested slug';
  end if;

  -- Opt-in conversion for the owner-reviewed fixture only. Match the exact old media inventory
  -- captured by the CLI so an intervening upload cannot be silently discarded.
  if d ? 'conversion' then
    if r.id <> 'aa0f29a1-cb4d-41f2-b44a-57211cc38e8a' or academy <> 'c6c6d388-e7e1-7e94-e2ec-60219c2bc597'
       or r.project_ref <> 'fgbcjlibwgxylfwmocgx' or d->>'academySlug' <> 'code-camp'
       or s->'config'->>'recipeVersion' is distinct from 'edra-dev-v9'
       or (s->'config'->>'studentCount')::int <> 280
       or r.recipe_version not in ('edra-dev-v3','edra-dev-v9')
       or exists (select 1 from edra_private.dev_agent_sessions where run_id=r.id and ended_at is null and expires_at>now())
       or (select jsonb_agg(id order by id) from storage.objects where position(academy::text in name)>0)
          is distinct from d->'conversion'->'objects'
       or (select jsonb_agg(id order by id) from public.content_assets where academy_id=academy and not placeholder)
          is distinct from d->'conversion'->'media'
       or (select count(*) from edra_private.dev_accounts where run_id=r.id and source_run_id is not null) <> 1
       or not exists (select 1 from edra_private.dev_accounts where run_id=r.id and logical_id='account:student:shared-01'
          and source_run_id='61bc040c-1c49-496a-a13b-5445b19e6493' and user_id='e027c994-1707-c0d5-faea-c647ef9380cc'
          and annual_student_record_id='2c3fffac-c41b-bd17-e999-e1b4590a4db6')
    then raise exception 'Code Camp conversion inputs changed'; end if;
    converting := true;
    -- Match edited profile names without changing Auth or a shared profile.
    update edra_private.dev_accounts a set display_name=p.full_name from public.profiles p
      where a.run_id=r.id and a.source_run_id is null and a.user_id=p.id and p.full_name is distinct from a.display_name;
  end if;
  if not converting and exists (select 1 from edra_private.dev_accounts a where a.run_id = r.id and a.source_run_id is not null) then
    raise exception 'dev-academy: shared synthetic student accounts are linked to this academy';
  end if;
  -- The scenario's people are exactly the registered accounts, with the same logins, names and parent contacts.
  create temp table fx_refresh_people on commit drop as
  select x->>'accountKey' as logical_id, x->>'phone' as phone, x->>'displayName' as name, x->>'parentPhone' as parent_phone
  from jsonb_array_elements((s->'staff') || (s->'students')) x where not coalesce((x->>'placeholder')::boolean, false);
  if exists (select 1 from fx_refresh_people p left join edra_private.dev_accounts a on a.run_id = r.id and a.logical_id = p.logical_id
      where a.user_id is null or a.phone <> p.phone or a.display_name <> p.name or a.state not in ('created', 'loaded'))
    or (select count(*) from edra_private.dev_accounts a where a.run_id = r.id) <> (select count(*) from fx_refresh_people)
    or exists (select 1 from fx_refresh_people p where p.parent_phone is not null and not exists (
      select 1 from edra_private.dev_contacts c where c.phone = p.parent_phone and ((c.run_id = r.id and c.logical_id = p.logical_id) or (converting and exists (
          select 1 from edra_private.dev_accounts a join edra_private.dev_accounts src
            on src.run_id=a.source_run_id and src.user_id=a.user_id
          where a.run_id=r.id and a.logical_id=p.logical_id and c.run_id=src.run_id and c.logical_id=src.logical_id)))
        and c.purpose = 'parent' and c.released_at is null)) then
    raise exception 'dev-academy: registered accounts differ from the refreshed scenario';
  end if;

  -- Only the run's own synthetic data may be replaced (the reset dry-run's refusals).
  if exists (select 1 from public.academy_memberships m where m.academy_id = academy
      and m.user_id is distinct from r.developer_id and m.user_id not in (select user_id from edra_private.dev_accounts where run_id = r.id)) then
    raise exception 'dev-academy: unexpected real staff in this academy';
  end if;
  -- A real account linked as a student goes (its academy profile and records; never its Auth user or other academies)
  -- only when the reviewed apply named exactly these accounts, and none is the developer or a generated account.
  create temp table fx_foreign_links on commit drop as
  select p.user_id from public.academy_student_profiles p where p.academy_id = academy and p.user_id is not null
    and p.user_id not in (select user_id from edra_private.dev_accounts where run_id = r.id and kind = 'student' and user_id is not null);
  if exists (select 1 from fx_foreign_links f where f.user_id::text not in (
        select jsonb_array_elements_text(coalesce(d->'discardStudentLinks', '[]'::jsonb))))
    or exists (select 1 from jsonb_array_elements_text(coalesce(d->'discardStudentLinks', '[]'::jsonb)) e(id)
      where e.id not in (select f.user_id::text from fx_foreign_links f)) then
    raise exception 'dev-academy: real accounts linked as students differ from the ones named for discard';
  end if;
  if exists (select 1 from fx_foreign_links f where f.user_id = r.developer_id
      or f.user_id in (select user_id from edra_private.dev_accounts where user_id is not null)) then
    raise exception 'dev-academy: the developer or a generated account is linked as a student outside the run';
  end if;
  if exists (select 1 from public.academy_memberships m join edra_private.dev_accounts a on a.user_id = m.user_id
      where a.run_id = r.id and m.academy_id <> academy)
    or exists (select 1 from public.academy_student_profiles p join edra_private.dev_accounts a on a.user_id = p.user_id
      where a.run_id = r.id and p.academy_id <> academy and not (
        a.kind = 'student' and exists (
          select 1 from edra_private.dev_accounts o join edra_private.dev_runs orun on orun.id = o.run_id
          where o.user_id = a.user_id and o.kind = 'student' and o.state = 'loaded'
            and orun.academy_id = p.academy_id and orun.state = 'ready'
            and orun.developer_id = r.developer_id and orun.project_ref = r.project_ref
            and coalesce(o.source_run_id, o.run_id) = coalesce(a.source_run_id, a.run_id)
        )
      )) then
    raise exception 'dev-academy: generated accounts belong to other academies';
  end if;
  if not converting then
  if exists (select 1 from storage.objects o where position(academy::text in o.name) > 0) then
    raise exception 'dev-academy: storage objects reference this academy';
  end if;
  -- The purge would delete or detach work the loader cannot recreate: refuse instead (guardSql in refresh.mjs).
  if exists (select 1 from public.question_bank_questions q where q.academy_id = academy)
    or exists (select 1 from public.question_bank_collections c where c.academy_id = academy)
    or exists (select 1 from public.question_bank_memberships m where m.academy_id = academy)
    or exists (select 1 from public.question_bank_question_labels l where l.academy_id = academy) then
    raise exception 'dev-academy: the question bank of this academy is not empty';
  end if;
  if exists (select 1 from public.content_assets x where x.academy_id = academy and not x.placeholder and x.youtube_id is null) then
    raise exception 'dev-academy: uploaded or provider-managed media exists in this academy';
  end if;
  end if;
  -- An external YouTube reference is only a link; it goes only when the reviewed apply named exactly these.
  if exists (select 1 from public.content_assets x where x.academy_id = academy and x.youtube_id is not null
      and x.id::text not in (select jsonb_array_elements_text(coalesce(d->'discardExternal', '[]'::jsonb))))
    or exists (select 1 from jsonb_array_elements_text(coalesce(d->'discardExternal', '[]'::jsonb)) e(id) where not exists (
      select 1 from public.content_assets x where x.academy_id = academy and x.youtube_id is not null and x.id::text = e.id)) then
    raise exception 'dev-academy: external YouTube references differ from the ones named for discard';
  end if;
  if exists (select 1 from public.academy_memberships m where m.academy_id = academy and m.user_id = r.developer_id and m.role = 'owner') then
    raise exception 'dev-academy: the developer owns this academy';
  end if;
  -- The developer keeps their membership role and suspension; load.sql adds them as Instructor, refresh restores this.
  create temp table fx_developer_membership on commit drop as
  select m.academy_id, m.user_id, m.role, m.suspended_at, m.suspended_by from public.academy_memberships m
  where m.academy_id = academy and m.user_id = r.developer_id;
  if exists (select 1 from edra_private.dev_controls c where c.run_id = r.id and c.ended_at is null and c.expires_at > now()) then
    raise exception 'dev-academy: developer preview controls are active';
  end if;
  if (select count(*) from public.academic_years y where y.academy_id = academy) <> 1
    or (select y.start_year from public.academic_years y where y.academy_id = academy and y.closed_at is null)
      is distinct from extract(year from (s->'config'->'academicYear'->>'startsOn')::date)::integer then
    raise exception 'dev-academy: the academy year differs from the refreshed scenario';
  end if;

  -- Students keep their annual record and academy profile IDs (staff student URLs), matched by registered account.
  create temp table if not exists fx_kept_records (logical_id text primary key, record_id uuid not null, profile_id uuid not null) on commit drop;
  insert into fx_kept_records (logical_id, record_id, profile_id)
  select a.logical_id, x.id, x.academy_student_profile_id
  from edra_private.dev_accounts a join public.annual_student_records x on x.id = a.annual_student_record_id and x.academy_id = academy
  where a.run_id = r.id and a.kind = 'student';

  -- Suppression rows and record links of the old history go first; the loader records new ones.
  delete from edra_private.dev_effect_suppressions where run_id = r.id;
  update edra_private.dev_accounts set annual_student_record_id = null where run_id = r.id and annual_student_record_id is not null;

  -- History guards and foreign keys are triggers, so the purge runs as delete_academy's does.
  execute 'set local session_replication_role = replica';
  for scoped in
    select c.oid::regclass from pg_class c
    join pg_attribute a on a.attrelid = c.oid and a.attname = 'academy_id' and not a.attisdropped
    where c.relkind in ('r', 'p') and not c.relispartition
      and c.relnamespace in ('public'::regnamespace, 'edra_private'::regnamespace, 'edra_auth'::regnamespace)
      and not (c.relnamespace = 'edra_private'::regnamespace and c.relname like 'dev\_%')
      and c.oid <> 'public.academic_years'::regclass
    order by c.oid
  loop
    perform edra_private.purge_academy_rows(scoped, format('academy_id = %L', academy), '{}');
  end loop;
  execute 'set local session_replication_role = origin';

  for scoped in
    select c.oid::regclass from pg_class c
    join pg_attribute a on a.attrelid = c.oid and a.attname = 'academy_id' and not a.attisdropped
    where c.relkind in ('r', 'p') and not c.relispartition
      and c.relnamespace in ('public'::regnamespace, 'edra_private'::regnamespace, 'edra_auth'::regnamespace)
      and not (c.relnamespace = 'edra_private'::regnamespace and c.relname like 'dev\_%')
      and c.oid <> 'public.academic_years'::regclass
  loop
    execute format('select exists (select 1 from %s where academy_id = %L)', scoped, academy) into leftover;
    if leftover then raise exception 'dev-academy: % still has rows of the academy', scoped; end if;
  end loop;

  -- Reused record IDs must start clean: no surviving row, scoped or not, may still point at one.
  for ref in
    select c.oid::regclass as rel, a.attname as col from pg_class c
    join pg_attribute a on a.attrelid = c.oid and not a.attisdropped and a.atttypid = 'uuid'::regtype
      and a.attname in ('annual_record_id', 'annual_student_record_id', 'record_id')
    where c.relkind in ('r', 'p') and not c.relispartition
      and c.relnamespace in ('public'::regnamespace, 'edra_private'::regnamespace, 'edra_auth'::regnamespace)
      and not (c.relnamespace = 'edra_private'::regnamespace and c.relname like 'dev\_%')
  loop
    execute format('select exists (select 1 from %s where %I in (select record_id from fx_kept_records))', ref.rel, ref.col) into leftover;
    if leftover then raise exception 'dev-academy: % still references a kept student record', ref.rel; end if;
  end loop;

  -- What a new academy starts with besides its year: the default labels and lesson types.
  perform edra_private.add_default_labels(academy);
  perform edra_private.add_default_content_types(academy);
end;
$$;
