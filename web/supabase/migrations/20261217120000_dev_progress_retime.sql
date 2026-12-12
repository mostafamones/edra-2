-- Move a registered synthetic student's existing playback and access window together.
begin;

create function edra_private.reject_grant_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE'
    and current_user = (select pg_get_userbyid(relowner) from pg_class where oid = tg_relid)
    and current_setting('edra.dev_grant_retime', true) = old.id::text
    and to_jsonb(new) - array['issued_at','starts_at','expires_at'] = to_jsonb(old) - array['issued_at','starts_at','expires_at']
    and new.issued_at - old.issued_at = new.starts_at - old.starts_at
    and new.expires_at - old.expires_at = new.starts_at - old.starts_at then
    return new;
  end if;
  raise exception using errcode = 'P0001', message = 'history_protected';
end $$;

drop trigger content_grant_history on public.content_access_grants;
create trigger content_grant_history before update or delete on public.content_access_grants
for each row execute function edra_private.reject_grant_change();
revoke all on function edra_private.reject_grant_change() from public, anon, authenticated, service_role;

create function public.dev_progress_retime(
  p_grant_id uuid, p_token_hash text, p_project_ref text, p_key uuid, p_record_id uuid,
  p_lesson_id uuid, p_starts_at timestamptz, p_apply boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  scope jsonb;
  student public.annual_student_records%rowtype;
  lesson record;
  access_grant public.content_access_grants%rowtype;
  previous_viewing jsonb;
  receipt jsonb;
  replay jsonb;
  fingerprint text;
  delta interval;
  opened timestamptz;
  finished timestamptz;
begin
  if p_record_id is null or p_lesson_id is null or p_starts_at is null or not isfinite(p_starts_at)
    or p_apply is null or (p_apply and p_key is null) then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  scope := edra_private.dev_cli_scope(p_grant_id, p_token_hash, p_project_ref, p_apply);
  if public.dev_run_student((scope->>'run_id')::uuid, p_record_id) is null then
    raise exception using errcode = 'P0001', message = 'unregistered_student';
  end if;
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
  fingerprint := md5(jsonb_build_array('retime', p_record_id, p_lesson_id, p_starts_at)::text);
  if p_apply then
    perform pg_advisory_xact_lock(hashtextextended('dev_cli:' || (scope->>'developer_id') || ':' || p_key, 0));
    replay := edra_private.dev_cli_replay(scope, p_key, 'progress-timeline', fingerprint);
    if replay is not null then return replay; end if;
    perform pg_advisory_xact_lock(hashtextextended('learning-annual:' || p_record_id, 0));
    perform pg_advisory_xact_lock(hashtextextended('lesson-finish:' || p_record_id || ':' || p_lesson_id, 0));
    perform 1 from public.content_lessons where id = p_lesson_id for share;
    perform 1 from public.content_access_accounts where annual_record_id = p_record_id and lesson_id = p_lesson_id for update;
  end if;

  select v.document, v.published_at into lesson
    from public.content_lessons l join public.content_programs p on p.id = l.program_id
    join public.content_revisions v on v.lesson_id = l.id and v.revision = l.published_revision
    where l.id = p_lesson_id and l.academy_id = student.academy_id and l.state = 'published'
      and p.academic_year_id = student.academic_year_id and p.level_id = student.level_id
      and (p.track_id is null or p.track_id = student.track_id);
  if not found then raise exception using errcode = 'P0001', message = 'not_eligible'; end if;

  select g.* into access_grant from public.content_access_accounts a join public.content_access_grants g on g.id = a.current_grant_id
    where a.annual_record_id = student.id and a.lesson_id = p_lesson_id;
  if not found or access_grant.kind <> 'staff' or access_grant.previous_grant_id is not null
    or access_grant.previous_expiry is not null
    or exists (select 1 from public.content_access_revocations where grant_id = access_grant.id)
    or exists (select 1 from public.content_access_grants where previous_grant_id = access_grant.id) then
    raise exception using errcode = 'P0001', message = 'timeline_window_unavailable';
  end if;
  previous_viewing := edra_private.staff_lesson_viewing(p_lesson_id, student.id, lesson.document);
  delta := p_starts_at - access_grant.starts_at;
  opened := (previous_viewing->>'firstOpenedAt')::timestamptz + delta;
  finished := (previous_viewing->>'finishedAt')::timestamptz + delta;
  if p_starts_at < greatest(student.created_at, lesson.published_at)
    or p_starts_at > clock_timestamp()
    or opened is null or opened < p_starts_at or opened >= access_grant.expires_at + delta
    or finished > clock_timestamp() or finished >= access_grant.expires_at + delta
    or exists (select 1 from jsonb_array_elements(previous_viewing->'finishes') x where not (x->>'current')::boolean)
    or exists (select 1 from edra_private.content_progress_sessions s where s.annual_record_id = student.id
      and s.lesson_id = p_lesson_id and (s.created_at + delta < p_starts_at or s.created_at + delta > clock_timestamp()))
    or exists (select 1 from edra_private.content_video_progress w where w.annual_record_id = student.id
      and w.lesson_id = p_lesson_id and (w.updated_at + delta < p_starts_at or w.updated_at + delta > clock_timestamp())) then
    raise exception using errcode = 'P0001', message = 'timeline_window_unavailable';
  end if;

  receipt := jsonb_build_object('studentRecordId', student.id, 'lessonId', p_lesson_id, 'title', lesson.document->>'title',
    'startsAt', p_starts_at, 'openedAt', opened, 'finishedAt', finished, 'expiresAt', access_grant.expires_at + delta,
    'outcome', case when p_apply then 'applied' else 'preview' end);
  if not p_apply then return receipt; end if;

  perform set_config('edra.dev_grant_retime', access_grant.id::text, true);
  update public.content_access_grants set issued_at = issued_at + delta, starts_at = p_starts_at, expires_at = expires_at + delta
    where id = access_grant.id;
  perform set_config('edra.dev_grant_retime', '', true);
  update edra_private.content_progress_sessions set created_at = created_at + delta
    where annual_record_id = student.id and lesson_id = p_lesson_id;
  update edra_private.content_video_progress set updated_at = updated_at + delta
    where annual_record_id = student.id and lesson_id = p_lesson_id;
  perform set_config('edra.dev_finish_override', student.id || ':' || p_lesson_id, true);
  update edra_private.content_lesson_finishes set finished_at = finished
    where annual_record_id = student.id and lesson_id = p_lesson_id and assets = edra_private.lesson_explanation_assets(lesson.document);
  perform set_config('edra.dev_finish_override', '', true);
  return edra_private.dev_cli_record(scope, p_key, 'progress-timeline', jsonb_build_object('studentRecordId', student.id, 'lessonId', p_lesson_id),
    fingerprint, receipt);
end $$;

revoke all on function public.dev_progress_retime(uuid, text, text, uuid, uuid, uuid, timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.dev_progress_retime(uuid, text, text, uuid, uuid, uuid, timestamptz, boolean) to service_role;

commit;
