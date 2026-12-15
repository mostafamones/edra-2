-- Reusable question bank entries for assessment questions, and Instructor library reads.
--
-- * Bank entries record where they came from: a PDF import (existing rows), an assessment save or a
--   development JSON fixture. Assessment and JSON entries need no PDF file, page, crop or source collection.
-- * Every complete authored question of an assignment Question Sheet, an exam Question Sheet or exam
--   Written Work is linked to a same-academy bank entry on each normal assessment save: an exact match is
--   reused, otherwise an entry is created, in the same transaction as the save. The assessment keeps its
--   own question, choice IDs, marks, position, exclusions and scoring history; the link is a separate row.
-- * Exact matching hashes the trimmed prompt, the ordered choice texts, the position of the correct choice
--   (choice questions) or the model answer (written questions), with every image replaced by the SHA-256 of
--   its bytes at its place in the text. PDF visuals count as images appended after the prompt, which is
--   where the picker puts them. Marks, positions, temporary upload IDs, collections, labels and source
--   references are ignored.
-- * Image digests come from the trusted server (service role) because Postgres cannot read Storage bytes.
--   Objects in `assignment-images` are immutable, so a digest never changes. A question whose image has no
--   digest yet is left unlinked rather than guessed; backfill_question_bank_links() links it later.
-- * Once an assessment's structure is locked, existing links never move: key corrections and model-answer
--   edits stay local to that assessment. Bank edits, archive and deletion never touch assessment rows.
-- * Active Instructors can read active questions, collections, memberships and labels of their academy.
--   Management (import, edits, archive, delete, collections, labels) stays with Owners, Head Admins and
--   Admins.
begin;

-- Provenance and the content hash on bank entries ------------------------------------------------------
alter table public.question_bank_questions
  add column origin text not null default 'pdf' check (origin in ('pdf', 'assessment', 'json')),
  add column origin_assessment_type text check (origin_assessment_type in ('assignment', 'exam')),
  add column origin_assessment_id uuid,
  add column content_hash bytea check (content_hash is null or octet_length(content_hash) = 32),
  add constraint question_bank_questions_origin_shape check (
    (origin = 'pdf') = (origin_assessment_type is null) and (origin_assessment_type is null) = (origin_assessment_id is null));

-- The payload check required PDF source evidence on every entry; it now applies to PDF entries only.
do $$
declare v_name text;
begin
  for v_name in select conname from pg_constraint where conrelid = 'public.question_bank_questions'::regclass and contype = 'c'
    and pg_get_constraintdef(oid) like '%payload%source%'
  loop
    execute format('alter table public.question_bank_questions drop constraint %I', v_name);
  end loop;
end $$;
alter table public.question_bank_questions add constraint question_bank_questions_payload_shape check (
  jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 750000
  and coalesce(jsonb_typeof(payload->'prompt') = 'string' and char_length(btrim(payload->>'prompt')) between 1 and 10000, false)
  and coalesce(jsonb_typeof(payload->'choices') = 'array' and jsonb_typeof(payload->'visuals') = 'array', false)
  and (origin <> 'pdf' or coalesce(jsonb_typeof(payload->'source') = 'object', false)));

create index question_bank_content on public.question_bank_questions(academy_id, content_hash) where content_hash is not null;

-- Image digests ---------------------------------------------------------------------------------------
create table edra_private.question_image_digests (
  academy_id uuid not null references public.academies(id),
  image_id uuid not null,
  sha256 bytea not null check (octet_length(sha256) = 32),
  recorded_at timestamptz not null default now(),
  primary key (academy_id, image_id)
);
revoke all on edra_private.question_image_digests from public, anon, authenticated;

-- Server only: records digests the server computed from the stored objects. A digest is write-once.
create function public.record_question_image_digests(p_academy_id uuid, p_digests jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  if jsonb_typeof(p_digests) is distinct from 'array' or jsonb_array_length(p_digests) > 500 then raise exception 'validation'; end if;
  if exists (select 1 from jsonb_array_elements(p_digests) d where coalesce(d->>'sha256', '') !~ '^[0-9a-f]{64}$') then
    raise exception 'validation';
  end if;
  insert into edra_private.question_image_digests(academy_id, image_id, sha256)
  select p_academy_id, (d->>'id')::uuid, decode(d->>'sha256', 'hex') from jsonb_array_elements(p_digests) d
  where exists (select 1 from storage.objects o where o.bucket_id = 'assignment-images' and o.name = p_academy_id::text || '/' || (d->>'id'))
  on conflict do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Server only: which of these stored images still need a digest.
create function public.missing_question_image_digests(p_academy_id uuid, p_image_ids uuid[]) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct i), '{}') from unnest(coalesce(p_image_ids, '{}')) i
  where not exists (select 1 from edra_private.question_image_digests d where d.academy_id = p_academy_id and d.image_id = i)
    and exists (select 1 from storage.objects o where o.bucket_id = 'assignment-images' and o.name = p_academy_id::text || '/' || i::text);
$$;

revoke all on function public.record_question_image_digests(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.missing_question_image_digests(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.record_question_image_digests(uuid, jsonb) to service_role;
grant execute on function public.missing_question_image_digests(uuid, uuid[]) to service_role;

-- Fingerprints ----------------------------------------------------------------------------------------
-- Text with each {{image:<id>}} replaced by its content digest; null when any digest is unknown.
create function edra_private.digest_images(p_academy_id uuid, p_text text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  v_text text := btrim(coalesce(p_text, ''));
  v_id text;
  v_hex text;
begin
  foreach v_id in array edra_private.image_tokens(v_text) loop
    v_hex := null;
    select encode(d.sha256, 'hex') into v_hex from edra_private.question_image_digests d
    where d.academy_id = p_academy_id and d.image_id = v_id::uuid;
    if v_hex is null then return null; end if;
    v_text := replace(v_text, '{{image:' || v_id || '}}', '{{sha256:' || v_hex || '}}');
  end loop;
  return v_text;
end;
$$;

-- The exact-match hash of a question. `p_correct` is the 1-based correct choice; the model answer only
-- counts for questions without choices.
create function edra_private.question_fingerprint(p_academy_id uuid, p_prompt text, p_choices text[], p_correct integer, p_model text)
returns bytea language plpgsql stable security definer set search_path = '' as $$
declare
  v_prompt text := edra_private.digest_images(p_academy_id, p_prompt);
  v_choices text[] := '{}';
  v_choice text;
  v_text text;
begin
  if v_prompt is null then return null; end if;
  foreach v_choice in array coalesce(p_choices, '{}') loop
    v_text := edra_private.digest_images(p_academy_id, v_choice);
    if v_text is null then return null; end if;
    v_choices := v_choices || v_text;
  end loop;
  return sha256(convert_to(jsonb_build_array(v_prompt, to_jsonb(v_choices),
    case when cardinality(v_choices) > 0 then p_correct end,
    case when cardinality(v_choices) = 0 then nullif(btrim(coalesce(p_model, '')), '') end)::text, 'UTF8'));
end;
$$;

-- A bank payload's hash. PDF visuals are images placed after the prompt, one per line, as the picker adds them.
create function edra_private.bank_fingerprint(p_academy_id uuid, p_payload jsonb) returns bytea
language plpgsql stable security definer set search_path = '' as $$
declare v_prompt text;
begin
  select btrim(p_payload->>'prompt') || coalesce(string_agg(E'\n{{sha256:'
      || encode(sha256(decode(split_part(v.value->>'image', ',', 2), 'base64')), 'hex') || '}}', '' order by v.n), '')
  into v_prompt from jsonb_array_elements(coalesce(p_payload->'visuals', '[]'::jsonb)) with ordinality v(value, n);
  return edra_private.question_fingerprint(p_academy_id, v_prompt,
    array(select c.value->>'text' from jsonb_array_elements(p_payload->'choices') with ordinality c(value, n) order by c.n),
    (select c.n::integer from jsonb_array_elements(p_payload->'choices') with ordinality c(value, n) where c.value->'key' = p_payload->'answer' limit 1),
    p_payload->>'modelAnswer');
exception when others then
  -- A malformed legacy visual never blocks a save; the entry is simply not matchable.
  return null;
end;
$$;

create function edra_private.set_bank_content_hash() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.content_hash := edra_private.bank_fingerprint(new.academy_id, new.payload);
  return new;
end;
$$;
create trigger question_bank_questions_content_hash before insert or update of payload on public.question_bank_questions
for each row execute function edra_private.set_bank_content_hash();
update public.question_bank_questions q set content_hash = edra_private.bank_fingerprint(q.academy_id, q.payload);

-- Links -----------------------------------------------------------------------------------------------
create table public.question_bank_assessment_links (
  academy_id uuid not null references public.academies(id),
  assignment_question_id uuid unique references public.assignment_part_questions(id) on delete cascade,
  exam_question_id uuid unique references public.exam_questions(id) on delete cascade,
  -- Deleting a bank entry keeps the assessment copy and forgets the link target.
  bank_question_id uuid,
  content_hash bytea not null check (octet_length(content_hash) = 32),
  linked_at timestamptz not null default now(),
  check (num_nonnulls(assignment_question_id, exam_question_id) = 1),
  foreign key (academy_id, bank_question_id) references public.question_bank_questions(academy_id, id) on delete set null (bank_question_id)
);
create index question_bank_assessment_links_bank on public.question_bank_assessment_links(academy_id, bank_question_id);
alter table public.question_bank_assessment_links enable row level security;
revoke all on public.question_bank_assessment_links from public, anon, authenticated;

-- The authored questions of one assessment, as the resolver compares them.
create function edra_private.assessment_bank_candidates(p_type text, p_assessment_id uuid)
returns table(question_id uuid, academy_id uuid, prompt text, choices text[], correct integer, model text, complete boolean)
language sql stable security definer set search_path = '' as $$
  select q.id, q.academy_id, q.prompt, coalesce(c.labels, '{}'), c.correct, null::text,
    btrim(q.prompt) <> '' and coalesce(cardinality(c.labels), 0) >= 2 and c.blank = 0 and c.correct_count = 1
  from public.assignment_part_questions q
  join public.assignment_parts p on p.id = q.part_id and p.kind = 'online_questions'
  left join lateral (
    select array_agg(x.label order by x.position) labels, array_position(array_agg(x.is_correct order by x.position), true) correct,
      count(*) filter (where x.is_correct) correct_count, count(*) filter (where btrim(x.label) = '') blank
    from public.assignment_question_choices x where x.question_id = q.id
  ) c on true
  where p_type = 'assignment' and q.assignment_id = p_assessment_id
  union all
  select q.id, q.academy_id, q.prompt, case when p.kind = 'question_sheet' then coalesce(c.labels, '{}') else '{}' end,
    case when p.kind = 'question_sheet' then c.correct end, case when p.kind = 'written_work' then q.model_answer end,
    btrim(q.prompt) <> '' and (p.kind = 'written_work'
      or (coalesce(cardinality(c.labels), 0) >= 2 and c.blank = 0 and c.correct_count = 1))
  from public.exam_questions q
  join public.exam_parts p on p.id = q.part_id
  left join lateral (
    select array_agg(x.label order by x.position) labels, array_position(array_agg(x.is_correct order by x.position), true) correct,
      count(*) filter (where x.is_correct) correct_count, count(*) filter (where btrim(x.label) = '') blank
    from public.exam_choices x where x.question_id = q.id
  ) c on true
  where p_type = 'exam' and q.exam_id = p_assessment_id;
$$;

-- Reuses an exact match (active first, then the oldest) or creates an entry. Concurrent saves of the same
-- content in one academy serialize on the hash, so they agree on a single entry.
create function edra_private.resolve_bank_question(p_academy_id uuid, p_hash bytea, p_prompt text, p_choices text[], p_correct integer,
  p_model text, p_origin text, p_type text, p_assessment_id uuid, p_actor uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('question_bank:' || p_academy_id::text || ':' || encode(p_hash, 'hex'), 0));
  select q.id into v_id from public.question_bank_questions q where q.academy_id = p_academy_id and q.content_hash = p_hash
  order by q.archived_at is not null, q.created_at, q.id limit 1;
  if found then return v_id; end if;
  v_id := gen_random_uuid();
  insert into public.question_bank_questions(academy_id, id, created_by, origin, origin_assessment_type, origin_assessment_id, payload)
  values (p_academy_id, v_id, p_actor, p_origin, p_type, p_assessment_id, jsonb_build_object(
    'prompt', btrim(p_prompt),
    'choices', coalesce((select jsonb_agg(jsonb_build_object('key', chr(64 + n::integer), 'text', btrim(t)) order by n)
      from unnest(p_choices) with ordinality x(t, n)), '[]'::jsonb),
    'answer', case when cardinality(p_choices) > 0 and p_correct is not null then to_jsonb(chr(64 + p_correct)) else 'null'::jsonb end,
    'visuals', '[]'::jsonb, 'topic', null, 'section', null, 'printedNumber', null, 'source', null)
    || case when cardinality(p_choices) = 0 and btrim(coalesce(p_model, '')) <> '' then jsonb_build_object('modelAnswer', btrim(p_model)) else '{}'::jsonb end);
  -- The trigger computed the stored hash from the payload; it must agree with the copy's.
  if (select q.content_hash from public.question_bank_questions q where q.academy_id = p_academy_id and q.id = v_id) is distinct from p_hash then
    raise exception 'bank_hash_mismatch';
  end if;
  return v_id;
end;
$$;

-- Links every complete authored question of one assessment. Runs inside the caller's save transaction, so
-- a failure rolls the save back and a failed save leaves no entries.
create function edra_private.link_assessment_bank(p_type text, p_assessment_id uuid, p_origin text default 'assessment')
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_locked boolean;
  v_actor uuid;
  v_academy uuid;
  r record;
  v_hash bytea;
  v_link public.question_bank_assessment_links%rowtype;
  v_bank uuid;
begin
  if p_type = 'assignment' then
    select a.academy_id, not (a.state = 'active' and not edra_private.assignment_has_activity(a.id)), coalesce(auth.uid(), a.created_by)
    into v_academy, v_locked, v_actor from public.assignments a where a.id = p_assessment_id;
  elsif p_type = 'exam' then
    select e.academy_id, e.structure_locked_at is not null, coalesce(auth.uid(), e.created_by)
    into v_academy, v_locked, v_actor from public.exams e where e.id = p_assessment_id;
  else
    raise exception 'validation';
  end if;
  if v_academy is null then return; end if;
  if p_origin not in ('assessment', 'json') then raise exception 'validation'; end if;

  -- Hash order keeps concurrent saves taking the per-content locks in the same order.
  for r in select c.*, case when c.complete then edra_private.question_fingerprint(c.academy_id, c.prompt, c.choices, c.correct, c.model) end hash
    from edra_private.assessment_bank_candidates(p_type, p_assessment_id) c order by 8 nulls first, c.question_id loop
    v_link := null;
    if p_type = 'assignment' then
      select * into v_link from public.question_bank_assessment_links l where l.assignment_question_id = r.question_id;
    else
      select * into v_link from public.question_bank_assessment_links l where l.exam_question_id = r.question_id;
    end if;
    -- A locked structure keeps its links: corrections and model-answer edits stay local.
    if v_locked and v_link.content_hash is not null then continue; end if;
    v_hash := r.hash;
    if v_hash is null then
      if v_link.content_hash is not null then
        delete from public.question_bank_assessment_links l where l.assignment_question_id = r.question_id or l.exam_question_id = r.question_id;
      end if;
      continue;
    end if;
    if v_link.content_hash = v_hash then continue; end if;
    v_bank := edra_private.resolve_bank_question(r.academy_id, v_hash, r.prompt, r.choices, r.correct, r.model, p_origin, p_type, p_assessment_id, v_actor);
    if p_type = 'assignment' then
      insert into public.question_bank_assessment_links(academy_id, assignment_question_id, bank_question_id, content_hash)
      values (r.academy_id, r.question_id, v_bank, v_hash)
      on conflict (assignment_question_id) do update set bank_question_id = excluded.bank_question_id, content_hash = excluded.content_hash, linked_at = now();
    else
      insert into public.question_bank_assessment_links(academy_id, exam_question_id, bank_question_id, content_hash)
      values (r.academy_id, r.question_id, v_bank, v_hash)
      on conflict (exam_question_id) do update set bank_question_id = excluded.bank_question_id, content_hash = excluded.content_hash, linked_at = now();
    end if;
  end loop;
end;
$$;

-- JSON provenance is only for registered synthetic development academies.
create function edra_private.bank_origin(p_academy_id uuid, p_origin text) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(p_origin, 'assessment') = 'assessment' then return 'assessment'; end if;
  if p_origin = 'json' and exists (select 1 from edra_private.dev_runs r where r.academy_id = p_academy_id and r.state = 'ready') then
    return 'json';
  end if;
  raise exception using errcode = 'P0001', message = 'validation', hint = 'origin';
end;
$$;

-- Normal saves resolve bank links in their own transaction ---------------------------------------------
create or replace function public.create_assignment(p_academy_id uuid, p_academic_year_id uuid, p_assignment_id uuid, p_draft jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_result jsonb;
begin
  perform edra_private.charge_mutation_quota('op:assignment_author');
  v_result := edra_private.create_assignment(p_academy_id, p_academic_year_id, p_assignment_id, p_draft);
  perform edra_private.link_assessment_bank('assignment', p_assignment_id);
  return v_result;
end;
$$;

-- A development JSON fixture: the same create, with JSON provenance for the bank entries it creates.
create function public.create_assignment_fixture(p_academy_id uuid, p_academic_year_id uuid, p_assignment_id uuid, p_draft jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_result jsonb;
begin
  perform edra_private.bank_origin(p_academy_id, 'json');
  perform edra_private.charge_mutation_quota('op:assignment_author');
  v_result := edra_private.create_assignment(p_academy_id, p_academic_year_id, p_assignment_id, p_draft);
  perform edra_private.link_assessment_bank('assignment', p_assignment_id, 'json');
  return v_result;
end;
$$;

create or replace function public.update_assignment(p_academy_id uuid, p_assignment_id uuid, p_expected_version integer, p_draft jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_result jsonb;
begin
  perform edra_private.charge_mutation_quota('op:assignment_author');
  v_result := edra_private.update_assignment(p_academy_id, p_assignment_id, p_expected_version, p_draft);
  perform edra_private.link_assessment_bank('assignment', p_assignment_id);
  return v_result;
end;
$$;

create or replace function public.create_exam(p_academy_id uuid, p_academic_year_id uuid, p_exam_id uuid, p_draft jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_result jsonb;
begin
  perform edra_private.charge_mutation_quota('op:exam_author');
  v_result := edra_private.create_exam(p_academy_id, p_academic_year_id, p_exam_id, p_draft);
  perform edra_private.link_assessment_bank('exam', p_exam_id);
  return v_result;
end;
$$;

create function public.create_exam_fixture(p_academy_id uuid, p_academic_year_id uuid, p_exam_id uuid, p_draft jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_result jsonb;
begin
  perform edra_private.bank_origin(p_academy_id, 'json');
  perform edra_private.charge_mutation_quota('op:exam_author');
  v_result := edra_private.create_exam(p_academy_id, p_academic_year_id, p_exam_id, p_draft);
  perform edra_private.link_assessment_bank('exam', p_exam_id, 'json');
  return v_result;
end;
$$;

create or replace function public.update_exam(p_academy_id uuid, p_exam_id uuid, p_expected_version integer, p_draft jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_result jsonb;
begin
  perform edra_private.charge_mutation_quota('op:exam_author');
  v_result := edra_private.update_exam(p_academy_id, p_exam_id, p_expected_version, p_draft);
  perform edra_private.link_assessment_bank('exam', p_exam_id);
  return v_result;
end;
$$;

revoke all on function public.create_assignment_fixture(uuid, uuid, uuid, jsonb) from public, anon;
revoke all on function public.create_exam_fixture(uuid, uuid, uuid, jsonb) from public, anon;
grant execute on function public.create_assignment_fixture(uuid, uuid, uuid, jsonb) to authenticated;
grant execute on function public.create_exam_fixture(uuid, uuid, uuid, jsonb) to authenticated;
revoke all on function edra_private.digest_images(uuid, text) from public, anon, authenticated;
revoke all on function edra_private.question_fingerprint(uuid, text, text[], integer, text) from public, anon, authenticated;
revoke all on function edra_private.bank_fingerprint(uuid, jsonb) from public, anon, authenticated;
revoke all on function edra_private.set_bank_content_hash() from public, anon, authenticated;
revoke all on function edra_private.assessment_bank_candidates(text, uuid) from public, anon, authenticated;
revoke all on function edra_private.resolve_bank_question(uuid, bytea, text, text[], integer, text, text, text, uuid, uuid) from public, anon, authenticated;
revoke all on function edra_private.link_assessment_bank(text, uuid, text) from public, anon, authenticated;
revoke all on function edra_private.bank_origin(uuid, text) from public, anon, authenticated;

-- Backfill --------------------------------------------------------------------------------------------
-- Complete authored questions that are still unlinked, with the reason. Images without a digest need the
-- server digest script; the rest link on the next backfill or save.
create function public.question_bank_backfill_pending() returns table(academy_id uuid, assessment_type text, assessment_id uuid,
  question_id uuid, reason text, image_ids uuid[])
language sql stable security definer set search_path = '' as $$
  with assessments as (
    select 'assignment'::text t, a.id from public.assignments a union all select 'exam', e.id from public.exams e
  )
  select c.academy_id, s.t, s.id, c.question_id,
    case when missing.ids <> '{}' then 'image_digest_missing' else 'unlinked' end, missing.ids
  from assessments s
  cross join lateral edra_private.assessment_bank_candidates(s.t, s.id) c
  cross join lateral (
    select coalesce(array_agg(distinct i::uuid), '{}') ids
    from unnest(edra_private.image_tokens(c.prompt) || coalesce((select array_agg(t) from unnest(c.choices) ch, unnest(edra_private.image_tokens(ch)) t), '{}')) i
    where not exists (select 1 from edra_private.question_image_digests d where d.academy_id = c.academy_id and d.image_id = i::uuid)
  ) missing
  where c.complete and not exists (
    select 1 from public.question_bank_assessment_links l where l.assignment_question_id = c.question_id or l.exam_question_id = c.question_id);
$$;

-- Repeatable and non-destructive: links what it can; never edits assessment rows. Returns the remaining count.
create function public.backfill_question_bank_links() returns integer
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select distinct p.assessment_type, p.assessment_id from public.question_bank_backfill_pending() p loop
    perform edra_private.link_assessment_bank(r.assessment_type, r.assessment_id);
  end loop;
  return (select count(*) from public.question_bank_backfill_pending());
end;
$$;
revoke all on function public.question_bank_backfill_pending() from public, anon, authenticated;
revoke all on function public.backfill_question_bank_links() from public, anon, authenticated;
grant execute on function public.question_bank_backfill_pending() to service_role;
grant execute on function public.backfill_question_bank_links() to service_role;

do $$
declare v_remaining integer := public.backfill_question_bank_links();
begin
  raise notice 'question bank backfill: % authored questions remain unlinked (see public.question_bank_backfill_pending())', v_remaining;
end $$;

-- Instructor reads ------------------------------------------------------------------------------------
create function public.is_question_bank_reader(p_academy_id uuid) returns boolean
language sql stable set search_path = '' as $$
  select public.academy_role_for(p_academy_id) is not null;
$$;
revoke all on function public.is_question_bank_reader(uuid) from public, anon;
grant execute on function public.is_question_bank_reader(uuid) to authenticated;

drop policy question_bank_manager_read on public.question_bank_questions;
create policy question_bank_staff_read on public.question_bank_questions for select to authenticated
  using (public.is_academy_manager(academy_id) or (archived_at is null and public.is_question_bank_reader(academy_id)));
drop policy question_bank_collections_manager_read on public.question_bank_collections;
create policy question_bank_collections_staff_read on public.question_bank_collections for select to authenticated
  using (public.is_question_bank_reader(academy_id));
drop policy question_bank_memberships_manager_read on public.question_bank_memberships;
create policy question_bank_memberships_staff_read on public.question_bank_memberships for select to authenticated
  using (public.is_question_bank_reader(academy_id));
drop policy question_bank_question_labels_select_manager on public.question_bank_question_labels;
create policy question_bank_question_labels_staff_read on public.question_bank_question_labels for select to authenticated
  using (public.is_question_bank_reader(academy_id));

create or replace function public.get_question_bank_collections(p_academy_id uuid) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare v_manager boolean := public.is_academy_manager(p_academy_id);
begin
  if not public.is_question_bank_reader(p_academy_id) then raise exception 'forbidden'; end if;
  return jsonb_build_object(
    'total', (select count(*) from public.question_bank_questions q where q.academy_id=p_academy_id and q.archived_at is null),
    'archived', case when v_manager then (select count(*) from public.question_bank_questions q where q.academy_id=p_academy_id and q.archived_at is not null) else 0 end,
    'collections', coalesce((
      select jsonb_agg(jsonb_build_object('id',c.id,'kind',c.kind,'name',c.name,'parentId',c.parent_id,'firstPage',c.first_page,
        'count',(select count(*) from public.question_bank_memberships m join public.question_bank_questions q
          on q.academy_id=m.academy_id and q.id=m.question_id and q.archived_at is null
          where m.academy_id=c.academy_id and m.collection_id=c.id))
        order by c.kind, c.parent_id nulls first, c.first_page nulls first, c.name_key, c.id)
      from public.question_bank_collections c where c.academy_id=p_academy_id
    ),'[]'::jsonb));
end;
$$;

-- Rows gain their origin and report authored images as figures; the archive stays manager-only.
create or replace function public.list_question_bank_questions(p_academy_id uuid, p_collection_id uuid, p_query text, p_offset integer, p_limit integer,
  p_archived boolean default false)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  v_pattern text := '%' || replace(replace(replace(lower(btrim(coalesce(p_query,''))),'\','\\'),'%','\%'),'_','\_') || '%';
begin
  if not public.is_question_bank_reader(p_academy_id) or (coalesce(p_archived,false) and not public.is_academy_manager(p_academy_id)) then
    raise exception 'forbidden';
  end if;
  if p_offset not between 0 and 100000 or p_limit not between 1 and 50 or char_length(coalesce(p_query,'')) > 200 then
    raise exception 'invalid_query';
  end if;
  return (
    with matches as (
      select q.id, q.academy_id, q.lesson_id, q.created_at, q.origin, q.payload->>'prompt' prompt, q.payload->>'printedNumber' printed_number,
        q.payload->'source'->>'file' file, (q.payload->'source'->>'page')::integer page,
        jsonb_array_length(q.payload->'choices') > 0 choice,
        case when jsonb_array_length(q.payload->'choices') > 0 then jsonb_typeof(q.payload->'answer') = 'string'
          else q.payload ? 'modelAnswer' end answered,
        jsonb_array_length(q.payload->'visuals') > 0 or q.search_text like '%{{image:%' figures
      from public.question_bank_questions q
      where q.academy_id=p_academy_id and q.search_text like v_pattern
        and (q.archived_at is not null) = coalesce(p_archived,false)
        and (p_collection_id is null or exists (select 1 from public.question_bank_memberships m
          where m.academy_id=q.academy_id and m.collection_id=p_collection_id and m.question_id=q.id))
    ), page as (
      select * from matches
      order by lower(file), file, page, (substring(printed_number from '[0-9]+'))::numeric nulls last, printed_number, created_at, id
      offset p_offset limit p_limit
    )
    select jsonb_build_object('total',(select count(*) from matches),'rows',coalesce((select jsonb_agg(jsonb_build_object(
      'id',p.id,'lessonId',p.lesson_id,'prompt',p.prompt,'printedNumber',p.printed_number,'file',p.file,'page',p.page,'choice',p.choice,
      'answered',p.answered,'figures',p.figures,'origin',p.origin,
      'collections',coalesce((select jsonb_agg(c.id order by c.kind desc, c.name_key) from public.question_bank_memberships m
        join public.question_bank_collections c on c.academy_id=m.academy_id and c.id=m.collection_id
        where m.academy_id=p.academy_id and m.question_id=p.id and c.kind in ('topic','custom')),'[]'::jsonb),
      'labels',coalesce((select jsonb_agg(l.label_id order by l.created_at, l.label_id) from public.question_bank_question_labels l
        where l.question_id=p.id),'[]'::jsonb)
    ) order by lower(p.file), p.file, p.page, (substring(p.printed_number from '[0-9]+'))::numeric nulls last, p.printed_number, p.created_at, p.id)
    from page p),'[]'::jsonb))
  );
end;
$$;

create or replace function public.get_question_bank_question(p_academy_id uuid, p_id uuid) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
begin
  if not public.is_question_bank_reader(p_academy_id) then raise exception 'forbidden'; end if;
  -- RLS hides archived entries from Instructors, so they read as missing.
  return (select jsonb_build_object('id',q.id,'lessonId',q.lesson_id,'payload',q.payload,'archived',q.archived_at is not null,'origin',q.origin,
    'collections',coalesce((
      select jsonb_agg(c.id order by c.kind,c.name_key) from public.question_bank_memberships m
      join public.question_bank_collections c on c.academy_id=m.academy_id and c.id=m.collection_id
      where m.academy_id=q.academy_id and m.question_id=q.id),'[]'::jsonb),
    'labels',coalesce((select jsonb_agg(l.label_id order by l.created_at, l.label_id) from public.question_bank_question_labels l
      where l.question_id=q.id),'[]'::jsonb))
    from public.question_bank_questions q where q.academy_id=p_academy_id and q.id=p_id);
end;
$$;

commit;
