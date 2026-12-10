    -- edra-dev-v8 curriculum, included by load.sql inside its loading block (same variables and temp tables).
    -- Lessons are created and published as staff would, placed in the program's section tree, then recorded as
    -- taught in their sessions. Attendance access is written as the attendance consumer records it (its insert
    -- trigger found no taught content when the effects were loaded, exactly as for historical seed data), with
    -- historical issue times. Replacement attendance, learning activity and (when that schema is installed) first
    -- finishes follow.
    select t.id into revision_type from public.content_types t
    where t.academy_id = academy and t.retired_at is null and lower(t.name) = 'revision' order by t.created_at, t.id limit 1;
    if revision_type is null then raise exception 'dev-academy: the academy has no Revision lesson type'; end if;

    insert into public.content_programs (id, academy_id, academic_year_id, level_id, track_id)
    select pg_temp.rid('program:' || l), academy, year_id, l, null
    from (select distinct u->>'levelKey' as l from jsonb_array_elements(s->'library'->'units') u) x;

    for e in select u, (select p.user_id from fx_people p where p.sid = u->>'createdById') as creator
        from jsonb_array_elements(s->'library'->'units') u loop
      perform pg_temp.act(e.creator);
      content := jsonb_build_object('title', e.u->>'title', 'description', e.u->>'description',
        'accessDays', (e.u->>'accessDays')::integer,
        'items', (select jsonb_agg(case when i->>'kind' = 'explanation'
            then jsonb_build_object('id', pg_temp.rid(i->>'id'), 'kind', 'explanation', 'title', i->>'title', 'assetId', pg_temp.rid(i->>'assetId'))
            else jsonb_build_object('id', pg_temp.rid(i->>'id'), 'kind', 'assessment', 'title', i->>'title',
              'assessmentKind', i->>'assessmentKind', 'assessmentId', pg_temp.rid(i->>'assessmentId')) end order by n)
          from jsonb_array_elements(e.u->'items') with ordinality t(i, n)))
        || case when e.u->>'type' = 'revision' then jsonb_build_object('typeId', revision_type) else '{}'::jsonb end;
      insert into public.content_lessons (id, academy_id, program_id, created_by, created_at, updated_at, version, state, draft,
        published_revision, published_version, planned_publication_date)
      values (pg_temp.rid(e.u->>'id'), academy, pg_temp.rid('program:' || (e.u->>'levelKey')), e.creator,
        (e.u->>'createdAt')::timestamptz, coalesce((e.u->>'publishedAt')::timestamptz, (e.u->>'createdAt')::timestamptz),
        case e.u->>'state' when 'published' then 2 when 'published_edited' then 3 else 1 end,
        case e.u->>'state' when 'published_edited' then 'published' else e.u->>'state' end, content,
        case when e.u->>'state' in ('published', 'published_edited') then 1 else 0 end,
        case e.u->>'state' when 'published' then 2 when 'published_edited' then 2 else 0 end,
        (e.u->>'plannedPublicationDate')::date);
      insert into public.content_assets (id, academy_id, lesson_id, created_by, kind, name, mime_type, status, duration_seconds,
        placeholder, created_at)
      select pg_temp.rid(a->>'id'), academy, pg_temp.rid(e.u->>'id'), e.creator, 'video', a->>'name', 'video/placeholder', 'ready',
        (a->>'durationSeconds')::numeric, true, (e.u->>'createdAt')::timestamptz
      from jsonb_array_elements(s->'library'->'assets') a where a->>'unitKey' = e.u->>'key';
      insert into public.content_assessments (academy_id, lesson_id, kind, assessment_id)
      select academy, pg_temp.rid(e.u->>'id'), i->>'assessmentKind', pg_temp.rid(i->>'assessmentId')
      from jsonb_array_elements(e.u->'items') i where i->>'kind' = 'assessment';
      if e.u->>'state' in ('published', 'published_edited') then
        select draft into snapshot from public.content_lessons where id = pg_temp.rid(e.u->>'id');
        insert into public.content_revisions (lesson_id, academy_id, revision, document, published_by, published_at)
        values (pg_temp.rid(e.u->>'id'), academy, 1, snapshot, e.creator, (e.u->>'publishedAt')::timestamptz);
        if e.u->>'state' = 'published_edited' then
          update public.content_lessons set draft = draft || jsonb_build_object('description', (e.u->>'description') || ' Revised outline.')
          where id = pg_temp.rid(e.u->>'id');
        end if;
      end if;
    end loop;
    perform set_config('request.jwt.claims', '', true);

    -- The program trees: new lessons were placed at their program root; move them into sections.
    delete from public.content_curriculum_placements where academy_id = academy;
    insert into public.content_curriculum_sections (id, academy_id, program_id, name, require_lesson_order, created_by, created_at)
    select pg_temp.rid(x->>'id'), academy, pg_temp.rid('program:' || (x->>'levelKey')), x->>'name', (x->>'requireOrder')::boolean,
      owner_id, year_start
    from jsonb_array_elements(s->'library'->'sections') x;
    insert into public.content_curriculum_placements (academy_id, program_id, lesson_id, section_id, parent_section_id, position, optional_review)
    select academy, pg_temp.rid('program:' || (x->>'levelKey')), null, pg_temp.rid(x->>'id'), null, (x->>'position')::integer, false
    from jsonb_array_elements(s->'library'->'sections') x
    union all
    select academy, pg_temp.rid('program:' || (u->>'levelKey')), pg_temp.rid(u->>'id'), null,
      case when u->>'sectionId' is not null then pg_temp.rid(u->>'sectionId') end, (u->>'position')::integer,
      coalesce((u->>'optionalReview')::boolean, false)
    from jsonb_array_elements(s->'library'->'units') u;
    update public.content_programs set curriculum_revision = curriculum_revision + 1 where academy_id = academy;

    -- Taught lessons, saved by the session's starter during the session (revision 1 of each session's list).
    insert into public.session_content_sets (academy_id, academic_year_id, session_id, revision, saved_by, saved_by_name, saved_at)
    select academy, year_id, pg_temp.rid(c->>'sessionId'), 1, p.user_id, p.name, (c->>'savedAt')::timestamptz
    from jsonb_array_elements(s->'sessionContent') c join fx_people p on p.sid = c->>'savedById';
    insert into public.session_content_items (academy_id, academic_year_id, session_id, revision, lesson_id, content_revision, position, title)
    select academy, year_id, pg_temp.rid(c->>'sessionId'), 1, pg_temp.rid(l), 1, n::integer, u->>'title'
    from jsonb_array_elements(s->'sessionContent') c
    cross join lateral jsonb_array_elements_text(c->'lessonIds') with ordinality t(l, n)
    join lateral (select x from jsonb_array_elements(s->'library'->'units') x where x->>'id' = l) lu(u) on true;
    if (select count(*) from public.session_content_sets x where x.academy_id = academy) <> jsonb_array_length(s->'sessionContent') then
      raise exception 'dev-academy: a taught session list does not resolve';
    end if;

    -- Access: one account per student and lesson, grants in chain order, the chain tail current.
    create temp table fx_grants on commit drop as
    select pg_temp.rid(g->>'id') as id, g->>'kind' as kind, st.record_id, pg_temp.rid(g->>'unitId') as lesson_id,
      (g->>'issuedAt')::timestamptz as issued_at, (g->>'startsAt')::timestamptz as starts_at, (g->>'expiresAt')::timestamptz as expires_at,
      (g->>'revokedAt')::timestamptz as revoked_at, case when g->>'previousGrantId' is not null then pg_temp.rid(g->>'previousGrantId') end as previous_id,
      (g->>'previousExpiry')::timestamptz as previous_expiry, a.user_id as actor, g->>'key' as key
    from jsonb_array_elements(s->'library'->'grants') g
    join fx_students st on st.sid = g->>'studentId'
    join fx_people a on a.sid = g->>'actorId';
    if (select count(*) from fx_grants) <> jsonb_array_length(s->'library'->'grants') then
      raise exception 'dev-academy: an access grant does not resolve';
    end if;
    insert into public.content_access_accounts (academy_id, academic_year_id, annual_record_id, lesson_id)
    select distinct academy, year_id, record_id, lesson_id from fx_grants;
    insert into public.content_access_grants (id, academy_id, academic_year_id, annual_record_id, lesson_id, kind, actor_id, issued_at,
      previous_grant_id, previous_expiry, starts_at, expires_at, duration_seconds)
    select id, academy, year_id, record_id, lesson_id, kind, actor, issued_at, previous_id, previous_expiry, starts_at, expires_at,
      extract(epoch from expires_at - starts_at)::bigint
    from fx_grants order by issued_at, id;
    update public.content_access_accounts a set current_grant_id = g.id
    from fx_grants g
    where a.annual_record_id = g.record_id and a.lesson_id = g.lesson_id
      and not exists (select 1 from fx_grants n where n.previous_id = g.id);
    insert into public.content_access_revocations (id, grant_id, actor_id, revoked_at, reason)
    select pg_temp.rid('revocation:' || key), id, actor, revoked_at, 'Granted to the wrong student' from fx_grants where revoked_at is not null;

    -- Attendance access outcomes against the original explanation-access effects, which are then processed.
    create temp table fx_outcomes on commit drop as
    select ef.id as effect_id, pg_temp.rid(o->>'unitId') as lesson_id, pg_temp.rid(o->>'grantId') as grant_id, o->>'outcome' as outcome,
      (o->>'startsAt')::timestamptz as starts_at, (o->>'expiresAt')::timestamptz as expires_at
    from jsonb_array_elements(s->'library'->'outcomes') o
    join fx_sessions se on se.sid = o->>'sessionId'
    join fx_students st on st.sid = o->>'studentId'
    join public.attendance_effects ef on ef.session_id = se.id and ef.annual_student_record_id = st.record_id
      and ef.effect_type = 'explanation_access';
    if (select count(*) from fx_outcomes) <> jsonb_array_length(s->'library'->'outcomes') then
      raise exception 'dev-academy: an attendance access outcome has no explanation-access effect';
    end if;
    insert into edra_private.attendance_learning_outcomes (effect_id, lesson_id, content_revision, grant_id, outcome, starts_at, expires_at, recorded_at)
    select effect_id, lesson_id, 1, grant_id, outcome, starts_at, expires_at, starts_at from fx_outcomes;
    update public.attendance_effects ef set processed_at = o.starts_at
    from (select distinct effect_id, starts_at from fx_outcomes) o where ef.id = o.effect_id;

    -- Replacement attendance, as record_attendance_replacement stores it (fingerprint over the sorted lessons).
    insert into public.attendance_replacements (id, academy_id, academic_year_id, annual_student_record_id, original_session_id,
      replacement_session_id, lesson_ids, recorded_by, recorded_by_name, recorded_at, idempotency_key, fingerprint)
    select pg_temp.rid(r->>'id'), academy, year_id, st.record_id, pg_temp.rid(r->>'originalSessionId'), pg_temp.rid(r->>'replacementSessionId'),
      l.ids, p.user_id, p.name, (r->>'recordedAt')::timestamptz, pg_temp.rid((r->>'id') || ':request'),
      md5(concat_ws('|', academy, pg_temp.rid(r->>'replacementSessionId'), st.record_id, pg_temp.rid(r->>'originalSessionId'), array_to_string(l.ids, ',')))
    from jsonb_array_elements(s->'replacements') r
    join fx_students st on st.sid = r->>'studentId'
    join fx_people p on p.sid = r->>'recordedById'
    cross join lateral (select array_agg(distinct pg_temp.rid(x) order by pg_temp.rid(x)) as ids from jsonb_array_elements_text(r->'lessonIds') x) l;
    if (select count(*) from public.counted_replacements x where x.academy_id = academy) <> jsonb_array_length(s->'replacements') then
      raise exception 'dev-academy: a replacement is not counted';
    end if;

    -- Learning activity: saved coverage per video, playback sessions (first opens and replays), then first finishes.
    insert into edra_private.content_video_progress (annual_record_id, lesson_id, asset_id, watched, position_seconds, resume_session, updated_at)
    select st.record_id, pg_temp.rid(p->>'unitId'), pg_temp.rid(p->>'assetId'),
      (select range_agg(numrange((r->>0)::numeric, (r->>1)::numeric, '[)')) from jsonb_array_elements(p->'ranges') r),
      (p->>'positionSeconds')::numeric, pg_temp.rid(p->>'resumeSessionId'), (p->>'updatedAt')::timestamptz
    from jsonb_array_elements(s->'library'->'progress') p join fx_students st on st.sid = p->>'studentId';
    insert into edra_private.content_progress_sessions (id, annual_record_id, lesson_id, asset_id, item_id, sequence, created_at)
    select pg_temp.rid(o->>'id'), st.record_id, pg_temp.rid(o->>'unitId'), pg_temp.rid(o->>'assetId'), pg_temp.rid(o->>'itemId'),
      (o->>'sequence')::integer, (o->>'createdAt')::timestamptz
    from jsonb_array_elements(s->'library'->'opens') o join fx_students st on st.sid = o->>'studentId';
    -- First finishes exist only where the student progress schema is installed; its insert path is the save RPC,
    -- so historical finishes are written with the release's sorted explanation assets, as that RPC would.
    if to_regclass('edra_private.content_lesson_finishes') is not null then
      execute $finish$
        insert into edra_private.content_lesson_finishes (annual_record_id, lesson_id, assets, finished_at)
        select st.record_id, v.lesson_id, edra_private.lesson_explanation_assets(v.document), (f->>'finishedAt')::timestamptz
        from jsonb_array_elements($1) f
        join fx_students st on st.sid = f->>'studentId'
        join public.content_revisions v on v.lesson_id = pg_temp.rid(f->>'unitId') and v.revision = 1
      $finish$ using s->'library'->'finishes';
      if (select count(*) from edra_private.content_lesson_finishes f join fx_students st on st.record_id = f.annual_record_id)
          <> jsonb_array_length(s->'library'->'finishes') then
        raise exception 'dev-academy: a lesson finish does not resolve';
      end if;
    end if;
