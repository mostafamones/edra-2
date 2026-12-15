-- Withdrawn announcements are deleted 5 minutes after withdrawal (owner decision): the announcement, its targets,
-- records, recipients, reactions and revisions. The every-minute schedule run deletes them; the history guards allow
-- these deletes only for the announcement being purged (a transaction-local marker set by that run), so every other
-- path still cannot remove published or withdrawn history.
begin;

create or replace function edra_private.announcement_purging(p_id uuid) returns boolean
language sql stable set search_path = '' as $$
  select p_id is not null and current_setting('edra.announcement_purge', true) = p_id::text
    and exists (select 1 from public.announcements a where a.id = p_id and a.state = 'withdrawn');
$$;

create or replace function edra_private.guard_announcement_history() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.state in ('published', 'withdrawn') and not (old.state = 'withdrawn' and current_setting('edra.announcement_purge', true) = old.id::text) then
      raise exception 'announcement_history' using errcode = 'P0001';
    end if;
    return old;
  end if;
  if old.state in ('published', 'withdrawn') and (
    new.mode, new.delivery, new.academy_id, new.academic_year_id, new.author_id, new.published_at, new.published_by,
    new.class_session_id, new.class_schedule_id, new.class_occurs_on, new.class_starts_at, new.student_count, new.parent_count, new.staff_count
  ) is distinct from (
    old.mode, old.delivery, old.academy_id, old.academic_year_id, old.author_id, old.published_at, old.published_by,
    old.class_session_id, old.class_schedule_id, old.class_occurs_on, old.class_starts_at, old.student_count, old.parent_count, old.staff_count
  ) then raise exception 'announcement_history' using errcode = 'P0001'; end if;
  if old.state = 'withdrawn' and new.state <> 'withdrawn' then raise exception 'announcement_history' using errcode = 'P0001'; end if;
  if old.state = 'published' and new.state not in ('published', 'withdrawn') then raise exception 'announcement_history' using errcode = 'P0001'; end if;
  return new;
end $$;

create or replace function edra_private.guard_announcement_targets() returns trigger
language plpgsql set search_path = '' as $$
declare target uuid := coalesce(new.announcement_id, old.announcement_id);
begin
  if tg_op = 'DELETE' and edra_private.announcement_purging(target) then return old; end if;
  if exists (select 1 from public.announcements a where a.id = target and a.state in ('published', 'withdrawn')) then
    raise exception 'announcement_history' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end $$;

create or replace function edra_private.guard_announcement_records() returns trigger
language plpgsql set search_path = '' as $$
declare target uuid := coalesce(new.announcement_id, old.announcement_id);
begin
  if tg_op = 'DELETE' and edra_private.announcement_purging(target) then return old; end if;
  if exists (select 1 from public.announcements a where a.id = target and a.state in ('published', 'withdrawn')) then
    raise exception 'announcement_history' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end $$;

create or replace function edra_private.guard_announcement_recipients() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if edra_private.announcement_purging(old.announcement_id) then return old; end if;
    raise exception 'announcement_history' using errcode = 'P0001';
  end if;
  if tg_op = 'INSERT' then
    if not exists (select 1 from public.announcements a where a.id = new.announcement_id and a.state = 'published' and a.published_at = new.created_at) then
      raise exception 'announcement_history' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if (new.announcement_id, new.academy_id, new.kind, new.recipient_key, new.record_id, new.user_id, new.created_at)
    is distinct from (old.announcement_id, old.academy_id, old.kind, old.recipient_key, old.record_id, old.user_id, old.created_at)
    or (old.read_at is not null and new.read_at is distinct from old.read_at
      and not (new.read_at is null and current_setting('edra.announcement_fixture', true) = old.announcement_id::text)) then
    raise exception 'announcement_history' using errcode = 'P0001';
  end if;
  return new;
end $$;

create or replace function edra_private.guard_announcement_reactions() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and edra_private.announcement_purging(old.announcement_id) then return old; end if;
  if not exists (select 1 from public.announcements a where a.id = coalesce(new.announcement_id, old.announcement_id) and a.state = 'published') then
    raise exception 'withdrawn' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end $$;

create or replace function edra_private.guard_announcement_revisions() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and edra_private.announcement_purging(old.announcement_id) then return old; end if;
  raise exception 'announcement_history' using errcode = 'P0001';
end $$;

create or replace function public.run_due_announcements(p_limit integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  due record;
  published integer := 0;
  failed integer := 0;
  reason text;
  stamp timestamptz := clock_timestamp();
  purged integer := 0;
  gone uuid;
begin
  -- Withdrawn announcements are deleted 5 minutes after withdrawal, with everything that belongs to them.
  for gone in select a.id from public.announcements a where a.state = 'withdrawn' and a.withdrawn_at <= stamp - interval '5 minutes'
    order by a.withdrawn_at, a.id limit 200 for update skip locked
  loop
    perform set_config('edra.announcement_purge', gone::text, true);
    delete from public.announcement_reactions where announcement_id = gone;
    delete from public.announcement_recipients where announcement_id = gone;
    delete from public.announcement_revisions where announcement_id = gone;
    delete from public.announcement_targets where announcement_id = gone;
    delete from public.announcement_records where announcement_id = gone;
    delete from public.announcements where id = gone;
    purged := purged + 1;
  end loop;
  perform set_config('edra.announcement_purge', '', true);

  update public.announcements a set state = 'scheduled', scheduled_for = stamp, scheduled_by = a.publish_on_by,
    publish_on_kind = null, publish_on_id = null, publish_on_by = null, version = a.version + 1, updated_at = stamp
  where a.id in (select w.id from public.announcements w where w.state = 'draft' and w.publish_on_id is not null
    and edra_private.announcement_record_released(w.academy_id, w.publish_on_kind, w.publish_on_id)
    order by w.updated_at, w.id limit 200 for update skip locked);

  for due in select a.id, a.scheduled_by from public.announcements a
    where a.state = 'scheduled' and a.scheduled_for <= clock_timestamp()
    order by a.scheduled_for, a.id limit least(greatest(coalesce(p_limit, 50), 1), 200)
    for update skip locked
  loop
    begin
      perform edra_private.announcement_publish(due.id, due.scheduled_by);
      published := published + 1;
    exception
      when sqlstate 'P0001' then
        reason := sqlerrm;
      update public.announcements set state = 'failed', failed_at = clock_timestamp(),
        failure = case when reason in ('author_unavailable', 'not_permitted', 'no_scope', 'audience_rejected', 'target_unavailable',
          'no_recipients', 'year_closed') then reason else 'validation' end, version = version + 1, updated_at = clock_timestamp()
      where id = due.id and state = 'scheduled';
        failed := failed + 1;
      -- An unexpected error leaves it scheduled for the next run; other due announcements still publish.
      when others then null;
    end;
  end loop;
  return jsonb_build_object('published', published, 'failed', failed, 'purged', purged);
end $$;

revoke all on function edra_private.announcement_purging(uuid) from public, anon, authenticated;

commit;
