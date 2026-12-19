-- Account-level student preferences for mobile and shared playback/notification settings.
-- Time format remains on public.profiles.time_format (shared with web).
-- Cascading delete from student_profiles ensures delete_my_account() removes these rows automatically.

begin;

create table public.student_preferences (
  user_id uuid primary key references public.student_profiles(user_id) on delete cascade,
  auto_advance boolean not null default true,
  playback_speed numeric(3, 2) not null default 1.00
    constraint student_preferences_playback_speed_check
    check (playback_speed in (0.75, 1.00, 1.25, 1.50, 1.75, 2.00)),
  push_classes boolean not null default true,
  push_assignments boolean not null default true,
  push_exams boolean not null default true,
  push_announcements boolean not null default true,
  class_reminder_minutes integer not null default 30
    constraint student_preferences_class_reminder_minutes_check
    check (class_reminder_minutes in (0, 15, 30, 60)),
  save_recent_searches boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.student_preferences enable row level security;

create policy student_preferences_select_own
  on public.student_preferences
  for select
  to authenticated
  using (auth.uid() = user_id and edra_auth.session_allowed());

create policy student_preferences_insert_own
  on public.student_preferences
  for insert
  to authenticated
  with check (auth.uid() = user_id and edra_auth.session_allowed());

create policy student_preferences_update_own
  on public.student_preferences
  for update
  to authenticated
  using (auth.uid() = user_id and edra_auth.session_allowed())
  with check (auth.uid() = user_id and edra_auth.session_allowed());

revoke all on table public.student_preferences from public, anon;
grant select, insert, update on table public.student_preferences to authenticated;

commit;
