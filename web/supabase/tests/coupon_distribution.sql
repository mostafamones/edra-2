-- Disposable GitHub Actions database only; all fixtures roll back.
begin;

do $$ begin
  if (select count(*) from edra_db_test.target)<>1 or not exists(select 1 from edra_db_test.target where name like 'edra-db-check-%') then raise exception 'Isolated Edra test target required'; end if;
end $$;
create temporary table dist_ids(name text primary key,id uuid not null default gen_random_uuid());
insert into dist_ids(name) values('owner'),('instructor'),('outsider'),('academy'),('other-academy'),('type'),('batch-1'),('batch-2'),('batch-3');
grant select, insert on dist_ids to authenticated;
create function pg_temp.did(label text) returns uuid language sql as $$ select id from pg_temp.dist_ids where name=label $$;
create function pg_temp.dact(label text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims','',true);
  perform set_config('edra.verified_session','',true);
  perform set_config('request.jwt.claim.sub',pg_temp.did(label)::text,true);
end $$;
create function pg_temp.dcheck(ok boolean,label text) returns void language plpgsql as $$ begin if ok is not true then raise exception 'Coupon distribution assertion: %',label; end if; end $$;
create function pg_temp.derror(statement text,expected text) returns void language plpgsql as $$
begin
  begin execute statement; exception when others then
    if position(expected in sqlerrm)>0 then return; end if;
    raise exception 'Expected %, received %',expected,sqlerrm;
  end;
  raise exception 'Expected % but operation succeeded',expected;
end $$;
create function pg_temp.issue(reuse boolean,request uuid default gen_random_uuid()) returns jsonb language sql as $$
  select public.issue_content_coupon(pg_temp.did('academy'),pg_temp.did('type'),reuse,request)
$$;
-- Staff can't read content_coupons directly; these read it with the test owner's rights for assertions only.
create function pg_temp.batch_coupon_ids(batch uuid) returns uuid[] language sql security definer as $$
  select array(select id from public.content_coupons where batch_id=batch order by code) $$;
create function pg_temp.copied_count(coupon_type uuid,author uuid) returns bigint language sql security definer as $$
  select count(*) from public.content_coupons where type_id=coupon_type and copied_by=author $$;
create function pg_temp.stock() returns jsonb language sql as $$
  select s from jsonb_array_elements(public.get_content_coupon_stock(pg_temp.did('academy'),pg_temp.did('year'))) s where s->>'type_id'=pg_temp.did('type')::text
$$;

insert into auth.users(id) select id from dist_ids where name in ('owner','instructor','outsider');
insert into public.academies(id,name,slug,icon,subject,created_by) values
  (pg_temp.did('academy'),'Coupon distribution tests','dist-'||pg_temp.did('academy'),'school','Math',pg_temp.did('owner')),
  (pg_temp.did('other-academy'),'Other distribution','dist-b-'||pg_temp.did('other-academy'),'school','Math',pg_temp.did('outsider'));
insert into dist_ids(name,id) select 'year',id from public.academic_years where academy_id=pg_temp.did('academy');
insert into public.academy_memberships(academy_id,user_id,role,created_by) values
  (pg_temp.did('academy'),pg_temp.did('owner'),'owner',pg_temp.did('owner')),
  (pg_temp.did('academy'),pg_temp.did('instructor'),'instructor',pg_temp.did('owner')),
  (pg_temp.did('other-academy'),pg_temp.did('outsider'),'owner',pg_temp.did('outsider'));

select pg_temp.dact('owner');
select public.create_academy_coupon_type(pg_temp.did('academy'),pg_temp.did('year'),'Rotation','ROT',pg_temp.did('type'));
select public.generate_content_coupons(pg_temp.did('academy'),pg_temp.did('type'),2,pg_temp.did('batch-1'));
select public.generate_content_coupons(pg_temp.did('academy'),pg_temp.did('type'),1,pg_temp.did('batch-2'));
-- Make the batch order deterministic for the rotation (immutable batches: adjust through the trigger-free path).
alter table public.content_coupon_batches disable trigger content_coupon_batch_history;
update public.content_coupon_batches set created_at=created_at-interval '1 day' where id=pg_temp.did('batch-1');
alter table public.content_coupon_batches enable trigger content_coupon_batch_history;
create temporary table expected_order as
  select c.id,row_number() over(order by b.created_at,c.code) as n
  from public.content_coupons c join public.content_coupon_batches b on b.id=c.batch_id where c.type_id=pg_temp.did('type');
grant select on expected_order to authenticated;
create temporary table issued(n serial,result jsonb);
grant all on issued to authenticated;
grant usage on sequence issued_n_seq to authenticated;

set local role authenticated;
select pg_temp.dact('instructor');
select pg_temp.dcheck((pg_temp.stock()->>'unused')::int=3 and (pg_temp.stock()->>'available')::int=3,'every unused code starts available');

-- Every staff member copies; never-copied codes go first, oldest batch then code.
insert into issued(result) select pg_temp.issue(false);
insert into issued(result) select pg_temp.issue(false);
insert into issued(result) select pg_temp.issue(false);
select pg_temp.dcheck(not exists(
  select 1 from issued i join expected_order e on e.n=i.n where (i.result->>'coupon_id')::uuid<>e.id or (i.result->>'reused')::boolean
),'the rotation copies each unused code once in order');
select pg_temp.dcheck((select bool_and(i.result ? 'code' and i.result->>'prefix'='ROT' and i.result ? 'batch_id') from issued i),'an issue answers the printed code');
select pg_temp.dcheck((pg_temp.stock()->>'available')::int=0,'copied codes leave the round');

-- A full round asks before reusing and changes nothing.
select pg_temp.dcheck(pg_temp.issue(false)=jsonb_build_object('reuse_required',true,'unused',3),'a full round requires confirmation');
select pg_temp.dcheck(pg_temp.copied_count(pg_temp.did('type'),pg_temp.did('instructor'))=3,'copies record their author');

-- Confirmed reuse starts a new round with the code copied longest ago; the next copy continues without asking.
select pg_temp.dcheck((select (r->>'coupon_id')::uuid=(select id from expected_order where n=1) and (r->>'reused')::boolean from (select pg_temp.issue(true) r) x),'reuse copies the oldest copy');
insert into dist_ids(name) values('retry');
select pg_temp.dcheck((select (r->>'coupon_id')::uuid=(select id from expected_order where n=2) from (select pg_temp.issue(false,pg_temp.did('retry')) r) x),'the new round continues without asking');
select pg_temp.dcheck((pg_temp.issue(false,pg_temp.did('retry'))->>'coupon_id')::uuid=(select id from expected_order where n=2),'a retry answers the same code');
select pg_temp.derror(format('select public.issue_content_coupon(%L,%L,true,%L)',pg_temp.did('academy'),pg_temp.did('type'),pg_temp.did('retry')),'request_conflict');

-- Revoked codes leave the rotation; the round is then full again.
select pg_temp.dact('owner');
select public.revoke_content_coupon(pg_temp.did('academy'),(select id from expected_order where n=3),gen_random_uuid());
select pg_temp.dact('instructor');
select pg_temp.dcheck(pg_temp.issue(false)=jsonb_build_object('reuse_required',true,'unused',2),'revoked codes are excluded');

-- New batches join at the front; codes copied outside the rotation are marked and leave the round.
select pg_temp.dact('owner');
select public.generate_content_coupons(pg_temp.did('academy'),pg_temp.did('type'),2,pg_temp.did('batch-3'));
select pg_temp.dact('instructor');
select pg_temp.dcheck((pg_temp.stock()->>'available')::int=2,'a new batch is available');
select pg_temp.dcheck((public.mark_content_coupons_copied(pg_temp.did('academy'),(pg_temp.batch_coupon_ids(pg_temp.did('batch-3')))[1:1]||(select id from expected_order where n=3),gen_random_uuid())->>'copied')::int=1,'only unused codes are marked copied');
select pg_temp.dcheck((select (r->>'batch_id')::uuid=pg_temp.did('batch-3') from (select pg_temp.issue(false) r) x),'the uncopied new code is next');
select pg_temp.dcheck((select count(*) from jsonb_array_elements(public.get_content_coupon_batch(pg_temp.did('academy'),pg_temp.did('batch-3'))->'codes') c where c->>'copied_at' is not null)=2,'the batch read reports copies');
select pg_temp.derror(format('select public.mark_content_coupons_copied(%L,''{}''::uuid[],%L)',pg_temp.did('academy'),gen_random_uuid()),'validation');

-- Managers color types; the options read reports it; instructors and unknown colors are refused.
select pg_temp.dact('owner');
select public.set_content_coupon_type_color(pg_temp.did('academy'),pg_temp.did('type'),null,'teal');
select pg_temp.dcheck((select t->>'color' from jsonb_array_elements(public.get_content_coupon_options(pg_temp.did('academy'))->'types') t where t->>'id'=pg_temp.did('type')::text)='teal','the options read reports the color');
select pg_temp.derror(format('select public.set_content_coupon_type_color(%L,%L,null,''purple'')',pg_temp.did('academy'),pg_temp.did('type')),'validation');
select pg_temp.dact('instructor');
select pg_temp.derror(format('select public.set_content_coupon_type_color(%L,%L,null,''rose'')',pg_temp.did('academy'),pg_temp.did('type')),'forbidden');

-- Outsiders and another academy's type are refused.
select pg_temp.dact('outsider');
select pg_temp.derror(format('select public.issue_content_coupon(%L,%L,false,%L)',pg_temp.did('academy'),pg_temp.did('type'),gen_random_uuid()),'forbidden');
select pg_temp.derror(format('select public.get_content_coupon_stock(%L,%L)',pg_temp.did('academy'),pg_temp.did('year')),'forbidden');
select pg_temp.derror(format('select public.issue_content_coupon(%L,%L,false,%L)',pg_temp.did('other-academy'),pg_temp.did('type'),gen_random_uuid()),'validation');
reset role;
rollback;
select 'Coupon distribution passed' as result;
