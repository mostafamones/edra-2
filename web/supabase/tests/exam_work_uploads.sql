-- Exam Written Work uploads. Grants, connected-account authority (another student, another academy, staff, anonymous),
-- editor fencing (stale token and generation, finalized attempts), Written Work part and limit validation, exact
-- register retries, attestation and stored-size checks before attachment, removal, the explicit-submission refusal
-- while uploads are pending, freezing attached files on explicit/timer/kick acceptance, physical acceptance leaving
-- online files unaccepted, accepted-file immutability, staff reads and cleanup reservations.
-- Run with `npm run test:db -- exam_work_uploads`. Everything runs in one transaction that is rolled back.

do $$ begin
  if not has_function_privilege('authenticated', 'public.exam_upload_command(uuid, uuid, jsonb)', 'execute')
    or not has_function_privilege('authenticated', 'public.exam_upload_cleanup(uuid, uuid, uuid[])', 'execute')
    or not has_function_privilege('authenticated', 'public.list_exam_received_files(uuid, uuid, uuid)', 'execute')
    or not has_function_privilege('authenticated', 'public.authorize_exam_received_file(uuid, uuid)', 'execute')
    or not has_function_privilege('service_role', 'public.attest_exam_upload(uuid, text, integer, text)', 'execute')
    or has_function_privilege('authenticated', 'public.attest_exam_upload(uuid, text, integer, text)', 'execute')
    or has_function_privilege('anon', 'public.exam_upload_command(uuid, uuid, jsonb)', 'execute')
    or has_function_privilege('anon', 'public.list_exam_received_files(uuid, uuid, uuid)', 'execute')
    or has_function_privilege('authenticated', 'edra_private.exam_upload_command_for(uuid, uuid, jsonb)', 'execute')
    or has_table_privilege('authenticated', 'public.exam_work_files', 'select')
    or has_table_privilege('authenticated', 'public.exam_work_files', 'insert')
    or has_table_privilege('anon', 'public.exam_work_files', 'select') then
    raise exception 'Exam upload grants are wrong';
  end if;
end $$;

begin;

create function public.edra_test_start_fixture_year() returns trigger language plpgsql as $fixture$
begin
  new.student_learning_started_at := coalesce(new.student_learning_started_at, now());
  new.student_learning_start_source := coalesce(new.student_learning_start_source, 'legacy');
  return new;
end $fixture$;
create trigger edra_test_fixture_year_started before insert on public.academic_years
for each row execute function public.edra_test_start_fixture_year();
create function pg_temp.check(ok boolean, label text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'Upload check failed: %', label; end if; end $$;
create function pg_temp.expect_error(statement text, expected text) returns void language plpgsql as $$
begin
  execute statement;
  raise exception 'Expected rejection: % (%)', expected, statement using errcode = 'XX001';
exception when sqlstate 'XX001' then raise;
  when others then if sqlerrm not like expected then raise exception 'Expected %, got %: %', expected, sqlerrm, statement; end if;
end $$;

create temporary table eu_ids(name text primary key, id uuid not null default gen_random_uuid());
insert into eu_ids(name) values ('owner'),('owner-b'),('s1'),('s2'),('s3'),('s4'),('outsider'),('academy'),('academy-b'),('main');
grant select on pg_temp.eu_ids to authenticated;
create function pg_temp.id(label text) returns uuid language sql as $$ select id from pg_temp.eu_ids where name = label $$;
create function pg_temp.act(label text) returns void language sql as $$ select set_config('request.jwt.claim.sub', pg_temp.id(label)::text, true) $$;
create function pg_temp.put(name text, value text) returns text language sql as $$ select set_config('eu.' || name, coalesce(value, ''), true) $$;
create function pg_temp.got(name text) returns text language sql as $$ select nullif(current_setting('eu.' || name, true), '') $$;
-- Upload command for the current caller with the stored token and generation of `who`.
create function pg_temp.up(who text, body jsonb) returns jsonb language sql as $$
  select public.exam_upload_command(pg_temp.id('academy'), pg_temp.id('main'),
    jsonb_build_object('token', pg_temp.got(who || 't'), 'generation', 1) || body) $$;
create function pg_temp.reg(who text, part text, name text, size integer default 4, key uuid default gen_random_uuid()) returns jsonb language sql as $$
  select pg_temp.up(who, jsonb_build_object('operation', 'register', 'key', key, 'partId', pg_temp.id(part), 'name', name, 'mime', 'application/pdf', 'size', size)) $$;
-- What the server does after reading valid bytes: the object exists with its size and the digest is attested.
create function pg_temp.store(file uuid) returns void language plpgsql security definer as $$
declare f public.exam_work_files;
begin
  select * into strict f from public.exam_work_files where id = file;
  insert into storage.objects(bucket_id, name, metadata) values ('assignment-work', f.storage_path, jsonb_build_object('size', f.size));
  perform public.attest_exam_upload(f.id, repeat('a', 64), f.size, f.mime);
end $$;
grant execute on function pg_temp.store(uuid) to authenticated;

insert into auth.users(id) select id from eu_ids where name in ('owner','owner-b','s1','s2','s3','s4','outsider');
insert into public.academies(id, name, slug, icon, subject, created_by) values
  (pg_temp.id('academy'), 'Uploads A', 'eu-a-' || pg_temp.id('academy'), 'school', 'Math', pg_temp.id('owner')),
  (pg_temp.id('academy-b'), 'Uploads B', 'eu-b-' || pg_temp.id('academy-b'), 'school', 'Math', pg_temp.id('owner-b'));
insert into public.academy_memberships(academy_id, user_id, role, created_by) values
  (pg_temp.id('academy'), pg_temp.id('owner'), 'owner', pg_temp.id('owner')),
  (pg_temp.id('academy-b'), pg_temp.id('owner-b'), 'owner', pg_temp.id('owner-b'));
insert into eu_ids(name, id) select 'year', id from public.academic_years where academy_id = pg_temp.id('academy');
insert into public.academy_levels(academy_id, level_id, sort_order) values (pg_temp.id('academy'), 'preparatory-3', 9);

select pg_temp.act('owner');
insert into eu_ids(name, id) select 'rec-' || s.name,
  (public.create_student_record(pg_temp.id('academy'), pg_temp.id('year'), 'Uploads ' || s.name, '0107244000' || s.n, '01107244000',
    'preparatory-3', null, null, 'in_person')).id
from (values ('s1', 1), ('s2', 2), ('s3', 3), ('s4', 4)) s(name, n);
update public.academy_student_profiles p set user_id = pg_temp.id(substr(x.name, 5)), linked_at = now()
from public.annual_student_records r join pg_temp.eu_ids x on x.id = r.id and x.name like 'rec-%'
where r.academy_student_profile_id = p.id;

select public.create_exam(pg_temp.id('academy'), pg_temp.id('year'), pg_temp.id('main'), jsonb_build_object(
  'title', 'Main', 'audience', 'level', 'level_id', 'preparatory-3', 'time_limit_minutes', 30, 'parts', jsonb_build_array(
    jsonb_build_object('title', 'Sheet', 'kind', 'question_sheet', 'questions', jsonb_build_array(
      jsonb_build_object('prompt', 'Pick', 'max_score', '1', 'choices', jsonb_build_array(
        jsonb_build_object('label', 'A', 'is_correct', true), jsonb_build_object('label', 'B'))))),
    jsonb_build_object('title', 'Written', 'kind', 'written_work', 'questions', jsonb_build_array(
      jsonb_build_object('prompt', 'Explain', 'max_score', '2'))))));
update public.exams set opens_at = now() - interval '1 minute', closes_at = now() + interval '1 hour', actual_closes_at = now() + interval '62 minutes'
where id = pg_temp.id('main');
insert into eu_ids(name, id) select 'sheet', id from public.exam_parts where exam_id = pg_temp.id('main') and kind = 'question_sheet';
insert into eu_ids(name, id) select 'written', id from public.exam_parts where exam_id = pg_temp.id('main') and kind = 'written_work';

-- ---------------------------------------------------------------------------------------------
-- Before an attempt: nothing to list or register.
select pg_temp.act('s1');
set local role authenticated;
select pg_temp.expect_error(format('select public.exam_upload_command(%L, %L, %L)', pg_temp.id('academy'), pg_temp.id('main'),
  jsonb_build_object('operation', 'list', 'token', repeat('0', 64), 'generation', 1)), 'not_open');
select pg_temp.put('s1t', public.enter_my_exam(pg_temp.id('academy'), pg_temp.id('main'), null)->'editor'->>'token');
select pg_temp.check(pg_temp.up('s1', '{"operation":"list"}')->'files' = '[]'::jsonb, 'empty list');

-- Validation and part kind.
select pg_temp.expect_error($q$select pg_temp.up('s1', '{"operation":"upload"}')$q$, 'validation');
select pg_temp.expect_error($q$select pg_temp.up('s1', '{"operation":"list","generation":"1"}')$q$, 'validation');
select pg_temp.expect_error($q$select pg_temp.reg('s1', 'written', 'big.pdf', 8388609)$q$, 'validation');
select pg_temp.expect_error($q$select pg_temp.reg('s1', 'written', '   ')$q$, 'validation');
select pg_temp.expect_error(format($q$select pg_temp.up('s1', %L)$q$, jsonb_build_object('operation', 'register', 'key', gen_random_uuid(),
  'partId', pg_temp.id('written'), 'name', 'x.exe', 'mime', 'application/x-msdownload', 'size', 4)), 'validation');
select pg_temp.expect_error($q$select pg_temp.reg('s1', 'sheet', 'a.pdf')$q$, 'unknown_question');

-- Editor fence: a wrong token or generation is a lost editor, never a write.
select pg_temp.check(public.exam_upload_command(pg_temp.id('academy'), pg_temp.id('main'), jsonb_build_object('operation', 'list',
  'token', repeat('0', 64), 'generation', 1))->>'outcome' = 'editor_lost', 'wrong token is lost');
select pg_temp.check(public.exam_upload_command(pg_temp.id('academy'), pg_temp.id('main'), jsonb_build_object('operation', 'register',
  'token', pg_temp.got('s1t'), 'generation', 2, 'key', gen_random_uuid(), 'partId', pg_temp.id('written'), 'name', 'a.pdf', 'mime', 'application/pdf',
  'size', 4))->>'outcome' = 'editor_lost', 'wrong generation is lost');
reset role;
select pg_temp.check(not exists (select 1 from public.exam_work_files), 'refusals write nothing');

-- Register with exact retries; a changed payload under the same key conflicts.
select pg_temp.act('s1');
set local role authenticated;
do $$
declare k uuid := gen_random_uuid(); first jsonb; again jsonb;
begin
  first := pg_temp.reg('s1', 'written', 'page1.pdf', 4, k);
  again := pg_temp.reg('s1', 'written', 'page1.pdf', 4, k);
  perform pg_temp.check(first->>'outcome' = 'ok' and first->>'file_id' = again->>'file_id' and first->>'path' = again->>'path', 'exact retry returns the same file');
  perform pg_temp.check(first->>'path' like pg_temp.id('academy')::text || '/exams/' || pg_temp.id('main')::text || '/' || pg_temp.id('rec-s1')::text || '/%',
    'server-chosen path under the academy prefix');
  perform pg_temp.expect_error(format($q$select pg_temp.reg('s1', 'written', 'other.pdf', 4, %L)$q$, k), 'idempotency_conflict');
  perform pg_temp.put('f1', first->>'file_id');
  -- Not uploaded or not attested: cannot attach.
  perform pg_temp.expect_error(format($q$select pg_temp.up('s1', %L)$q$, jsonb_build_object('operation', 'finish', 'fileId', first->>'file_id')), 'file_unavailable');
end $$;
reset role;
select pg_temp.check((select structure_locked_at is not null from public.exams where id = pg_temp.id('main')), 'a registered file locks the structure');
-- Attested but the stored object has another size: still unavailable.
do $$
declare f public.exam_work_files;
begin
  select * into strict f from public.exam_work_files where id = pg_temp.got('f1')::uuid;
  insert into storage.objects(bucket_id, name, metadata) values ('assignment-work', f.storage_path, '{"size": 3}');
  perform public.attest_exam_upload(f.id, repeat('a', 64), f.size, f.mime);
end $$;
select pg_temp.expect_error(format($q$select public.attest_exam_upload(%L, 'nothex', 4, 'application/pdf')$q$, pg_temp.got('f1')), 'validation');
select pg_temp.expect_error(format($q$select public.attest_exam_upload(%L, %L, 5, 'application/pdf')$q$, pg_temp.got('f1'), repeat('b', 64)), 'file_unavailable');
select pg_temp.act('s1');
set local role authenticated;
select pg_temp.expect_error(format($q$select pg_temp.up('s1', %L)$q$, jsonb_build_object('operation', 'finish', 'fileId', pg_temp.got('f1'))), 'file_unavailable');
reset role;
update storage.objects set metadata = '{"size": 4}' where bucket_id = 'assignment-work' and name = (select storage_path from public.exam_work_files where id = pg_temp.got('f1')::uuid);
select pg_temp.act('s1');
set local role authenticated;
do $$
declare done jsonb; listed jsonb;
begin
  done := pg_temp.up('s1', jsonb_build_object('operation', 'finish', 'fileId', pg_temp.got('f1')));
  perform pg_temp.check(done->'file'->>'state' = 'complete' and not (done->'file' ? 'path'), 'finish attaches without exposing the path');
  perform pg_temp.check(pg_temp.up('s1', jsonb_build_object('operation', 'finish', 'fileId', pg_temp.got('f1')))->'file'->>'state' = 'complete', 'finish is idempotent');
  -- Another student cannot touch the file.
  listed := pg_temp.up('s1', '{"operation":"list"}');
  perform pg_temp.check(jsonb_array_length(listed->'files') = 1 and listed->'files'->0->>'part_id' = pg_temp.id('written')::text, 'list shows the attached file');
end $$;
reset role;
select pg_temp.act('s4');
set local role authenticated;
select pg_temp.put('s4t', public.enter_my_exam(pg_temp.id('academy'), pg_temp.id('main'), null)->'editor'->>'token');
select pg_temp.check(pg_temp.up('s4', '{"operation":"list"}')->'files' = '[]'::jsonb, 'another student sees nothing');
select pg_temp.expect_error(format($q$select pg_temp.up('s4', %L)$q$, jsonb_build_object('operation', 'remove', 'fileId', pg_temp.got('f1'))), 'file_unavailable');
select pg_temp.expect_error(format($q$select public.list_exam_received_files(%L, %L, %L)$q$, pg_temp.id('academy'), pg_temp.id('main'), pg_temp.id('rec-s1')), 'forbidden');
reset role;
select pg_temp.act('outsider');
set local role authenticated;
select pg_temp.expect_error(format('select public.exam_upload_command(%L, %L, %L)', pg_temp.id('academy'), pg_temp.id('main'),
  jsonb_build_object('operation', 'list', 'token', pg_temp.got('s1t'), 'generation', 1)), 'student_link_unavailable');
reset role;

-- The 20-file limit counts live files of the part; removal frees a slot.
select pg_temp.act('s1');
set local role authenticated;
do $$
declare last jsonb;
begin
  for i in 2..20 loop last := pg_temp.reg('s1', 'written', 'page' || i || '.pdf'); end loop;
  perform pg_temp.put('pending', last->>'file_id');
  perform pg_temp.expect_error($q$select pg_temp.reg('s1', 'written', 'page21.pdf')$q$, 'file_limit');
  perform pg_temp.check(pg_temp.up('s1', jsonb_build_object('operation', 'remove', 'fileId', pg_temp.got('pending')))->>'outcome' = 'ok', 'remove');
  perform pg_temp.check(pg_temp.up('s1', jsonb_build_object('operation', 'remove', 'fileId', pg_temp.got('pending')))->>'outcome' = 'ok', 'remove is idempotent');
  perform pg_temp.put('pending', pg_temp.reg('s1', 'written', 'page21.pdf')->>'file_id');
end $$;
-- An explicit submission waits for pending uploads.
select pg_temp.expect_error(format('select public.submit_my_exam(%L, %L, %L, 0, gen_random_uuid(), 1)', pg_temp.id('academy'), pg_temp.id('main'),
  pg_temp.got('s1t')), 'uploads_pending');
-- Remove every pending upload, then submit: attached files freeze with the submission.
do $$
declare entry jsonb;
begin
  for entry in select * from jsonb_array_elements(pg_temp.up('s1', '{"operation":"list"}')->'files') loop
    if entry->>'state' = 'pending' then perform pg_temp.up('s1', jsonb_build_object('operation', 'remove', 'fileId', entry->>'id')); end if;
  end loop;
  perform pg_temp.check(public.submit_my_exam(pg_temp.id('academy'), pg_temp.id('main'), pg_temp.got('s1t'), 0, gen_random_uuid(), 1)->>'outcome' = 'submitted',
    'submit after uploads settle');
  perform pg_temp.check(pg_temp.up('s1', '{"operation":"list"}')->>'outcome' = 'finalized', 'commands after submission are finalized');
end $$;
reset role;
select pg_temp.check((select count(*) = 1 and bool_and(f.submission_id = w.accepted_submission_id) from public.exam_work_files f
  join public.exam_work w on w.exam_id = f.exam_id and w.annual_student_record_id = f.annual_student_record_id
  where f.annual_student_record_id = pg_temp.id('rec-s1') and f.submission_id is not null), 'explicit submission freezes the attached file');
select pg_temp.expect_error(format($q$update public.exam_work_files set name = 'changed.pdf' where id = %L$q$, pg_temp.got('f1')), 'history_immutable');
select pg_temp.expect_error(format($q$delete from public.exam_work_files where id = %L$q$, pg_temp.got('f1')), 'history_immutable');

-- Cleanup reserves removed and never-accepted pending files, never accepted ones.
select pg_temp.act('s1');
set local role authenticated;
do $$
declare batch jsonb := public.exam_upload_cleanup(pg_temp.id('academy'), pg_temp.id('main'), '{}');
  ids uuid[];
begin
  perform pg_temp.check(jsonb_array_length(batch) = 20 and not exists (select 1 from jsonb_array_elements(batch) b where b->>'id' = pg_temp.got('f1')),
    'cleanup reserves a batch of removed files only');
  select array_agg((b->>'id')::uuid) into ids from jsonb_array_elements(batch) b;
  batch := public.exam_upload_cleanup(pg_temp.id('academy'), pg_temp.id('main'), ids);
  perform pg_temp.check(jsonb_array_length(batch) = 0, 'confirmed deletions leave nothing reserved');
end $$;
reset role;
select pg_temp.check((select count(*) = 20 from public.exam_work_files where annual_student_record_id = pg_temp.id('rec-s1') and state = 'cleaned'), 'cleaned');

-- Staff reads: accepted files only, own academy only.
select pg_temp.act('owner');
set local role authenticated;
do $$
declare listed jsonb := public.list_exam_received_files(pg_temp.id('academy'), pg_temp.id('main'), pg_temp.id('rec-s1'));
  located jsonb;
begin
  perform pg_temp.check(jsonb_array_length(listed) = 1 and listed->0->>'id' = pg_temp.got('f1') and not (listed->0 ? 'path'), 'staff list the accepted file');
  located := public.authorize_exam_received_file(pg_temp.id('academy'), pg_temp.got('f1')::uuid);
  perform pg_temp.check(located->>'path' like pg_temp.id('academy')::text || '/exams/%' and located->>'mime' = 'application/pdf', 'staff locate the accepted file');
  perform pg_temp.check(public.list_exam_received_files(pg_temp.id('academy'), pg_temp.id('main'), pg_temp.id('rec-s4')) = '[]'::jsonb, 'no submission lists nothing');
end $$;
reset role;
select pg_temp.act('owner-b');
set local role authenticated;
select pg_temp.expect_error(format($q$select public.list_exam_received_files(%L, %L, %L)$q$, pg_temp.id('academy'), pg_temp.id('main'), pg_temp.id('rec-s1')), 'forbidden');
select pg_temp.expect_error(format($q$select public.authorize_exam_received_file(%L, %L)$q$, pg_temp.id('academy-b'), pg_temp.got('f1')), 'not_found');
reset role;

-- Timer expiry: the next command settles; attached files freeze, a pending one does not.
select pg_temp.act('s2');
set local role authenticated;
select pg_temp.put('s2t', public.enter_my_exam(pg_temp.id('academy'), pg_temp.id('main'), null)->'editor'->>'token');
select pg_temp.put('s2a', pg_temp.reg('s2', 'written', 'done.pdf')->>'file_id');
select pg_temp.put('s2p', pg_temp.reg('s2', 'written', 'half.pdf')->>'file_id');
select pg_temp.store(pg_temp.got('s2a')::uuid);
select pg_temp.check(pg_temp.up('s2', jsonb_build_object('operation', 'finish', 'fileId', pg_temp.got('s2a')))->'file'->>'state' = 'complete', 's2 attaches');
reset role;
alter table public.exam_attempts disable trigger exam_attempts_guard;
update public.exam_attempts set started_at = clock_timestamp() - interval '31 minutes', deadline_at = clock_timestamp() - interval '1 minute'
where exam_id = pg_temp.id('main') and annual_student_record_id = pg_temp.id('rec-s2');
alter table public.exam_attempts enable trigger exam_attempts_guard;
select pg_temp.act('s2');
set local role authenticated;
select pg_temp.check(pg_temp.reg('s2', 'written', 'late.pdf')->>'outcome' = 'finalized', 'registration after the deadline settles and is finalized');
reset role;
select pg_temp.check((select s.reason = 'timer' from public.exam_submissions s where s.exam_id = pg_temp.id('main') and s.annual_student_record_id = pg_temp.id('rec-s2')),
  'timer accepted the work despite a pending upload');
select pg_temp.check((select submission_id is not null from public.exam_work_files where id = pg_temp.got('s2a')::uuid)
  and (select submission_id is null and state = 'pending' from public.exam_work_files where id = pg_temp.got('s2p')::uuid)
  and not exists (select 1 from public.exam_work_files where name = 'late.pdf'), 'timer freezes attached files only');

-- Third departure (kicked) freezes attached files too.
select pg_temp.act('s4');
set local role authenticated;
do $$
declare file uuid := (pg_temp.reg('s4', 'written', 'kick.pdf')->>'file_id')::uuid;
  q uuid := (select id from public.exam_questions where part_id = pg_temp.id('written'));
begin
  perform pg_temp.store(file);
  perform pg_temp.up('s4', jsonb_build_object('operation', 'finish', 'fileId', file));
  for i in 1..3 loop perform public.record_my_exam_departure(pg_temp.id('academy'), pg_temp.id('main'), pg_temp.got('s4t'), gen_random_uuid(), q, 1); end loop;
  perform pg_temp.put('s4f', file::text);
end $$;
reset role;
select pg_temp.check((select f.submission_id = s.id and s.reason = 'kicked' from public.exam_work_files f join public.exam_submissions s
  on s.attempt_id = f.attempt_id where f.id = pg_temp.got('s4f')::uuid), 'kick freezes attached files');

-- Physical acceptance supersedes the attempt: its online files stay unaccepted and staff see none.
select pg_temp.act('s3');
set local role authenticated;
select pg_temp.put('s3t', public.enter_my_exam(pg_temp.id('academy'), pg_temp.id('main'), null)->'editor'->>'token');
select pg_temp.put('s3a', pg_temp.reg('s3', 'written', 'online.pdf')->>'file_id');
select pg_temp.store(pg_temp.got('s3a')::uuid);
select pg_temp.up('s3', jsonb_build_object('operation', 'finish', 'fileId', pg_temp.got('s3a')));
reset role;
select pg_temp.act('owner');
select public.confirm_exam_physical(pg_temp.id('academy'), pg_temp.id('main'), pg_temp.id('rec-s3'), 0, gen_random_uuid());
set local role authenticated;
select pg_temp.check(public.list_exam_received_files(pg_temp.id('academy'), pg_temp.id('main'), pg_temp.id('rec-s3')) = '[]'::jsonb, 'paper work lists no online files');
select pg_temp.expect_error(format($q$select public.authorize_exam_received_file(%L, %L)$q$, pg_temp.id('academy'), pg_temp.got('s3a')), 'not_found');
reset role;
select pg_temp.act('s3');
set local role authenticated;
select pg_temp.check(pg_temp.up('s3', '{"operation":"list"}')->>'outcome' = 'finalized', 'superseded attempt is finalized for uploads');
reset role;
select pg_temp.check((select submission_id is null and state = 'complete' from public.exam_work_files where id = pg_temp.got('s3a')::uuid),
  'online file stays as unaccepted history');

rollback;
