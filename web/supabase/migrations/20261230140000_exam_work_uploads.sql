-- Exam Written Work file uploads (web and native), following assignment Written Work files.
-- - Files belong to a Written Work part of the caller's single online attempt and add to its text answers.
-- - 20 live (pending or attached) files per part, 8 MB, PDF/JPEG/PNG/WebP/HEIC/HEIF. Bytes live in the existing
--   private assignment-work bucket under '<academy>/exams/<exam>/<record>/<uuid>', so academy deletion collects them.
-- - Every student command is fenced like answer saves: own active attempt, current editor token and generation,
--   deadline/closure settlement first, current placement for new files. A server-attested SHA-256 and the stored
--   object's size are required before a file is attached.
-- - Any online acceptance (submitted, timer, kicked, window_closed) freezes the attempt's attached files into the
--   accepted submission; an explicit submission is refused while an upload is pending. Physical acceptance leaves the
--   online files as unaccepted history.
-- - Staff read only accepted files and receive short-lived links from the server.
-- Additive: no existing function or data is rewritten.
begin;

create table public.exam_work_files (
  id uuid primary key default gen_random_uuid(),
  academy_id uuid not null,
  exam_id uuid not null,
  attempt_id uuid not null,
  annual_student_record_id uuid not null,
  part_id uuid not null,
  actor_id uuid not null references public.profiles (id),
  -- The editor generation that registered the file (audit; any current editor of the attempt may finish it).
  generation integer not null check (generation >= 1),
  -- The student's register key: an exact retry returns the same file.
  request_key uuid not null,
  request_fingerprint text not null,
  storage_path text not null unique,
  name text not null check (char_length(name) between 1 and 250 and name = btrim(name)),
  mime text not null check (mime in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif')),
  size integer not null check (size between 1 and 8388608),
  state text not null default 'pending' check (state in ('pending', 'complete', 'removed', 'cleaning', 'cleaned')),
  sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  submission_id uuid references public.exam_submissions (id),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (actor_id, request_key),
  foreign key (exam_id, attempt_id) references public.exam_attempts (exam_id, id),
  foreign key (exam_id, part_id) references public.exam_parts (exam_id, id),
  foreign key (academy_id, exam_id) references public.exams (academy_id, id),
  constraint exam_work_files_complete_shape check (state <> 'complete' or (completed_at is not null and sha256 is not null)),
  constraint exam_work_files_submission_shape check (submission_id is null or state = 'complete')
);
create index exam_work_files_attempt_idx on public.exam_work_files (attempt_id, part_id, state);
create index exam_work_files_submission_idx on public.exam_work_files (submission_id) where submission_id is not null;

alter table public.exam_work_files enable row level security;
revoke all on public.exam_work_files from public, anon, authenticated;

-- Accepted files are academic history: never changed or deleted.
create function edra_private.guard_accepted_exam_file() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.submission_id is not null then raise exception using errcode = 'P0001', message = 'history_immutable'; end if;
  return coalesce(new, old);
end $$;
create trigger exam_work_files_preserve_accepted before update or delete on public.exam_work_files
  for each row execute function edra_private.guard_accepted_exam_file();

-- An explicit submission waits for pending uploads; settlement (timer, kick, closure) never does.
create function edra_private.guard_exam_submission_uploads() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.source = 'online' and new.reason = 'submitted'
    and exists (select 1 from public.exam_work_files f where f.attempt_id = new.attempt_id and f.state = 'pending') then
    raise exception using errcode = 'P0001', message = 'uploads_pending';
  end if;
  return new;
end $$;
create trigger exam_submissions_uploads_settled before insert on public.exam_submissions
  for each row execute function edra_private.guard_exam_submission_uploads();

-- Every online acceptance freezes the attempt's attached files with the submission, in the same transaction.
create function edra_private.freeze_exam_submission_files() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.source = 'online' then
    update public.exam_work_files set submission_id = new.id
      where attempt_id = new.attempt_id and state = 'complete' and submission_id is null;
  end if;
  return null;
end $$;
create trigger exam_submissions_freeze_files after insert on public.exam_submissions
  for each row execute function edra_private.freeze_exam_submission_files();

create function edra_private.exam_work_file_json(p_file public.exam_work_files) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('id', p_file.id, 'part_id', p_file.part_id, 'name', p_file.name, 'mime', p_file.mime, 'size', p_file.size,
    'state', p_file.state, 'created_at', p_file.created_at);
$$;

-- Student upload command: list | register | finish | remove. Outcomes that follow a settlement are returned (not
-- raised) so the settlement commits: {outcome: 'finalized'} and {outcome: 'editor_lost', reason}.
create function edra_private.exam_upload_command_for(p_exam_id uuid, p_record_id uuid, p_input jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  operation text := p_input->>'operation';
  token text := p_input->>'token';
  generation integer;
  key uuid;
  file_id uuid;
  part uuid;
  size_value numeric;
  fingerprint text;
  target public.exams%rowtype;
  attempt public.exam_attempts%rowtype;
  f public.exam_work_files%rowtype;
  editor text;
  claim_generation integer;
begin
  if jsonb_typeof(p_input) is distinct from 'object' or operation is null or operation not in ('list', 'register', 'finish', 'remove')
    or jsonb_typeof(p_input->'token') is distinct from 'string' or jsonb_typeof(p_input->'generation') is distinct from 'number' then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  begin
    generation := (p_input->>'generation')::integer;
    key := (p_input->>'key')::uuid;
    file_id := (p_input->>'fileId')::uuid;
    part := (p_input->>'partId')::uuid;
    if jsonb_typeof(p_input->'size') = 'number' then size_value := (p_input->>'size')::numeric; end if;
  exception when others then raise exception using errcode = 'P0001', message = 'validation';
  end;
  if generation < 1 or (operation = 'register' and (key is null or part is null)) or (operation in ('finish', 'remove') and file_id is null) then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  if operation = 'register' and (
    jsonb_typeof(p_input->'name') is distinct from 'string' or char_length(btrim(p_input->>'name')) not between 1 and 250
    or coalesce(p_input->>'mime', '') not in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif')
    or size_value is null or size_value not between 1 and 8388608 or size_value <> trunc(size_value)) then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;

  -- The answering lock order: year, exam, record, work, attempt. Due work settles first.
  perform edra_private.settle_exam_if_due(p_exam_id);
  target := edra_private.lock_exam_by_id(p_exam_id, false);
  perform edra_private.require_open_exam_year(target.academy_id, target.academic_year_id);
  perform edra_private.lock_exam_record(target, p_record_id);
  perform edra_private.settle_exam_record(target, p_record_id);
  perform edra_private.lock_exam_work(target, p_record_id, false);
  select a.* into attempt from public.exam_attempts a
  where a.exam_id = target.id and a.annual_student_record_id = p_record_id for update;
  if not found then raise exception using errcode = 'P0001', message = 'not_open'; end if;
  if not edra_private.exam_attempt_active(attempt, target) then return jsonb_build_object('outcome', 'finalized'); end if;
  editor := edra_private.exam_editor_state(attempt.id, token);
  select c.generation into claim_generation from public.exam_editor_claims c where c.attempt_id = attempt.id;
  if claim_generation is distinct from generation then editor := 'replaced'; end if;
  if editor <> 'current' then return jsonb_build_object('outcome', 'editor_lost', 'reason', editor); end if;
  perform edra_private.renew_exam_editor(attempt.id);

  if operation = 'list' then
    -- Paths locate bytes for the server's content check; the web service strips them from client responses.
    return jsonb_build_object('outcome', 'ok', 'files', coalesce((select jsonb_agg(edra_private.exam_work_file_json(x)
        || jsonb_build_object('path', x.storage_path) order by x.created_at, x.id)
      from public.exam_work_files x where x.attempt_id = attempt.id and x.state in ('pending', 'complete')), '[]'::jsonb));
  end if;

  if operation = 'register' then
    fingerprint := md5(jsonb_build_object('attempt', attempt.id, 'part', part, 'name', btrim(p_input->>'name'), 'mime', p_input->>'mime',
      'size', size_value::integer)::text);
    select x.* into f from public.exam_work_files x where x.actor_id = auth.uid() and x.request_key = key;
    if found then
      if f.request_fingerprint <> fingerprint then raise exception using errcode = 'P0001', message = 'idempotency_conflict'; end if;
      if f.state <> 'pending' then raise exception using errcode = 'P0001', message = 'file_unavailable'; end if;
      return jsonb_build_object('outcome', 'ok', 'file_id', f.id, 'path', f.storage_path);
    end if;
    perform edra_private.require_exam_placement(target, p_record_id);
    if not exists (select 1 from public.exam_parts p where p.id = part and p.exam_id = target.id and p.kind = 'written_work') then
      raise exception using errcode = 'P0001', message = 'unknown_question';
    end if;
    -- The attempt row lock serializes registrations, so the per-part count is atomic.
    if (select count(*) from public.exam_work_files x where x.attempt_id = attempt.id and x.part_id = part and x.state in ('pending', 'complete')) >= 20 then
      raise exception using errcode = 'P0001', message = 'file_limit';
    end if;
    -- A registered file is work: the structure locks like a saved answer, so its part cannot be rewritten.
    perform edra_private.mark_exam_activity(target, true);
    insert into public.exam_work_files (academy_id, exam_id, attempt_id, annual_student_record_id, part_id, actor_id, generation, request_key,
      request_fingerprint, storage_path, name, mime, size)
    values (target.academy_id, target.id, attempt.id, p_record_id, part, auth.uid(), generation, key, fingerprint,
      target.academy_id::text || '/exams/' || target.id::text || '/' || p_record_id::text || '/' || gen_random_uuid()::text,
      btrim(p_input->>'name'), p_input->>'mime', size_value::integer)
    returning * into f;
    return jsonb_build_object('outcome', 'ok', 'file_id', f.id, 'path', f.storage_path);
  end if;

  select x.* into f from public.exam_work_files x where x.id = file_id and x.attempt_id = attempt.id for update;
  if not found then raise exception using errcode = 'P0001', message = 'file_unavailable'; end if;

  if operation = 'finish' then
    if f.state = 'complete' then return jsonb_build_object('outcome', 'ok', 'file', edra_private.exam_work_file_json(f)); end if;
    if f.state <> 'pending' or f.sha256 is null then raise exception using errcode = 'P0001', message = 'file_unavailable'; end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'assignment-work' and o.name = f.storage_path
      and (o.metadata->>'size')::bigint = f.size) then raise exception using errcode = 'P0001', message = 'file_unavailable'; end if;
    perform edra_private.require_exam_placement(target, p_record_id);
    perform edra_private.mark_exam_activity(target, true);
    update public.exam_work_files set state = 'complete', completed_at = clock_timestamp() where id = f.id returning * into f;
    return jsonb_build_object('outcome', 'ok', 'file', edra_private.exam_work_file_json(f));
  end if;

  -- remove: idempotent for a file of this attempt that is already on its way out.
  if f.state in ('pending', 'complete') then
    update public.exam_work_files set state = 'removed', completed_at = null where id = f.id;
  end if;
  return jsonb_build_object('outcome', 'ok', 'file_id', f.id);
end;
$$;

create function public.exam_upload_command(p_academy_id uuid, p_exam_id uuid, p_input jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  record_id uuid := edra_private.my_scoped_exam_record(p_academy_id, p_exam_id);
begin
  perform edra_private.charge_mutation_quota(case when p_input->>'operation' = 'list' then 'op:exam_editor' else 'op:exam_answer' end);
  return edra_private.exam_upload_command_for(p_exam_id, record_id, p_input);
end;
$$;

-- Server-only: records the digest of the bytes the server read for the caller's pending file.
create function public.attest_exam_upload(p_file_id uuid, p_sha256 text, p_size integer, p_mime text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then raise exception using errcode = 'P0001', message = 'validation'; end if;
  update public.exam_work_files set sha256 = p_sha256
    where id = p_file_id and state = 'pending' and submission_id is null and size = p_size and mime = p_mime;
  if not found then raise exception using errcode = 'P0001', message = 'file_unavailable'; end if;
end $$;

-- Reserves the caller's removed, abandoned (24 h) and never-accepted pending files of a finished attempt for deletion,
-- after confirming the previous batch. Never accepted files.
create function public.exam_upload_cleanup(p_academy_id uuid, p_exam_id uuid, p_completed uuid[] default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  record_id uuid := edra_private.my_scoped_exam_record(p_academy_id, p_exam_id);
  result jsonb;
begin
  if cardinality(coalesce(p_completed, '{}')) > 20 then raise exception using errcode = 'P0001', message = 'validation'; end if;
  update public.exam_work_files set state = 'cleaned' where id = any(p_completed) and exam_id = p_exam_id
    and annual_student_record_id = record_id and submission_id is null and state = 'cleaning';
  update public.exam_work_files set state = 'cleaning' where id in (
    select f.id from public.exam_work_files f join public.exam_attempts a on a.id = f.attempt_id
    where f.exam_id = p_exam_id and f.annual_student_record_id = record_id and f.submission_id is null
      and (f.state = 'removed' or (f.state = 'pending'
        and (f.created_at < clock_timestamp() - interval '24 hours' or a.finalized_at is not null or a.superseded_at is not null)))
    order by f.created_at, f.id limit 20 for update of f skip locked);
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'path', x.storage_path)), '[]') into result from (
    select f.id, f.storage_path from public.exam_work_files f where f.exam_id = p_exam_id and f.annual_student_record_id = record_id
      and f.state = 'cleaning' and f.submission_id is null order by f.created_at, f.id limit 20) x;
  return result;
end $$;

-- Staff: the files frozen into a student's accepted online submission (none for paper work).
create function public.list_exam_received_files(p_academy_id uuid, p_exam_id uuid, p_record_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if edra_auth.session_allowed() is not true then raise exception using errcode = 'P0001', message = 'forbidden'; end if;
  perform edra_private.require_exam_role(p_academy_id, false);
  if not exists (select 1 from public.exams z where z.id = p_exam_id and z.academy_id = p_academy_id) then
    raise exception using errcode = 'P0001', message = 'not_found';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'part_id', f.part_id, 'name', f.name, 'size', f.size, 'mime', f.mime)
      order by f.created_at, f.id)
    from public.exam_work w join public.exam_work_files f on f.submission_id = w.accepted_submission_id
    where w.exam_id = p_exam_id and w.annual_student_record_id = p_record_id and w.accepted_source = 'online'), '[]'::jsonb);
end $$;

-- Staff: locates one accepted file for server-side signing. Paths never reach a client.
create function public.authorize_exam_received_file(p_academy_id uuid, p_file_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  if edra_auth.session_allowed() is not true then raise exception using errcode = 'P0001', message = 'forbidden'; end if;
  perform edra_private.require_exam_role(p_academy_id, false);
  select jsonb_build_object('path', f.storage_path, 'name', f.name, 'mime', f.mime) into result
    from public.exam_work_files f
    join public.exam_work w on w.exam_id = f.exam_id and w.annual_student_record_id = f.annual_student_record_id
      and w.accepted_submission_id = f.submission_id
    where f.id = p_file_id and f.academy_id = p_academy_id;
  if result is null then raise exception using errcode = 'P0001', message = 'not_found'; end if;
  return result;
end $$;

revoke all on function edra_private.guard_accepted_exam_file(), edra_private.guard_exam_submission_uploads(),
  edra_private.freeze_exam_submission_files(), edra_private.exam_work_file_json(public.exam_work_files),
  edra_private.exam_upload_command_for(uuid, uuid, jsonb)
  from public, anon, authenticated;
revoke all on function public.exam_upload_command(uuid, uuid, jsonb), public.attest_exam_upload(uuid, text, integer, text),
  public.exam_upload_cleanup(uuid, uuid, uuid[]), public.list_exam_received_files(uuid, uuid, uuid),
  public.authorize_exam_received_file(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.exam_upload_command(uuid, uuid, jsonb), public.exam_upload_cleanup(uuid, uuid, uuid[]),
  public.list_exam_received_files(uuid, uuid, uuid), public.authorize_exam_received_file(uuid, uuid)
  to authenticated;
grant execute on function public.attest_exam_upload(uuid, text, integer, text) to service_role;

commit;
