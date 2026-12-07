-- New curriculum sections require lesson order unless staff turn it off. Existing sections keep their setting.
alter table public.content_curriculum_sections alter column require_lesson_order set default true;
