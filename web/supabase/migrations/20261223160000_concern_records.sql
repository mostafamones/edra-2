-- Concern records: two independent ways to reference academy records in concerns.
--
-- * Message records (`concern_message_records`): any participant attaches up to 10 records to a message they send in a
--   formal concern, a private chat or the Staff room, with or without text and alongside ordinary files. They belong to
--   the message: retries return the original, edits keep them, deletion hides them with the rest of its content.
-- * Concern records (`concern_links`, existing): formal concerns only. Participating management changes them through
--   concern settings (optionally at creation) while the concern is ongoing; settled concerns are read-only. Every change
--   is a `record_linked`/`record_unlinked` history event and a content-free `links` broadcast. Staff rooms and private
--   chats have none.
--
-- Both resolve live for the reader, never from a stored snapshot: the label and details come from the current record in
-- the concern's academy, for an active member of that academy only. A removed record, or one the reader can no longer
-- read, is returned as `{kind, id, label: null}` ("unavailable"). Projections carry academy-local staff metadata only
-- (names, titles, levels, times, scores); never contacts, answers, drafts or parent data.
--
-- Kinds: student (academy student profile; opens its latest annual record), group, session, schedule, assignment, exam,
-- submission (online assignment submission or exam submission), result (an assignment or exam result publication; shows
-- the latest publication for that student) and content_lesson. Retired quizzes are not referenceable.

begin;

-- ---------------------------------------------------------------------------------------------
-- Live projection.

create function edra_private.concern_record_kinds() returns text[]
language sql immutable set search_path = '' as $$
  select array['student','group','session','schedule','assignment','exam','submission','result','content_lesson']
$$;

-- `{kind, id, label, info, at, destination, assessment, student}` for one record of the academy, or null when it does not
-- exist there or the caller is not an active member. `destination` is the id its page/sheet opens (the latest annual
-- record for a student, the assessment for a submission or result); `assessment` names the assessment type.
create function edra_private.concern_record(p_academy_id uuid, p_kind text, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if p_academy_id is null or p_id is null or not public.is_academy_member(p_academy_id) then return null; end if;
  case p_kind
  when 'student' then
    select jsonb_build_object('label', s.full_name, 'info', l.name, 'destination', s.id) into r
    from public.annual_student_records s
    join public.academic_years y on y.id = s.academic_year_id
    left join public.global_levels l on l.id = s.level_id
    where s.academy_id = p_academy_id and s.academy_student_profile_id = p_id
    order by y.start_year desc, s.created_at desc, s.id limit 1;
  when 'group' then
    select jsonb_build_object('label', g.name, 'info', l.name, 'destination', g.id) into r
    from public.groups g left join public.global_levels l on l.id = g.level_id
    where g.academy_id = p_academy_id and g.id = p_id;
  when 'session' then
    select jsonb_build_object('label', s.schedule_title, 'info', coalesce(s.group_name, l.name), 'at', s.started_at, 'destination', s.id) into r
    from public.sessions s left join public.global_levels l on l.id = s.level_id
    where s.academy_id = p_academy_id and s.id = p_id;
  when 'schedule' then
    select jsonb_build_object('label', s.title, 'info', s.location, 'destination', s.id) into r
    from public.schedules s where s.academy_id = p_academy_id and s.id = p_id;
  when 'content_lesson' then
    select jsonb_build_object('label', coalesce(nullif(btrim(c.draft->>'title'), ''), 'Untitled lesson'), 'info', c.state, 'destination', c.id) into r
    from public.content_lessons c where c.academy_id = p_academy_id and c.id = p_id;
  when 'assignment' then
    select jsonb_build_object('label', x.title, 'info', l.name, 'at', x.due_at, 'destination', x.id, 'assessment', 'assignment') into r
    from public.assignments x left join public.global_levels l on l.id = x.level_id
    where x.academy_id = p_academy_id and x.id = p_id;
  when 'exam' then
    select jsonb_build_object('label', x.title, 'info', l.name, 'at', x.opens_at, 'destination', x.id, 'assessment', 'exam') into r
    from public.exams x left join public.global_levels l on l.id = x.level_id
    where x.academy_id = p_academy_id and x.id = p_id;
  when 'submission' then
    select jsonb_build_object('label', x.title, 'info', s.full_name, 'at', o.submitted_at, 'destination', x.id,
        'assessment', 'assignment', 'student', s.id) into r
    from public.assignment_online_submissions o
    join public.assignments x on x.id = o.assignment_id and x.academy_id = p_academy_id
    join public.annual_student_records s on s.id = o.record_id and s.academy_id = p_academy_id
    where o.id = p_id;
    if r is null then
      select jsonb_build_object('label', x.title, 'info', s.full_name, 'at', e.submitted_at, 'destination', x.id,
          'assessment', 'exam', 'student', s.id) into r
      from public.exam_submissions e
      join public.exams x on x.id = e.exam_id and x.academy_id = p_academy_id
      join public.annual_student_records s on s.id = e.annual_student_record_id and s.academy_id = p_academy_id
      where e.academy_id = p_academy_id and e.id = p_id;
    end if;
  when 'result' then
    -- Any revision identifies the student's result; the current (latest) publication is shown.
    select jsonb_build_object('label', x.title, 'info', concat_ws(' · ', s.full_name, trim_scale(latest.total) || ' / ' || trim_scale(latest.max_score)),
        'at', latest.published_at, 'destination', x.id, 'assessment', 'assignment', 'student', s.id) into r
    from public.assignment_result_publications p
    join public.assignments x on x.id = p.assignment_id and x.academy_id = p_academy_id
    join public.annual_student_records s on s.id = p.annual_student_record_id and s.academy_id = p_academy_id
    cross join lateral (select q.total, q.max_score, q.published_at from public.assignment_result_publications q
      where q.assignment_id = p.assignment_id and q.annual_student_record_id = p.annual_student_record_id
      order by q.revision desc limit 1) latest
    where p.academy_id = p_academy_id and p.id = p_id;
    if r is null then
      select jsonb_build_object('label', x.title, 'info', concat_ws(' · ', s.full_name, trim_scale(latest.total) || ' / ' || trim_scale(latest.max_score)),
          'at', latest.published_at, 'destination', x.id, 'assessment', 'exam', 'student', s.id) into r
      from public.exam_result_publications p
      join public.exams x on x.id = p.exam_id and x.academy_id = p_academy_id
      join public.annual_student_records s on s.id = p.annual_student_record_id and s.academy_id = p_academy_id
      cross join lateral (select q.total, q.max_score, q.published_at from public.exam_result_publications q
        where q.exam_id = p.exam_id and q.annual_student_record_id = p.annual_student_record_id
        order by q.revision desc limit 1) latest
      where p.academy_id = p_academy_id and p.id = p_id;
    end if;
  else
    return null;
  end case;
  return case when r is null then null else jsonb_build_object('kind', p_kind, 'id', p_id) || r end;
end $$;

-- What a reader receives for a stored reference: the live record, or the unavailable placeholder.
create function edra_private.concern_record_json(p_academy_id uuid, p_kind text, p_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(edra_private.concern_record(p_academy_id, p_kind, p_id), jsonb_build_object('kind', p_kind, 'id', p_id, 'label', null));
$$;

-- Normalises `[{kind, id}]` input: an array of at most `p_max` distinct, well-formed references. Anything else fails.
create function edra_private.concern_record_refs(p_refs jsonb, p_max integer)
returns table(ordinal integer, kind text, id uuid) language plpgsql immutable set search_path = '' as $$
declare item jsonb; n integer := 0;
begin
  if p_refs is null then return; end if;
  if jsonb_typeof(p_refs) <> 'array' or jsonb_array_length(p_refs) > p_max then perform edra_private.concern_fail('validation'); end if;
  for item in select value from jsonb_array_elements(p_refs) loop
    if jsonb_typeof(item) <> 'object' or jsonb_typeof(item->'kind') <> 'string' or jsonb_typeof(item->'id') <> 'string'
      or not (item->>'kind' = any(edra_private.concern_record_kinds()))
      or item->>'id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      perform edra_private.concern_fail('validation');
    end if;
    ordinal := n; kind := item->>'kind'; id := (item->>'id')::uuid; n := n + 1;
    return next;
  end loop;
end $$;

revoke all on function edra_private.concern_record_kinds(), edra_private.concern_record(uuid, text, uuid),
  edra_private.concern_record_json(uuid, text, uuid), edra_private.concern_record_refs(jsonb, integer)
  from public, anon, authenticated;

-- Up to 20 records of one kind whose name contains the query, as live projections. 'assessment' searches assignments
-- and exams together. Submissions and results also match the student's name; results list each student's latest.
create function edra_private.concern_record_candidates(p_academy_id uuid, p_kind text, p_query text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare pattern text := '%' || replace(replace(replace(coalesce(btrim(p_query), ''), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  picked jsonb;
begin
  if not public.is_academy_member(p_academy_id) then return '[]'::jsonb; end if;
  case p_kind
  when 'student' then
    select jsonb_agg(edra_private.concern_record(p_academy_id, 'student', c.profile) order by c.archived, c.full_name, c.profile) into picked
    from (select s.profile, s.full_name, s.archived_at is not null as archived from (
        select distinct on (r.academy_student_profile_id) r.academy_student_profile_id as profile, r.full_name, r.archived_at
        from public.annual_student_records r join public.academic_years y on y.id = r.academic_year_id
        where r.academy_id = p_academy_id
        order by r.academy_student_profile_id, y.start_year desc, r.created_at desc, r.id) s
      where s.full_name ilike pattern order by s.archived_at is not null, s.full_name, s.profile limit 20) c;
  when 'group' then
    select jsonb_agg(edra_private.concern_record(p_academy_id, 'group', c.id) order by c.archived, c.name, c.id) into picked
    from (select g.id, g.name, g.archived_at is not null as archived from public.groups g
      where g.academy_id = p_academy_id and g.name ilike pattern order by g.archived_at is not null, g.name, g.id limit 20) c;
  when 'session' then
    select jsonb_agg(edra_private.concern_record(p_academy_id, 'session', c.id) order by c.started_at desc, c.id) into picked
    from (select s.id, s.started_at from public.sessions s
      where s.academy_id = p_academy_id and concat_ws(' ', s.schedule_title, s.group_name) ilike pattern
      order by s.started_at desc, s.id limit 20) c;
  when 'schedule' then
    select jsonb_agg(edra_private.concern_record(p_academy_id, 'schedule', c.id) order by c.archived, c.title, c.id) into picked
    from (select s.id, s.title, s.archived_at is not null as archived from public.schedules s
      where s.academy_id = p_academy_id and s.title ilike pattern order by s.archived_at is not null, s.title, s.id limit 20) c;
  when 'content_lesson' then
    select jsonb_agg(edra_private.concern_record(p_academy_id, 'content_lesson', c.id) order by c.archived, c.updated_at desc, c.id) into picked
    from (select l.id, l.updated_at, l.state = 'archived' as archived from public.content_lessons l
      where l.academy_id = p_academy_id and coalesce(l.draft->>'title', '') ilike pattern
      order by l.state = 'archived', l.updated_at desc, l.id limit 20) c;
  when 'assessment' then
    select jsonb_agg(edra_private.concern_record(p_academy_id, c.kind, c.id) order by c.archived, c.created_at desc, c.id) into picked
    from (select a.kind, a.id, a.created_at, a.archived from (
        select 'assignment'::text as kind, x.id, x.created_at, x.archived_at is not null as archived from public.assignments x
          where x.academy_id = p_academy_id and x.title ilike pattern
        union all
        select 'exam', x.id, x.created_at, x.archived_at is not null from public.exams x
          where x.academy_id = p_academy_id and x.title ilike pattern) a
      order by a.archived, a.created_at desc, a.id limit 20) c;
  when 'submission' then
    select jsonb_agg(edra_private.concern_record(p_academy_id, 'submission', c.id) order by c.submitted_at desc, c.id) into picked
    from (select a.id, a.submitted_at from (
        select o.id, o.submitted_at from public.assignment_online_submissions o
          join public.assignments x on x.id = o.assignment_id and x.academy_id = p_academy_id
          join public.annual_student_records s on s.id = o.record_id and s.academy_id = p_academy_id
          where concat_ws(' ', x.title, s.full_name) ilike pattern
        union all
        select e.id, e.submitted_at from public.exam_submissions e
          join public.exams x on x.id = e.exam_id and x.academy_id = p_academy_id
          join public.annual_student_records s on s.id = e.annual_student_record_id and s.academy_id = p_academy_id
          where e.academy_id = p_academy_id and concat_ws(' ', x.title, s.full_name) ilike pattern) a
      order by a.submitted_at desc, a.id limit 20) c;
  when 'result' then
    select jsonb_agg(edra_private.concern_record(p_academy_id, 'result', c.id) order by c.published_at desc, c.id) into picked
    from (select a.id, a.published_at from (
        select * from (select distinct on (p.assignment_id, p.annual_student_record_id) p.id, p.published_at
          from public.assignment_result_publications p
          join public.assignments x on x.id = p.assignment_id and x.academy_id = p_academy_id
          join public.annual_student_records s on s.id = p.annual_student_record_id and s.academy_id = p_academy_id
          where p.academy_id = p_academy_id and concat_ws(' ', x.title, s.full_name) ilike pattern
          order by p.assignment_id, p.annual_student_record_id, p.revision desc) latest_assignment
        union all
        select * from (select distinct on (p.exam_id, p.annual_student_record_id) p.id, p.published_at
          from public.exam_result_publications p
          join public.exams x on x.id = p.exam_id and x.academy_id = p_academy_id
          join public.annual_student_records s on s.id = p.annual_student_record_id and s.academy_id = p_academy_id
          where p.academy_id = p_academy_id and concat_ws(' ', x.title, s.full_name) ilike pattern
          order by p.exam_id, p.annual_student_record_id, p.revision desc) latest_exam) a
      order by a.published_at desc, a.id limit 20) c;
  else
    perform edra_private.concern_fail('validation');
  end case;
  return coalesce(picked, '[]'::jsonb);
end $$;
revoke all on function edra_private.concern_record_candidates(uuid, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Message records.

create table public.concern_message_records (
  academy_id uuid not null,
  message_id uuid not null references public.concern_messages(id),
  position smallint not null check (position between 0 and 9),
  kind text not null check (kind in ('student','group','session','schedule','assignment','exam','submission','result','content_lesson')),
  entity_id uuid not null,
  primary key (message_id, position),
  unique (message_id, kind, entity_id)
);
alter table public.concern_message_records enable row level security;
revoke all on public.concern_message_records from public, anon, authenticated;
grant all on public.concern_message_records to service_role;
-- No browser policies: records reach clients only inside message JSON, resolved for the reader.

-- A live message's attachments and records, or null. Never describes deleted messages. `records` is present only when
-- the message has records; `count` is then the attachment count and may be 0.
create or replace function edra_private.concern_media_summary(p_message_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when a.n > 0 or r.n > 0 then
      jsonb_build_object('count', a.n, 'voice', a.voice, 'seconds', a.seconds)
      || case when r.n > 0 then jsonb_build_object('records', r.n) else '{}'::jsonb end end
  from public.concern_messages m
  cross join lateral (select count(*) as n, coalesce(bool_or(x.kind = 'voice'), false) as voice,
      max(x.duration_seconds) filter (where x.kind = 'voice') as seconds
    from public.concern_attachments x where x.message_id = m.id and x.state = 'bound') a
  cross join lateral (select count(*) as n from public.concern_message_records x where x.message_id = m.id) r
  where m.id = p_message_id and m.deleted_at is null;
$$;

create or replace function edra_private.concern_message_json(m public.concern_messages)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', m.id, 'concernId', m.concern_id, 'seq', m.seq, 'revision', m.revision,
    'authorId', m.author_id, 'authorName', (select full_name from public.profiles where id = m.author_id),
    'body', m.body, 'mentions', to_jsonb(m.mentions),
    'createdAt', m.created_at, 'editedAt', m.edited_at, 'deletedAt', m.deleted_at,
    'replyTo', (select jsonb_build_object('id', r.id, 'seq', r.seq, 'authorId', r.author_id,
        'authorName', (select full_name from public.profiles where id = r.author_id),
        'body', r.body, 'deleted', r.deleted_at is not null, 'media', edra_private.concern_media_summary(r.id))
      from public.concern_messages r where r.concern_id = m.concern_id and r.id = m.reply_to_id),
    'reactions', coalesce((select jsonb_agg(jsonb_build_object('emoji', x.emoji, 'userIds', x.users) order by x.first, x.emoji)
      from (select emoji, jsonb_agg(user_id order by created_at, user_id) users, min(created_at) first
            from public.concern_reactions where message_id = m.id group by emoji) x), '[]'::jsonb),
    'records', case when m.deleted_at is not null then '[]'::jsonb else coalesce((
      select jsonb_agg(edra_private.concern_record_json(m.academy_id, r.kind, r.entity_id) order by r.position)
      from public.concern_message_records r where r.message_id = m.id), '[]'::jsonb) end,
    'attachments', case when m.deleted_at is not null then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'contentType', a.content_type, 'bytes', a.bytes,
          'kind', a.kind, 'durationSeconds', a.duration_seconds) order by a.position)
      from public.concern_attachments a where a.message_id = m.id and a.state = 'bound'), '[]'::jsonb) end);
$$;

-- Appends one message to a concern the caller has already locked and may write. Text, media, records or any mix;
-- attachments must be the caller's own verified, unbound uploads in this concern, and every record must currently exist
-- in the concern's academy.
create function edra_private.post_concern_message(item public.concerns, p_message_id uuid, p_body text,
  p_reply_to_id uuid, p_mentions uuid[], p_attachment_ids uuid[], p_records jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare msg public.concern_messages; clean uuid[]; next_seq bigint; media uuid[] := coalesce(p_attachment_ids, '{}');
  bound integer; refs integer; kinds text[]; ids uuid[];
begin
  if p_message_id is null then perform edra_private.concern_fail('validation'); end if;
  if cardinality(media) > 10 then perform edra_private.concern_fail('attachment_limit'); end if;
  if exists (select 1 from unnest(media) x where x is null)
    or cardinality(media) <> (select count(distinct x) from unnest(media) x) then
    perform edra_private.concern_fail('validation');
  end if;
  select coalesce(array_agg(x.kind order by x.ordinal), '{}'), coalesce(array_agg(x.id order by x.ordinal), '{}')
    into kinds, ids from edra_private.concern_record_refs(p_records, 10) x;
  refs := cardinality(ids);
  if refs <> (select count(distinct (k, i)) from unnest(kinds, ids) u(k, i)) then perform edra_private.concern_fail('validation'); end if;
  if p_body is not null or (cardinality(media) = 0 and refs = 0) then perform edra_private.check_concern_body(p_body); end if;
  if exists (select 1 from unnest(kinds, ids) u(k, i) where edra_private.concern_record(item.academy_id, u.k, u.i) is null) then
    perform edra_private.concern_fail('record_unavailable');
  end if;
  if p_reply_to_id is not null and not exists (select 1 from public.concern_messages
      where concern_id = item.id and id = p_reply_to_id and deleted_at is null) then
    perform edra_private.concern_fail('reply_unavailable');
  end if;
  clean := edra_private.concern_mentions(item.id, p_mentions);
  -- Lock the attachments in id order: racing sends (same concern lock) and expiry (skip locked) cannot share them.
  perform 1 from public.concern_attachments where id = any(media) order by id for update;
  select count(*) into bound from public.concern_attachments
    where id = any(media) and concern_id = item.id and academy_id = item.academy_id
      and uploader_id = auth.uid() and state = 'ready';
  if bound <> cardinality(media) then perform edra_private.concern_fail('attachment_unavailable'); end if;
  select coalesce(max(seq), 0) + 1 into next_seq from public.concern_messages where concern_id = item.id;
  insert into public.concern_messages (id, academy_id, concern_id, seq, revision, author_id, body, reply_to_id, mentions)
    values (p_message_id, item.academy_id, item.id, next_seq, nextval('public.concern_revision_seq'),
      auth.uid(), p_body, p_reply_to_id, clean)
    returning * into msg;
  update public.concern_attachments a set state = 'bound', message_id = msg.id, position = o.ordinality - 1
    from unnest(media) with ordinality o(id, ordinality) where a.id = o.id;
  insert into public.concern_message_records (academy_id, message_id, position, kind, entity_id)
    select item.academy_id, msg.id, u.n - 1, u.k, u.i from unnest(kinds, ids) with ordinality u(k, i, n);
  update public.concerns set updated_at = msg.created_at where id = item.id;
  -- The author has seen their own message.
  update public.concern_participants set last_read_seq = next_seq, read_at = msg.created_at
    where concern_id = item.id and user_id = auth.uid();
  -- Ids and kinds only: notification previews read the current message, its live media and records.
  insert into public.concern_events (academy_id, concern_id, actor_id, kind, subject_id, detail)
    values (item.academy_id, item.id, auth.uid(), 'message_sent', msg.id,
      jsonb_build_object('seq', msg.seq, 'mentions', to_jsonb(clean), 'attachments', to_jsonb(media),
        'voice', exists (select 1 from public.concern_attachments where message_id = msg.id and kind = 'voice'),
        'records', refs));
  return edra_private.concern_message_json(msg);
end $$;

-- Text and media posts keep their behaviour: no records.
create or replace function edra_private.post_concern_message(item public.concerns, p_message_id uuid, p_body text,
  p_reply_to_id uuid, p_mentions uuid[], p_attachment_ids uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  return edra_private.post_concern_message(item, p_message_id, p_body, p_reply_to_id, p_mentions, p_attachment_ids, '[]'::jsonb);
end $$;
revoke all on function edra_private.post_concern_message(public.concerns, uuid, text, uuid, uuid[], uuid[], jsonb)
  from public, anon, authenticated;

-- Sends gain records. One signature, so existing named calls keep resolving; records default to none.
drop function public.send_concern_message(uuid, uuid, uuid, text, uuid, uuid[], uuid[]);
create function public.send_concern_message(p_academy_id uuid, p_concern_id uuid, p_message_id uuid,
  p_body text, p_reply_to_id uuid default null, p_mentions uuid[] default '{}', p_attachment_ids uuid[] default '{}',
  p_records jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare item public.concerns; msg public.concern_messages;
begin
  item := edra_private.require_concern(p_academy_id, p_concern_id);
  select * into msg from public.concern_messages where id = p_message_id;
  if found then
    -- A retry returns the original, even if it was since deleted or the concern settled.
    if msg.concern_id <> p_concern_id or msg.author_id <> auth.uid() then perform edra_private.concern_fail('conflict'); end if;
    return edra_private.concern_message_json(msg);
  end if;
  if item.status <> 'ongoing' then raise exception 'concern_settled' using errcode = '55000'; end if;
  return edra_private.post_concern_message(item, p_message_id, p_body, p_reply_to_id, p_mentions, p_attachment_ids, p_records);
end $$;
revoke all on function public.send_concern_message(uuid, uuid, uuid, text, uuid, uuid[], uuid[], jsonb) from public, anon;
grant execute on function public.send_concern_message(uuid, uuid, uuid, text, uuid, uuid[], uuid[], jsonb) to authenticated;

-- Text edits keep bound media and records. A message with media or records may have its text cleared.
create or replace function public.edit_concern_message(p_academy_id uuid, p_concern_id uuid, p_message_id uuid,
  p_body text, p_mentions uuid[] default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare item public.concerns; msg public.concern_messages; clean uuid[];
begin
  item := edra_private.require_concern(p_academy_id, p_concern_id, true);
  select * into msg from public.concern_messages where concern_id = p_concern_id and id = p_message_id;
  if not found then perform edra_private.concern_fail('message_not_found'); end if;
  if msg.author_id <> auth.uid() then raise exception 'forbidden' using errcode = '42501'; end if;
  if msg.deleted_at is not null then perform edra_private.concern_fail('message_deleted'); end if;
  if p_body is not null or not (exists (select 1 from public.concern_attachments where message_id = msg.id and state = 'bound')
      or exists (select 1 from public.concern_message_records where message_id = msg.id)) then
    perform edra_private.check_concern_body(p_body);
  end if;
  clean := edra_private.concern_mentions(p_concern_id, p_mentions);
  -- An identical retry succeeds even after the window closes.
  if msg.body is not distinct from p_body and msg.mentions = clean then return edra_private.concern_message_json(msg); end if;
  if clock_timestamp() > msg.created_at + interval '300 seconds' then perform edra_private.concern_fail('edit_expired'); end if;
  update public.concern_messages set body = p_body, mentions = clean, edited_at = clock_timestamp(),
    revision = nextval('public.concern_revision_seq')
    where id = msg.id returning * into msg;
  insert into public.concern_events (academy_id, concern_id, actor_id, kind, subject_id, detail)
    values (item.academy_id, item.id, auth.uid(), 'message_edited', msg.id,
      jsonb_build_object('seq', msg.seq, 'mentions', to_jsonb(clean)));
  return edra_private.concern_message_json(msg);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Concern records (formal concerns only).

alter table public.concern_links drop constraint concern_links_kind_check;
alter table public.concern_links add constraint concern_links_kind_check check (kind in
  ('student','group','session','schedule','assignment','exam','submission','result','content_lesson'));

alter table public.concern_events drop constraint concern_events_kind_check;
alter table public.concern_events add constraint concern_events_kind_check check (kind in ('created','participant_added',
  'participant_removed','owner_recovered','settled','reopened','renamed','message_sent','message_edited','message_deleted',
  'reaction_changed','read_updated','record_linked','record_unlinked'));

create or replace function edra_private.concern_links_json(p_academy_id uuid, p_concern_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(edra_private.concern_record_json(l.academy_id, l.kind, l.entity_id)
    order by l.created_at, l.kind, l.entity_id), '[]'::jsonb)
  from public.concern_links l join public.concerns c on c.id = l.concern_id
  where l.academy_id = p_academy_id and l.concern_id = p_concern_id and not c.staff_room and c.direct_key is null;
$$;

-- Content-free hint: current participants refetch the concern's records (and history).
create function edra_private.notify_concern_links(p_academy_id uuid, p_concern_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare recipient uuid;
begin
  for recipient in select * from edra_private.concern_recipients(p_academy_id, p_concern_id) loop
    perform realtime.send('{}'::jsonb, 'links', 'concern:' || p_academy_id || ':' || p_concern_id || ':' || recipient, true);
  end loop;
end $$;
revoke all on function edra_private.notify_concern_links(uuid, uuid) from public, anon, authenticated;

-- Participating management, ongoing formal concerns only. Removes, then adds, in one transaction: adding an existing
-- record or removing a missing one changes nothing, so retries are safe. Each change is a history event. At most 50.
create function public.update_concern_links(p_academy_id uuid, p_concern_id uuid, p_add jsonb, p_remove jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare item public.concerns; actor uuid := auth.uid(); r record; changed boolean := false;
begin
  item := edra_private.require_concern(p_academy_id, p_concern_id, true);
  perform edra_private.require_concern_manager(p_academy_id);
  if item.staff_room or item.direct_key is not null then perform edra_private.concern_fail('not_permitted'); end if;
  for r in select x.kind, x.id from edra_private.concern_record_refs(p_remove, 50) x loop
    delete from public.concern_links where concern_id = item.id and kind = r.kind and entity_id = r.id;
    if found then
      changed := true;
      insert into public.concern_events (academy_id, concern_id, actor_id, kind, detail)
        values (p_academy_id, item.id, actor, 'record_unlinked', jsonb_build_object('recordKind', r.kind, 'recordId', r.id));
    end if;
  end loop;
  for r in select x.kind, x.id from edra_private.concern_record_refs(p_add, 50) x order by x.ordinal loop
    if exists (select 1 from public.concern_links where concern_id = item.id and kind = r.kind and entity_id = r.id) then continue; end if;
    if edra_private.concern_record(p_academy_id, r.kind, r.id) is null then perform edra_private.concern_fail('record_unavailable'); end if;
    if (select count(*) from public.concern_links where concern_id = item.id) >= 50 then perform edra_private.concern_fail('validation'); end if;
    insert into public.concern_links (academy_id, concern_id, kind, entity_id, created_by) values (p_academy_id, item.id, r.kind, r.id, actor);
    changed := true;
    insert into public.concern_events (academy_id, concern_id, actor_id, kind, detail)
      values (p_academy_id, item.id, actor, 'record_linked', jsonb_build_object('recordKind', r.kind, 'recordId', r.id));
  end loop;
  if changed then perform edra_private.notify_concern_links(p_academy_id, item.id); end if;
  return edra_private.concern_links_json(p_academy_id, item.id);
end $$;

-- The existing single-record commands now follow the same rule.
create or replace function public.link_concern_entity(p_academy_id uuid, p_concern_id uuid, p_kind text, p_entity_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  return public.update_concern_links(p_academy_id, p_concern_id, jsonb_build_array(jsonb_build_object('kind', p_kind, 'id', p_entity_id)), '[]'::jsonb);
end $$;

create or replace function public.unlink_concern_entity(p_academy_id uuid, p_concern_id uuid, p_kind text, p_entity_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  return public.update_concern_links(p_academy_id, p_concern_id, '[]'::jsonb, jsonb_build_array(jsonb_build_object('kind', p_kind, 'id', p_entity_id)));
end $$;

-- Records to pick for a message (any participant) or a concern (no concern yet: management creating one). Already
-- chosen records are filtered by the caller.
create or replace function public.concern_link_candidates(p_academy_id uuid, p_concern_id uuid, p_kind text, p_query text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if p_concern_id is null then
    if auth.uid() is null or not public.is_academy_manager(p_academy_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  else
    perform edra_private.require_concern_read(p_academy_id, p_concern_id);
  end if;
  if p_kind is null or not (p_kind = any(edra_private.concern_record_kinds() || 'assessment'::text)) or p_kind in ('assignment', 'exam')
    or char_length(coalesce(p_query, '')) > 200 then
    perform edra_private.concern_fail('validation');
  end if;
  return edra_private.concern_record_candidates(p_academy_id, p_kind, p_query);
end $$;

-- Creation with concern records: the existing creation, then the records, in one transaction. A retry of an existing
-- concern returns the original and never re-adds records removed since.
create function public.create_concern_with_records(p_academy_id uuid, p_concern_id uuid, p_message_id uuid, p_title text,
  p_body text, p_participant_ids uuid[], p_whole_team boolean, p_mentions uuid[], p_records jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare result jsonb; existed boolean;
begin
  perform 1 from edra_private.concern_record_refs(p_records, 50);
  existed := exists (select 1 from public.concerns where id = p_concern_id);
  result := public.create_concern(p_academy_id, p_concern_id, p_message_id, p_title, p_body, p_participant_ids, p_whole_team, p_mentions);
  if not existed and jsonb_array_length(coalesce(p_records, '[]'::jsonb)) > 0 then
    perform public.update_concern_links(p_academy_id, p_concern_id, p_records, '[]'::jsonb);
  end if;
  return result;
end $$;

-- History gains record changes. `record` is the live record (or unavailable placeholder) for those entries.
create or replace function public.concern_history(p_academy_id uuid, p_concern_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform edra_private.require_concern_read(p_academy_id, p_concern_id);
  return coalesce((select jsonb_agg(entry order by at, id) from (
    select e.occurred_at as at, e.id, jsonb_build_object('id', e.id, 'kind', e.kind, 'occurredAt', e.occurred_at,
        'actorId', e.actor_id, 'actorName', (select full_name from public.profiles where id = e.actor_id),
        'subjectId', e.subject_id, 'subjectName', (select full_name from public.profiles where id = e.subject_id),
        'note', coalesce(e.detail->>'outcome', e.detail->>'reason', e.detail->>'title'),
        'record', case when e.kind in ('record_linked', 'record_unlinked')
          then edra_private.concern_record_json(e.academy_id, e.detail->>'recordKind', (e.detail->>'recordId')::uuid) end) as entry
    from public.concern_events e
    where e.academy_id = p_academy_id and e.concern_id = p_concern_id
      and e.kind in ('created', 'participant_added', 'participant_removed', 'owner_recovered', 'settled', 'reopened', 'renamed',
        'record_linked', 'record_unlinked')
    order by e.occurred_at desc, e.id desc) h), '[]'::jsonb);
end $$;

revoke all on function public.update_concern_links(uuid, uuid, jsonb, jsonb),
  public.create_concern_with_records(uuid, uuid, uuid, text, text, uuid[], boolean, uuid[], jsonb) from public, anon;
grant execute on function public.update_concern_links(uuid, uuid, jsonb, jsonb),
  public.create_concern_with_records(uuid, uuid, uuid, text, text, uuid[], boolean, uuid[], jsonb) to authenticated;

-- Replaced by edra_private.concern_record; nothing else reads it.
drop function edra_private.concern_linkables(uuid, text);

commit;
