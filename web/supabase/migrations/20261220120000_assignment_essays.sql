-- A null response mode preserves separately supplied work, including any hidden legacy prompts.
-- Both essay modes share the existing Written Work scoring and announcement rules.
begin;
alter table public.assignment_parts add column response_mode text
  check (response_mode is null or (kind is not distinct from 'file_upload' and response_mode in ('typed', 'upload')));
alter table public.assignment_part_questions add column model_answer text not null default ''
  check (char_length(model_answer) <= 10000);

CREATE OR REPLACE FUNCTION edra_private.assignment_editor_document(p_assignment uuid, p_record uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('recordId', d.record_id, 'generation', d.generation, 'version', d.version, 'answers', d.answers, 'leaseUntil', d.lease_until,
    'scoringRevision', a.scoring_revision,
    'parts', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'instructions', p.instructions, 'kind', p.kind, 'responseMode', p.response_mode,
      'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'number', q.position,
        'prompt', case when p.kind = 'online_questions' or p.response_mode is not null then q.prompt else '' end,
        'choices', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'position', c.position,
          'label', case when p.kind = 'online_questions' then c.label else '' end) order by c.position)
          from public.assignment_question_choices c where c.question_id = q.id), '[]')) order by q.position)
        from public.assignment_part_questions q where q.part_id = p.id and not q.excluded and (p.kind <> 'file_upload' or p.response_mode is not null)), '[]')) order by p.position)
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
  f public.assignment_work_files; stamp timestamptz; manifest jsonb; snapshot jsonb; publication uuid; late boolean;
  lease constant interval := interval '90 seconds';
begin
  begin
    academy := (p_input->>'academyId')::uuid; target := (p_input->>'assignmentId')::uuid; operation := p_input->>'operation';
    token := (p_input->>'token')::uuid; editor := (p_input->>'generation')::integer;
    expected := (p_input->>'version')::integer; key := (p_input->>'key')::uuid;
  exception when others then raise exception 'validation';
  end;
  if jsonb_typeof(p_input) is distinct from 'object' or token is null
    or operation is null or operation not in ('claim', 'renew', 'read', 'save', 'register', 'finish', 'remove', 'submit')
    or (operation in ('save', 'register', 'finish', 'remove', 'submit') and (key is null or editor is null)) then raise exception 'validation'; end if;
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
  if operation in ('save', 'submit') and d.version is distinct from expected then raise exception 'draft_conflict'; end if;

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
      if exists (select 1 from public.assignment_parts where id = q.part_id and response_mode = 'typed') then
        if entry.value <> 'null'::jsonb and (jsonb_typeof(entry.value) <> 'string' or char_length(entry.value#>>'{}') > 10000)
          then raise exception 'validation'; end if;
        continue;
      end if;
      if not exists (select 1 from public.assignment_parts where id = q.part_id and kind in ('online_questions', 'answer_sheet'))
        then raise exception 'validation'; end if;
      if entry.value <> 'null'::jsonb and (jsonb_typeof(entry.value) <> 'string'
        or not exists (select 1 from public.assignment_question_choices where question_id = q.id and id::text = entry.value#>>'{}'))
        then raise exception 'validation'; end if;
    end loop;
    perform edra_private.assignment_select_online(a, rec);
    update edra_private.assignment_online_drafts set answers = answers || (p_input->'answers'), version = version + 1, updated_at = clock_timestamp()
      where assignment_id = target and record_id = rec;
    result := jsonb_build_object('version', d.version + 1);

  elsif operation = 'register' then
    if not exists (select 1 from public.assignment_parts where assignment_id = target and id::text = p_input->>'partId' and kind = 'file_upload' and response_mode is distinct from 'typed')
      or char_length(btrim(coalesce(p_input->>'name', ''))) not between 1 and 250
      or coalesce(p_input->>'mime', '') not in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif')
      or jsonb_typeof(p_input->'size') is distinct from 'number' or (p_input->>'size')::numeric not between 1 and 8388608
      then raise exception 'validation'; end if;
    -- The draft row lock serializes registrations, so the per-part count is atomic.
    if (select count(*) from public.assignment_work_files where assignment_id = target and record_id = rec
      and part_id = (p_input->>'partId')::uuid and state in ('pending', 'complete')) >= 20 then raise exception 'file_limit'; end if;
    insert into public.assignment_work_files(assignment_id, record_id, part_id, actor_id, generation, storage_path, name, mime, size)
      values (target, rec, (p_input->>'partId')::uuid, auth.uid(), d.generation,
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
    if exists (select 1 from public.assignment_parts p where p.assignment_id = target and p.kind = 'file_upload' and p.response_mode is distinct from 'typed' and not exists (
      select 1 from public.assignment_work_files f2 where f2.assignment_id = target and f2.record_id = rec and f2.part_id = p.id and f2.state = 'complete'))
      then raise exception 'files_required'; end if;
    perform edra_private.assignment_select_online(a, rec);
    select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'partId', w.part_id, 'path', w.storage_path, 'name', w.name, 'mime', w.mime,
      'size', w.size, 'sha256', w.sha256) order by w.part_id, w.created_at, w.id), '[]') into manifest
      from public.assignment_work_files w where w.assignment_id = target and w.record_id = rec and w.state = 'complete';
    stamp := clock_timestamp();
    late := a.due_at is not null and stamp > a.due_at;
    insert into public.assignment_online_submissions(id, assignment_id, record_id, actor_id, generation, draft_version, scoring_revision, answers, manifest, submitted_at, late)
      values (key, target, rec, auth.uid(), d.generation, d.version, a.scoring_revision, d.answers, manifest, stamp, late);
    update public.assignment_work_files set submission_id = key where assignment_id = target and record_id = rec and state = 'complete';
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

CREATE OR REPLACE FUNCTION edra_private.draft_questions_signature()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
begin
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'p', q.part_position, 'q', q.position, 'id', q.id, 'prompt', q.prompt, 'max', q.max_score,
    'response', p.response_mode, 'model', q.model_answer,
    'c', coalesce((
      select jsonb_agg(jsonb_build_object('pos', c.position, 'id', c.id, 'label', c.label, 'ok', c.is_correct) order by c.position)
      from pg_temp.assignment_draft_choices c where c.part_position = q.part_position and c.question_position = q.position
    ), '[]'::jsonb)
  ) order by q.part_position, q.position), '[]'::jsonb)
  from pg_temp.assignment_draft_questions q join pg_temp.assignment_draft_parts p on p.position = q.part_position);
end;
$function$;

CREATE OR REPLACE FUNCTION public.list_assignment_received_files(p_academy_id uuid, p_assignment_id uuid, p_record_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if edra_auth.session_allowed() is not true then raise exception 'forbidden'; end if;
  perform edra_private.require_assignment_role(p_academy_id, false);
  if not exists (select 1 from public.assignments where id = p_assignment_id and academy_id = p_academy_id) then raise exception 'not_found'; end if;
  return jsonb_build_object('essays', coalesce((
    select jsonb_object_agg(q.id::text, s.answers->q.id::text)
    from public.assignment_online_submissions s
    join public.assignment_parts p on p.assignment_id = s.assignment_id and p.response_mode = 'typed'
    join public.assignment_part_questions q on q.part_id = p.id
    where s.assignment_id = p_assignment_id and s.record_id = p_record_id), '{}'::jsonb),
    'submittedAt', (select s.submitted_at from public.assignment_online_submissions s
      where s.assignment_id = p_assignment_id and s.record_id = p_record_id),
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'partId', f.part_id, 'name', f.name, 'size', f.size, 'mime', f.mime)
      order by f.created_at, f.id) from public.assignment_work_files f
      where f.assignment_id = p_assignment_id and f.record_id = p_record_id and f.submission_id is not null), '[]'));
end $function$;

CREATE OR REPLACE FUNCTION edra_private.parse_assignment_draft(p_draft jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  part_total integer;
begin
  if p_draft is null or jsonb_typeof(p_draft) <> 'object'
    or jsonb_typeof(p_draft->'parts') is distinct from 'array'
    or (p_draft ? 'group_ids' and jsonb_typeof(p_draft->'group_ids') not in ('array', 'null')) then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  part_total := jsonb_array_length(p_draft->'parts');
  if part_total < 1 or part_total > 50 then raise exception using errcode = 'P0001', message = 'validation', hint = 'parts'; end if;

  create temporary table if not exists pg_temp.assignment_draft (
    title text, instructions text, audience public.assignment_audience,
    level_id text, track_id uuid, group_ids uuid[], due_at timestamptz
  ) on commit drop;
  drop table if exists pg_temp.assignment_draft_parts;
  drop table if exists pg_temp.assignment_draft_questions;
  drop table if exists pg_temp.assignment_draft_choices;
  create temporary table pg_temp.assignment_draft_parts (
    position integer, id uuid, title text, instructions text, kind public.assignment_part_kind, max_score numeric, response_mode text
  ) on commit drop;
  create temporary table pg_temp.assignment_draft_questions (
    part_position integer, position integer, id uuid, prompt text, max_score numeric, model_answer text
  ) on commit drop;
  create temporary table pg_temp.assignment_draft_choices (
    part_position integer, question_position integer, position integer, id uuid, label text, is_correct boolean
  ) on commit drop;
  truncate pg_temp.assignment_draft;

  begin
    insert into pg_temp.assignment_draft
    select btrim(p_draft->>'title'), coalesce(p_draft->>'instructions', ''),
      (p_draft->>'audience')::public.assignment_audience,
      nullif(p_draft->>'level_id', ''), nullif(p_draft->>'track_id', '')::uuid,
      coalesce((select array_agg(value::uuid) from jsonb_array_elements_text(
        case when jsonb_typeof(p_draft->'group_ids') = 'array' then p_draft->'group_ids' else '[]'::jsonb end)), '{}'),
      nullif(p_draft->>'due_at', '')::timestamptz;
    insert into pg_temp.assignment_draft_parts
    select ordinality::integer, nullif(part->>'id', '')::uuid, btrim(part->>'title'), coalesce(part->>'instructions', ''),
      nullif(part->>'kind', '')::public.assignment_part_kind, (part->>'max_score')::numeric, part->>'response_mode'
    from jsonb_array_elements(p_draft->'parts') with ordinality as entries(part, ordinality);
    insert into pg_temp.assignment_draft_questions
    select part_entry.ordinality::integer, question_entry.ordinality::integer, nullif(question_entry.question->>'id', '')::uuid,
      btrim(coalesce(question_entry.question->>'prompt', '')), (question_entry.question->>'max_score')::numeric,
      coalesce(question_entry.question->>'model_answer', '')
    from jsonb_array_elements(p_draft->'parts') with ordinality as part_entry(part, ordinality)
    cross join lateral jsonb_array_elements(coalesce(nullif(part_entry.part->'questions', 'null'::jsonb), '[]'::jsonb))
      with ordinality as question_entry(question, ordinality);
    insert into pg_temp.assignment_draft_choices
    select part_entry.ordinality::integer, question_entry.ordinality::integer, choice_entry.ordinality::integer,
      nullif(choice_entry.choice->>'id', '')::uuid, btrim(coalesce(choice_entry.choice->>'label', '')),
      coalesce((choice_entry.choice->>'is_correct')::boolean, false)
    from jsonb_array_elements(p_draft->'parts') with ordinality as part_entry(part, ordinality)
    cross join lateral jsonb_array_elements(coalesce(nullif(part_entry.part->'questions', 'null'::jsonb), '[]'::jsonb))
      with ordinality as question_entry(question, ordinality)
    cross join lateral jsonb_array_elements(coalesce(nullif(question_entry.question->'choices', 'null'::jsonb), '[]'::jsonb))
      with ordinality as choice_entry(choice, ordinality);
  exception when others then
    raise exception using errcode = 'P0001', message = 'validation';
  end;

  if exists (select 1 from pg_temp.assignment_draft d
      where d.title is null or char_length(d.title) not between 1 and 200 or char_length(d.instructions) > 10000
        or d.audience is null) then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  if exists (select 1 from pg_temp.assignment_draft_parts p
      where p.title is null or char_length(p.title) not between 1 and 200 or char_length(p.instructions) > 5000) then
    raise exception using errcode = 'P0001', message = 'validation', hint = 'parts';
  end if;
  -- Legacy (untyped) parts carry their own maximum and no questions. Typed parts derive it.
  if exists (select 1 from pg_temp.assignment_draft_parts p
      where p.kind is null and (p.max_score is null or not (p.max_score > 0 and p.max_score <= 10000) or p.max_score <> round(p.max_score, 2)
        or exists (select 1 from pg_temp.assignment_draft_questions q where q.part_position = p.position))) then
    raise exception using errcode = 'P0001', message = 'validation', hint = 'parts';
  end if;
  if (select count(distinct p.id) from pg_temp.assignment_draft_parts p where p.id is not null)
    <> (select count(*) from pg_temp.assignment_draft_parts p where p.id is not null) then
    raise exception using errcode = 'P0001', message = 'validation', hint = 'parts';
  end if;

  -- Exact decimals: positive, at most 1000, at most two fractional digits (NaN and Infinity exceed 1000).
  if exists (select 1 from pg_temp.assignment_draft_questions q
      where q.max_score is null or not (q.max_score > 0 and q.max_score <= 1000) or q.max_score <> round(q.max_score, 2)
        or char_length(q.prompt) > 2000)
    or exists (select 1 from pg_temp.assignment_draft_questions q group by q.part_position having count(*) > 100)
    or (select count(distinct q.id) from pg_temp.assignment_draft_questions q where q.id is not null)
      <> (select count(*) from pg_temp.assignment_draft_questions q where q.id is not null) then
    raise exception using errcode = 'P0001', message = 'validation', hint = 'questions';
  end if;
  if exists (select 1 from pg_temp.assignment_draft_choices c
      where char_length(c.label) > 500 or c.position > 10)
    or exists (select 1 from pg_temp.assignment_draft_choices c where c.is_correct group by c.part_position, c.question_position having count(*) > 1)
    or (select count(distinct c.id) from pg_temp.assignment_draft_choices c where c.id is not null)
      <> (select count(*) from pg_temp.assignment_draft_choices c where c.id is not null)
    -- File-upload entries have no choices.
    or exists (select 1 from pg_temp.assignment_draft_choices c join pg_temp.assignment_draft_parts p on p.position = c.part_position
      where p.kind = 'file_upload') then
    raise exception using errcode = 'P0001', message = 'validation', hint = 'questions';
  end if;

  if exists (select 1 from pg_temp.assignment_draft_parts p where p.response_mode is not null
      and (p.kind is distinct from 'file_upload' or p.response_mode not in ('typed', 'upload')))
    or exists (select 1 from pg_temp.assignment_draft_questions q join pg_temp.assignment_draft_parts p on p.position = q.part_position
      where char_length(q.model_answer) > 10000 or (p.response_mode is null and q.model_answer <> '')) then
    raise exception 'validation';
  end if;

  -- The part maximum is the question sum, whatever the browser sent.
  update pg_temp.assignment_draft_parts p set max_score = coalesce((
    select sum(q.max_score) from pg_temp.assignment_draft_questions q where q.part_position = p.position), 0)
  where p.kind is not null;
  if exists (select 1 from pg_temp.assignment_draft_parts p where p.max_score > 10000) then
    raise exception using errcode = 'P0001', message = 'validation', hint = 'questions';
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION edra_private.part_issues(p_part_id uuid)
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  target public.assignment_parts%rowtype;
  issues text[] := '{}';
begin
  select * into target from public.assignment_parts p where p.id = p_part_id;
  if not found then return issues; end if;
  if target.kind is null then
    if target.max_score <= 0 then issues := pg_catalog.array_append(issues, 'maximum'); end if;
    return issues;
  end if;
  if not exists (select 1 from public.assignment_part_questions q where q.part_id = target.id) then
    return pg_catalog.array_append(issues, 'questions');
  end if;
  if target.kind in ('online_questions', 'answer_sheet') then
    if exists (
      select 1 from public.assignment_part_questions q
      where q.part_id = target.id
        and (select count(*) from public.assignment_question_choices c where c.question_id = q.id) < 2
    ) then issues := pg_catalog.array_append(issues, 'choices'); end if;
    if exists (
      select 1 from public.assignment_part_questions q
      where q.part_id = target.id
        and not exists (select 1 from public.assignment_question_choices c where c.question_id = q.id and c.is_correct)
    ) then issues := pg_catalog.array_append(issues, 'correct_choice'); end if;
  end if;
  if target.kind = 'online_questions' or target.response_mode is not null then
    if exists (select 1 from public.assignment_part_questions q where q.part_id = target.id and q.prompt = '') then
      issues := pg_catalog.array_append(issues, 'prompt');
    end if;
    if exists (select 1 from public.assignment_question_choices c where c.part_id = target.id and c.label = '') then
      issues := pg_catalog.array_append(issues, 'choice_text');
    end if;
  end if;
  return issues;
end;
$function$;

CREATE OR REPLACE FUNCTION edra_private.part_questions_json(p_part_id uuid, p_with_key boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', q.id, 'position', q.position, 'prompt', q.prompt, 'max_score', q.max_score::text,
    'choices', coalesce((
      select jsonb_agg(
        case when p_with_key
          then jsonb_build_object('id', c.id, 'position', c.position, 'label', c.label, 'is_correct', c.is_correct)
          else jsonb_build_object('id', c.id, 'position', c.position, 'label', c.label) end
        order by c.position)
      from public.assignment_question_choices c where c.question_id = q.id
    ), '[]'::jsonb)
  ) || case when p_with_key then jsonb_build_object('model_answer', q.model_answer) else '{}'::jsonb end order by q.position), '[]'::jsonb)
  from public.assignment_part_questions q where q.part_id = p_part_id;
$function$;

CREATE OR REPLACE FUNCTION edra_private.stored_questions_signature(p_assignment_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object(
    'p', p.position, 'q', q.position, 'id', q.id, 'prompt', q.prompt, 'max', q.max_score,
    'response', p.response_mode, 'model', q.model_answer,
    'c', coalesce((
      select jsonb_agg(jsonb_build_object('pos', c.position, 'id', c.id, 'label', c.label, 'ok', c.is_correct) order by c.position)
      from public.assignment_question_choices c where c.question_id = q.id
    ), '[]'::jsonb)
  ) order by p.position, q.position), '[]'::jsonb)
  from public.assignment_part_questions q
  join public.assignment_parts p on p.id = q.part_id
  where q.assignment_id = p_assignment_id;
$function$;

CREATE OR REPLACE FUNCTION edra_private.write_assignment_structure(p_target assignments)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  draft record;
begin
  select * into draft from pg_temp.assignment_draft;
  -- Existing part ids must belong to this assignment; new parts carry no id.
  if exists (select 1 from pg_temp.assignment_draft_parts d where d.id is not null and not exists (
      select 1 from public.assignment_parts p where p.id = d.id and p.assignment_id = p_target.id)) then
    raise exception using errcode = 'P0001', message = 'validation', hint = 'parts';
  end if;
  -- An untyped (legacy) part exists only as it was stored: it is never new and a typed part never reverts.
  if exists (select 1 from pg_temp.assignment_draft_parts d where d.kind is null and not exists (
      select 1 from public.assignment_parts p where p.id = d.id and p.kind is null)) then
    raise exception using errcode = 'P0001', message = 'validation', hint = 'parts';
  end if;
  -- Existing question and choice ids must belong to the same part and question as in the draft.
  if exists (
    select 1 from pg_temp.assignment_draft_questions dq
    join pg_temp.assignment_draft_parts dp on dp.position = dq.part_position
    where dq.id is not null and not exists (
      select 1 from public.assignment_part_questions q where q.id = dq.id and q.part_id = dp.id and q.assignment_id = p_target.id)
  ) or exists (
    select 1 from pg_temp.assignment_draft_choices dc
    join pg_temp.assignment_draft_questions dq on dq.part_position = dc.part_position and dq.position = dc.question_position
    where dc.id is not null and not exists (
      select 1 from public.assignment_question_choices c where c.id = dc.id and c.question_id = dq.id and c.assignment_id = p_target.id)
  ) then
    raise exception using errcode = 'P0001', message = 'validation', hint = 'questions';
  end if;

  delete from public.assignment_audience_groups g where g.assignment_id = p_target.id;
  if draft.audience = 'groups' then
    insert into public.assignment_audience_groups (assignment_id, academy_id, academic_year_id, group_id)
    select p_target.id, p_target.academy_id, p_target.academic_year_id, unnest(draft.group_ids);
  end if;

  -- Removed questions go first (their choices cascade), then removed parts (their questions cascade).
  delete from public.assignment_part_questions q
  where q.assignment_id = p_target.id and q.id not in (select dq.id from pg_temp.assignment_draft_questions dq where dq.id is not null);
  delete from public.assignment_question_choices c
  where c.assignment_id = p_target.id and c.id not in (select dc.id from pg_temp.assignment_draft_choices dc where dc.id is not null);
  delete from public.assignment_parts p
  where p.assignment_id = p_target.id and p.id not in (select d.id from pg_temp.assignment_draft_parts d where d.id is not null);
  update public.assignment_parts p set position = d.position, title = d.title, instructions = d.instructions,
    kind = d.kind, max_score = d.max_score, response_mode = d.response_mode
  from pg_temp.assignment_draft_parts d
  where d.id = p.id and p.assignment_id = p_target.id;
  insert into public.assignment_parts (academy_id, assignment_id, position, title, instructions, kind, max_score, response_mode)
  select p_target.academy_id, p_target.id, d.position, d.title, d.instructions, d.kind, d.max_score, d.response_mode
  from pg_temp.assignment_draft_parts d where d.id is null;

  -- Questions, then choices. One correct choice per question is a unique index, so clear flags first.
  update public.assignment_question_choices c set is_correct = false where c.assignment_id = p_target.id and c.is_correct;
  update public.assignment_part_questions q set position = dq.position, prompt = dq.prompt, max_score = dq.max_score, model_answer = dq.model_answer
  from pg_temp.assignment_draft_questions dq where dq.id = q.id;
  insert into public.assignment_part_questions (academy_id, assignment_id, part_id, position, prompt, max_score, model_answer)
  select p_target.academy_id, p_target.id, p.id, dq.position, dq.prompt, dq.max_score, dq.model_answer
  from pg_temp.assignment_draft_questions dq
  join public.assignment_parts p on p.assignment_id = p_target.id and p.position = dq.part_position
  where dq.id is null;
  update public.assignment_question_choices c set position = dc.position, label = dc.label, is_correct = dc.is_correct
  from pg_temp.assignment_draft_choices dc where dc.id = c.id;
  insert into public.assignment_question_choices (academy_id, assignment_id, part_id, question_id, position, label, is_correct)
  select p_target.academy_id, p_target.id, q.part_id, q.id, dc.position, dc.label, dc.is_correct
  from pg_temp.assignment_draft_choices dc
  join public.assignment_parts p on p.assignment_id = p_target.id and p.position = dc.part_position
  join public.assignment_part_questions q on q.part_id = p.id and q.position = dc.question_position
  where dc.id is null;
end;
$function$;

create or replace function edra_private.assignment_json_before_scoring(p_assignment_id uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', a.id, 'academy_id', a.academy_id, 'academic_year_id', a.academic_year_id,
    'title', a.title, 'instructions', a.instructions,
    'audience', a.audience, 'level_id', a.level_id, 'track_id', a.track_id,
    'group_ids', coalesce((
      select jsonb_agg(g.group_id order by g.group_id) from public.assignment_audience_groups g where g.assignment_id = a.id
    ), '[]'::jsonb),
    'due_at', a.due_at, 'state', a.state, 'max_score', a.max_score::text, 'part_count', a.part_count,
    'recipient_count', a.recipient_count, 'version', a.version,
    'created_by', a.created_by, 'created_at', a.created_at, 'updated_by', a.updated_by, 'updated_at', a.updated_at,
    'published_at', a.published_at, 'closed_at', a.closed_at, 'archived_at', a.archived_at,
    'year_open', exists (select 1 from public.academic_years y where y.id = a.academic_year_id and y.closed_at is null),
    'has_activity', edra_private.assignment_has_activity(a.id),
    'ready', edra_private.assignment_ready(a.id),
    'parts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'position', p.position, 'title', p.title, 'instructions', p.instructions, 'max_score', p.max_score::text,
        'kind', p.kind, 'response_mode', p.response_mode, 'issues', to_jsonb(edra_private.part_issues(p.id)),
        'questions', edra_private.part_questions_json(p.id, true)
      ) order by p.position)
      from public.assignment_parts p where p.assignment_id = a.id
    ), '[]'::jsonb)
  )
  from public.assignments a where a.id = p_assignment_id;
$$;

commit;
