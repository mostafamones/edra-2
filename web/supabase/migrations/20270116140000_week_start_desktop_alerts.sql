-- Account preferences for the web: the first day of the week for staff calendars and date pickers, and desktop
-- notification choices for web push and the desktop (Electron) app, which deliver them later.
--
-- Non-destructive: one profile column with a default and a check, three staff preference flags with defaults (a
-- missing staff_preferences row still means every flag is on), and column grants for the owner's own row.

begin;

alter table public.profiles
  add column week_start text not null default 'sunday'
  constraint profiles_week_start_check check (week_start in ('saturday', 'sunday', 'monday'));
grant update (week_start) on public.profiles to authenticated;

alter table public.staff_preferences
  add column desktop_messages boolean not null default true,
  add column desktop_mentions boolean not null default true,
  add column desktop_added boolean not null default true;

commit;
