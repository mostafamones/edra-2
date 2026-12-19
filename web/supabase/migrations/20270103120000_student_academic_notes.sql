-- Student academic notes integration: shared read state, latest explicitly shared student version,
-- private-edit isolation, retraction removal, authorized subject links, unified Notifications -> Notes
-- inbox, Profile -> Academic notes history, and global student search.
--
-- Preserves all existing staff academic note creation, history, and parent report functions unchanged.
begin;

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Additive student-sharing lifecycle columns on edra_private.academic_notes.
--    Existing inserts from save_academic_note keep working untouched:
--    - student_shared_body NULL falls back to body (initial shared text)
--    - student_shared_records NULL falls back to records (initial shared links)
--    - student_shared_version defaults to 1 (> 1 or non-null student_shared_at indicates an explicit update)
--    - student_retracted_at NULL means active; non-null removes the note from student lists, search & deep links.

alter table edra_private.academic_notes
  add column if not exists student_read_at timestamptz,
  add column if not exists student_shared_body text
    check (student_shared_body is null or (char_length(student_shared_body) between 1 and 5000 and student_shared_body ~ '[^[:space:]]')),
  add column if not exists student_shared_records jsonb
    check (student_shared_records is null or (jsonb_typeof(student_shared_records) = 'array' and jsonb_array_length(student_shared_records) <= 10)),
  add column if not exists student_shared_at timestamptz,
  add column if not exists student_shared_version integer not null default 1 check (student_shared_version >= 1),
  add column if not exists student_retracted_at timestamptz;

create index if not exists academic_notes_student_visible_idx
  on edra_private.academic_notes (student_id, created_at desc, id desc)
  where student_visible and student_retracted_at is null;

create index if not exists academic_notes_student_unread_idx
  on edra_private.academic_notes (student_id)
  where student_visible and student_retracted_at is null and student_read_at is null;

-- Keep the shared portal/report projection aligned with student retraction & shared-version isolation.
create or replace function edra_private.shared_notes(p_student uuid, p_parent boolean, p_offset int)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', n.id,
    'author', n.author_name,
    'created', n.created_at,
    'body', case when p_parent then n.body else coalesce(n.student_shared_body, n.body) end,
    'records', coalesce((
      select jsonb_agg(r - 'id')
      from jsonb_array_elements(case when p_parent then n.records else coalesce(n.student_shared_records, n.records) end) r
    ), '[]'::jsonb)
  ) order by n.created_at desc, n.id desc), '[]'::jsonb)
  from (
    select *
    from edra_private.academic_notes
    where student_id = p_student
      and case
        when p_parent then parent_visible
        else student_visible and student_retracted_at is null
      end
    order by created_at desc, id desc
    limit 10 offset p_offset
  ) n;
$$;
revoke all on function edra_private.shared_notes(uuid, boolean, int) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- 2. Private helper: recheck current student authority for attached academic-note records.
--    Only returns links the student is currently authorized to open. Unauthorized/unavailable records are omitted
--    and never expose internal IDs or grant access to the underlying record.

create function edra_private.student_academic_note_links(
  p_academy_id uuid,
  p_record public.annual_student_records,
  p_records jsonb
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_asp public.academy_student_profiles;
  v_year public.academic_years;
  v_active_learning boolean := false;
  v_item jsonb;
  v_kind text;
  v_ref uuid;
  v_label text;
  v_detail jsonb;
  v_out jsonb := '[]'::jsonb;
  v_has_result boolean;
begin
  if p_record.id is null or p_records is null or jsonb_typeof(p_records) <> 'array' then
    return v_out;
  end if;

  select * into v_asp
  from public.academy_student_profiles
  where id = p_record.academy_student_profile_id;

  select * into v_year
  from public.academic_years
  where id = p_record.academic_year_id and academy_id = p_academy_id and closed_at is null;

  if not found or v_asp.id is null then
    return v_out;
  end if;

  v_active_learning :=
    v_year.student_learning_started_at is not null
    and not edra_private.student_access_suspended(p_record, v_asp)
    and edra_private.offering_available(p_record.academy_id, p_record.level_id, p_record.track_id);

  for v_item in select value from jsonb_array_elements(p_records) loop
    v_kind := v_item->>'kind';
    v_label := coalesce(nullif(btrim(v_item->>'label'), ''), 'Linked item');
    begin
      v_ref := (v_item->>'id')::uuid;
    exception when others then
      continue;
    end;
    if v_ref is null then
      continue;
    end if;

    if v_kind = 'session' then
      if p_record.participation_type = 'in_person' then
        begin
          v_detail := public.list_my_student_attendance(p_academy_id, '30_days', v_ref, null, null);
        exception when others then
          v_detail := null;
        end;
        if v_detail is not null then
          v_out := v_out || jsonb_build_array(jsonb_build_object(
            'kind', 'session',
            'label', coalesce(nullif(btrim(v_detail->>'title'), ''), v_label),
            'target', jsonb_build_object(
              'kind', 'session',
              'academyId', p_academy_id,
              'sessionId', v_ref,
              'startsAt', v_detail->>'startsAt',
              'endsAt', v_detail->>'endsAt',
              'location', v_detail->>'location'
            )
          ));
        end if;
      end if;

    elsif v_kind = 'assignment' then
      if v_active_learning and exists (
        select 1
        from public.assignments x
        left join public.assignment_recipients ar
          on ar.assignment_id = x.id and ar.annual_student_record_id = p_record.id
        where x.id = v_ref
          and x.academy_id = p_academy_id
          and x.academic_year_id = p_record.academic_year_id
          and x.state <> 'archived'
          and edra_private.assignment_ready(x.id)
          and (edra_private.assignment_matches_record(x, p_record) or ar.annual_student_record_id is not null)
          and not exists (
            select 1
            from public.content_lessons u
            join public.content_programs p on p.id = u.program_id
            where u.id = edra_private.assignment_lesson(x.id)
              and (
                p.academic_year_id <> p_record.academic_year_id
                or p.level_id <> p_record.level_id
                or (p.track_id is not null and p.track_id is distinct from p_record.track_id)
                or coalesce(edra_private.learning_state(p_record.id, u.id)->>'status', '') not in ('active', 'expired')
              )
          )
      ) then
        v_out := v_out || jsonb_build_array(jsonb_build_object(
          'kind', 'assignment',
          'label', v_label,
          'target', jsonb_build_object(
            'kind', 'assignment',
            'academyId', p_academy_id,
            'assignmentId', v_ref
          )
        ));
      else
        select exists (
          select 1
          from public.assignment_result_publications pub
          where pub.academy_id = p_academy_id
            and pub.assignment_id = v_ref
            and pub.annual_student_record_id = p_record.id
        ) into v_has_result;
        if v_has_result then
          v_out := v_out || jsonb_build_array(jsonb_build_object(
            'kind', 'result',
            'label', v_label,
            'target', jsonb_build_object(
              'kind', 'result',
              'academyId', p_academy_id
            )
          ));
        end if;
      end if;

    elsif v_kind = 'exam' then
      if v_active_learning and exists (
        select 1
        from public.exams z
        left join public.exam_work w
          on w.exam_id = z.id and w.annual_student_record_id = p_record.id
        where z.id = v_ref
          and z.academy_id = p_academy_id
          and z.academic_year_id = p_record.academic_year_id
          and z.archived_at is null
          and (
            w.annual_student_record_id is not null
            or edra_private.my_exam_discoverable(z, edra_private.exam_phase(z, clock_timestamp()), p_record.id)
          )
      ) then
        v_out := v_out || jsonb_build_array(jsonb_build_object(
          'kind', 'exam',
          'label', v_label,
          'target', jsonb_build_object(
            'kind', 'exam',
            'academyId', p_academy_id,
            'examId', v_ref
          )
        ));
      else
        select exists (
          select 1
          from public.exam_result_publications pub
          where pub.academy_id = p_academy_id
            and pub.exam_id = v_ref
            and pub.annual_student_record_id = p_record.id
        ) into v_has_result;
        if v_has_result then
          v_out := v_out || jsonb_build_array(jsonb_build_object(
            'kind', 'result',
            'label', v_label,
            'target', jsonb_build_object(
              'kind', 'result',
              'academyId', p_academy_id
            )
          ));
        end if;
      end if;

    elsif v_kind = 'content_lesson' then
      if v_active_learning and exists (
        select 1
        from public.content_lessons l
        join public.content_programs p on p.id = l.program_id
        where l.id = v_ref
          and l.academy_id = p_academy_id
          and l.state = 'published'
          and p.academic_year_id = p_record.academic_year_id
          and p.level_id = p_record.level_id
          and (p.track_id is null or p.track_id = p_record.track_id)
          and coalesce(edra_private.learning_state(p_record.id, l.id)->>'status', '') = 'active'
      ) then
        v_out := v_out || jsonb_build_array(jsonb_build_object(
          'kind', 'content_lesson',
          'label', v_label,
          'target', jsonb_build_object(
            'kind', 'content_lesson',
            'academyId', p_academy_id,
            'lessonId', v_ref,
            'title', v_label
          )
        ));
      end if;
    end if;
  end loop;

  return v_out;
end $$;
revoke all on function edra_private.student_academic_note_links(uuid, public.annual_student_records, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Student Academic Notes RPCs (Profile -> Academic notes & Shared note detail).

create function public.student_academic_notes_unread(p_academy_id uuid default null) returns integer
language plpgsql stable security definer set search_path = '' as $$
declare
  v_total integer;
begin
  if auth.uid() is null or not edra_auth.session_allowed() or public.is_staff_account() then
    raise exception 'student_unavailable' using errcode = 'P0001';
  end if;

  with recs as (
    select * from edra_private.my_student_inbox_records(p_academy_id)
  )
  select count(*)
  into v_total
  from recs
  join edra_private.academic_notes n
    on n.student_id = recs.record_id
    and n.academy_id = recs.academy_id
    and n.student_visible = true
    and n.student_retracted_at is null
    and n.student_read_at is null;

  return coalesce(v_total, 0);
end $$;

create function public.list_my_student_academic_notes(
  p_academy_id uuid default null,
  p_before timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 30
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 50);
  v_unread integer;
  v_items jsonb;
  v_has_more boolean;
begin
  if auth.uid() is null or not edra_auth.session_allowed() or public.is_staff_account() then
    raise exception 'student_unavailable' using errcode = 'P0001';
  end if;
  if (p_before is null) <> (p_before_id is null) then
    raise exception 'validation' using errcode = 'P0001';
  end if;
  if p_academy_id is not null and not exists (
    select 1 from public.academy_student_profiles p where p.user_id = auth.uid() and p.academy_id = p_academy_id
  ) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  v_unread := public.student_academic_notes_unread(p_academy_id);

  with recs as (
    select * from edra_private.my_student_inbox_records(p_academy_id)
  ),
  notes as (
    select
      n.id,
      recs.academy_id,
      recs.academy_name,
      n.author_name,
      left(regexp_replace(coalesce(n.student_shared_body, n.body), '\s+', ' ', 'g'), 160) as excerpt,
      n.created_at,
      case
        when n.student_shared_version > 1 or n.student_shared_at is not null
          then coalesce(n.student_shared_at, n.created_at)
        else null
      end as updated_at,
      (n.student_read_at is not null) as is_read,
      jsonb_array_length(coalesce(n.student_shared_records, n.records)) as record_count
    from recs
    join edra_private.academic_notes n
      on n.student_id = recs.record_id
      and n.academy_id = recs.academy_id
      and n.student_visible = true
      and n.student_retracted_at is null
  ),
  paged as (
    select *
    from notes
    where p_before is null or (created_at, id) < (p_before, p_before_id)
    order by created_at desc, id desc
    limit v_limit + 1
  ),
  sliced as (
    select * from paged order by created_at desc, id desc limit v_limit
  )
  select
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id,
        'academyId', s.academy_id,
        'academyName', s.academy_name,
        'authorName', s.author_name,
        'excerpt', s.excerpt,
        'createdAt', s.created_at,
        'updatedAt', s.updated_at,
        'read', s.is_read,
        'recordCount', s.record_count
      ) order by s.created_at desc, s.id desc)
      from sliced s
    ), '[]'::jsonb),
    (select count(*) > v_limit from paged)
  into v_items, v_has_more;

  return jsonb_build_object(
    'unread', v_unread,
    'items', v_items,
    'hasMore', coalesce(v_has_more, false)
  );
end $$;

-- Opens one explicitly shared academic note for the signed-in student, marks it read (shared read state),
-- returns the latest explicitly shared version (never private edits), rechecks attached record links,
-- and never exposes reactions or reactor data.
create function public.open_my_student_academic_note(p_academy_id uuid, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r public.annual_student_records;
  n edra_private.academic_notes;
  v_academy jsonb;
  v_context jsonb;
  v_links jsonb;
  v_updated_at timestamptz;
begin
  if auth.uid() is null or not edra_auth.session_allowed() or public.is_staff_account() then
    raise exception 'student_unavailable' using errcode = 'P0001';
  end if;
  if p_academy_id is null or p_id is null then
    return jsonb_build_object('state', 'unavailable');
  end if;

  r := edra_private.my_current_record(p_academy_id);
  if r.id is null or r.archived_at is not null then
    return jsonb_build_object('state', 'unavailable');
  end if;

  select * into n
  from edra_private.academic_notes
  where id = p_id
    and academy_id = p_academy_id
    and student_id = r.id;

  if not found or not n.student_visible then
    return jsonb_build_object('state', 'unavailable');
  end if;

  if n.student_retracted_at is not null then
    return jsonb_build_object('state', 'withdrawn');
  end if;

  update edra_private.academic_notes
  set student_read_at = clock_timestamp()
  where id = n.id and student_read_at is null;

  select jsonb_build_object(
    'name', a.name,
    'slug', a.slug,
    'icon', a.icon,
    'bannerArtwork', a.banner_artwork,
    'bannerColor', a.banner_color
  ) into v_academy
  from public.academies a
  where a.id = p_academy_id;

  select jsonb_strip_nulls(jsonb_build_object(
    'level', l.name,
    'group', g.name
  )) into v_context
  from public.annual_student_records sr
  left join public.global_levels l on l.id = sr.level_id
  left join public.groups g on g.id = sr.primary_group_id and g.academy_id = sr.academy_id
  where sr.id = r.id;

  v_links := edra_private.student_academic_note_links(
    p_academy_id,
    r,
    coalesce(n.student_shared_records, n.records)
  );

  v_updated_at := case
    when n.student_shared_version > 1 or n.student_shared_at is not null
      then coalesce(n.student_shared_at, n.created_at)
    else null
  end;

  return jsonb_build_object(
    'kind', 'academic_note',
    'state', 'published',
    'id', n.id,
    'academyId', n.academy_id,
    'title', 'Academic note',
    'body', coalesce(n.student_shared_body, n.body),
    'publishedAt', n.created_at,
    'updatedAt', v_updated_at,
    'academy', coalesce(v_academy, jsonb_build_object('name', 'Academy', 'slug', null, 'icon', null, 'bannerArtwork', null, 'bannerColor', null)),
    'context', case when v_context = '{}'::jsonb then null else v_context end,
    'author', jsonb_build_object('name', n.author_name),
    'links', v_links,
    'read', true,
    'reactionsSupported', false
  );
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 4. Student shared notes search RPC (announcements + explicitly shared non-retracted academic notes).
--    Searches only the latest explicitly shared student text (never private edits or retracted notes).

create function public.search_my_student_shared_notes(
  p_academy_id uuid default null,
  p_query text default '',
  p_limit integer default 60
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 60), 1), 100);
  v_needle text := lower(btrim(coalesce(p_query, '')));
  v_items jsonb := '[]'::jsonb;
  v_auth_ann jsonb := '[]'::jsonb;
  v_auth_notes jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not edra_auth.session_allowed() or public.is_staff_account() then
    raise exception 'student_unavailable' using errcode = 'P0001';
  end if;
  if p_academy_id is not null and not exists (
    select 1 from public.academy_student_profiles p where p.user_id = auth.uid() and p.academy_id = p_academy_id
  ) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  if v_needle = '' then
    with recs as (
      select * from edra_private.my_student_inbox_records(p_academy_id)
    )
    select
      coalesce((
        select jsonb_agg(recs.academy_id::text || ':' || a.id::text)
        from recs
        join public.announcement_recipients x on x.kind = 'student' and x.recipient_key = recs.record_id
        join public.announcements a on a.id = x.announcement_id and a.academy_id = recs.academy_id and a.state = 'published'
      ), '[]'::jsonb),
      coalesce((
        select jsonb_agg(recs.academy_id::text || ':' || n.id::text)
        from recs
        join edra_private.academic_notes n
          on n.student_id = recs.record_id
          and n.academy_id = recs.academy_id
          and n.student_visible = true
          and n.student_retracted_at is null
      ), '[]'::jsonb)
    into v_auth_ann, v_auth_notes;

    return jsonb_build_object(
      'items', '[]'::jsonb,
      'authorizedAnnouncements', v_auth_ann,
      'authorizedAcademicNotes', v_auth_notes
    );
  end if;

  with recs as (
    select * from edra_private.my_student_inbox_records(p_academy_id)
  ),
  matched as (
    select
      'announcement'::text as kind,
      a.id,
      recs.academy_id,
      recs.academy_name,
      a.title,
      left(regexp_replace(a.body, '\s+', ' ', 'g'), 160) as preview,
      edra_private.announcement_person(a.author_id) as author_name,
      a.published_at as created_at,
      a.edited_at as updated_at,
      (x.read_at is not null) as is_read
    from recs
    join public.announcement_recipients x on x.kind = 'student' and x.recipient_key = recs.record_id
    join public.announcements a on a.id = x.announcement_id and a.academy_id = recs.academy_id and a.state = 'published'
    where strpos(lower(concat_ws(' ', a.title, a.body, edra_private.announcement_person(a.author_id))), v_needle) > 0

    union all

    select
      'academic_note'::text as kind,
      n.id,
      recs.academy_id,
      recs.academy_name,
      'Academic note'::text as title,
      left(regexp_replace(coalesce(n.student_shared_body, n.body), '\s+', ' ', 'g'), 160) as preview,
      n.author_name,
      n.created_at,
      case
        when n.student_shared_version > 1 or n.student_shared_at is not null
          then coalesce(n.student_shared_at, n.created_at)
        else null
      end as updated_at,
      (n.student_read_at is not null) as is_read
    from recs
    join edra_private.academic_notes n
      on n.student_id = recs.record_id
      and n.academy_id = recs.academy_id
      and n.student_visible = true
      and n.student_retracted_at is null
    where strpos(
      lower(concat_ws(
        ' ',
        'academic note',
        coalesce(n.student_shared_body, n.body),
        n.author_name,
        (select string_agg(r->>'label', ' ') from jsonb_array_elements(coalesce(n.student_shared_records, n.records)) r)
      )),
      v_needle
    ) > 0
  ),
  limited as (
    select * from matched order by created_at desc, id desc limit v_limit
  )
  select coalesce((
    select jsonb_agg(jsonb_build_object(
      'kind', m.kind,
      'id', m.id,
      'academyId', m.academy_id,
      'academyName', m.academy_name,
      'title', m.title,
      'preview', m.preview,
      'authorName', m.author_name,
      'createdAt', m.created_at,
      'updatedAt', m.updated_at,
      'read', m.is_read
    ) order by m.created_at desc, m.id desc)
    from limited m
  ), '[]'::jsonb)
  into v_items;

  return jsonb_build_object(
    'items', v_items,
    'authorizedAnnouncements', '[]'::jsonb,
    'authorizedAcademicNotes', '[]'::jsonb
  );
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 5. Update unified Notifications inbox RPCs to include explicitly shared academic notes and the Notes filter.

create or replace function public.student_inbox_unread(p_academy_id uuid default null) returns integer
language plpgsql stable security definer set search_path = '' as $$
declare
  v_total integer;
begin
  if auth.uid() is null or not edra_auth.session_allowed() or public.is_staff_account() then
    raise exception 'student_unavailable' using errcode = 'P0001';
  end if;

  with recs as (
    select * from edra_private.my_student_inbox_records(p_academy_id)
  )
  select
    coalesce((
      select count(*)
      from recs
      join public.announcement_recipients x on x.kind = 'student' and x.recipient_key = recs.record_id and x.read_at is null
      join public.announcements a on a.id = x.announcement_id and a.academy_id = recs.academy_id and a.state = 'published'
    ), 0)
    + coalesce((
      select count(*)
      from recs
      join public.student_notifications n on n.record_id = recs.record_id and n.academy_id = recs.academy_id and n.read_at is null
    ), 0)
    + coalesce((
      select count(*)
      from recs
      join edra_private.academic_notes an
        on an.student_id = recs.record_id
        and an.academy_id = recs.academy_id
        and an.student_visible = true
        and an.student_retracted_at is null
        and an.student_read_at is null
    ), 0)
  into v_total;

  return coalesce(v_total, 0);
end $$;

create or replace function public.list_my_student_inbox(
  p_academy_id uuid default null,
  p_filter text default 'all',
  p_before timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 30
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 50);
  v_unread integer;
  v_items jsonb;
  v_has_more boolean;
begin
  if auth.uid() is null or not edra_auth.session_allowed() or public.is_staff_account() then
    raise exception 'student_unavailable' using errcode = 'P0001';
  end if;
  if p_filter is null or p_filter not in ('all', 'unread', 'notes', 'announcements') then
    raise exception 'validation' using errcode = 'P0001';
  end if;
  if (p_before is null) <> (p_before_id is null) then
    raise exception 'validation' using errcode = 'P0001';
  end if;

  if p_academy_id is not null and not exists (
    select 1 from public.academy_student_profiles p where p.user_id = auth.uid() and p.academy_id = p_academy_id
  ) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  v_unread := public.student_inbox_unread(p_academy_id);

  with recs as (
    select * from edra_private.my_student_inbox_records(p_academy_id)
  ),
  feed as (
    select
      a.id,
      'announcement'::text as kind,
      'announcements'::text as category,
      recs.academy_id,
      recs.academy_name,
      a.title,
      left(regexp_replace(a.body, '\s+', ' ', 'g'), 160) as preview,
      edra_private.announcement_person(a.author_id) as author_name,
      a.published_at as created_at,
      a.edited_at,
      (x.read_at is not null) as is_read,
      null::jsonb as target
    from recs
    join public.announcement_recipients x on x.kind = 'student' and x.recipient_key = recs.record_id
    join public.announcements a on a.id = x.announcement_id and a.academy_id = recs.academy_id and a.state = 'published'
    where (p_filter <> 'unread' or x.read_at is null)

    union all

    select
      an.id,
      'academic_note'::text as kind,
      'notes'::text as category,
      recs.academy_id,
      recs.academy_name,
      'Academic note'::text as title,
      left(regexp_replace(coalesce(an.student_shared_body, an.body), '\s+', ' ', 'g'), 160) as preview,
      an.author_name,
      an.created_at,
      case
        when an.student_shared_version > 1 or an.student_shared_at is not null
          then coalesce(an.student_shared_at, an.created_at)
        else null
      end as edited_at,
      (an.student_read_at is not null) as is_read,
      null::jsonb as target
    from recs
    join edra_private.academic_notes an
      on an.student_id = recs.record_id
      and an.academy_id = recs.academy_id
      and an.student_visible = true
      and an.student_retracted_at is null
    where p_filter <> 'announcements'
      and (p_filter <> 'unread' or an.student_read_at is null)

    union all

    select
      n.id,
      n.kind,
      n.category,
      recs.academy_id,
      recs.academy_name,
      n.title,
      edra_private.student_safe_preview(n.kind, n.preview) as preview,
      null::text as author_name,
      n.created_at,
      null::timestamptz as edited_at,
      (n.read_at is not null) as is_read,
      case when n.target_kind is not null then
        jsonb_build_object(
          'kind', n.target_kind,
          'id', n.target_id,
          'startsAt', n.target_starts_at
        )
      else null end as target
    from recs
    join public.student_notifications n on n.record_id = recs.record_id and n.academy_id = recs.academy_id
    where p_filter not in ('notes', 'announcements')
      and (p_filter <> 'unread' or n.read_at is null)
  ),
  paged as (
    select *
    from feed
    where p_before is null or (created_at, id) < (p_before, p_before_id)
    order by created_at desc, id desc
    limit v_limit + 1
  ),
  sliced as (
    select * from paged order by created_at desc, id desc limit v_limit
  )
  select
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id,
        'kind', s.kind,
        'category', s.category,
        'academyId', s.academy_id,
        'academyName', s.academy_name,
        'title', s.title,
        'preview', s.preview,
        'authorName', s.author_name,
        'createdAt', s.created_at,
        'editedAt', s.edited_at,
        'read', s.is_read,
        'target', s.target
      ) order by s.created_at desc, s.id desc)
      from sliced s
    ), '[]'::jsonb),
    (select count(*) > v_limit from paged)
  into v_items, v_has_more;

  return jsonb_build_object(
    'unread', v_unread,
    'items', v_items,
    'hasMore', coalesce(v_has_more, false)
  );
end $$;

create or replace function public.mark_my_student_inbox_read(p_academy_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_stamp timestamptz := clock_timestamp();
  v_ann integer := 0;
  v_notif integer := 0;
  v_notes integer := 0;
begin
  if auth.uid() is null or not edra_auth.session_allowed() or public.is_staff_account() then
    raise exception 'student_unavailable' using errcode = 'P0001';
  end if;
  if p_academy_id is not null and not exists (
    select 1 from public.academy_student_profiles p where p.user_id = auth.uid() and p.academy_id = p_academy_id
  ) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  with recs as (
    select record_id, academy_id from edra_private.my_student_inbox_records(p_academy_id)
  ),
  upd_ann as (
    update public.announcement_recipients x
    set read_at = v_stamp
    from recs
    join public.announcements a on a.academy_id = recs.academy_id and a.state = 'published'
    where x.announcement_id = a.id
      and x.kind = 'student'
      and x.recipient_key = recs.record_id
      and x.read_at is null
    returning 1
  )
  select count(*) into v_ann from upd_ann;

  with recs as (
    select record_id, academy_id from edra_private.my_student_inbox_records(p_academy_id)
  ),
  upd_notif as (
    update public.student_notifications n
    set read_at = v_stamp
    from recs
    where n.record_id = recs.record_id
      and n.academy_id = recs.academy_id
      and n.read_at is null
    returning 1
  )
  select count(*) into v_notif from upd_notif;

  with recs as (
    select record_id, academy_id from edra_private.my_student_inbox_records(p_academy_id)
  ),
  upd_notes as (
    update edra_private.academic_notes an
    set student_read_at = v_stamp
    from recs
    where an.student_id = recs.record_id
      and an.academy_id = recs.academy_id
      and an.student_visible = true
      and an.student_retracted_at is null
      and an.student_read_at is null
    returning 1
  )
  select count(*) into v_notes from upd_notes;

  return jsonb_build_object(
    'markedAnnouncements', v_ann,
    'markedNotifications', v_notif,
    'markedAcademicNotes', v_notes,
    'unread', public.student_inbox_unread(null)
  );
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 6. Grants (default-deny; least privilege).

revoke all on function
  public.student_academic_notes_unread(uuid),
  public.list_my_student_academic_notes(uuid, timestamptz, uuid, integer),
  public.open_my_student_academic_note(uuid, uuid),
  public.search_my_student_shared_notes(uuid, text, integer)
from public, anon;

grant execute on function
  public.student_academic_notes_unread(uuid),
  public.list_my_student_academic_notes(uuid, timestamptz, uuid, integer),
  public.open_my_student_academic_note(uuid, uuid),
  public.search_my_student_shared_notes(uuid, text, integer)
to authenticated;

commit;
