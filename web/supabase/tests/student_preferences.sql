-- Verifies RLS, constraints and cascade cleanup on public.student_preferences.
begin;

do $$
declare
  u1 uuid := '00000000-0000-4000-8000-000000071001';
  u2 uuid := '00000000-0000-4000-8000-000000071002';
  cnt integer;
begin
  insert into auth.users (id, aud, role, phone, phone_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values
    (u1, 'authenticated', 'authenticated', '201099071001', now(), '{"provider":"phone","providers":["phone"]}', '{"full_name":"Student One"}', now(), now()),
    (u2, 'authenticated', 'authenticated', '201099071002', now(), '{"provider":"phone","providers":["phone"]}', '{"full_name":"Student Two"}', now(), now());

  insert into public.student_profiles (user_id, parent_phone, parent_phone_verified_at, level_id)
  values
    (u1, '+201099071011', now(), 'secondary-2'),
    (u2, '+201099071022', now(), 'secondary-2')
  on conflict (user_id) do nothing;

  -- Invalid playback speed rejected.
  begin
    insert into public.student_preferences (user_id, playback_speed) values (u1, 1.33);
    raise exception 'expected playback_speed check failure';
  exception when check_violation then
    null;
  end;

  -- Invalid reminder timing rejected.
  begin
    insert into public.student_preferences (user_id, class_reminder_minutes) values (u1, 45);
    raise exception 'expected class_reminder_minutes check failure';
  exception when check_violation then
    null;
  end;

  -- Valid insert with defaults.
  insert into public.student_preferences (user_id, auto_advance, playback_speed, class_reminder_minutes)
  values (u1, false, 1.50, 60);

  -- Own-account RLS check: u1 can read and update its own row.
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', u1::text, true);
  set local role authenticated;
  select count(*) into cnt from public.student_preferences where user_id = u1;
  if cnt <> 1 then
    raise exception 'own-account read failed on student_preferences';
  end if;
  update public.student_preferences set auto_advance = true where user_id = u1;
  reset role;

  -- Cross-account RLS check: u2 cannot read u1's row.
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', u2::text, true);
  set local role authenticated;
  select count(*) into cnt from public.student_preferences where user_id = u1;
  if cnt <> 0 then
    raise exception 'cross-account read leaked student_preferences';
  end if;
  reset role;

  -- Disallowed session check: authenticated JWT without a valid session_id sees no rows.
  perform set_config('request.jwt.claims', json_build_object('sub', u1::text, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into cnt from public.student_preferences where user_id = u1;
  if cnt <> 0 then
    raise exception 'disallowed session read leaked student_preferences';
  end if;
  reset role;
  perform set_config('request.jwt.claims', '', true);

  -- Cascade cleanup when student_profiles row is deleted.
  delete from public.student_profiles where user_id = u1;
  select count(*) into cnt from public.student_preferences where user_id = u1;
  if cnt <> 0 then
    raise exception 'expected student_preferences cascade delete';
  end if;
end $$;

rollback;
