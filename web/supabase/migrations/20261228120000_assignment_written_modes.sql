-- Written Work response modes for online assignments (web and mobile).
-- Each Written Work part has one active response chosen by the student: accepted files or plain
-- text keyed by question ID. A fresh part opens in files; legacy typed parts open in text. The
-- mode lives on the draft, is recorded on the submission and decides what staff mark. Existing
-- submissions keep their meaning through the same default, so no data is rewritten.
-- The editor document also gains authored points and keeps excluded questions as numbered,
-- unanswerable entries.
begin;

alter table edra_private.assignment_online_drafts add column modes jsonb not null default '{}'
  check (jsonb_typeof(modes) = 'object');
alter table public.assignment_online_submissions add column response_modes jsonb not null default '{}'
  check (jsonb_typeof(response_modes) = 'object');

-- The active response of one Written Work part: the saved choice, else its default.
create function edra_private.assignment_written_mode(p_part_id uuid, p_response_mode text, p_modes jsonb)
returns text language sql immutable set search_path = '' as $$
  select case when p_modes->>p_part_id::text in ('files', 'text') then p_modes->>p_part_id::text
    when p_response_mode = 'typed' then 'text' else 'files' end
$$;
revoke all on function edra_private.assignment_written_mode(uuid, text, jsonb) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION edra_private.assignment_editor_document(p_assignment uuid, p_record uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('recordId', d.record_id, 'generation', d.generation, 'version', d.version, 'answers', d.answers, 'leaseUntil', d.lease_until,
    'scoringRevision', a.scoring_revision,
    'parts', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'instructions', p.instructions, 'kind', p.kind, 'responseMode', p.response_mode,
      'mode', case when p.kind = 'file_upload' then edra_private.assignment_written_mode(p.id, p.response_mode, d.modes) end,
      'points', (select round(coalesce(sum(q.max_score), 0), 2)::text from public.assignment_part_questions q where q.part_id = p.id and not q.excluded),
      -- Excluded questions keep their number but expose no prompt, choices or points.
      'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'number', q.position, 'excluded', q.excluded,
        'points', case when not q.excluded then round(q.max_score, 2)::text end,
        'prompt', case when not q.excluded and (p.kind = 'online_questions' or p.response_mode is not null) then q.prompt else '' end,
        'choices', case when q.excluded or p.kind = 'file_upload' then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'position', c.position,
          'label', case when p.kind = 'online_questions' then c.label else '' end) order by c.position)
          from public.assignment_question_choices c where c.question_id = q.id), '[]') end) order by q.position)
        from public.assignment_part_questions q where q.part_id = p.id and p.kind is not null), '[]')) order by p.position)
      from public.assignment_parts p where p.assignment_id = a.id), '[]'),
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'partId', f.part_id, 'name', f.name, 'size', f.size, 'mime', f.mime, 'state', f.state, 'path', f.storage_path)
      order by f.created_at, f.id) from public.assignment_work_files f
      where f.assignment_id = a.id and f.record_id = d.record_id and f.state in ('pending', 'complete')), '[]'))
  from edra_private.assignment_online_drafts d join public.assignments a on a.id = d.assignment_id
  where d.assignment_id = p_assignment and d.record_id = p_record;
$function$;

CREATE OR REPLACE FUNCTION public.assignment_student_command(p_input jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  academy uuid; target uuid; operation text; token uuid; editor integer; expected integer; key uuid;
  scope jsonb; rec uuid; a public.assignments; d edra_private.assignment_online_drafts;
  request edra_private.assignment_online_requests; result jsonb; entry record; q public.assignment_part_questions;
  pt public.assignment_parts; f public.assignment_work_files; stamp timestamptz; manifest jsonb; snapshot jsonb; publication uuid; late boolean;
  modes jsonb; file_parts uuid[]; kept jsonb; wanted text; part_questions text[];
  lease constant interval := interval '90 seconds';
begin
  begin
    academy := (p_input->>'academyId')::uuid; target := (p_input->>'assignmentId')::uuid; operation := p_input->>'operation';
    token := (p_input->>'token')::uuid; editor := (p_input->>'generation')::integer;
    expected := (p_input->>'version')::integer; key := (p_input->>'key')::uuid;
  exception when others then raise exception 'validation';
  end;
  if jsonb_typeof(p_input) is distinct from 'object' or token is null
    or operation is null or operation not in ('claim', 'renew', 'read', 'save', 'register', 'finish', 'remove', 'submit', 'mode')
    or (operation in ('save', 'register', 'finish', 'remove', 'submit', 'mode') and (key is null or editor is null)) then raise exception 'validation'; end if;
  scope := edra_private.assignment_student_scope(academy, target);
  rec := (scope->>'recordId')::uuid;
  select * into strict a from public.assignments where id = target;

  if key is not null then
    -- An exact retry replays its receipt. A lost submit response recovers receipt metadata only.
    select * into request from edra_private.assignment_online_requests where id = key;
    if found then
      if request.actor_id <> auth.uid() or request.assignment_id <> target or request.record_id <> rec or request.payload <> p_input
        then raise exception 'idempotency_conflict'; end if;
      if operation = 'submit' then return edra_private.assignment_student_overview(target, scope); end if;
      return request.result;
    end if;
  end if;
  if scope->>'reason' is not null then raise exception '%', scope->>'reason'; end if;

  if operation = 'claim' then
    insert into edra_private.assignment_online_drafts(assignment_id, record_id, editor_token, lease_until)
      values (target, rec, token, clock_timestamp() + lease) on conflict do nothing;
    select * into strict d from edra_private.assignment_online_drafts where assignment_id = target and record_id = rec for update;
    if d.editor_token <> token then
      -- Another live editor keeps authority unless the student explicitly transfers it here.
      if d.lease_until > clock_timestamp() and not coalesce((p_input->>'transfer')::boolean, false) then
        return jsonb_build_object('busy', true);
      end if;
      update edra_private.assignment_online_drafts set generation = generation + 1, editor_token = token, lease_until = clock_timestamp() + lease
        where assignment_id = target and record_id = rec;
    else
      update edra_private.assignment_online_drafts set lease_until = clock_timestamp() + lease where assignment_id = target and record_id = rec;
    end if;
    return edra_private.assignment_editor_document(target, rec);
  end if;

  select * into d from edra_private.assignment_online_drafts where assignment_id = target and record_id = rec for update;
  if not found or d.editor_token <> token or (editor is not null and d.generation <> editor) or d.lease_until <= clock_timestamp()
    then raise exception 'editor_stale'; end if;
  -- A concurrent submission may have committed while this command waited on the draft lock.
  if exists (select 1 from public.assignment_online_submissions s where s.assignment_id = target and s.record_id = rec) then raise exception 'submitted'; end if;
  update edra_private.assignment_online_drafts set lease_until = clock_timestamp() + lease where assignment_id = target and record_id = rec;
  if operation = 'renew' then return jsonb_build_object('leaseUntil', clock_timestamp() + lease, 'version', d.version); end if;
  if operation = 'read' then return edra_private.assignment_editor_document(target, rec); end if;
  if operation in ('save', 'submit', 'mode') and d.version is distinct from expected then raise exception 'draft_conflict'; end if;

  if operation = 'save' then
    if jsonb_typeof(p_input->'answers') is distinct from 'object' or (select count(*) from jsonb_object_keys(p_input->'answers')) not between 1 and 300
      then raise exception 'validation'; end if;
    for entry in select * from jsonb_each(p_input->'answers') loop
      begin
        select * into q from public.assignment_part_questions where id = entry.key::uuid and assignment_id = target;
      exception when invalid_text_representation then raise exception 'validation';
      end;
      if not found or entry.key <> q.id::text then raise exception 'validation'; end if;
      if q.excluded then raise exception 'question_excluded'; end if;
      select * into strict pt from public.assignment_parts where id = q.part_id;
      if pt.kind = 'file_upload' then
        -- Written Work text: plain text in text mode; a files-mode part accepts only clearing.
        if entry.value <> 'null'::jsonb and (jsonb_typeof(entry.value) <> 'string' or char_length(entry.value#>>'{}') > 10000
          or edra_private.assignment_written_mode(pt.id, pt.response_mode, d.modes) <> 'text')
          then raise exception 'validation'; end if;
        continue;
      end if;
      if pt.kind not in ('online_questions', 'answer_sheet') then raise exception 'validation'; end if;
      if entry.value <> 'null'::jsonb and (jsonb_typeof(entry.value) <> 'string'
        or not exists (select 1 from public.assignment_question_choices where question_id = q.id and id::text = entry.value#>>'{}'))
        then raise exception 'validation'; end if;
    end loop;
    perform edra_private.assignment_select_online(a, rec);
    update edra_private.assignment_online_drafts set answers = answers || (p_input->'answers'), version = version + 1, updated_at = clock_timestamp()
      where assignment_id = target and record_id = rec;
    result := jsonb_build_object('version', d.version + 1);

  elsif operation = 'mode' then
    wanted := p_input->>'mode';
    begin
      select * into pt from public.assignment_parts where assignment_id = target and id = (p_input->>'partId')::uuid and kind = 'file_upload';
    exception when invalid_text_representation then raise exception 'validation';
    end;
    if not found or wanted is null or wanted not in ('files', 'text')
      or (p_input ? 'discard' and jsonb_typeof(p_input->'discard') is distinct from 'boolean') then raise exception 'validation'; end if;
    if edra_private.assignment_written_mode(pt.id, pt.response_mode, d.modes) = wanted then
      result := edra_private.assignment_editor_document(target, rec);
    else
      select coalesce(array_agg(x.id::text), '{}') into part_questions from public.assignment_part_questions x where x.part_id = pt.id;
      if wanted = 'text' then
        if not exists (select 1 from public.assignment_part_questions x where x.part_id = pt.id and not x.excluded)
          then raise exception 'validation'; end if;
        -- Never drop an upload in progress; accepted draft files leave the draft only with explicit consent.
        if exists (select 1 from public.assignment_work_files w where w.assignment_id = target and w.record_id = rec and w.part_id = pt.id and w.state = 'pending')
          then raise exception 'uploads_pending'; end if;
        if exists (select 1 from public.assignment_work_files w where w.assignment_id = target and w.record_id = rec and w.part_id = pt.id
          and w.state = 'complete' and w.submission_id is null) and coalesce((p_input->>'discard')::boolean, false) is false
          then raise exception 'discard_required'; end if;
        update public.assignment_work_files set state = 'removed', completed_at = null
          where assignment_id = target and record_id = rec and part_id = pt.id and state = 'complete' and submission_id is null;
        kept := d.answers;
      else
        if exists (select 1 from jsonb_each(d.answers) e where e.key = any(part_questions)
          and jsonb_typeof(e.value) = 'string' and btrim(e.value#>>'{}') <> '') and coalesce((p_input->>'discard')::boolean, false) is false
          then raise exception 'discard_required'; end if;
        kept := d.answers - part_questions;
      end if;
      update edra_private.assignment_online_drafts set modes = d.modes || jsonb_build_object(pt.id::text, wanted), answers = kept,
        version = version + 1, updated_at = clock_timestamp()
        where assignment_id = target and record_id = rec;
      result := edra_private.assignment_editor_document(target, rec);
    end if;

  elsif operation = 'register' then
    begin
      select * into pt from public.assignment_parts where assignment_id = target and id = (p_input->>'partId')::uuid and kind = 'file_upload';
    exception when invalid_text_representation then raise exception 'validation';
    end;
    if not found or edra_private.assignment_written_mode(pt.id, pt.response_mode, d.modes) <> 'files'
      or char_length(btrim(coalesce(p_input->>'name', ''))) not between 1 and 250
      or coalesce(p_input->>'mime', '') not in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif')
      or jsonb_typeof(p_input->'size') is distinct from 'number' or (p_input->>'size')::numeric not between 1 and 8388608
      then raise exception 'validation'; end if;
    -- The draft row lock serializes registrations, so the per-part count is atomic.
    if (select count(*) from public.assignment_work_files where assignment_id = target and record_id = rec
      and part_id = pt.id and state in ('pending', 'complete')) >= 20 then raise exception 'file_limit'; end if;
    insert into public.assignment_work_files(assignment_id, record_id, part_id, actor_id, generation, storage_path, name, mime, size)
      values (target, rec, pt.id, auth.uid(), d.generation,
        academy::text || '/' || rec::text || '/' || gen_random_uuid()::text, btrim(p_input->>'name'), p_input->>'mime', (p_input->>'size')::integer)
      returning * into f;
    result := jsonb_build_object('fileId', f.id, 'path', f.storage_path);

  elsif operation = 'finish' then
    select * into f from public.assignment_work_files where id::text = p_input->>'fileId' and assignment_id = target and record_id = rec for update;
    if not found or f.state <> 'pending' or f.generation <> d.generation or f.sha256 is null then raise exception 'file_unavailable'; end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'assignment-work' and o.name = f.storage_path
      and (o.metadata->>'size')::bigint = f.size) then raise exception 'file_unavailable'; end if;
    perform edra_private.assignment_select_online(a, rec);
    update public.assignment_work_files set state = 'complete', completed_at = clock_timestamp() where id = f.id;
    result := jsonb_build_object('fileId', f.id, 'state', 'complete');

  elsif operation = 'remove' then
    update public.assignment_work_files set state = 'removed', completed_at = null where id::text = p_input->>'fileId' and assignment_id = target
      and record_id = rec and submission_id is null and state in ('pending', 'complete') returning * into f;
    if f.id is null then raise exception 'file_unavailable'; end if;
    result := jsonb_build_object('fileId', f.id, 'state', 'removed');

  elsif operation = 'submit' then
    if a.scoring_revision is distinct from (p_input->>'scoringRevision')::integer then raise exception 'draft_conflict'; end if;
    if exists (select 1 from public.assignment_work_files where assignment_id = target and record_id = rec and state = 'pending') then raise exception 'uploads_pending'; end if;
    -- Each Written Work part is settled by its active response only.
    select coalesce(jsonb_object_agg(p.id::text, edra_private.assignment_written_mode(p.id, p.response_mode, d.modes)), '{}') into modes
      from public.assignment_parts p where p.assignment_id = target and p.kind = 'file_upload';
    if exists (select 1 from public.assignment_parts p where p.assignment_id = target and modes->>p.id::text = 'files' and not exists (
      select 1 from public.assignment_work_files f2 where f2.assignment_id = target and f2.record_id = rec and f2.part_id = p.id and f2.state = 'complete'))
      then raise exception 'files_required'; end if;
    if exists (select 1 from public.assignment_parts p where p.assignment_id = target and modes->>p.id::text = 'text' and not exists (
      select 1 from public.assignment_part_questions q2 where q2.part_id = p.id and not q2.excluded
        and jsonb_typeof(d.answers->(q2.id::text)) = 'string' and btrim(d.answers->>(q2.id::text)) <> ''))
      then raise exception 'text_required'; end if;
    select coalesce(array_agg(p.id), '{}') into file_parts from public.assignment_parts p where p.assignment_id = target and modes->>p.id::text = 'files';
    select coalesce(array_agg(q2.id::text), '{}') into part_questions from public.assignment_part_questions q2 where q2.part_id = any(file_parts);
    perform edra_private.assignment_select_online(a, rec);
    select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'partId', w.part_id, 'path', w.storage_path, 'name', w.name, 'mime', w.mime,
      'size', w.size, 'sha256', w.sha256) order by w.part_id, w.created_at, w.id), '[]') into manifest
      from public.assignment_work_files w where w.assignment_id = target and w.record_id = rec and w.state = 'complete' and w.part_id = any(file_parts);
    stamp := clock_timestamp();
    late := a.due_at is not null and stamp > a.due_at;
    insert into public.assignment_online_submissions(id, assignment_id, record_id, actor_id, generation, draft_version, scoring_revision, answers, manifest,
        submitted_at, late, response_modes)
      values (key, target, rec, auth.uid(), d.generation, d.version, a.scoring_revision, d.answers - part_questions, manifest, stamp, late, modes);
    update public.assignment_work_files set submission_id = key
      where assignment_id = target and record_id = rec and state = 'complete' and part_id = any(file_parts);
    -- Grade choices with the current scoring basis; blanks are recorded as unanswered (score 0).
    insert into public.assignment_question_answers(assignment_id, annual_student_record_id, part_id, question_id, academy_id, choice_id, score, updated_by)
      select target, rec, q2.part_id, q2.id, a.academy_id, c.id, case when c.is_correct then q2.max_score else 0 end, auth.uid()
      from public.assignment_part_questions q2 join public.assignment_parts p on p.id = q2.part_id
      left join public.assignment_question_choices c on c.question_id = q2.id and c.id::text = d.answers->>(q2.id::text)
      where q2.assignment_id = target and p.kind in ('online_questions', 'answer_sheet') and not q2.excluded;
    insert into public.assignment_marks(assignment_id, annual_student_record_id, part_id, academy_id, kind, score, from_answers, updated_by)
      select target, rec, p.id, a.academy_id, 'mark', coalesce((select sum(x.score) from public.assignment_question_answers x
        where x.assignment_id = target and x.annual_student_record_id = rec and x.part_id = p.id), 0), true, auth.uid()
      from public.assignment_parts p where p.assignment_id = target and p.kind in ('online_questions', 'answer_sheet');
    update public.assignment_recipients set work_status = case when late then 'late' else 'submitted' end::public.assignment_work_status,
      received_at = stamp, work_recorded_by = auth.uid(), work_recorded_at = stamp, version = version + 1, updated_at = stamp
      where assignment_id = target and annual_student_record_id = rec;
    -- Fully automatic work announces its complete result once; any Written Work waits for staff.
    if not exists (select 1 from public.assignment_parts where assignment_id = target and kind = 'file_upload') then
      select coalesce(jsonb_agg(jsonb_build_object('part_id', p.id, 'position', p.position, 'title', p.title,
        'max_score', edra_private.assignment_part_max(p.id)::text, 'kind', m.kind, 'score', m.score::text, 'reason', m.reason,
        'scoring_revision', a.scoring_revision) order by p.position), '[]') into snapshot
        from public.assignment_parts p join public.assignment_marks m on m.assignment_id = p.assignment_id and m.part_id = p.id
          and m.annual_student_record_id = rec where p.assignment_id = target;
      insert into public.assignment_result_publications(academy_id, academic_year_id, assignment_id, annual_student_record_id, revision, total, max_score,
        work_status, marks, feedback, content_hash, published_by, scoring_revision)
        select a.academy_id, a.academic_year_id, target, rec, 1,
          (select coalesce(sum(m.score), 0) from public.assignment_marks m where m.assignment_id = target and m.annual_student_record_id = rec),
          edra_private.assignment_max(target), x.work_status, snapshot, x.feedback,
          md5(edra_private.assignment_result_content(target, rec)::text), auth.uid(), a.scoring_revision
        from public.assignment_recipients x where x.assignment_id = target and x.annual_student_record_id = rec
        returning id into publication;
      insert into public.assignment_result_effects(academy_id, assignment_id, annual_student_record_id, publication_id, effect_type)
        values (a.academy_id, target, rec, publication, 'result_published');
      update public.assignment_recipients set published_revision = 1 where assignment_id = target and annual_student_record_id = rec;
    end if;
    result := edra_private.assignment_student_overview(target, scope || jsonb_build_object('reason', 'submitted'));
  end if;

  insert into edra_private.assignment_online_requests(id, actor_id, assignment_id, record_id, payload, result)
    values (key, auth.uid(), target, rec, p_input, result);
  return result;
end $function$;

-- Staff see the accepted response of each Written Work part: text answers or files, never drafts.
-- Submissions made before modes existed report their part's default mode.
CREATE OR REPLACE FUNCTION public.list_assignment_received_files(p_academy_id uuid, p_assignment_id uuid, p_record_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.assignment_online_submissions; modes jsonb;
begin
  if edra_auth.session_allowed() is not true then raise exception 'forbidden'; end if;
  perform edra_private.require_assignment_role(p_academy_id, false);
  if not exists (select 1 from public.assignments where id = p_assignment_id and academy_id = p_academy_id) then raise exception 'not_found'; end if;
  select * into s from public.assignment_online_submissions x where x.assignment_id = p_assignment_id and x.record_id = p_record_id;
  if s.id is null then
    return jsonb_build_object('essays', '{}'::jsonb, 'modes', '{}'::jsonb, 'submittedAt', null, 'files', '[]'::jsonb);
  end if;
  select coalesce(jsonb_object_agg(p.id::text, edra_private.assignment_written_mode(p.id, p.response_mode, s.response_modes)), '{}') into modes
    from public.assignment_parts p where p.assignment_id = p_assignment_id and p.kind = 'file_upload';
  return jsonb_build_object(
    'essays', coalesce((select jsonb_object_agg(q.id::text, s.answers->q.id::text)
      from public.assignment_part_questions q
      where q.assignment_id = p_assignment_id and modes->>q.part_id::text = 'text'), '{}'::jsonb),
    'modes', modes,
    'submittedAt', s.submitted_at,
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'partId', f.part_id, 'name', f.name, 'size', f.size, 'mime', f.mime)
      order by f.created_at, f.id) from public.assignment_work_files f
      where f.assignment_id = p_assignment_id and f.record_id = p_record_id and f.submission_id is not null), '[]'));
end $function$;

commit;
