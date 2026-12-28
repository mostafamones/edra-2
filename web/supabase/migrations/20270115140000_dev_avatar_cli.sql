-- Developer CLI avatar replacement for registered synthetic accounts.
begin;

alter table edra_private.dev_cli_writes drop constraint dev_cli_writes_operation_check;
alter table edra_private.dev_cli_writes add constraint dev_cli_writes_operation_check
  check (operation in (
    'paper-exam-unmarked', 'paper-exam-partial', 'lesson-create', 'lesson-progress',
    'progress-timeline', 'section-artwork', 'announcement-as', 'announcement-activity',
    'shared-student-link', 'avatar-set'
  ));

create function public.dev_avatar_set(
  p_grant_id uuid, p_token_hash text, p_project_ref text, p_key uuid,
  p_account text, p_avatar_path text, p_apply boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  scope jsonb;
  account edra_private.dev_accounts%rowtype;
  current_path text;
  fingerprint text;
  replay jsonb;
  receipt jsonb;
begin
  if p_apply is null or (p_apply and p_key is null)
    or p_account is null or p_account !~ '^account:(student|staff):[a-z0-9-]+$'
    or (p_apply and p_avatar_path is not null and p_avatar_path !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$') then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  scope := edra_private.dev_cli_scope(p_grant_id, p_token_hash, p_project_ref, p_apply);
  select * into account from edra_private.dev_accounts a
  where a.run_id = (scope->>'run_id')::uuid and a.logical_id = p_account
    and a.state = 'loaded' and a.user_id is not null
    and ((p_account like 'account:student:%' and a.kind = 'student')
      or (p_account like 'account:staff:%' and a.kind <> 'student'));
  if not found then raise exception using errcode = 'P0001', message = 'unregistered_account'; end if;
  select avatar_path into current_path from public.profiles where id = account.user_id;
  if not found then raise exception using errcode = 'P0001', message = 'unregistered_account'; end if;
  if p_apply and p_avatar_path is not null and (split_part(p_avatar_path, '/', 1) <> account.user_id::text
    or not exists (select 1 from storage.objects o where o.bucket_id = 'avatars' and o.name = p_avatar_path)) then
    raise exception using errcode = 'P0001', message = 'invalid_avatar';
  end if;
  fingerprint := md5(jsonb_build_array('avatar-set', p_account, p_avatar_path)::text);
  receipt := jsonb_build_object('operation', 'avatar-set', 'account', p_account,
    'userId', account.user_id, 'avatarPath', p_avatar_path, 'previous', current_path);
  if not p_apply then
    return receipt || jsonb_build_object('outcome', 'preview');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('dev_cli:' || (scope->>'developer_id') || ':' || p_key, 0));
  replay := edra_private.dev_cli_replay(scope, p_key, 'avatar-set', fingerprint);
  if replay is not null then return replay; end if;
  update public.profiles set avatar_path = p_avatar_path where id = account.user_id;
  return edra_private.dev_cli_record(scope, p_key, 'avatar-set',
    jsonb_build_object('account', p_account, 'user_id', account.user_id), fingerprint,
    receipt || jsonb_build_object('outcome', 'applied'));
end $$;

revoke all on function public.dev_avatar_set(uuid, text, text, uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function public.dev_avatar_set(uuid, text, text, uuid, text, text, boolean) to service_role;

commit;
