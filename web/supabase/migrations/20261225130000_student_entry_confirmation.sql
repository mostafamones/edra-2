-- Reviewed academy joining for native clients.
--
-- The authenticated resolution (preview_student_invite / preview_student_booking_entry) now returns,
-- for the two confirmable states, an opaque `confirmation`: a SHA-256 fingerprint of the resolution
-- the student is shown (entry kind, account, academy, open year, match kind, matched profile and
-- record, the account level for new participation, and the displayed record details). It carries no
-- readable identifiers and grants nothing: it only asserts "the state I reviewed".
--
-- confirm_student_invite / confirm_student_booking_entry complete with that assertion plus the
-- explicit intent ('connect' for an existing record, 'enroll' for new or returning participation).
-- Inside the existing completion transaction, after the advisory lock and the matched record lock,
-- they re-derive the fingerprint and return `changed` without any write when the intent no longer
-- fits or the record, year or displayed details differ. A completed join still answers `connected`
-- first, so retries stay idempotent. The ordinary web wrappers (complete_student_invite,
-- complete_student_booking_entry) keep their unreviewed behavior and signatures.
--
-- The existing-record display also gains `studentCode`: the record's current (unretired) code while
-- the academy has student codes enabled, else null. It is shown only for the unique eligible current
-- match; archived, conflict and public previews never include it.
--
-- Functions replaced (latest definitions are in 20261130235959_migration_baseline.sql; no later
-- migration rewrites them): edra_private.student_entry_preview, and the 4-argument
-- edra_private.student_entry_complete, whose body moves unchanged into the 6-argument overload.
-- Lock order is unchanged; the fingerprint adds no locks.
begin;

-- The record details shown for existing-record confirmation.
create function edra_private.student_entry_record_json(p_record_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'fullName', r.full_name,
    'levelName', (select gl.name from public.global_levels gl where gl.id = r.level_id),
    'trackName', (select t.name from public.academy_tracks t where t.id = r.track_id and t.retired_at is null),
    'groupName', (select g.name from public.groups g where g.id = r.primary_group_id),
    'studentCode', (
      select a.code from public.student_code_assignments a
      join public.student_code_settings s on s.academy_id = a.academy_id and s.enabled
      where a.annual_student_record_id = r.id and a.retired_at is null)
  )
  from public.annual_student_records r where r.id = p_record_id;
$$;

-- Opaque fingerprint of a confirmable resolution. Recomputed under locks at completion.
create function edra_private.student_entry_confirmation(
  p_kind text, p_actor uuid, p_academy uuid, p_year uuid, p_match text, p_profile uuid, p_record uuid,
  p_level text, p_student jsonb
)
returns text language sql immutable set search_path = '' as $$
  select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.jsonb_build_array(
    'edra.student_entry.v1', p_kind, p_actor, p_academy, p_year, p_match, p_profile, p_record, p_level, p_student
  )::text, 'UTF8')), 'hex');
$$;

create or replace function edra_private.student_entry_preview(p_kind text, p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  v_academy uuid;
  creation_open boolean;
  booking public.student_booking_settings%rowtype;
  phone text;
  parent text;
  student_level text;
  year_id uuid;
  matched record;
  academy jsonb;
  programs jsonb;
  student jsonb;
begin
  if actor is null or not edra_auth.session_allowed() then return jsonb_build_object('result', 'unauthenticated'); end if;
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then return jsonb_build_object('result', 'invalid'); end if;
  if p_kind = 'invite' then
    select s.academy_id, s.enrollment_open into v_academy, creation_open
    from public.student_enrollment_settings s where s.invite_token = p_token;
  elsif p_kind = 'booking' then
    select l.academy_id into v_academy from public.student_booking_links l where l.token = p_token;
  end if;
  if v_academy is null then return jsonb_build_object('result', 'invalid'); end if;
  phone := public.verified_account_phone(actor);
  if phone is null then return jsonb_build_object('result', 'unverified'); end if;
  select sp.level_id, sp.parent_phone into student_level, parent from public.student_profiles sp
  where sp.user_id = actor and sp.level_id is not null and sp.parent_phone_verified_at is not null;
  if not found then return jsonb_build_object('result', 'setup_required'); end if;

  academy := edra_private.student_invite_academy_json(v_academy);
  select y.id into year_id from public.academic_years y where y.academy_id = v_academy and y.closed_at is null;
  if year_id is null then return jsonb_build_object('result', 'unavailable', 'academy', academy); end if;

  matched := edra_private.student_enrollment_match(v_academy, year_id, actor, phone);
  if matched.kind = 'connected' then
    return jsonb_build_object('result', 'connected', 'academy', academy);
  elsif matched.kind = 'existing' then
    student := edra_private.student_entry_record_json(matched.record_id);
    return jsonb_build_object('result', 'existing', 'academy', academy, 'student', student,
      'confirmation', edra_private.student_entry_confirmation(p_kind, actor, v_academy, year_id, matched.kind,
        matched.profile_id, matched.record_id, null, student));
  elsif matched.kind in ('archived', 'conflict') then
    return jsonb_build_object('result', 'staff_help', 'reason', matched.kind, 'academy', academy);
  elsif matched.kind = 'new' and p_kind = 'booking' then
    -- First-time students register through the public form, prefilled with their known details.
    return jsonb_build_object('result', 'form', 'academy', academy, 'prefill', jsonb_build_object(
      'fullName', (select coalesce(p.display_name, p.full_name) from public.profiles p where p.id = actor),
      'studentPhone', phone, 'parentPhone', parent, 'levelId', student_level));
  end if;

  -- The account's level is bound to the student; the academy must offer it.
  if not exists (
    select 1 from (select * from public.academy_levels where stopped_at is null) l where l.academy_id = v_academy and l.level_id = student_level
  ) then
    return jsonb_build_object('result', 'level_unavailable', 'academy', academy);
  end if;
  if p_kind = 'booking' then
    select s.* into booking from public.student_booking_settings s where s.academic_year_id = year_id;
    if not coalesce(booking.is_open, false) then return jsonb_build_object('result', 'closed', 'academy', academy); end if;
    programs := edra_private.student_booking_programs(booking, student_level);
  else
    if not creation_open then return jsonb_build_object('result', 'closed', 'academy', academy); end if;
    programs := edra_private.student_enrollment_programs(v_academy, year_id, student_level);
  end if;
  if jsonb_array_length(programs) = 0 then return jsonb_build_object('result', 'unavailable', 'academy', academy); end if;
  return jsonb_build_object('result', 'enroll', 'returning', matched.kind = 'returning', 'academy', academy,
    'programs', programs, 'groupOptional', p_kind = 'invite' or booking.allow_without_group,
    'confirmation', edra_private.student_entry_confirmation(p_kind, actor, v_academy, year_id, matched.kind,
      matched.profile_id, null, student_level, null));
end;
$$;

create function edra_private.student_entry_complete(
  p_kind text, p_token text, p_track_id uuid, p_group_id uuid, p_intent text, p_confirmation text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  settings public.student_enrollment_settings%rowtype;
  booking public.student_booking_settings%rowtype;
  v_academy uuid;
  phone text;
  year_id uuid;
  matched record;
  matched_record_id uuid;
  academy jsonb;
  account_name text;
  parent text;
  student_level text;
  participation public.student_participation_type;
  chosen public.groups%rowtype;
  profile_id uuid;
  record_id uuid;
begin
  perform edra_private.offering_gate();
  if actor is null or not edra_auth.session_allowed() then return jsonb_build_object('result', 'unauthenticated'); end if;
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then return jsonb_build_object('result', 'invalid'); end if;
  phone := public.verified_account_phone(actor);
  if phone is null then return jsonb_build_object('result', 'unverified'); end if;
  select sp.parent_phone, sp.level_id into parent, student_level from public.student_profiles sp
  where sp.user_id = actor and sp.level_id is not null and sp.parent_phone_verified_at is not null;
  if not found then return jsonb_build_object('result', 'setup_required'); end if;

  if p_kind = 'invite' then
    select s.* into settings from public.student_enrollment_settings s where s.invite_token = p_token for share;
    v_academy := settings.academy_id;
  elsif p_kind = 'booking' then
    select l.academy_id into v_academy from public.student_booking_links l where l.token = p_token for share;
  end if;
  if v_academy is null then return jsonb_build_object('result', 'invalid'); end if;
  academy := edra_private.student_invite_academy_json(v_academy);

  -- One onboarding or booking at a time per academy and phone (so also per account).
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('student_enrollment:' || v_academy::text || ':' || phone, 0));

  select y.id into year_id from public.academic_years y
  where y.academy_id = v_academy and y.closed_at is null for share;
  if year_id is null then return jsonb_build_object('result', 'unavailable', 'academy', academy); end if;

  matched := edra_private.student_enrollment_match(v_academy, year_id, actor, phone);
  if matched.record_id is not null then
    -- Staff may change a contact or archive participation while onboarding is open. Serialize
    -- the final match with that annual record and re-read after waiting before linking identity.
    matched_record_id:=matched.record_id;
    perform 1 from public.annual_student_records r where r.id=matched_record_id for share;
    matched := edra_private.student_enrollment_match(v_academy, year_id, actor, phone);
    if matched.record_id is distinct from matched_record_id then
      return jsonb_build_object('result','changed','academy',academy);
    end if;
  end if;
  if matched.kind = 'connected' then
    return jsonb_build_object('result', 'connected', 'academy', academy);
  end if;
  -- Reviewed completion: the caller's intent and the resolution it was shown must still hold now that
  -- the matched record (if any) is locked. Anything else re-resolves without a write.
  if p_intent is not null and (
    not ((p_intent = 'connect' and matched.kind = 'existing') or (p_intent = 'enroll' and matched.kind in ('new', 'returning')))
    or p_confirmation is distinct from edra_private.student_entry_confirmation(p_kind, actor, v_academy, year_id, matched.kind,
      matched.profile_id,
      case when matched.kind = 'existing' then matched.record_id end,
      case when matched.kind = 'existing' then null else student_level end,
      case when matched.kind = 'existing' then edra_private.student_entry_record_json(matched.record_id) end)
  ) then
    return jsonb_build_object('result', 'changed', 'academy', academy);
  end if;
  if matched.kind in ('archived', 'conflict') then
    return jsonb_build_object('result', 'staff_help', 'reason', matched.kind, 'academy', academy);
  elsif matched.kind = 'existing' then
    -- Existing-record connection preserves the record and does not depend on booking choices.
    update public.academy_student_profiles p set user_id = actor, linked_at = now()
    where p.id = matched.profile_id and p.user_id is null;
    if not found then
      return jsonb_build_object('result', 'staff_help', 'reason', 'conflict', 'academy', academy);
    end if;
    return jsonb_build_object('result', 'connected', 'academy', academy);
  elsif matched.kind = 'new' and p_kind = 'booking' then
    return jsonb_build_object('result', 'form', 'academy', academy);
  end if;

  -- New or returning: creates annual participation.
  if not exists (
    select 1 from (select * from public.academy_levels where stopped_at is null) l where l.academy_id = v_academy and l.level_id = student_level
  ) then
    return jsonb_build_object('result', 'level_unavailable', 'academy', academy);
  end if;
  if p_kind = 'booking' then
    select s.* into booking from public.student_booking_settings s where s.academic_year_id = year_id for share;
    if not coalesce(booking.is_open, false) then return jsonb_build_object('result', 'closed', 'academy', academy); end if;
    if not edra_private.booking_program_enabled(booking, student_level, p_track_id)
      or (p_group_id is null and not booking.allow_without_group) then
      return jsonb_build_object('result', 'invalid_choice', 'academy', academy);
    end if;
  else
    if not settings.enrollment_open then return jsonb_build_object('result', 'closed', 'academy', academy); end if;
    if (p_track_id is null and exists (
      select 1 from (select * from public.academy_tracks where retired_at is null) t where t.academy_id = v_academy and t.level_id = student_level
    )) or (p_track_id is not null and not exists (
      select 1 from (select * from public.academy_tracks where retired_at is null) t
      where t.academy_id = v_academy and t.level_id = student_level and t.id = p_track_id
    )) then
      return jsonb_build_object('result', 'invalid_choice', 'academy', academy);
    end if;
  end if;

  if p_group_id is not null then
    select g.* into chosen from public.groups g
    where g.id = p_group_id and g.academy_id = v_academy and g.academic_year_id = year_id
      and g.archived_at is null and g.level_id = student_level and (g.track_id is null or g.track_id = p_track_id)
    for update;
    if not found or (p_kind = 'booking' and not edra_private.booking_group_enabled(booking, chosen, student_level, p_track_id)) then
      return jsonb_build_object('result', 'invalid_choice', 'academy', academy);
    end if;
    if chosen.capacity is not null and (
      select count(*) from public.annual_student_records r where r.primary_group_id = chosen.id and r.archived_at is null
    ) >= chosen.capacity then
      return jsonb_build_object('result', 'group_full', 'academy', academy);
    end if;
  end if;

  select case when matched.kind = 'returning' then p.full_name else coalesce(p.display_name, p.full_name) end
  into account_name from public.profiles p where p.id = actor;
  if matched.kind = 'returning' then
    select r.participation_type into participation from public.annual_student_records r
    where r.academy_student_profile_id = matched.profile_id order by r.created_at desc limit 1;
  end if;
  participation := coalesce(participation, settings.new_student_participation_type);

  begin
    perform public.check_student_record_input(account_name, phone, parent, student_level, participation);
  exception when sqlstate 'P0001' then
    return jsonb_build_object('result', 'staff_help', 'reason', 'details', 'academy', academy);
  end;

  begin
    if matched.kind = 'returning' then
      profile_id := matched.profile_id;
      update public.academy_student_profiles p set user_id = actor, linked_at = coalesce(p.linked_at, now())
      where p.id = profile_id and (p.user_id is null or p.user_id = actor);
      if not found then
        return jsonb_build_object('result', 'staff_help', 'reason', 'conflict', 'academy', academy);
      end if;
    else
      insert into public.academy_student_profiles (academy_id, created_by, user_id, linked_at)
      values (v_academy, actor, actor, now())
      returning id into profile_id;
    end if;
    insert into public.annual_student_records (
      academy_id, academic_year_id, academy_student_profile_id, full_name, student_phone, parent_phone,
      level_id, track_id, primary_group_id, participation_type, created_by, created_via
    ) values (
      v_academy, year_id, profile_id, pg_catalog.btrim(account_name), phone, parent,
      student_level, p_track_id, p_group_id, participation, actor,
      case when p_kind = 'booking' then 'booking' else 'direct' end
    ) returning id into record_id;
    if p_kind = 'booking' then
      insert into public.student_booking_receipts (academy_id, academic_year_id, annual_student_record_id, entry, settings_revision, actor_id)
      values (v_academy, year_id, record_id, 'onboarding', booking.revision, actor);
    end if;
  exception
    when unique_violation then
      -- A concurrent staff record or link took the phone or account; the student should re-check.
      return jsonb_build_object('result', 'changed', 'academy', academy);
    when sqlstate 'P0001' then
      return jsonb_build_object('result', 'invalid_choice', 'academy', academy);
  end;
  return jsonb_build_object('result', 'connected', 'academy', academy);
end;
$$;


-- The unreviewed form used by the web wrappers.
create or replace function edra_private.student_entry_complete(p_kind text, p_token text, p_track_id uuid, p_group_id uuid)
returns jsonb language sql security definer set search_path = '' as $$
  select edra_private.student_entry_complete(p_kind, p_token, p_track_id, p_group_id, null, null);
$$;

-- Reviewed completion. A null intent is never unreviewed here: it fails the intent check.
create function public.confirm_student_invite(p_token text, p_intent text, p_confirmation text, p_track_id uuid, p_group_id uuid)
returns jsonb language sql security definer set search_path = '' as $$
  select edra_private.student_entry_complete('invite', p_token, p_track_id, p_group_id, coalesce(p_intent, ''), p_confirmation);
$$;

create function public.confirm_student_booking_entry(p_token text, p_intent text, p_confirmation text, p_track_id uuid, p_group_id uuid)
returns jsonb language sql security definer set search_path = '' as $$
  select edra_private.student_entry_complete('booking', p_token, p_track_id, p_group_id, coalesce(p_intent, ''), p_confirmation);
$$;

revoke all on function edra_private.student_entry_record_json(uuid) from public, anon, authenticated;
revoke all on function edra_private.student_entry_confirmation(text, uuid, uuid, uuid, text, uuid, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function edra_private.student_entry_complete(text, text, uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.confirm_student_invite(text, text, text, uuid, uuid) from public, anon;
revoke all on function public.confirm_student_booking_entry(text, text, text, uuid, uuid) from public, anon;
grant execute on function public.confirm_student_invite(text, text, text, uuid, uuid) to authenticated;
grant execute on function public.confirm_student_booking_entry(text, text, text, uuid, uuid) to authenticated;

commit;
