-- The standing filter recreated list_student_records with a new signature, which reset it to the
-- default PUBLIC execute grant. Restore the earlier grants: signed-in staff only.
revoke all on function public.list_student_records(uuid, uuid, text, text, text, text, text, text, jsonb, integer, integer, uuid[], boolean, text, text) from public, anon;
grant execute on function public.list_student_records(uuid, uuid, text, text, text, text, text, text, jsonb, integer, integer, uuid[], boolean, text, text) to authenticated;
