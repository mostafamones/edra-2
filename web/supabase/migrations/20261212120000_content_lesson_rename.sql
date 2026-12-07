-- The publishable content Unit becomes a Lesson in storage and on the wire.
--
-- * Every unit-named table, column, view column, constraint, index, trigger, policy and routine in the
--   Edra schemas takes its lesson name: content_units -> content_lessons, content_unit_labels ->
--   content_lesson_labels, unit_id -> lesson_id, source_unit_id -> source_lesson_id, p_unit_id ->
--   p_lesson_id, unitId -> lessonId, 'units' -> 'lessons' and so on. Renames keep every row, ID, OID,
--   dependency, storage path and history row; routine privileges are preserved exactly.
-- * Routine bodies are rewritten from their installed definitions with the same word rule, so dynamic
--   TG_TABLE_NAME checks, JSON keys, error codes and named arguments move together. Words that only
--   contain the letters (opportunity, community) are untouched.
-- * Concern links of kind 'content_unit' become 'content_lesson'.
-- * Immutable evidence is interpreted on read, never rewritten: document prerequisites written as
--   {unitId} read as {lessonId}, access receipts whose payload says 'unit' match a 'lesson' retry, and
--   session content retries keep their original fingerprint.
-- * Applied migrations are unchanged; a final check fails the migration if any unit name survives.
begin;

create function pg_temp.lesson_terms(p text) returns text language sql immutable as $$
  select regexp_replace(regexp_replace(p,'(?<![A-Za-z])unit(s?)(?![a-z])','lesson\1','g'),'(?<![A-Za-z])Unit(s?)(?![a-z])','Lesson\1','g')
$$;
create function pg_temp.has_unit(p text) returns boolean language sql immutable as $$
  select p ~ '(?<![A-Za-z])[Uu]nits?(?![a-z])'
$$;

-- Relations and their parts ------------------------------------------------------------------------
do $$
declare r record;
begin
  -- Columns first (tables and views), while relation names are still the old ones.
  for r in select n.nspname, c.relname, c.relkind, a.attname from pg_attribute a
    join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace
    where n.nspname in ('public','edra_private','edra_auth') and c.relkind in ('r','p','v','m','f')
      and a.attnum>0 and not a.attisdropped and pg_temp.has_unit(a.attname)
  loop
    execute format('alter %s %I.%I rename column %I to %I',case when r.relkind in ('v','m') then 'view' else 'table' end,
      r.nspname,r.relname,r.attname,pg_temp.lesson_terms(r.attname));
  end loop;

  for r in select n.nspname, c.relname, c.relkind from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname in ('public','edra_private','edra_auth') and c.relkind in ('r','p','v','m','f','S') and pg_temp.has_unit(c.relname)
  loop
    execute format('alter %s %I.%I rename to %I',case r.relkind when 'v' then 'view' when 'm' then 'materialized view' when 'S' then 'sequence' else 'table' end,
      r.nspname,r.relname,pg_temp.lesson_terms(r.relname));
  end loop;

  -- Constraint renames also rename their backing indexes.
  for r in select n.nspname, c.relname, k.conname from pg_constraint k join pg_class c on c.oid=k.conrelid
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname in ('public','edra_private','edra_auth') and pg_temp.has_unit(k.conname)
  loop
    execute format('alter table %I.%I rename constraint %I to %I',r.nspname,r.relname,r.conname,pg_temp.lesson_terms(r.conname));
  end loop;

  for r in select n.nspname, c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname in ('public','edra_private','edra_auth') and c.relkind in ('i','I') and pg_temp.has_unit(c.relname)
  loop
    execute format('alter index %I.%I rename to %I',r.nspname,r.relname,pg_temp.lesson_terms(r.relname));
  end loop;

  for r in select n.nspname, c.relname, t.tgname from pg_trigger t join pg_class c on c.oid=t.tgrelid
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname in ('public','edra_private','edra_auth') and not t.tgisinternal and pg_temp.has_unit(t.tgname)
  loop
    execute format('alter trigger %I on %I.%I rename to %I',r.tgname,r.nspname,r.relname,pg_temp.lesson_terms(r.tgname));
  end loop;

  for r in select n.nspname, c.relname, p.polname from pg_policy p join pg_class c on c.oid=p.polrelid
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname in ('public','edra_private','edra_auth') and pg_temp.has_unit(p.polname)
  loop
    execute format('alter policy %I on %I.%I rename to %I',r.polname,r.nspname,r.relname,pg_temp.lesson_terms(r.polname));
  end loop;
end $$;

-- Persisted kind -----------------------------------------------------------------------------------
do $$
declare constraint_name text;
begin
  select conname into strict constraint_name from pg_constraint
    where conrelid='public.concern_links'::regclass and contype='c' and pg_get_constraintdef(oid) like '%content_unit%';
  execute format('alter table public.concern_links drop constraint %I',constraint_name);
  update public.concern_links set kind='content_lesson' where kind='content_unit';
  alter table public.concern_links add constraint concern_links_kind_check
    check (kind in ('student', 'group', 'session', 'schedule', 'assignment', 'content_lesson'));
end $$;

-- Routines -----------------------------------------------------------------------------------------
-- Names first, so rewritten bodies already resolve every renamed callee.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as signature, p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('public','edra_private','edra_auth') and p.prokind='f' and pg_temp.has_unit(p.proname)
      and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e')
  loop
    execute format('alter function %s rename to %I',f.signature,pg_temp.lesson_terms(f.proname));
  end loop;
end $$;

-- Bodies, argument names and result columns. Changed argument or result names need a new routine; its
-- exact privileges and comment are restored. A dependent object makes the drop fail loudly.
do $$
declare f record; definition text; rewritten text; grantee record; signature text;
begin
  for f in select p.oid, p.oid::regprocedure::text as signature, p.proacl, obj_description(p.oid,'pg_proc') as note,
      pg_get_function_arguments(p.oid) as arguments, pg_get_function_result(p.oid) as result
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('public','edra_private','edra_auth') and p.prokind='f'
      and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e')
  loop
    definition:=pg_get_functiondef(f.oid);
    rewritten:=pg_temp.lesson_terms(definition);
    continue when rewritten=definition;
    if pg_temp.lesson_terms(f.arguments)=f.arguments and pg_temp.lesson_terms(f.result)=f.result then
      execute rewritten;
    else
      execute format('drop function %s',f.signature);
      execute rewritten;
      signature:=pg_temp.lesson_terms(f.signature);
      execute format('revoke all on function %s from public,anon,authenticated,service_role',signature);
      if f.proacl is null then execute format('grant execute on function %s to public',signature);
      else
        for grantee in select distinct a.grantee from aclexplode(f.proacl) a where a.privilege_type='EXECUTE' loop
          execute format('grant execute on function %s to %s',signature,
            case when grantee.grantee=0 then 'public' else quote_ident(pg_get_userbyid(grantee.grantee)) end);
        end loop;
      end if;
      if f.note is not null then execute format('comment on function %s is %L',signature,pg_temp.lesson_terms(f.note)); end if;
    end if;
  end loop;
end $$;

-- Legacy evidence read through the Lesson contract ---------------------------------------------------
-- Document prerequisites saved before the rename name their lesson as unitId.
create function edra_private.lesson_prerequisites(p_document jsonb) returns jsonb
language sql immutable set search_path='' as $$
  select case when jsonb_typeof(p_document->'prerequisites')='array' then coalesce((
    select jsonb_agg(case when jsonb_typeof(r)='object' and r ? 'unitId' and not r ? 'lessonId'
      then (r-'unitId')||jsonb_build_object('lessonId',r->'unitId') else r end order by o)
    from jsonb_array_elements(p_document->'prerequisites') with ordinality x(r,o)),'[]'::jsonb)
  else p_document->'prerequisites' end
$$;
-- Access receipts written before the rename keep their 'unit' payload key.
create function edra_private.lesson_receipt_payload(p_payload jsonb) returns jsonb
language sql immutable set search_path='' as $$
  select case when jsonb_typeof(p_payload)='object' and p_payload ? 'unit' and not p_payload ? 'lesson'
    then (p_payload-'unit')||jsonb_build_object('lesson',p_payload->'unit') else p_payload end
$$;
-- Session content retries are fingerprinted with the item key they were first sent with.
create function edra_private.session_content_fingerprint_items(p_items jsonb) returns jsonb
language sql immutable set search_path='' as $$
  select coalesce(jsonb_agg(case when jsonb_typeof(e)='object' and e ? 'lessonId'
    then (e-'lessonId')||jsonb_build_object('unit'||'Id',e->'lessonId') else e end order by o),'[]'::jsonb)
  from jsonb_array_elements(p_items) with ordinality x(e,o)
$$;
revoke all on function edra_private.lesson_prerequisites(jsonb),edra_private.lesson_receipt_payload(jsonb),
  edra_private.session_content_fingerprint_items(jsonb) from public,anon,authenticated,service_role;

do $$
declare f record; definition text; updated text;
begin
  -- Every read of a document's prerequisites goes through the translation.
  for f in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('public','edra_private') and p.prokind='f' and p.prosrc like '%->''prerequisites''%'
      and p.proname<>'lesson_prerequisites'
  loop
    definition:=pg_get_functiondef(f.oid);
    updated:=regexp_replace(definition,'((?:[a-z_][a-z_0-9]*\.)?[a-z_][a-z_0-9]*(?:->''[a-zA-Z_]+'')*)->''prerequisites''',
      'edra_private.lesson_prerequisites(\1)','g');
    if updated=definition or position('->''prerequisites''' in updated)>0 then
      raise exception 'Prerequisite read contract changed: %',f.oid::regprocedure;
    end if;
    execute updated;
  end loop;

  definition:=pg_get_functiondef('edra_private.learning_retry(uuid,uuid,text,jsonb)'::regprocedure);
  updated:=replace(definition,'receipt.payload<>p_payload','edra_private.lesson_receipt_payload(receipt.payload)<>p_payload');
  if updated=definition then raise exception 'Learning retry contract changed'; end if;
  execute updated;

  definition:=pg_get_functiondef('public.save_session_content(uuid,uuid,integer,jsonb,uuid)'::regprocedure);
  updated:=replace(definition,'''revision'',p_expected_revision,''items'',p_items)',
    '''revision'',p_expected_revision,''items'',edra_private.session_content_fingerprint_items(p_items))');
  if updated=definition then raise exception 'Session content fingerprint contract changed'; end if;
  execute updated;
end $$;

-- Nothing unit-named may remain, apart from the legacy readers above.
do $$
declare leftover text;
begin
  select string_agg(item,', ') into leftover from (
    select n.nspname||'.'||c.relname as item from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname in ('public','edra_private','edra_auth') and pg_temp.has_unit(c.relname)
    union all select c.relname||'.'||a.attname from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace
      -- Index attributes are internal labels. Index keys track the renamed table column by attnum.
      where c.relkind in ('r','p','v','m','f') and n.nspname in ('public','edra_private','edra_auth') and a.attnum>0 and not a.attisdropped and pg_temp.has_unit(a.attname)
    union all select conname from pg_constraint k join pg_namespace n on n.oid=k.connamespace
      where n.nspname in ('public','edra_private','edra_auth') and pg_temp.has_unit(conname)
    union all select tgname from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
      where n.nspname in ('public','edra_private','edra_auth') and pg_temp.has_unit(tgname)
    union all select polname from pg_policy p join pg_class c on c.oid=p.polrelid join pg_namespace n on n.oid=c.relnamespace
      where n.nspname in ('public','edra_private','edra_auth') and pg_temp.has_unit(polname)
    union all select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname in ('public','edra_private','edra_auth')
        and p.proname not in ('lesson_prerequisites','lesson_receipt_payload','session_content_fingerprint_items')
        and (pg_temp.has_unit(p.proname) or pg_temp.has_unit(p.prosrc) or pg_temp.has_unit(pg_get_function_arguments(p.oid))
          or pg_temp.has_unit(pg_get_function_result(p.oid)))
        and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e')
  ) names;
  if leftover is not null then raise exception 'Unit names remain: %',leftover; end if;
end $$;

commit;
