-- Concern functions show people by display name, falling back to full name, like accountName() in the app.
-- Rewrites every concern function that reads profiles.full_name rather than restating each one.
do $$
declare f record; def text;
begin
  for f in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'edra_private') and p.prosrc like '%full_name%'
      and (p.proname like 'concern%' or p.prosrc like '%concern_%') loop
    def := pg_get_functiondef(f.oid);
    def := replace(def, '(select full_name from public.profiles',
      '(select coalesce(nullif(btrim(display_name), ''''), full_name) from public.profiles');
    def := replace(def, 'pr.full_name', 'coalesce(nullif(btrim(pr.display_name), ''''), pr.full_name)');
    execute def;
  end loop;
end $$;
