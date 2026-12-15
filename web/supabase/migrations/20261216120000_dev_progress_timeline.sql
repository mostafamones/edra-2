-- Explicit override for one synthetic student's existing lesson timeline.
begin;

alter table edra_private.dev_cli_writes drop constraint dev_cli_writes_operation_check;
alter table edra_private.dev_cli_writes add constraint dev_cli_writes_operation_check
  check (operation in ('paper-exam-unmarked', 'paper-exam-partial', 'lesson-create', 'lesson-progress', 'progress-timeline'));

create or replace function edra_private.reject_finish_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- Only the owning role can opt into an override, for the exact record and lesson selected by the scoped RPC.
  if current_user = (select pg_get_userbyid(relowner) from pg_class where oid = tg_relid)
    and current_setting('edra.dev_finish_override', true) = old.annual_record_id || ':' || old.lesson_id then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  raise exception using errcode = 'P0001', message = 'history_protected';
end $$;

create function public.dev_progress_timeline(
  p_grant_id uuid, p_token_hash text, p_project_ref text, p_key uuid,
  p_record_id uuid, p_lesson_ids uuid[], p_apply boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  scope jsonb;
  student public.annual_student_records%rowtype;
  lesson record;
  prior public.content_access_grants%rowtype;
  stamp timestamptz := clock_timestamp();
  opened timestamptz;
  finished timestamptz;
  expires timestamptz;
  extended timestamptz;
  new_grant uuid;
  actor uuid;
  first_item jsonb;
  items jsonb;
  video record;
  session_id uuid;
  fingerprint text;
  replay jsonb;
  rows jsonb := '[]';
  receipt jsonb;
  i integer;
begin
  if p_record_id is null or p_apply is null or (p_apply and p_key is null)
    or (select count(distinct x) from unnest(p_lesson_ids) x) <> 4 or cardinality(p_lesson_ids) <> 4 then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  scope := edra_private.dev_cli_scope(p_grant_id, p_token_hash, p_project_ref, p_apply);
  select a.user_id into actor from edra_private.dev_accounts a
    where a.run_id = (scope->>'run_id')::uuid and a.annual_student_record_id = p_record_id
      and a.kind = 'student' and a.state = 'loaded';
  if actor is null then raise exception using errcode = 'P0001', message = 'unregistered_student'; end if;
  if p_apply then
    select * into student from public.annual_student_records where id = p_record_id for share;
  else
    select * into student from public.annual_student_records where id = p_record_id;
  end if;
  if not found or student.archived_at is not null
    or student.academy_id is distinct from (scope->>'academy_id')::uuid
    or student.academic_year_id is distinct from (scope->>'year_id')::uuid then
    raise exception using errcode = 'P0001', message = 'not_eligible';
  end if;
  fingerprint := md5(jsonb_build_array(p_record_id, p_lesson_ids)::text);
  if p_apply then
    perform pg_advisory_xact_lock(hashtextextended('dev_cli:' || (scope->>'developer_id') || ':' || p_key, 0));
    replay := edra_private.dev_cli_replay(scope, p_key, 'progress-timeline', fingerprint);
    if replay is not null then return replay; end if;
    perform pg_advisory_xact_lock(hashtextextended('learning-annual:' || p_record_id, 0));
    perform pg_advisory_xact_lock(hashtextextended('lesson-finish:' || p_record_id || ':' || id, 0))
      from unnest(p_lesson_ids) id order by id;
    perform 1 from public.content_lessons where id = any(p_lesson_ids) order by id for share;
    perform 1 from public.content_access_accounts where annual_record_id = p_record_id and lesson_id = any(p_lesson_ids)
      order by lesson_id for update;
  end if;

  for i in 1..4 loop
    select l.id, v.document, v.published_at into lesson
      from public.content_lessons l join public.content_programs p on p.id = l.program_id
      join public.content_revisions v on v.lesson_id = l.id and v.revision = l.published_revision
      where l.id = p_lesson_ids[i] and l.academy_id = student.academy_id and l.state = 'published'
        and p.academic_year_id = student.academic_year_id and p.level_id = student.level_id
        and (p.track_id is null or p.track_id = student.track_id);
    if not found then raise exception using errcode = 'P0001', message = 'not_eligible'; end if;
    select jsonb_agg(jsonb_build_object('item', x->>'id', 'asset', a.id, 'duration', a.duration_seconds) order by n)
      into items from jsonb_array_elements(lesson.document->'items') with ordinality as t(x,n)
      left join public.content_assets a on a.id = (x->>'assetId')::uuid and a.academy_id = student.academy_id
      where x->>'kind' = 'explanation';
    if items is null or exists (select 1 from jsonb_array_elements(items) x where coalesce((x->>'duration')::numeric, 0) <= 0) then
      raise exception using errcode = 'P0001', message = 'progress_unavailable';
    end if;
    first_item := items->0;
    select g.* into prior from public.content_access_accounts a join public.content_access_grants g on g.id = a.current_grant_id
      where a.annual_record_id = p_record_id and a.lesson_id = lesson.id;
    if exists (select 1 from public.content_access_revocations where grant_id = prior.id) then
      raise exception using errcode = 'P0001', message = 'timeline_window_unavailable';
    end if;
    opened := greatest(lesson.published_at, student.created_at, prior.starts_at,
      coalesce((edra_private.staff_lesson_viewing(lesson.id, student.id, lesson.document)->>'firstOpenedAt')::timestamptz,
        date_trunc('day', stamp, 'UTC') - interval '144 hours'));
    finished := null;
    extended := null;
    new_grant := null;
    expires := prior.expires_at;

    if i <= 2 then
      finished := opened + case i when 1 then interval '48 hours' else interval '120 hours' end;
      if prior.id is null or finished >= least(expires, stamp) then
        raise exception using errcode = 'P0001', message = 'timeline_window_unavailable';
      end if;
    elsif i = 3 then
      if prior.id is null then
        expires := opened + interval '72 hours';
        new_grant := gen_random_uuid();
      end if;
      if expires >= stamp or opened >= expires then
        raise exception using errcode = 'P0001', message = 'timeline_window_unavailable';
      end if;
    else
      if prior.id is null or prior.kind = 'student_extension' or opened >= prior.expires_at then
        raise exception using errcode = 'P0001', message = 'timeline_window_unavailable';
      end if;
      if exists (select 1 from edra_private.content_annual_extensions e where e.annual_record_id = p_record_id) then
        raise exception using errcode = 'P0001', message = 'extension_used';
      end if;
      extended := expires + interval '6 hours';
      finished := extended + interval '18 hours';
      expires := extended + interval '48 hours';
      new_grant := gen_random_uuid();
      if finished >= stamp then raise exception using errcode = 'P0001', message = 'timeline_window_unavailable'; end if;
    end if;

    rows := rows || jsonb_build_array(jsonb_build_object('id', lesson.id, 'title', lesson.document->>'title',
      'openedAt', opened, 'finishedAt', finished, 'expiresAt', expires, 'extendedAt', extended));
    if not p_apply then continue; end if;

    if new_grant is not null then
      insert into public.content_access_accounts(academy_id, academic_year_id, annual_record_id, lesson_id)
        values (student.academy_id, student.academic_year_id, student.id, lesson.id) on conflict do nothing;
      insert into public.content_access_grants(id, academy_id, academic_year_id, annual_record_id, lesson_id, kind,
        actor_id, issued_at, starts_at, expires_at, duration_seconds, previous_grant_id, previous_expiry)
        values (new_grant, student.academy_id, student.academic_year_id, student.id, lesson.id,
          case when extended is null then 'staff' else 'student_extension' end,
          case when extended is null then (scope->>'developer_id')::uuid else actor end,
          coalesce(extended, opened), coalesce(extended, opened), expires,
          extract(epoch from expires - coalesce(extended, opened))::bigint, prior.id, prior.expires_at);
      update public.content_access_accounts set current_grant_id = new_grant
        where annual_record_id = student.id and lesson_id = lesson.id;
      if extended is not null then
        insert into edra_private.content_annual_extensions (academy_id, academic_year_id, annual_record_id, grant_id)
          values (student.academy_id, student.academic_year_id, student.id, new_grant);
      end if;
    end if;

    delete from edra_private.content_progress_sessions where annual_record_id = student.id and lesson_id = lesson.id;
    delete from edra_private.content_video_progress where annual_record_id = student.id and lesson_id = lesson.id;
    perform set_config('edra.dev_finish_override', student.id || ':' || lesson.id, true);
    delete from edra_private.content_lesson_finishes where annual_record_id = student.id and lesson_id = lesson.id
      and assets = edra_private.lesson_explanation_assets(lesson.document);
    perform set_config('edra.dev_finish_override', '', true);

    for video in select * from jsonb_to_recordset(items) as v(item uuid, asset uuid, duration numeric) loop
      if finished is null and video.item <> (first_item->>'item')::uuid then continue; end if;
      session_id := gen_random_uuid();
      insert into edra_private.content_video_progress(annual_record_id, lesson_id, asset_id, watched, position_seconds, resume_session, updated_at)
        values (student.id, lesson.id, video.asset,
          case when finished is null then '{}'::nummultirange else nummultirange(numrange(0, video.duration, '[)')) end,
          case when finished is null then 0 else video.duration end, session_id, coalesce(finished, opened))
        on conflict (annual_record_id, lesson_id, asset_id) do nothing;
      insert into edra_private.content_progress_sessions(id, annual_record_id, lesson_id, item_id, asset_id, sequence, created_at)
        values (session_id, student.id, lesson.id, video.item, video.asset, case when finished is null then 0 else 1 end, opened);
    end loop;
    if finished is not null then
      insert into edra_private.content_lesson_finishes(annual_record_id, lesson_id, assets, finished_at)
        values (student.id, lesson.id, edra_private.lesson_explanation_assets(lesson.document), finished);
    end if;
  end loop;

  receipt := jsonb_build_object('studentRecordId', student.id, 'lessons', rows,
    'outcome', case when p_apply then 'applied' else 'preview' end);
  if not p_apply then return receipt; end if;
  return edra_private.dev_cli_record(scope, p_key, 'progress-timeline',
    jsonb_build_object('studentRecordId', student.id, 'lessonIds', p_lesson_ids), fingerprint, receipt);
end $$;

revoke all on function public.dev_progress_timeline(uuid, text, text, uuid, uuid, uuid[], boolean) from public, anon, authenticated;
grant execute on function public.dev_progress_timeline(uuid, text, text, uuid, uuid, uuid[], boolean) to service_role;

commit;
