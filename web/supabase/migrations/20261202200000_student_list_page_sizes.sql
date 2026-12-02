-- Accept the new table sizes while older clients can still request 10 or 20.
do $$
declare
  definition text := pg_get_functiondef(
    'public.list_student_records(uuid,uuid,text,text,text,text,text,text,jsonb,integer,integer,uuid[],boolean,text,text)'::regprocedure
  );
  old_validation text := 'p_page_size not in (10, 20, 50, 100)';
begin
  if (length(definition) - length(replace(definition, old_validation, ''))) <> length(old_validation) then
    raise exception 'Unexpected page-size validation in list_student_records';
  end if;

  execute replace(definition, old_validation, 'p_page_size not in (10, 15, 20, 30, 50, 100)');
end $$;
