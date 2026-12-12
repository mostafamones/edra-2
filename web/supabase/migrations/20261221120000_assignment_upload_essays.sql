-- Keep existing attempts readable and allow staff to mark them. New essays require uploads.
create function edra_private.require_assignment_essay_upload()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.response_mode = 'typed' then
    if tg_op = 'INSERT' or old.response_mode is distinct from 'typed' then
      raise exception 'validation';
    end if;
  end if;
  return new;
end
$$;

revoke all on function edra_private.require_assignment_essay_upload() from public, anon, authenticated;
create trigger require_assignment_essay_upload
  before insert or update of response_mode on public.assignment_parts
  for each row execute function edra_private.require_assignment_essay_upload();
