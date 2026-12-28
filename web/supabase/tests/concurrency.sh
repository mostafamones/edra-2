#!/usr/bin/env bash
# Separate-session race tests for staff access, schedule/group/slot, student-record, import,
# student-code, check-in, attendance-correction, quiz and exam locking, label assignment/deletion, student online-access suspension, scheduled content publication, lesson curriculum placement, concern messaging, concern notifications, reviewed student joining, native recovery ticket claims, developer data CLI fixtures and scheduled announcements. Run only through `npm run test:db`, which validates the isolated target and
# exports its connection. Races need real concurrent transactions, so fixtures are committed under a
# run-specific academy, admin and ids. They are retained: preserved history (sessions, attendance,
# code ledger) cannot be removed through normal flows. Fresh identities keep reruns collision-free.
set -euo pipefail

[ "${GITHUB_ACTIONS:-}" = true ] && [ "${RUNNER_ENVIRONMENT:-}" = github-hosted ] \
  || { echo "concurrency: runs only on a GitHub-hosted Actions runner through scripts/db-ci.sh" >&2; exit 2; }

for name in EDRA_DB_TEST_CONN EDRA_DB_TEST_TARGET EDRA_DB_TEST_RUN; do
  [ -n "${!name:-}" ] || { echo "concurrency: $name is not set; run through npm run test:db" >&2; exit 2; }
done
expected_port="${EDRA_DB_TEST_PORT:-54322}"
[[ "$expected_port" =~ ^[0-9]+$ ]] \
  && [[ "$EDRA_DB_TEST_CONN" =~ ^postgres(ql)?://[^/@:?]+@127\.0\.0\.1:${expected_port}/postgres$ ]] \
  && [[ "$EDRA_DB_TEST_TARGET" =~ ^edra-db-check-[0-9]+-[0-9]+-[0-9a-f]{4}$ ]] \
  || { echo "concurrency: disposable CI connection and run marker required; nothing was written" >&2; exit 2; }
psqlx() { psql "$EDRA_DB_TEST_CONN" -v ON_ERROR_STOP=1 -X -q "$@"; }
unset PGHOSTADDR PGSERVICE PGSERVICEFILE
redact() {
  local text; text="$(cat)"
  [ -z "${PGPASSWORD:-}" ] || text="${text//"$PGPASSWORD"/<password>}"
  [ -z "${EDRA_DB_TEST_HOST:-}" ] || text="${text//"$EDRA_DB_TEST_HOST"/<host>}"
  [ -z "${EDRA_DB_TEST_USER:-}" ] || text="${text//"$EDRA_DB_TEST_USER"/<user>}"
  printf '%s\n' "$text"
}
uuid() { local h; h="$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')"; echo "${h:0:8}-${h:8:4}-4${h:13:3}-8${h:17:3}-${h:20:12}"; }

# Every connection re-proves the same target before the first write.
marker="$(psqlx -tA -c "select string_agg(name, ',') from edra_db_test.target" 2>/dev/null)" || marker=""
[ "$marker" = "$EDRA_DB_TEST_TARGET" ] || { echo "concurrency: target marker does not match; nothing was written" >&2; exit 2; }

RUN="$EDRA_DB_TEST_RUN"
TAG="edra-race-$RUN"
ACADEMY="$(uuid)"
SLUG="race-$RUN"
ADMIN="$(uuid)"
YEAR="$(uuid)"
GROUP_ARCH="$(uuid)"   # archive wins first
GROUP_SCHED="$(uuid)"  # schedule wins first

OUT="$(mktemp -d)"
setup_started=false
finish() {
  local status=$?
  if $setup_started; then
    echo "concurrency: retained fixtures for run $RUN: academy $ACADEMY (slug $SLUG), admin user $ADMIN"
  fi
  if [ "$status" -eq 0 ]; then
    rm -rf "$OUT"
  else
    for file in "$OUT"/*; do [ -f "$file" ] && redact <"$file" >"$file.tmp" && mv "$file.tmp" "$file"; done
    echo "concurrency: worker output kept in $OUT" >&2
  fi
}
trap finish EXIT

fail() { printf 'FAIL: %s\n' "$*" | redact >&2; exit 1; }
out() { cat "$OUT/$1" 2>/dev/null || true; }
rc() { cat "$OUT/$1.rc" 2>/dev/null || echo missing; }

# The holder waits inside its transaction until the named contender is blocked on a lock, has
# finished, or 15 seconds pass. It runs as the connecting role so it can see the other sessions.
read -r -d '' GATE_FN <<'SQL' || true
create function pg_temp.gate(contender text) returns void language plpgsql security definer as $gate$
declare deadline timestamptz := clock_timestamp() + interval '15 seconds'; seen boolean := false;
begin
  loop
    perform pg_stat_clear_snapshot();
    exit when exists (select 1 from pg_stat_activity where application_name = contender and wait_event_type = 'Lock');
    if exists (select 1 from pg_stat_activity where application_name = contender) then seen := true;
    elsif seen or clock_timestamp() > deadline then exit;
    end if;
    perform pg_sleep(0.05);
  end loop;
end $gate$;
SQL

# Each worker runs one transaction and records its own exit status; a missing status means it never
# finished. `run` waits for the worker, `start` leaves it in the background.
work() { # $1 name, $2 SQL
  if psqlx -c "begin; select set_config('application_name', '$TAG-$1', false); $2 commit;" >"$OUT/$1" 2>&1
  then echo 0 >"$OUT/$1.rc"; else echo $? >"$OUT/$1.rc"; fi
}
run() { work "$@"; }
start() { work "$@" & }
hold() { # $1 holder, $2 contender, $3 SQL that takes the contested lock
  [ ! -e "$OUT/$1.rc" ] || fail "duplicate worker name $1"
  start "$1" "$GATE_FN $3 select pg_temp.gate('$TAG-$2');"
  local deadline=$((SECONDS + 30))
  until psqlx -tA -c "select 1 from pg_stat_activity where application_name = '$TAG-$1' and wait_event = 'PgSleep'" | grep -qx 1; do
    [ "$(rc "$1")" = missing ] || fail "holder $1 ended before holding its lock: $(out "$1")"
    [ "$SECONDS" -lt "$deadline" ] || fail "holder $1 did not hold its lock within 30 seconds"
    sleep 0.2
  done
}
# A server-side rejection: a non-zero status with a reported error, not a lost connection (status 2).
rejected() { local s; s="$(rc "$1")"; [ "$s" != 0 ] && [ "$s" != 2 ] && [ "$s" != missing ] && grep -q 'ERROR:' "$OUT/$1"; }
expect_ok() { [ "$(rc "$1")" = 0 ] || fail "$2 (status $(rc "$1")): $(out "$1")"; }
expect_rejected() { # $1 worker, $2 message, $3 optional expected error text
  rejected "$1" && { [ -z "${3:-}" ] || grep -q "$3" "$OUT/$1"; } || fail "$2 (status $(rc "$1")): $(out "$1")"
}

setup_started=true
psqlx <<SQL
insert into auth.users (id) values ('$ADMIN');
insert into public.academies (id, name, slug, icon, subject, created_by)
  values ('$ACADEMY', 'Race $RUN', '$SLUG', 'school', 'Math', '$ADMIN');
update public.academic_years set id = '$YEAR', start_year = 2030,
  student_learning_started_at = now(), student_learning_start_source = 'legacy' where academy_id = '$ACADEMY';
insert into public.academy_memberships (academy_id, user_id, role, created_by)
  values ('$ACADEMY', '$ADMIN', 'owner', '$ADMIN');
insert into public.academy_levels (academy_id, level_id, sort_order) values ('$ACADEMY', 'secondary-1', 10);
insert into public.groups (id, academy_id, academic_year_id, level_id, name) values
  ('$GROUP_ARCH', '$ACADEMY', '$YEAR', 'secondary-1', 'Race A'),
  ('$GROUP_SCHED', '$ACADEMY', '$YEAR', 'secondary-1', 'Race B');
SQL

as_admin="set local role authenticated; set local request.jwt.claim.sub = '$ADMIN';"
create_sched() { # $1 group id, $2 title
  echo "select public.create_schedule('$ACADEMY','$YEAR','$2','one_off','group','$1',null,null,true,null,'[]'::jsonb,'[{\"date\":\"2030-10-01\",\"startsAt\":\"10:00\",\"endsAt\":\"11:00\"}]'::jsonb);"
}
archive() { echo "update public.groups set archived_at = now() where id = '$1';"; }

# 1. Archive holds the group lock; a concurrent schedule insert must end up rejected.
hold 1a 1b "$as_admin $(archive "$GROUP_ARCH")"
start 1b "$as_admin $(create_sched "$GROUP_ARCH" 'Race sched 1')"
wait
expect_ok 1a "the archive holding the group lock failed"
expect_rejected 1b "schedule created on a group archived concurrently"

# 2. Schedule insert holds the group share lock; a concurrent archive must be rejected.
hold 2a 2b "$as_admin $(create_sched "$GROUP_SCHED" 'Race sched 2')"
start 2b "$as_admin $(archive "$GROUP_SCHED")"
wait
expect_ok 2a "the schedule holding the group lock failed"
expect_rejected 2b "group archived despite a concurrently created schedule"
psqlx -tA -c "select count(*) from public.groups where id = '$GROUP_SCHED' and archived_at is null" | grep -qx 1 \
  || fail "group with a schedule ended up archived"

# S1-S4. Staff access races. Membership changes take the target advisory lock, then the actor and
# target rows in user_id order; acceptance takes the recipient advisory lock, then the creator row.
as_user() { echo "set local role authenticated; set local request.jwt.claim.sub = '$1';"; }
phone() { echo "2010$(od -An -N4 -tu4 /dev/urandom | tr -d ' ' | tail -c 9 | sed -e :a -e 's/^.\{1,7\}$/0&/;ta')"; }
token() { od -An -N22 -tx1 /dev/urandom | tr -d ' \n' | cut -c1-43; }
HEAD1="$(uuid)"; HEAD2="$(uuid)"; STAFF_ADMIN="$(uuid)"; STAFF_INST="$(uuid)"; RECIPIENT1="$(uuid)"; RECIPIENT2="$(uuid)"
RPHONE1="$(phone)"; RPHONE2="$(phone)"; TOKEN1="$(token)"; TOKEN2="$(token)"
psqlx <<SQL
insert into auth.users (id) values ('$HEAD1'), ('$HEAD2'), ('$STAFF_ADMIN'), ('$STAFF_INST');
insert into auth.users (id, phone, phone_confirmed_at) values ('$RECIPIENT1', '$RPHONE1', now()), ('$RECIPIENT2', '$RPHONE2', now());
insert into public.academy_memberships (academy_id, user_id, role, created_by) values
  ('$ACADEMY', '$HEAD1', 'head_admin', '$ADMIN'), ('$ACADEMY', '$HEAD2', 'head_admin', '$ADMIN'),
  ('$ACADEMY', '$STAFF_ADMIN', 'admin', '$ADMIN'), ('$ACADEMY', '$STAFF_INST', 'instructor', '$ADMIN');
SQL
psqlx -c "begin; $(as_user "$STAFF_ADMIN") select public.create_staff_invitation('$ACADEMY', '+$RPHONE1', 'instructor', '$TOKEN1', 'race-1'); commit;" | grep -q created \
  || fail "could not create the race invitation for S1"
psqlx -c "begin; $(as_user "$HEAD1") select public.create_staff_invitation('$ACADEMY', '+$RPHONE2', 'instructor', '$TOKEN2', 'race-2'); commit;" | grep -q created \
  || fail "could not create the race invitation for S2"
member_state() { psqlx -tA -c "select role || ':' || (suspended_at is not null) from public.academy_memberships where academy_id = '$ACADEMY' and user_id = '$1'"; }

# S1. Suspending the creator holds their row; a concurrent acceptance of their invitation waits and
#     then finds the creator without authority. No membership is created.
hold s1a s1b "$as_admin select public.suspend_staff_member('$ACADEMY', '$STAFF_ADMIN');"
start s1b "$(as_user "$RECIPIENT1") select public.accept_staff_invitation('$TOKEN1');"
wait
expect_ok s1a "the suspension holding the creator row failed"
expect_ok s1b "an acceptance waiting on the creator failed"
grep -q inviter_unavailable "$OUT/s1b" || fail "an invitation from a creator suspended concurrently was accepted: $(out s1b)"
[ -z "$(member_state "$RECIPIENT1")" ] || fail "acceptance created a membership from a suspended creator"
psqlx -c "begin; $as_admin select public.restore_staff_member('$ACADEMY', '$STAFF_ADMIN'); commit;" | grep -q restored \
  || fail "could not restore the S1 creator"

# S2. Acceptance holds the creator row; a concurrent suspension of the creator waits, then applies.
#     The completed acceptance stands.
hold s2a s2b "$(as_user "$RECIPIENT2") select public.accept_staff_invitation('$TOKEN2');"
start s2b "$as_admin select public.suspend_staff_member('$ACADEMY', '$HEAD1');"
wait
expect_ok s2a "the acceptance holding the creator row failed"
expect_ok s2b "a suspension waiting on an acceptance failed"
grep -q joined "$OUT/s2a" || fail "the acceptance did not join: $(out s2a)"
grep -q suspended "$OUT/s2b" || fail "the creator was not suspended after the acceptance: $(out s2b)"
[ "$(member_state "$RECIPIENT2")" = "instructor:false" ] || fail "the accepted membership is wrong: $(member_state "$RECIPIENT2")"
psqlx -c "begin; $as_admin select public.restore_staff_member('$ACADEMY', '$HEAD1'); commit;" | grep -q restored \
  || fail "could not restore the S2 creator"

# S3. Two Head Admins target each other at once. Both are refused (peers), and the opposing row
#     locks are taken in one order, so neither deadlocks.
hold s3a s3b "$(as_user "$HEAD1") select public.suspend_staff_member('$ACADEMY', '$HEAD2');"
start s3b "$(as_user "$HEAD2") select public.suspend_staff_member('$ACADEMY', '$HEAD1');"
wait
expect_ok s3a "a peer suspension attempt failed instead of being refused"
expect_ok s3b "an opposing peer suspension attempt failed instead of being refused"
grep -q forbidden "$OUT/s3a" && grep -q forbidden "$OUT/s3b" || fail "a Head Admin managed a peer: $(out s3a) $(out s3b)"
[ "$(member_state "$HEAD1"),$(member_state "$HEAD2")" = "head_admin:false,head_admin:false" ] \
  || fail "peer Head Admins changed: $(member_state "$HEAD1"),$(member_state "$HEAD2")"

# S4. The Owner demotes an Admin while a Head Admin suspends them: the suspension waits, then
#     applies to the demoted member. The role change does not restore access and nothing is lost.
hold s4a s4b "$as_admin select public.change_staff_member_role('$ACADEMY', '$STAFF_ADMIN', 'instructor');"
start s4b "$(as_user "$HEAD2") select public.suspend_staff_member('$ACADEMY', '$STAFF_ADMIN');"
start s4c "$(as_user "$STAFF_ADMIN") select public.suspend_staff_member('$ACADEMY', '$STAFF_INST');"
wait
expect_ok s4a "the role change holding the member row failed"
expect_ok s4b "a suspension waiting on a role change failed"
expect_ok s4c "an action by the member being changed failed instead of being decided"
grep -q suspended "$OUT/s4b" || fail "the demoted member was not suspended: $(out s4b)"
[ "$(member_state "$STAFF_ADMIN")" = "instructor:true" ] || fail "role change and suspension did not both apply: $(member_state "$STAFF_ADMIN")"

# 3. Two sessions each delete a different slot of a two-slot schedule; one must be rejected.
psqlx >/dev/null <<SQL
begin; $as_admin
select public.create_schedule('$ACADEMY','$YEAR','Race slots','recurring','level',null,'secondary-1',null,true,null,
  '[{"weekday":1,"startsAt":"09:00","endsAt":"10:00"},{"weekday":2,"startsAt":"09:00","endsAt":"10:00"}]'::jsonb, '[]'::jsonb);
commit;
SQL
race_slots="(select id from public.schedules where academy_id = '$ACADEMY' and title = 'Race slots')"
del() { echo "$as_admin delete from public.schedule_slots where weekday = $1 and schedule_id = $race_slots;"; }
hold 3a 3b "$(del 1)"
start 3b "$(del 2)"
wait
for worker in 3a 3b; do [ "$(rc "$worker")" = 0 ] || rejected "$worker" || fail "slot delete $worker did not complete: $(out "$worker")"; done
remaining="$(psqlx -tA -c "select count(*) from public.schedule_slots where schedule_id = $race_slots")"
[ "$remaining" -ge 1 ] || fail "concurrent final-slot deletes emptied a recurring schedule"
rejected 3a || rejected 3b || fail "both final-slot deletes committed"

# 4. Two sessions create students with the same phone in different formats; exactly one commits.
GROUP_STUDENT_ARCH="$(uuid)"  # archive wins first
GROUP_STUDENT_PLACE="$(uuid)" # placement wins first
psqlx <<SQL
insert into public.groups (id, academy_id, academic_year_id, level_id, name) values
  ('$GROUP_STUDENT_ARCH', '$ACADEMY', '$YEAR', 'secondary-1', 'Race students A'),
  ('$GROUP_STUDENT_PLACE', '$ACADEMY', '$YEAR', 'secondary-1', 'Race students B');
SQL
create_student() { # $1 name, $2 student phone, $3 group id or null
  local group="null"; [ "$3" != null ] && group="'$3'"
  echo "select public.create_student_record('$ACADEMY','$YEAR','$1','$2','01112223333','secondary-1',null,$group,'in_person');"
}
hold 4a 4b "$as_admin $(create_student 'Race dup 1' '01055556666' null)"
start 4b "$as_admin $(create_student 'Race dup 2' '+20 10 5555 6666' null)"
wait
expect_ok 4a "first concurrent student creation failed"
expect_rejected 4b "concurrent duplicate did not report duplicate_student_phone" duplicate_student_phone
psqlx -tA -c "select count(*) from public.academy_student_profiles p where p.academy_id = '$ACADEMY'
  and not exists (select 1 from public.annual_student_records r where r.academy_student_profile_id = p.id)" | grep -qx 0 \
  || fail "a failed concurrent creation left an orphan student profile"

# 5. Archive holds the group lock; a concurrent student placement into it must be rejected.
hold 5a 5b "$as_admin $(archive "$GROUP_STUDENT_ARCH")"
start 5b "$as_admin $(create_student 'Race placed 1' '01066667777' "$GROUP_STUDENT_ARCH")"
wait
expect_ok 5a "the archive holding the group lock failed"
expect_rejected 5b "student placed into a group archived concurrently"

# 6. Placement holds the group share lock; a concurrent archive must be rejected.
hold 6a 6b "$as_admin $(create_student 'Race placed 2' '01077778888' "$GROUP_STUDENT_PLACE")"
start 6b "$as_admin $(archive "$GROUP_STUDENT_PLACE")"
wait
expect_ok 6a "the placement holding the group lock failed"
expect_rejected 6b "group archived despite a concurrently placed student"
psqlx -tA -c "select count(*) from public.annual_student_records where primary_group_id = '$GROUP_STUDENT_PLACE'" | grep -qx 1 \
  || fail "concurrently placed student is missing"

# Imports and bulk group changes ------------------------------------------------------------------
GROUP_BULK_ARCH="$(uuid)"   # archive wins first
GROUP_BULK_MOVE="$(uuid)"   # group change wins first
GROUP_IMPORT="$(uuid)"      # archived while an import batch waits
psqlx <<SQL
insert into public.groups (id, academy_id, academic_year_id, level_id, name) values
  ('$GROUP_BULK_ARCH', '$ACADEMY', '$YEAR', 'secondary-1', 'Race bulk A'),
  ('$GROUP_BULK_MOVE', '$ACADEMY', '$YEAR', 'secondary-1', 'Race bulk B'),
  ('$GROUP_IMPORT', '$ACADEMY', '$YEAR', 'secondary-1', 'Race import');
SQL
student_row() { # $1 ordinal, $2 name, $3 phone, $4 optional group name
  local group=""; [ -n "${4:-}" ] && group=",\"group\":\"$4\""
  echo "{\"ordinal\":$1,\"source_row\":$1,\"values\":{\"full_name\":\"$2\",\"student_phone\":\"$3\",\"parent_phone\":\"01112223333\"$group}}"
}
make_import() { # $1 file name, $2 JSON rows; prints the confirmed session id
  psqlx -tA <<SQL | grep -E '^[0-9a-f-]{36}$' | tail -1
begin; $as_admin
select set_config('race.s', public.start_student_import('$ACADEMY', '$YEAR', '$1', 'json', null, jsonb_array_length('$2'::jsonb),
  '{"level_id": "secondary-1", "participation_type": "in_person"}', null)::text, true);
select public.stage_student_import_rows(current_setting('race.s')::uuid, '$2'::jsonb);
select public.confirm_student_import(current_setting('race.s')::uuid, public.finalize_student_import(current_setting('race.s')::uuid));
select current_setting('race.s');
commit;
SQL
}
process() { echo "$as_admin select public.process_student_import_batch('$1', 0);"; }
academy_phones() { echo "select count(*) from public.annual_student_records where academy_id = '$ACADEMY' and student_phone in ($1)"; }

# 7. Two tabs submit the same batch; the second waits on the session lock and creates nothing more.
S7="$(make_import 'Race overlap' "[$(student_row 1 'Overlap 1' 01088880001),$(student_row 2 'Overlap 2' 01088880002)]")"
[ -n "$S7" ] || fail "could not prepare the overlapping import"
hold 7a 7b "$(process "$S7")"
start 7b "$(process "$S7")"
wait
expect_ok 7a "the first batch submission failed"
expect_ok 7b "a repeated batch failed"
psqlx -tA -c "$(academy_phones "'+201088880001', '+201088880002'")" | grep -qx 2 \
  || fail "overlapping batch submissions created duplicate records"
psqlx -tA -c "select state || ':' || created_count from public.student_import_sessions where id = '$S7'" | grep -qx 'completed:2' \
  || fail "overlapping batch submissions left the session inconsistent"

# 8. Two imports with the same student phone run at once; one creates it and the other skips it.
S8A="$(make_import 'Race dup A' "[$(student_row 1 'Import dup A' 01099990001)]")"
S8B="$(make_import 'Race dup B' "[$(student_row 1 'Import dup B' '+20 10 9999 0001')]")"
[ -n "$S8A" ] && [ -n "$S8B" ] || fail "could not prepare the duplicate imports"
hold 8a 8b "$(process "$S8A")"
start 8b "$(process "$S8B")"
wait
expect_ok 8a "the first duplicate import failed"
expect_ok 8b "a concurrent duplicate import errored instead of skipping"
psqlx -tA -c "$(academy_phones "'+201099990001'")" | grep -qx 1 \
  || fail "concurrent imports created the same student phone twice"
psqlx -tA -c "select outcome || ':' || outcome_code from public.student_import_rows where session_id = '$S8B'" | grep -qx 'skipped:duplicate_existing' \
  || fail "the losing import did not record a duplicate skip"

# 9. A group archive and a bulk move into it race; whichever commits first wins.
new_student() { # $1 name, $2 phone, $3 group id or null; prints the record id
  printf 'begin; %s %s commit;\n' "$as_admin" "$(create_student "$1" "$2" "$3" | sed 's/^select /select id from /')" \
    | psqlx -tA | grep -E '^[0-9a-f-]{36}$'
}
R9A="$(new_student 'Bulk race A' 01077770001 null)"
R9B="$(new_student 'Bulk race B' 01077770002 null)"
[ -n "$R9A" ] && [ -n "$R9B" ] || fail "could not create bulk race students"
move() { echo "$as_admin select public.set_student_records_group('$ACADEMY', '$YEAR', '[{\"id\":\"$1\",\"version\":1}]', '$2');"; }
hold 9a 9b "$as_admin $(archive "$GROUP_BULK_ARCH")"
start 9b "$(move "$R9A" "$GROUP_BULK_ARCH")"
wait
expect_ok 9a "the archive holding the group lock failed"
expect_rejected 9b "students moved into a group archived concurrently"
hold 9c 9d "$(move "$R9B" "$GROUP_BULK_MOVE")"
start 9d "$as_admin $(archive "$GROUP_BULK_MOVE")"
wait
expect_ok 9c "the bulk move holding the group lock failed"
expect_rejected 9d "group archived despite a concurrent bulk move into it"
psqlx -tA -c "select count(*) from public.annual_student_records where id = '$R9B' and primary_group_id = '$GROUP_BULK_MOVE'" | grep -qx 1 \
  || fail "the bulk move that won is missing"

# 10. A group archived while an import batch waits turns that row into a failure, not a batch error.
S10="$(make_import 'Race import group' "[$(student_row 1 'Import placed' 01066660001 'Race import'),$(student_row 2 'Import plain' 01066660002)]")"
[ -n "$S10" ] || fail "could not prepare the group import"
hold 10a 10b "$as_admin $(archive "$GROUP_IMPORT")"
start 10b "$(process "$S10")"
wait
expect_ok 10a "the archive holding the group lock failed"
expect_ok 10b "a concurrent group archive failed the whole batch"
psqlx -tA -c "select string_agg(outcome || ':' || coalesce(outcome_code, ''), ',' order by ordinal) from public.student_import_rows where session_id = '$S10'" \
  | grep -qx 'failed:invalid_placement,created:' || fail "the archived group's row was not recorded as a failure"

# 11. Student code settings: two first saves race; exactly one wins and the other is stale.
save_codes() { echo "$as_admin select public.save_student_code_settings('$ACADEMY', $1, $2, '####', '[]');"; }
hold 11a 11b "$(save_codes 0 true)"
start 11b "$(save_codes 0 false)"
wait
expect_ok 11a "the first student code save failed"
expect_rejected 11b "concurrent first student code saves did not produce one stale save" stale_settings
psqlx -tA -c "select enabled::text || ':' || version from public.student_code_settings where academy_id = '$ACADEMY'" | grep -qx 'true:1' \
  || fail "the winning student code save is missing"

# 12. An in-flight issuer holds the settings share lock; a concurrent disable waits for it, and an
#     issue attempted after the disable commits is rejected.
issue() { # $1 record, $2 code
  echo "insert into public.student_code_assignments (academy_id, academic_year_id, academy_student_profile_id, annual_student_record_id, level_id, code, code_version, issued_by)
    select academy_id, academic_year_id, academy_student_profile_id, id, level_id, '$2', 1, '$ADMIN' from public.annual_student_records where id = '$1';"
}
R12="$(new_student 'Code race' 01055550001 null)"
[ -n "$R12" ] || fail "could not create the code race student"
hold 12a 12b "$(issue "$R12" 0001)"
start 12b "$(save_codes 1 false)"
wait
expect_ok 12a "the in-flight issuer failed"
expect_ok 12b "the disable waiting on the issuer failed"
run 12c "$(issue "$R12" 0002)"
expect_rejected 12c "a code was issued after disable, or failed for the wrong reason" codes_disabled

# 13. Two issuers race for the same never-issued string on different records: exactly one wins, the
#     other fails at the reservation registry, and the string stays reserved.
psqlx -c "begin; $(save_codes 2 true) commit;"
R13A="$(new_student 'Reserve race A' 01055550013 null)"
R13B="$(new_student 'Reserve race B' 01055550014 null)"
[ -n "$R13A" ] && [ -n "$R13B" ] || fail "could not create the reservation race students"
hold 13a 13b "$(issue "$R13A" 0130)"
start 13b "$(issue "$R13B" 0130)"
wait
expect_ok 13a "the first issuer of the shared code failed"
expect_rejected 13b "concurrent issuers of one code did not produce exactly one winner" code_taken

# 14-16. Code check-in races. A live session with coded students; each case holds a conflicting
#     change open while a scan arrives, then the scan must observe the committed result.
GROUP_SCAN="$(uuid)"
psqlx -c "insert into public.groups (id, academy_id, academic_year_id, level_id, name) values ('$GROUP_SCAN', '$ACADEMY', '$YEAR', 'secondary-1', 'Scan race');"
R14="$(new_student 'Scan race one' 01055550021 "$GROUP_SCAN")"
R15="$(new_student 'Scan race two' 01055550022 "$GROUP_SCAN")"
R16="$(new_student 'Scan race three' 01055550023 "$GROUP_SCAN")"
[ -n "$R14" ] && [ -n "$R15" ] && [ -n "$R16" ] || fail "could not create the scan race students"
SCHED_SCAN="$(psqlx -tA <<SQL | grep -E '^[0-9a-f-]{36}$' | tail -1
begin; $as_admin
select public.create_schedule('$ACADEMY','$YEAR','Scan race weekly','recurring','group','$GROUP_SCAN',null,null,true,null,
  '[{"weekday":1,"startsAt":"17:00","endsAt":"18:30"}]'::jsonb, '[]'::jsonb);
commit;
SQL
)"
SESSION_SCAN="$(psqlx -tA <<SQL | grep -E '^[0-9a-f-]{36}$' | tail -1
begin; $as_admin
select session_id from public.start_session('$ACADEMY', '$SCHED_SCAN', '$(uuid)');
commit;
SQL
)"
[ -n "$SESSION_SCAN" ] || fail "could not start the scan race session"
assign_code() { echo "select public.change_student_code('$ACADEMY','$1','assign','$2',0,gen_random_uuid());"; }
psqlx -c "begin; $as_admin $(assign_code "$R14" 0140) $(assign_code "$R15" 0150) $(assign_code "$R16" 0160) commit;"
scan() { echo "$as_admin select public.check_in_attendance_by_code('$ACADEMY','$SESSION_SCAN','$1',gen_random_uuid(),null);"; }

# 14. A retirement holds the record lock; a concurrent scan waits, then is rejected as retired.
hold 14a 14b "$as_admin select public.change_student_code('$ACADEMY','$R14','retire',null,1,gen_random_uuid());"
start 14b "$(scan 0140)"
wait
expect_ok 14a "the retirement holding the record lock failed"
expect_rejected 14b "a scan checked in a holder retired concurrently" student_code_retired
psqlx -tA -c "select count(*) from public.attendance_records where session_id = '$SESSION_SCAN' and annual_student_record_id = '$R14'" | grep -qx 0 \
  || fail "attendance was written for a retired code"

# 15. A non-level edit holds the record lock; the scan waits and then succeeds (only a real level
#     change retires a code; that path is covered in student_code_checkin.sql).
hold 15a 15b "update public.annual_student_records set level_id = 'secondary-1', student_phone = '+201055559999' where id = '$R15';"
start 15b "$(scan 0150)"
wait
expect_ok 15a "the contact edit holding the record lock failed"
expect_ok 15b "a contact edit must not block a scan"

# 16. Disabling holds the settings lock; a concurrent scan waits and then fails as disabled.
hold 16a 16b "$(save_codes 3 false)"
start 16b "$(scan 0160)"
wait
expect_ok 16a "the disable holding the settings lock failed"
expect_rejected 16b "a scan ran against codes disabled concurrently" student_codes_disabled

# 17. Two instructors scanning the same student at once: one records, the other sees already recorded.
psqlx -c "begin; $(save_codes 4 true) commit;"
start 17a "$(scan 0160)"
start 17b "$(scan 0160)"
wait
expect_ok 17a "a simultaneous scan failed"
expect_ok 17b "a simultaneous scan failed"
psqlx -tA -c "select version || ':' || status from public.attendance_records where session_id = '$SESSION_SCAN' and annual_student_record_id = '$R16'" | grep -qx '1:present' \
  || fail "simultaneous scans wrote the student more than once"

# 18-21. Session archival races. Archival locks the session row first, like every attendance write.
new_session() { # $1 title; prints the session id of a fresh live session on a fresh schedule
  local sched
  sched="$(psqlx -tA <<SQL | grep -E '^[0-9a-f-]{36}$' | tail -1
begin; $as_admin
select public.create_schedule('$ACADEMY','$YEAR','$1','recurring','group','$GROUP_SCAN',null,null,true,null,
  '[{"weekday":2,"startsAt":"17:00","endsAt":"18:30"}]'::jsonb, '[]'::jsonb);
commit;
SQL
)"
  echo "$sched" >"$OUT/schedule-$1"
  psqlx -tA <<SQL | grep -E '^[0-9a-f-]{36}$' | tail -1
begin; $as_admin
select session_id from public.start_session('$ACADEMY', '$sched', '$(uuid)');
commit;
SQL
}
archive_now() { echo "$as_admin select public.archive_session('$ACADEMY','$1',(select metadata_version from public.sessions where id = '$1'),gen_random_uuid());"; }
uuid_check_in() { echo "$as_admin select public.check_in_attendance('$ACADEMY','$1','$2',gen_random_uuid());"; }
archived() { psqlx -tA -c "select archived_at is not null from public.sessions where id = '$1'" | grep -qx t; }

# 18. Archive holds the session lock; a concurrent check-in waits and is rejected as archived.
S18="$(new_session 'Archive race 18')"
[ -n "$S18" ] || fail "could not start the archive race session 18"
hold 18a 18b "$(archive_now "$S18")"
start 18b "$(uuid_check_in "$S18" "$R15")"
wait
expect_ok 18a "the archive holding the session lock failed"
expect_rejected 18b "a check-in was written to a session archived concurrently" session_archived
psqlx -tA -c "select count(*) from public.attendance_records where session_id = '$S18'" | grep -qx 0 \
  || fail "attendance was written after archival"

# 19. Finalization holds the session lock; a concurrent archive waits, then archives and stops the
#     effects that finalization created. No effect stays deliverable.
S19="$(new_session 'Archive race 19')"
[ -n "$S19" ] || fail "could not start the archive race session 19"
psqlx -c "begin; $(uuid_check_in "$S19" "$R15") commit;" >/dev/null
hold 19a 19b "$as_admin select public.publish_attendance('$ACADEMY','$S19',1,gen_random_uuid());"
start 19b "$(archive_now "$S19")"
wait
expect_ok 19a "the finalization holding the session lock failed"
expect_ok 19b "the archive waiting on finalization failed"
archived "$S19" || fail "the session was not archived after finalization"
psqlx -tA -c "select count(*) from public.attendance_effects e where e.session_id = '$S19'
  and not exists (select 1 from public.attendance_effect_suppressions x where x.effect_id = e.id)" | grep -qx 0 \
  || fail "an effect created by a concurrent finalization escaped archival"

# 20. Archive holds the live session; a concurrent end reports already ended and a concurrent start
#     with a new key waits and starts a new live session instead of returning the archived one.
S20="$(new_session 'Archive race 20')"
[ -n "$S20" ] || fail "could not start the archive race session 20"
SCHED20="$(cat "$OUT/schedule-Archive race 20")"
hold 20a 20b "$(archive_now "$S20")"
start 20b "$as_admin select public.end_session('$ACADEMY','$S20');"
start 20c "$as_admin select session_id, outcome from public.start_session('$ACADEMY','$SCHED20','$(uuid)');"
wait
expect_ok 20a "the archive holding the session lock failed"
expect_ok 20b "a concurrent end failed"
expect_ok 20c "a concurrent start failed"
grep -q already_ended "$OUT/20b" || fail "a concurrent end did not see the archived session as ended: $(out 20b)"
grep -q started "$OUT/20c" && ! grep -q "$S20" "$OUT/20c" || fail "a concurrent start returned the archived session: $(out 20c)"
psqlx -tA -c "select count(*) from public.sessions where schedule_id = '$SCHED20' and state = 'live'" | grep -qx 1 \
  || fail "the schedule does not have exactly one new live session"

# 21. A future effect consumer holds its claim (session share lock); a concurrent archive waits,
#     then stops nothing that was already claimed and dispatched, and a later claim gets nothing.
S21="$(new_session 'Archive race 21')"
[ -n "$S21" ] || fail "could not start the archive race session 21"
psqlx -c "begin; $(uuid_check_in "$S21" "$R15") $as_admin select public.publish_attendance('$ACADEMY','$S21',1,gen_random_uuid()); commit;" >/dev/null
E21="$(psqlx -tA -c "select id from public.attendance_effects where session_id = '$S21' limit 1")"
[ -n "$E21" ] || fail "no effect to claim for race 21"
hold 21a 21b "select (edra_private.claim_attendance_effect('$E21')).id; update public.attendance_effects set processed_at = now() where id = '$E21';"
start 21b "$(archive_now "$S21")"
wait
expect_ok 21a "the claim holding the session share lock failed"
expect_ok 21b "the archive waiting on a claim failed"
grep -q "$E21" "$OUT/21a" || fail "the in-flight claim did not get the pending effect: $(out 21a)"
psqlx -tA -c "select count(*) from public.attendance_effect_suppressions where effect_id = '$E21'" | grep -qx 0 \
  || fail "archival suppressed an effect that was already dispatched"
psqlx -tA -c "select edra_private.claim_attendance_effect('$E21') is null" | grep -qx t \
  || fail "a dispatched effect could be claimed again"

# 34-36. Attendance correction races. Every command takes the session row first.
# 34. Two adds of the same unexpected attendee: one appends, the other waits and reports the existing
#     entry. Exactly one roster snapshot exists.
S34="$(new_session 'Attendee race 34')"
[ -n "$S34" ] || fail "could not start the attendee race session 34"
hold 34a 34b "$as_admin select public.add_session_attendee('$ACADEMY','$S34','$R12',0,gen_random_uuid());"
start 34b "$as_admin select public.add_session_attendee('$ACADEMY','$S34','$R12',0,gen_random_uuid());"
wait
expect_ok 34a "the add holding the session lock failed"
expect_ok 34b "a concurrent duplicate add failed"
grep -q '"added"' "$OUT/34a" || fail "the first add did not append: $(out 34a)"
grep -q already_on_roster "$OUT/34b" || fail "a concurrent duplicate add did not report the existing entry: $(out 34b)"
psqlx -tA -c "select count(*) from public.session_roster_entries where session_id = '$S34' and annual_student_record_id = '$R12' and origin = 'unexpected'" | grep -qx 1 \
  || fail "duplicate adds did not produce exactly one unexpected roster entry"

# 35. All-remaining absence holds the session; a concurrent manual edit made against version 0
#     waits, then conflicts. The unexpected attendee from an add is never marked absent.
S35="$(new_session 'Absence race 35')"
[ -n "$S35" ] || fail "could not start the absence race session 35"
psqlx -c "begin; $as_admin select public.add_session_attendee('$ACADEMY','$S35','$R12',0,gen_random_uuid()); commit;" >/dev/null
hold 35a 35b "$as_admin select public.mark_unrecorded_absent('$ACADEMY','$S35',1,gen_random_uuid());"
start 35b "$as_admin select public.apply_attendance_changes('$ACADEMY','$S35','[{\"annual_student_record_id\":\"$R14\",\"status\":\"present\",\"expected_version\":0}]'::jsonb,'set',gen_random_uuid());"
wait
expect_ok 35a "the absence command holding the session lock failed"
expect_ok 35b "a concurrent manual edit failed"
grep -q '"updated"' "$OUT/35a" || fail "the absence command did not apply: $(out 35a)"
grep -q conflict "$OUT/35b" || fail "a manual edit over a concurrent absence did not conflict: $(out 35b)"
psqlx -tA -c "select status from public.attendance_records where session_id = '$S35' and annual_student_record_id = '$R14'" | grep -qx absent \
  || fail "the absence command result was overwritten"
psqlx -tA -c "select count(*) from public.attendance_records where session_id = '$S35' and annual_student_record_id = '$R12'" | grep -qx 0 \
  || fail "the unexpected attendee was marked absent"

# 36. A Late check-in holds the session; a concurrent finalization of the reviewed revision waits,
#     then publishes Late. No transient Present is ever official.
S36="$(new_session 'Late race 36')"
[ -n "$S36" ] || fail "could not start the late race session 36"
psqlx >/dev/null -c "begin; set local session_replication_role = replica; update public.sessions set started_at = started_at - interval '30 minutes' where id = '$S36'; commit;"
hold 36a 36b "$as_admin select public.check_in_attendance_with_late('$ACADEMY','$S36','$R14',gen_random_uuid(),10);"
start 36b "$as_admin select public.publish_attendance('$ACADEMY','$S36',1,gen_random_uuid());"
wait
expect_ok 36a "the Late check-in holding the session lock failed"
expect_ok 36b "the finalization waiting on the check-in failed"
psqlx -tA -c "select status || ':' || coalesce(published_status::text, '-') from public.attendance_records where session_id = '$S36' and annual_student_record_id = '$R14'" | grep -qx late:late \
  || fail "finalization did not publish the atomic Late check-in"

# Quizzes are retired (20261201130000_quiz_retirement.sql) and every quiz table rejects writes. The
# legacy quiz races below keep covering the retained engine on this disposable database by lifting
# that fence; scenario R1 then races the fence itself against concurrent quiz work and creation.
quiz_fence() { # $1 enable | disable
  echo "do \$fence\$ declare t record; begin for t in select tgrelid::regclass as rel, tgname from pg_trigger
    where tgfoid = 'edra_private.reject_quiz_write'::regproc and not tgisinternal loop
    execute format('alter table %s $1 trigger %I', t.rel, t.tgname); end loop; end \$fence\$;"
}
psqlx >/dev/null -c "$(quiz_fence disable)"
# Quiz student phones use a separate range from the import fixtures above.
# 22-25. Quiz races. Per-student commands take the quiz key-share lock and the student's work row;
#     quiz-wide commands (corrections, closure settlement) take the quiz exclusively.
QUIZ="$(uuid)"
QR1="$(new_student 'Quiz race 1' 01088880021 null)"
QR2="$(new_student 'Quiz race 2' 01088880022 null)"
[ -n "$QR1" ] && [ -n "$QR2" ] || fail "could not create quiz race students"
psqlx >/dev/null <<SQL
begin; $as_admin
select public.create_quiz('$ACADEMY','$YEAR','$QUIZ','{"title":"Race quiz","audience":"level","level_id":"secondary-1","parts":[{"title":"P","kind":"question_sheet","questions":[{"prompt":"Q","max_score":"1","choices":[{"label":"A","is_correct":true},{"label":"B"}]}]}]}');
select public.configure_quiz_availability('$ACADEMY','$QUIZ',1,now() - interval '1 minute',now() + interval '1 hour');
commit;
SQL
QQ="$(psqlx -tA -c "select id from public.quiz_questions where quiz_id = '$QUIZ'")"
QCA="$(psqlx -tA -c "select id from public.quiz_choices where question_id = '$QQ' and position = 1")"
QCB="$(psqlx -tA -c "select id from public.quiz_choices where question_id = '$QQ' and position = 2")"
[ -n "$QQ" ] && [ -n "$QCA" ] && [ -n "$QCB" ] || fail "could not create the race quiz"

# 22. Two students start at once: both record work-start on the quiz row without deadlocking.
hold 22a 22b "select edra_private.start_quiz_attempt_for('$QUIZ','$QR1');"
start 22b "select edra_private.start_quiz_attempt_for('$QUIZ','$QR2');"
wait
expect_ok 22a "the first concurrent quiz start failed"
expect_ok 22b "the second concurrent quiz start failed"
psqlx -tA -c "select count(*) from public.quiz_attempts where quiz_id = '$QUIZ'" | grep -qx 2 || fail "concurrent starts did not create one attempt each"

# 23. Physical confirmation holds the student's work row; the student's concurrent final online
#     submission waits and reports source_conflict. Exactly one (physical) submission exists.
hold 23a 23b "$as_admin select public.confirm_quiz_physical('$ACADEMY','$QUIZ','$QR1',0,gen_random_uuid());"
start 23b "select edra_private.submit_quiz_attempt_for('$QUIZ','$QR1',gen_random_uuid());"
wait
expect_ok 23a "the physical confirmation holding the work row failed"
expect_ok 23b "the concurrent online submission failed"
grep -q source_conflict "$OUT/23b" || fail "the losing online submission did not report source_conflict: $(out 23b)"
psqlx -tA -c "select string_agg(source::text, ',') from public.quiz_submissions where quiz_id = '$QUIZ' and annual_student_record_id = '$QR1'" \
  | grep -qx physical || fail "the student does not have exactly one physical submission"

# 24. A key correction holds the quiz; an announcement prepared at the old scoring revision waits and
#     is rejected, so no result is published on a stale basis.
psqlx >/dev/null -c "select edra_private.save_quiz_answers_for('$QUIZ','$QR2',0,'[{\"question_id\":\"$QQ\",\"choice_id\":\"$QCA\"}]',gen_random_uuid());"
V24="$(psqlx -tA -c "select version from public.quiz_work where quiz_id = '$QUIZ' and annual_student_record_id = '$QR1'")"
hold 24a 24b "$as_admin select public.correct_quiz_key('$ACADEMY','$QUIZ','$QQ','$QCB',1,gen_random_uuid());"
start 24b "$as_admin select public.announce_quiz_results('$ACADEMY','$QUIZ',1,'[{\"annual_student_record_id\":\"$QR1\",\"expected_version\":$V24}]',gen_random_uuid());"
wait
expect_ok 24a "the correction holding the quiz failed"
expect_rejected 24b "an announcement on a stale scoring basis was accepted" stale_basis
psqlx -tA -c "select count(*) from public.quiz_result_publications where quiz_id = '$QUIZ' and annual_student_record_id = '$QR1'" | grep -qx 0 \
  || fail "a result was published on a stale scoring basis"

# 25. The worker settles actual closure while holding the quiz; a late answer save waits, then
#     reports finalized. The saved answer is unchanged and the effective time is the closure.
psqlx >/dev/null -c "update public.quizzes set opens_at = now() - interval '2 hours', closes_at = now() - interval '3 minutes', actual_closes_at = now() - interval '1 minute' where id = '$QUIZ';"
hold 25a 25b "select edra_private.settle_quiz_closure('$QUIZ');"
start 25b "select edra_private.save_quiz_answers_for('$QUIZ','$QR2',1,'[{\"question_id\":\"$QQ\",\"choice_id\":\"$QCB\"}]',gen_random_uuid());"
wait
expect_ok 25a "the closure settlement holding the quiz failed"
expect_ok 25b "the late answer save failed"
grep -q finalized "$OUT/25b" || fail "the late save did not report finalized: $(out 25b)"
psqlx -tA -c "select s.reason = 'window_closed' and s.submitted_at = z.actual_closes_at and a.choice_id = '$QCA'
  from public.quiz_submissions s join public.quizzes z on z.id = s.quiz_id
  join public.quiz_submission_answers a on a.submission_id = s.id
  where s.quiz_id = '$QUIZ' and s.annual_student_record_id = '$QR2'" | grep -qx t \
  || fail "the late save crossed the cutoff or the effective time is wrong"

# 27-33. Exam races. Same lock order as quizzes: year (share), exam row (key share for per-student
#     commands, for update for exam-wide ones), the student's record (share), the work row, the attempt.
EXAM="$(uuid)"
ER1="$(new_student 'Exam race 1' 01088880011 null)"
ER2="$(new_student 'Exam race 2' 01088880012 null)"
ER3="$(new_student 'Exam race 3' 01088880013 null)"
ER4="$(new_student 'Exam race 4' 01088880014 null)"
[ -n "$ER1" ] && [ -n "$ER2" ] && [ -n "$ER3" ] && [ -n "$ER4" ] || fail "could not create exam race students"
psqlx >/dev/null <<SQL
begin; $as_admin
select public.create_exam('$ACADEMY','$YEAR','$EXAM','{"title":"Race exam","audience":"level","level_id":"secondary-1","time_limit_minutes":60,"parts":[{"title":"P","kind":"question_sheet","questions":[{"prompt":"Q","max_score":"1","choices":[{"label":"A","is_correct":true},{"label":"B"}]}]}]}');
select public.configure_exam_availability('$ACADEMY','$EXAM',1,now() - interval '1 minute',now() + interval '1 hour');
commit;
SQL
EQ="$(psqlx -tA -c "select id from public.exam_questions where exam_id = '$EXAM'")"
ECA="$(psqlx -tA -c "select id from public.exam_choices where question_id = '$EQ' and position = 1")"
ECB="$(psqlx -tA -c "select id from public.exam_choices where question_id = '$EQ' and position = 2")"
[ -n "$EQ" ] && [ -n "$ECA" ] && [ -n "$ECB" ] || fail "could not create the race exam"

# 27. Two students start at once: both record work-start on the exam row without deadlocking.
hold 27a 27b "select edra_private.start_exam_attempt_for('$EXAM','$ER1');"
start 27b "select edra_private.start_exam_attempt_for('$EXAM','$ER2');"
wait
expect_ok 27a "the first concurrent exam start failed"
expect_ok 27b "the second concurrent exam start failed"
psqlx -tA -c "select count(*) from public.exam_attempts where exam_id = '$EXAM'" | grep -qx 2 || fail "concurrent exam starts did not create one attempt each"

# 28. Physical confirmation holds the work row; the concurrent online submission reports source_conflict.
hold 28a 28b "$as_admin select public.confirm_exam_physical('$ACADEMY','$EXAM','$ER1',0,gen_random_uuid());"
start 28b "select edra_private.submit_exam_attempt_for('$EXAM','$ER1',gen_random_uuid());"
wait
expect_ok 28a "the exam physical confirmation holding the work row failed"
expect_ok 28b "the concurrent exam online submission failed"
grep -q source_conflict "$OUT/28b" || fail "the losing exam online submission did not report source_conflict: $(out 28b)"
psqlx -tA -c "select string_agg(source::text, ',') from public.exam_submissions where exam_id = '$EXAM' and annual_student_record_id = '$ER1'" \
  | grep -qx physical || fail "the exam student does not have exactly one physical submission"

# 29. The other order: the online submission holds the work row; a concurrent physical confirmation
#     reports source_conflict and the saved online answer is the accepted work.
psqlx >/dev/null -c "select edra_private.save_exam_answers_for('$EXAM','$ER2',0,'[{\"question_id\":\"$EQ\",\"choice_id\":\"$ECA\"}]',gen_random_uuid());"
hold 29a 29b "select edra_private.submit_exam_attempt_for('$EXAM','$ER2',gen_random_uuid());"
start 29b "$as_admin select public.confirm_exam_physical('$ACADEMY','$EXAM','$ER2',0,gen_random_uuid());"
wait
expect_ok 29a "the exam online submission holding the work row failed"
expect_ok 29b "the concurrent exam physical confirmation failed"
grep -q source_conflict "$OUT/29b" || fail "the losing physical confirmation did not report source_conflict: $(out 29b)"
psqlx -tA -c "select string_agg(source::text || ':' || reason::text, ',') from public.exam_submissions where exam_id = '$EXAM' and annual_student_record_id = '$ER2'" \
  | grep -qx online:submitted || fail "the exam student does not have exactly one online submission"

# 30. A key correction holds the exam; an announcement prepared at the old scoring revision waits and is rejected.
V30="$(psqlx -tA -c "select version from public.exam_work where exam_id = '$EXAM' and annual_student_record_id = '$ER1'")"
hold 30a 30b "$as_admin select public.correct_exam_key('$ACADEMY','$EXAM','$EQ','$ECB',1,gen_random_uuid());"
start 30b "$as_admin select public.announce_exam_results('$ACADEMY','$EXAM',1,'[{\"annual_student_record_id\":\"$ER1\",\"expected_version\":$V30}]',gen_random_uuid());"
wait
expect_ok 30a "the exam correction holding the exam failed"
expect_rejected 30b "an exam announcement on a stale scoring basis was accepted" stale_basis
psqlx -tA -c "select count(*) from public.exam_result_publications where exam_id = '$EXAM' and annual_student_record_id = '$ER1'" | grep -qx 0 \
  || fail "an exam result was published on a stale scoring basis"

# 31. A placement move holds the student's record; a concurrent physical confirmation waits, then
#     finds the student outside the audience and accepts nothing.
psqlx >/dev/null -c "insert into public.academy_levels (academy_id, level_id, sort_order) values ('$ACADEMY', 'secondary-2', 11) on conflict do nothing;"
hold 31a 31b "update public.annual_student_records set level_id = 'secondary-2' where id = '$ER3';"
start 31b "$as_admin select public.confirm_exam_physical('$ACADEMY','$EXAM','$ER3',0,gen_random_uuid());"
wait
expect_ok 31a "the placement move holding the record failed"
expect_rejected 31b "a physical confirmation was accepted for a student moved out concurrently" not_eligible
psqlx -tA -c "select count(*) from public.exam_submissions where exam_id = '$EXAM' and annual_student_record_id = '$ER3'" | grep -qx 0 \
  || fail "work was accepted for a student who left the audience"

# 32. The worker settles actual closure while holding the exam; a late departure waits, then reports
#     finalized: the deadline wins, the departure count is unchanged and the reason is window_closed.
psqlx >/dev/null -c "select edra_private.start_exam_attempt_for('$EXAM','$ER4');"
psqlx >/dev/null -c "update public.exams set opens_at = now() - interval '2 hours', closes_at = now() - interval '3 minutes', actual_closes_at = now() - interval '1 minute' where id = '$EXAM';"
hold 32a 32b "select edra_private.settle_exam_closure('$EXAM');"
start 32b "select edra_private.record_exam_departure_for('$EXAM','$ER4',gen_random_uuid(),'$EQ');"
wait
expect_ok 32a "the exam closure settlement holding the exam failed"
expect_ok 32b "the late departure failed"
grep -q finalized "$OUT/32b" || fail "the late departure did not report finalized: $(out 32b)"
psqlx -tA -c "select s.reason = 'window_closed' and s.submitted_at = z.actual_closes_at and a.departure_count = 0
  from public.exam_submissions s join public.exams z on z.id = s.exam_id join public.exam_attempts a on a.id = s.attempt_id
  where s.exam_id = '$EXAM' and s.annual_student_record_id = '$ER4'" | grep -qx t \
  || fail "the late departure reclassified the closure submission"

# 33. Preparation holds a fresh exam exclusively; a concurrent first physical confirmation waits, then
#     confirms against the saved structure and locks it. Neither deadlocks.
EXAM2="$(uuid)"
psqlx >/dev/null -c "begin; $as_admin select public.create_exam('$ACADEMY','$YEAR','$EXAM2','{\"title\":\"Race exam 2\",\"audience\":\"level\",\"level_id\":\"secondary-1\",\"time_limit_minutes\":30,\"parts\":[{\"title\":\"P\",\"kind\":\"written_work\",\"questions\":[{\"prompt\":\"Q\",\"max_score\":\"2\"}]}]}'); commit;"
hold 33a 33b "$as_admin select public.update_exam('$ACADEMY','$EXAM2',1,'{\"title\":\"Race exam 2 (edited)\",\"audience\":\"level\",\"level_id\":\"secondary-1\",\"time_limit_minutes\":30,\"parts\":[{\"title\":\"P\",\"kind\":\"written_work\",\"questions\":[{\"prompt\":\"Q\",\"max_score\":\"3\"}]}]}');"
start 33b "$as_admin select public.confirm_exam_physical('$ACADEMY','$EXAM2','$ER2',0,gen_random_uuid());"
wait
expect_ok 33a "the preparation holding the exam failed"
expect_ok 33b "the first physical confirmation waiting on preparation failed"
grep -qi deadlock "$OUT/33a" "$OUT/33b" && fail "preparation and the first physical confirmation deadlocked"
psqlx -tA -c "select structure_locked_at is not null and max_score = 3 from public.exams where id = '$EXAM2'" | grep -qx t \
  || fail "the confirmation did not lock the saved structure"

# 46-47. Exam editor claims (EDRA-233). Claims lock the attempt row before the claim row, after the
#     usual year/exam/record/work order, so concurrent editors serialize on the attempt.
EXAM3="$(uuid)"
ER5="$(new_student 'Exam race 5' 01088880015 null)"
[ -n "$ER5" ] || fail "could not create the editor race student"
psqlx >/dev/null <<SQL
begin; $as_admin
select public.create_exam('$ACADEMY','$YEAR','$EXAM3','{"title":"Race exam 3","audience":"level","level_id":"secondary-1","time_limit_minutes":60,"parts":[{"title":"P","kind":"question_sheet","questions":[{"prompt":"Q","max_score":"1","choices":[{"label":"A","is_correct":true},{"label":"B"}]}]}]}');
select public.configure_exam_availability('$ACADEMY','$EXAM3',1,now() - interval '1 minute',now() + interval '1 hour');
commit;
SQL
EQ3="$(psqlx -tA -c "select id from public.exam_questions where exam_id = '$EXAM3'")"
ECA3="$(psqlx -tA -c "select id from public.exam_choices where question_id = '$EQ3' and position = 1")"
[ -n "$EQ3" ] && [ -n "$ECA3" ] || fail "could not create the editor race exam"
psqlx >/dev/null -c "select edra_private.start_exam_attempt_for('$EXAM3','$ER5');"
claims3="select string_agg(c.generation::text, ',') from public.exam_editor_claims c join public.exam_attempts a on a.id = c.attempt_id where a.exam_id = '$EXAM3'"

# 46. Two tabs claim the same attempt at once: the first holds the attempt row; the second waits, then
#     finds the live claim and is busy. Exactly one claim of generation 1 exists.
hold 46a 46b "select edra_private.claim_exam_editor_for('$EXAM3','$ER5',null);"
start 46b "select edra_private.claim_exam_editor_for('$EXAM3','$ER5',null);"
wait
expect_ok 46a "the first concurrent editor claim failed"
expect_ok 46b "the second concurrent editor claim failed"
grep -q '"claimed"' "$OUT/46a" || fail "the first editor did not claim: $(out 46a)"
grep -q '"busy"' "$OUT/46b" || fail "the second editor was not refused as busy: $(out 46b)"
psqlx -tA -c "$claims3" | grep -qx 1 || fail "concurrent claims did not leave exactly one generation-1 claim"
T46="$(grep -o '"token": "[0-9a-f]\{64\}"' "$OUT/46a" | grep -o '[0-9a-f]\{64\}')"
[ -n "$T46" ] || fail "the first editor's token was not returned"

# 47. After the lease expires, a recovering device claims generation 2 while the stale editor's save
#     waits on the attempt; the save then finds a replaced generation and writes nothing.
psqlx >/dev/null -c "update public.exam_editor_claims set expires_at = claimed_at where attempt_id = (select id from public.exam_attempts where exam_id = '$EXAM3' and annual_student_record_id = '$ER5');"
hold 47a 47b "select edra_private.claim_exam_editor_for('$EXAM3','$ER5',null);"
start 47b "select edra_private.save_my_exam_answers_for('$EXAM3','$ER5','$T46',0,'[{\"question_id\":\"$EQ3\",\"choice_id\":\"$ECA3\"}]',gen_random_uuid(),1);"
wait
expect_ok 47a "the recovering claim failed"
expect_ok 47b "the stale editor's save failed"
grep -q editor_lost "$OUT/47b" || fail "the stale editor's save was not fenced: $(out 47b)"
psqlx -tA -c "$claims3" | grep -qx 2 || fail "recovery did not create generation 2"
psqlx -tA -c "select answers_version from public.exam_attempts where exam_id = '$EXAM3' and annual_student_record_id = '$ER5'" | grep -qx 0 \
  || fail "a stale editor's save was accepted"
# Scenario 26 closes the year last, which is refused while an attempt is still running.
psqlx >/dev/null -c "select edra_private.submit_exam_attempt_for('$EXAM3','$ER5',gen_random_uuid());"

# 37-45. Assignment required cohorts/late eligibility. Keep assignment -> year -> recipient,
# with the annual-record lock before receiving first work and no reverse assignment lock on moves.
COHORT_A="$(uuid)"
COHORT_B="$(uuid)"
COHORT_C="$(uuid)"
COHORT_D="$(uuid)"
COHORT_E="$(uuid)"
cohort_draft='{"title":"Cohort race","audience":"level","level_id":"secondary-1","parts":[{"title":"P","kind":"file_upload","questions":[{"prompt":"","max_score":"2"}]}]}'
hold 37a 37b "$as_admin select public.create_assignment('$ACADEMY','$YEAR','$COHORT_A','$cohort_draft');"
start 37b "$as_admin $(create_student 'Cohort late concurrent' 01088880031 null)"
wait
expect_ok 37a "cohort capture failed"
expect_ok 37b "concurrent enrollment failed"
LATE34="$(psqlx -tA -c "select id from public.annual_student_records where academy_id='$ACADEMY' and student_phone='+201088880031'")"
psqlx -tA -c "select not exists(select 1 from public.assignment_cohort_members where assignment_id='$COHORT_A' and annual_student_record_id='$LATE34')
 and (edra_private.assignment_recipient_context('$COHORT_A','$LATE34')->>'eligible')::boolean" | grep -qx t || fail "late enrollment was required or was undiscoverable"

# 38. Audience change wins the assignment lock; first work for an excluded record is rejected.
hold 38a 38b "$as_admin select public.update_assignment('$ACADEMY','$COHORT_A',1,'$cohort_draft'::jsonb || '{\"level_id\":\"secondary-2\"}'::jsonb);"
start 38b "$as_admin select public.record_assignment_work('$ACADEMY','$COHORT_A','$ER2',1,'submitted',now(),'');"
wait
expect_ok 38a "audience reset failed"
expect_rejected 38b "work entered after audience reset excluded the student" not_recipient

# 39. First work wins; a simultaneous audience reset is refused and membership is retained.
psqlx >/dev/null -c "begin; $as_admin select public.create_assignment('$ACADEMY','$YEAR','$COHORT_B','$cohort_draft'); commit;"
hold 39a 39b "$as_admin select public.record_assignment_work('$ACADEMY','$COHORT_B','$ER2',1,'submitted',now(),'');"
start 39b "$as_admin select public.update_assignment('$ACADEMY','$COHORT_B',1,'$cohort_draft'::jsonb || '{\"level_id\":\"secondary-2\"}'::jsonb);"
wait
expect_ok 39a "first work holding the assignment failed"
expect_rejected 39b "audience reset removed a student whose work began concurrently" structure_locked
psqlx -tA -c "select work_status='submitted' from public.assignment_recipients where assignment_id='$COHORT_B' and annual_student_record_id='$ER2'" | grep -qx t || fail "first work lost after audience race"

# 40. Placement wins the annual row. First work sees the committed new placement; the requirement
#     ends without deleting the existing recipient. No assignment lock is taken by placement.
psqlx >/dev/null -c "begin; $as_admin select public.create_assignment('$ACADEMY','$YEAR','$COHORT_C','$cohort_draft'); commit;"
hold 40a 40b "update public.annual_student_records set level_id='secondary-2' where id='$ER1';"
start 40b "$as_admin select public.record_assignment_work('$ACADEMY','$COHORT_C','$ER1',1,'submitted',now(),'');"
wait
expect_ok 40a "placement exit holding annual record failed"
expect_rejected 40b "first work accepted after placement exit" not_recipient
psqlx -tA -c "select requirement_ended_at is not null from public.assignment_cohort_members where assignment_id='$COHORT_C' and annual_student_record_id='$ER1'" | grep -qx t || fail "unfinished requirement not ended"

# 41. Optional first marking holds the annual record; placement waits. After both commits its work
#     and mark survive and the required denominator remains exactly the captured count.
psqlx >/dev/null -c "begin; $as_admin select public.create_assignment('$ACADEMY','$YEAR','$COHORT_D','$cohort_draft'); commit;"
LATE38="$(new_student 'Optional mark race' 01088880032 null)"
PART38="$(psqlx -tA -c "select id from public.assignment_parts where assignment_id='$COHORT_D'")"
COUNT38="$(psqlx -tA -c "select recipient_count from public.assignments where id='$COHORT_D'")"
hold 41a 41b "$as_admin select public.save_assignment_marks('$ACADEMY','$COHORT_D','$LATE38',null,1,'{\"marks\":[{\"part_id\":\"$PART38\",\"score\":\"1\"}]}',gen_random_uuid());"
start 41b "update public.annual_student_records set level_id='secondary-2' where id='$LATE38';"
wait
expect_ok 41a "optional marking holding annual record failed"
expect_ok 41b "placement after optional marking failed"
psqlx -tA -c "select a.recipient_count=$COUNT38 and x.work_status='submitted' and m.score=1
 from public.assignments a join public.assignment_recipients x on x.assignment_id=a.id
 join public.assignment_marks m on m.assignment_id=x.assignment_id and m.annual_student_record_id=x.annual_student_record_id
 where a.id='$COHORT_D' and x.annual_student_record_id='$LATE38'" | grep -qx t || fail "placement erased optional work or changed required count"

# 42. A GET projection while start is uncommitted sees an overview; after commit it sees the same
#     started attempt's questions. Read transactions never create attempts or extend deadlines.
psqlx >/dev/null -c "begin; $as_admin select public.configure_exam_availability('$ACADEMY','$EXAM2',(select version from public.exams where id='$EXAM2'),now()-interval '1 minute',now()+interval '1 hour'); commit;"
# ER1 left secondary-1 in scenario 37; restore placement for this independent exam read/start race.
psqlx >/dev/null -c "update public.annual_student_records set level_id='secondary-1' where id='$ER1';"
hold 42a 42b "select edra_private.start_exam_attempt_for('$EXAM2','$ER1');"
start 42b "select edra_private.exam_student_state('$EXAM2','$ER1')->'parts';"
wait
expect_ok 42a "attempt start during projection race failed"
expect_ok 42b "projection during start failed"
grep -q '\[\]' "$OUT/42b" || fail "pre-commit projection exposed questions"
psqlx -tA -c "select jsonb_array_length(edra_private.exam_student_state('$EXAM2','$ER1')->'parts')=1" | grep -qx t || fail "committed own start did not reveal material"
psqlx >/dev/null -c "select edra_private.submit_exam_attempt_for('$EXAM2','$ER1',gen_random_uuid());"

# 43. An optional student's announcement and placement exit commit without a reverse lock or
#     changed result basis. Placement cannot turn the optional recipient into required work.
psqlx >/dev/null -c "update public.annual_student_records set level_id='secondary-1' where id='$LATE38';"
hold 43a 43b "$as_admin select public.publish_assignment_results('$ACADEMY','$COHORT_D','[{\"annual_student_record_id\":\"$LATE38\",\"expected_version\":2}]',gen_random_uuid());"
start 43b "update public.annual_student_records set level_id='secondary-2' where id='$LATE38';"
wait
expect_ok 43a "optional announcement failed during placement exit"
expect_ok 43b "placement exit failed during optional announcement"
psqlx -tA -c "select edra_private.assignment_recipient_json('$COHORT_D','$LATE38')->>'publication_state'='published'
 and not exists(select 1 from public.assignment_cohort_members where assignment_id='$COHORT_D' and annual_student_record_id='$LATE38')" | grep -qx t || fail "placement changed optional official history"

# 44. A staff contact edit wins the annual row while an existing-record completion is waiting.
#     Completion rechecks its locked match, reports changed, and links/creates no replacement profile.
USER41="$(uuid)"
RECORD41="$(new_student 'Invite contact race' 01088880024 null)"
psqlx >/dev/null <<SQL
insert into auth.users(id,phone,phone_confirmed_at) values('$USER41','201088880024',now());
update public.profiles set full_name='Invite race student' where id='$USER41';
insert into public.student_profiles(user_id,parent_phone,parent_phone_verified_at,level_id)
 values('$USER41','+201100000000',now(),'secondary-1');
SQL
TOKEN41="$(psqlx -tA -c "begin; $as_admin select public.set_student_invite('$ACADEMY',true)->>'inviteToken'; commit;" | tail -1)"
hold 44a 44b "update public.annual_student_records set student_phone='+201088880026' where id='$RECORD41';"
start 44b "set local role authenticated; set local request.jwt.claim.sub='$USER41'; select public.complete_student_invite('$TOKEN41',null,null);"
wait
expect_ok 44a "staff contact change failed"
expect_ok 44b "invite completion failed during contact change"
grep -q changed "$OUT/44b" || fail "stale existing-record confirmation did not report changed"
psqlx -tA -c "select not exists(select 1 from public.academy_student_profiles where academy_id='$ACADEMY' and user_id='$USER41')" | grep -qx t || fail "stale confirmation linked or created a profile"

# 45. Concurrent completions for one new student serialize on the existing academy/verified-phone
#     lock. A repeated completion gets connected, with one profile and one annual participation.
USER42="$(uuid)"
psqlx >/dev/null <<SQL
insert into auth.users(id,phone,phone_confirmed_at) values('$USER42','201088880025',now());
update public.profiles set full_name='Concurrent invite student' where id='$USER42';
insert into public.student_profiles(user_id,parent_phone,parent_phone_verified_at,level_id)
 values('$USER42','+201100000000',now(),'secondary-1');
SQL
hold 45a 45b "set local role authenticated; set local request.jwt.claim.sub='$USER42'; select public.complete_student_invite('$TOKEN41',null,null);"
start 45b "set local role authenticated; set local request.jwt.claim.sub='$USER42'; select public.complete_student_invite('$TOKEN41',null,null);"
wait
expect_ok 45a "first invite completion failed"
expect_ok 45b "concurrent invite retry failed"
grep -q connected "$OUT/45a" && grep -q connected "$OUT/45b" || fail "concurrent invitation completion did not connect both callers"
psqlx -tA -c "select count(*)=1 from public.academy_student_profiles p join public.annual_student_records r on r.academy_student_profile_id=p.id
 where p.academy_id='$ACADEMY' and p.user_id='$USER42' and r.academic_year_id='$YEAR'" | grep -qx t || fail "concurrent completion duplicated participation"

# 49. Reviewed (native) completion: the student reviewed a record, then a staff edit of its shown
#     details wins the annual row. The waiting confirm re-derives its confirmation under the lock,
#     reports changed and links nothing; a fresh review then connects.
USER43="$(uuid)"
RECORD43="$(new_student 'Reviewed race' 01088880027 null)"
psqlx >/dev/null <<SQL
insert into auth.users(id,phone,phone_confirmed_at) values('$USER43','201088880027',now());
update public.profiles set full_name='Reviewed race student' where id='$USER43';
insert into public.student_profiles(user_id,parent_phone,parent_phone_verified_at,level_id)
 values('$USER43','+201100000000',now(),'secondary-1');
SQL
as_user43="set local role authenticated; set local request.jwt.claim.sub='$USER43';"
CONF43="$(psqlx -tA -c "begin; $as_user43 select public.preview_student_invite('$TOKEN41')->>'confirmation'; commit;" | tail -1)"
[[ "$CONF43" =~ ^[0-9a-f]{64}$ ]] || fail "reviewed existing record returned no confirmation"
hold 49a 49b "update public.annual_student_records set full_name='Reviewed race renamed' where id='$RECORD43';"
start 49b "$as_user43 select public.confirm_student_invite('$TOKEN41','connect','$CONF43',null,null);"
wait
expect_ok 49a "staff rename failed"
expect_ok 49b "reviewed completion failed during rename"
grep -q changed "$OUT/49b" || fail "stale reviewed confirmation did not report changed"
psqlx -tA -c "select not exists(select 1 from public.academy_student_profiles where academy_id='$ACADEMY' and user_id='$USER43')" | grep -qx t || fail "stale reviewed confirmation linked a profile"
CONF43B="$(psqlx -tA -c "begin; $as_user43 select public.preview_student_invite('$TOKEN41')->>'confirmation'; commit;" | tail -1)"
[ "$CONF43B" != "$CONF43" ] || fail "renamed record kept its confirmation"
psqlx -tA -c "begin; $as_user43 select public.confirm_student_invite('$TOKEN41','connect','$CONF43B',null,null)->>'result'; commit;" | tail -1 | grep -qx connected || fail "fresh reviewed confirmation did not connect"

# 48. Native recovery ticket: two password changes claim the same ticket at once. The second waits on
#     the ticket row, then finds it held and loses; it stays unusable after the holder commits.
USER48="$(uuid)"; TICKET48="$(uuid)"
psqlx >/dev/null <<SQL
insert into auth.users(id) values('$USER48');
begin; set local role service_role; select public.issue_recovery_ticket('$TICKET48','$USER48',now()+interval '10 minutes'); commit;
SQL
claim48() { echo "set local role service_role; select case when public.claim_recovery_ticket('$TICKET48','$1') then 'claim-won' else 'claim-lost' end;"; }
hold 48a 48b "$(claim48 "$(uuid)")"
start 48b "$(claim48 "$(uuid)")"
wait
expect_ok 48a "first recovery claim failed"
expect_ok 48b "concurrent recovery claim failed"
grep -q claim-won "$OUT/48a" && grep -q claim-lost "$OUT/48b" || fail "concurrent recovery claims both won or both lost"
psqlx -tA -c "begin; set local role service_role; select public.claim_recovery_ticket('$TICKET48','$(uuid)'); commit;" | grep -qx f || fail "held recovery ticket was claimable again"

# Late optional assignment work must also queue behind and fail a year close (scenario 26).
psqlx >/dev/null -c "begin; $as_admin select public.create_assignment('$ACADEMY','$YEAR','$COHORT_E','$cohort_draft'); commit;"
LATE26="$(new_student 'Year-close optional' 01088880023 null)"

# 34. Assignment correction wins the assignment lock: an old-basis mark and announcement
#     both wait and then report stale, without applying any part of their commands.
ASSIGNMENT="$(uuid)"
psqlx >/dev/null -c "begin; $as_admin select public.create_assignment('$ACADEMY','$YEAR','$ASSIGNMENT','{\"title\":\"Scoring race\",\"audience\":\"level\",\"level_id\":\"secondary-1\",\"parts\":[{\"title\":\"P\",\"kind\":\"answer_sheet\",\"questions\":[{\"max_score\":\"2.5\",\"choices\":[{\"label\":\"\",\"is_correct\":true},{\"label\":\"\",\"is_correct\":false}]},{\"max_score\":\"1.5\",\"choices\":[{\"label\":\"\",\"is_correct\":true},{\"label\":\"\",\"is_correct\":false}]}]}]}'); commit;"
AP="$(psqlx -tA -c "select id from public.assignment_parts where assignment_id = '$ASSIGNMENT'")"
AQ="$(psqlx -tA -c "select id from public.assignment_part_questions where assignment_id = '$ASSIGNMENT' and position = 1")"
AQ2="$(psqlx -tA -c "select id from public.assignment_part_questions where assignment_id = '$ASSIGNMENT' and position = 2")"
ACB="$(psqlx -tA -c "select id from public.assignment_question_choices where question_id = '$AQ' and position = 2")"
psqlx >/dev/null -c "begin; $as_admin select public.save_assignment_marks('$ACADEMY','$ASSIGNMENT','$QR1',null,1,jsonb_build_object('marks',jsonb_build_array(jsonb_build_object('part_id','$AP','score','3.5'))),gen_random_uuid()); commit;"
AV="$(psqlx -tA -c "select version from public.assignment_recipients where assignment_id = '$ASSIGNMENT' and annual_student_record_id = '$QR1'")"
hold a34a a34b "$as_admin select public.correct_assignment_key('$ACADEMY','$ASSIGNMENT','$AQ','$ACB',1,gen_random_uuid());"
start a34b "$as_admin select public.save_assignment_marks('$ACADEMY','$ASSIGNMENT','$QR1',null,$AV,'{\"feedback\":\"stale scoring\"}',gen_random_uuid());"
start a34c "$as_admin select public.publish_assignment_results('$ACADEMY','$ASSIGNMENT','[{\"annual_student_record_id\":\"$QR1\",\"expected_version\":$AV}]',gen_random_uuid());"
wait
expect_ok a34a "assignment correction holder failed"
expect_ok a34b "old-basis marking did not return its conflict"
expect_ok a34c "old-basis announcement did not return a rejection"
grep -q conflict "$OUT/a34b" || fail "an old-basis mark applied after correction"
grep -q stale "$OUT/a34c" || fail "an old-basis announcement applied after correction"

# 35. Marking wins first: correction waits, preserves the acknowledged direct total in immutable
#     history and invalidates it for manual re-marking against the reduced maximum.
hold a35a a35b "$as_admin select public.save_assignment_marks('$ACADEMY','$ASSIGNMENT','$QR1',null,$((AV+1)),jsonb_build_object('marks',jsonb_build_array(jsonb_build_object('part_id','$AP','score','3'))),gen_random_uuid());"
start a35b "$as_admin select public.exclude_assignment_question('$ACADEMY','$ASSIGNMENT','$AQ2',2,gen_random_uuid());"
wait
expect_ok a35a "assignment mark holder failed"
expect_ok a35b "assignment exclusion waiting behind a mark failed"
psqlx -tA -c "select m.requires_remark and m.score = 3 and exists(select 1 from public.assignment_mark_basis_history h where h.assignment_id = m.assignment_id and h.revision = 3 and h.annual_student_record_id = m.annual_student_record_id and (h.mark->>'score')::numeric = 3) from public.assignment_marks m where m.assignment_id = '$ASSIGNMENT' and m.annual_student_record_id = '$QR1'" | grep -qx t \
  || fail "exclusion did not preserve the committed direct mark and require re-marking"

# 36. Concurrent corrections reviewed on one revision serialize: only the first can apply.
ACA="$(psqlx -tA -c "select id from public.assignment_question_choices where question_id = '$AQ' and position = 1")"
hold a36a a36b "$as_admin select public.correct_assignment_key('$ACADEMY','$ASSIGNMENT','$AQ','$ACA',3,gen_random_uuid());"
start a36b "$as_admin select public.exclude_assignment_question('$ACADEMY','$ASSIGNMENT','$AQ',3,gen_random_uuid());"
wait
expect_ok a36a "first assignment correction failed"
expect_rejected a36b "a stale concurrent correction applied" stale_basis

# Content races c34-c38. Session-content changes serialize with attendance finalization, retries, archival and source
# publication changes. Fixtures have no students and no provider assets; these are lock-contract tests.
CONTENT_PROGRAM="$(uuid)"
CONTENT_LESSON="$(uuid)"
CONTENT_SCHEDULE="$(uuid)"
CS1="$(uuid)"; CS2="$(uuid)"; CS3="$(uuid)"; CS4="$(uuid)"; CS5="$(uuid)"
CONTENT_KEY="$(uuid)"
psqlx >/dev/null <<SQL
begin;
insert into public.content_programs(id,academy_id,academic_year_id,level_id) values('$CONTENT_PROGRAM','$ACADEMY','$YEAR','secondary-1');
insert into public.content_lessons(id,academy_id,program_id,created_by,state,published_revision,published_version,draft)
  values('$CONTENT_LESSON','$ACADEMY','$CONTENT_PROGRAM','$ADMIN','published',1,1,'{"title":"Race taught lesson","description":"","items":[]}');
insert into public.content_revisions(lesson_id,academy_id,revision,document,published_by)
  values('$CONTENT_LESSON','$ACADEMY',1,'{"title":"Race taught lesson","description":"","items":[]}','$ADMIN');
insert into public.schedules(id,academy_id,academic_year_id,title,kind,audience,level_id,mandatory,created_by)
  values('$CONTENT_SCHEDULE','$ACADEMY','$YEAR','Taught races','one_off','level','secondary-1',false,'$ADMIN');
insert into public.schedule_sessions(schedule_id,academy_id,academic_year_id,occurs_on,starts_at,ends_at)
  values('$CONTENT_SCHEDULE','$ACADEMY','$YEAR','2030-10-01','10:00','11:00');
insert into public.sessions(id,academy_id,academic_year_id,schedule_id,started_by,start_key,auto_end_at,schedule_title,schedule_kind,audience,level_id,mandatory,state,ended_at,ended_by,end_reason)
  select id,'$ACADEMY','$YEAR','$CONTENT_SCHEDULE','$ADMIN',gen_random_uuid(),now()+interval '4 hours','Taught races','one_off','level','secondary-1',false,'ended',now(),'$ADMIN','manual'
  from unnest(array['$CS1'::uuid,'$CS2'::uuid,'$CS3'::uuid,'$CS4'::uuid,'$CS5'::uuid]) id;
commit;
SQL
content_items="[{\"lessonId\":\"$CONTENT_LESSON\",\"revision\":1}]"
hold c34a c34b "$as_admin select public.save_session_content('$ACADEMY','$CS1',0,'$content_items',gen_random_uuid());"
start c34b "$as_admin select public.publish_attendance('$ACADEMY','$CS1',0,gen_random_uuid());"
wait
expect_ok c34a "the taught-content save holding the session failed"
expect_rejected c34b "finalization accepted an attendance review preceding the taught-content save" publication_stale

hold c35a c35b "$as_admin select public.publish_attendance('$ACADEMY','$CS2',0,gen_random_uuid());"
start c35b "$as_admin select public.save_session_content('$ACADEMY','$CS2',0,'$content_items',gen_random_uuid());"
wait
expect_ok c35a "the finalization holding the session failed"
expect_rejected c35b "a content save crossed first attendance finalization" content_finalized

hold c36a c36b "$as_admin select public.save_session_content('$ACADEMY','$CS3',0,'$content_items','$CONTENT_KEY');"
start c36b "$as_admin select public.save_session_content('$ACADEMY','$CS3',0,'$content_items','$CONTENT_KEY');"
wait
expect_ok c36a "the original content request failed"
expect_ok c36b "the concurrent retry failed"
grep -q '"replayed": true' "$OUT/c36b" || fail "concurrent content retry did not replay its acknowledgment"
psqlx -tA -c "select count(*) from public.session_content_sets where session_id='$CS3'" | grep -qx 1 || fail "retry duplicated taught history"

hold c37a c37b "$as_admin select public.archive_session('$ACADEMY','$CS4',1,gen_random_uuid(),null);"
start c37b "$as_admin select public.save_session_content('$ACADEMY','$CS4',0,'$content_items',gen_random_uuid());"
wait
expect_ok c37a "the archive holding the session failed"
expect_rejected c37b "a content save crossed session archival" session_archived

hold c38a c38b "update public.content_lessons set state='archived' where id='$CONTENT_LESSON';"
start c38b "$as_admin select public.save_session_content('$ACADEMY','$CS5',0,'$content_items',gen_random_uuid());"
wait
expect_ok c38a "the source archive holding the lesson failed"
expect_rejected c38b "an archived source was newly recorded as taught" content_unavailable

# Learning access races. Use dedicated connected records and published lessons; no provider files.
LU1="$(uuid)"; LU2="$(uuid)"; LB="$(uuid)"; LK="$(uuid)"; LT="$(uuid)"
LS1="$(uuid)"; LS2="$(uuid)"
LR1="$(new_student 'Learning race one' 01088880101 null)"
LR2="$(new_student 'Learning race two' 01088880102 null)"
psqlx >/dev/null <<SQL
begin;
insert into auth.users(id) values('$LS1'),('$LS2');
update public.academy_student_profiles p set user_id=v.user_id,linked_at=now()
 from public.annual_student_records r join (values('$LR1'::uuid,'$LS1'::uuid),('$LR2'::uuid,'$LS2'::uuid)) v(record_id,user_id) on r.id=v.record_id
 where p.id=r.academy_student_profile_id;
insert into public.content_lessons(id,academy_id,program_id,created_by,state,published_revision,published_version,draft)
 select id,'$ACADEMY','$CONTENT_PROGRAM','$ADMIN','published',1,1,'{"title":"Learning race","description":"","accessDays":7,"items":[]}'
 from unnest(array['$LU1'::uuid,'$LU2'::uuid]) id;
insert into public.content_revisions(lesson_id,academy_id,revision,document,published_by)
 select id,'$ACADEMY',1,draft,'$ADMIN' from public.content_lessons where id in ('$LU1','$LU2');
$as_admin
select public.create_academy_coupon_type('$ACADEMY','$YEAR','Race coupons','RAC','$LT');
select public.generate_content_coupons('$ACADEMY','$LT',1,'$LB');
reset role;
-- Fixture publication is established before the race; application editing is covered by SQL suites.
update public.content_lessons set draft=draft||jsonb_build_object('couponTypeId','$LT'::uuid) where id='$LU1';
alter table public.content_revisions disable trigger user;
update public.content_revisions set document=document||jsonb_build_object('couponTypeId','$LT'::uuid) where lesson_id='$LU1';
alter table public.content_revisions enable trigger user;
commit;
SQL
LC="$(psqlx -tA -c "select code from public.content_coupons where batch_id='$LB'")"
hold l1a l1b "$(as_user "$LS1") select public.redeem_content_coupon('$ACADEMY','$LU1','$LC',gen_random_uuid());"
start l1b "$(as_user "$LS2") select public.redeem_content_coupon('$ACADEMY','$LU1','$LC',gen_random_uuid());"
wait
expect_ok l1a "first lesson-code redemption failed"
expect_ok l1b "second coupon request failed outside its business denial"
grep -q code_unavailable "$OUT/l1b" || fail "one coupon was redeemed concurrently twice"
psqlx -tA -c "select count(*)=1 from public.content_coupon_redemptions where coupon_id=(select id from public.content_coupons where code='$LC')" | grep -qx t || fail "single-use code duplicated"

# A lost-response retry must return the original full grant, even after waiting for its commit.
hold l2a l2b "$as_admin select public.issue_content_access('$ACADEMY','$LU2','$LR1','$LK');"
start l2b "$as_admin select public.issue_content_access('$ACADEMY','$LU2','$LR1','$LK');"
wait
expect_ok l2a "first learning grant failed"
expect_ok l2b "concurrent learning retry failed"
psqlx -tA -c "select count(*)=1 from public.content_access_grants where annual_record_id='$LR1' and lesson_id='$LU2'" | grep -qx t || fail "retry duplicated grant history"

# Both explicit extensions survive contention on the same current-grant head.
hold l3a l3b "$as_admin select public.issue_content_access('$ACADEMY','$LU2','$LR1',gen_random_uuid(),24);"
start l3b "$as_admin select public.issue_content_access('$ACADEMY','$LU2','$LR1',gen_random_uuid(),48);"
wait
expect_ok l3a "first concurrent extension failed"
expect_ok l3b "second concurrent extension failed"
psqlx -tA -c "select g.expires_at=original.expires_at+interval '72 hours' from public.content_access_accounts a join public.content_access_grants g on g.id=a.current_grant_id join public.content_access_grants original on original.id='$LK' where a.annual_record_id='$LR1' and a.lesson_id='$LU2'" | grep -qx t || fail "concurrent extension lost remaining time"

# One annual allowance is shared across different expired lessons, including simultaneous requests.
psqlx >/dev/null <<SQL
begin;
insert into public.content_access_accounts(academy_id,academic_year_id,annual_record_id,lesson_id)
 select '$ACADEMY','$YEAR','$LR2',id from unnest(array['$LU1'::uuid,'$LU2'::uuid]) id;
insert into public.content_access_grants(id,academy_id,academic_year_id,annual_record_id,lesson_id,kind,actor_id,issued_at,starts_at,expires_at,duration_seconds)
 select gen_random_uuid(),'$ACADEMY','$YEAR','$LR2',id,'staff','$ADMIN',now()-interval '8 days',now()-interval '8 days',now()-interval '1 day',604800
 from unnest(array['$LU1'::uuid,'$LU2'::uuid]) id;
update public.content_access_accounts a set current_grant_id=g.id from public.content_access_grants g
 where a.annual_record_id='$LR2' and g.annual_record_id=a.annual_record_id and g.lesson_id=a.lesson_id;
commit;
SQL
hold l4a l4b "$(as_user "$LS2") select public.extend_my_content_access('$ACADEMY','$LU1',gen_random_uuid());"
start l4b "$(as_user "$LS2") select public.extend_my_content_access('$ACADEMY','$LU2',gen_random_uuid());"
wait
expect_ok l4a "first annual learning extension failed"
expect_rejected l4b "annual extension was consumed twice across lessons" extension_used
psqlx -tA -c "select count(*)=1 from public.content_access_grants where annual_record_id='$LR2' and kind='student_extension'" | grep -qx t || fail "annual allowance produced duplicate grants"

# a1-a6. EDRA-81 student assignment journey. Student writes take assignment (share) -> annual
# record -> profile -> draft -> recipient; staff closure/corrections hold the assignment row and
# publication holds recipients, so each race resolves in one order without deadlock.
AS1="$(uuid)"; AS2="$(uuid)"
AR1="$(new_student 'Assignment race one' 01088880201 null)"
AR2="$(new_student 'Assignment race two' 01088880202 null)"
AC="$(uuid)"; AW="$(uuid)"; AX="$(uuid)"; AK="$(uuid)"
choices='[{"label":"A","is_correct":true},{"label":"B","is_correct":false}]'
choice_draft="{\"title\":\"Online race\",\"audience\":\"level\",\"level_id\":\"secondary-1\",\"parts\":[{\"title\":\"Q\",\"kind\":\"online_questions\",\"questions\":[{\"prompt\":\"One\",\"max_score\":\"1\",\"choices\":$choices},{\"prompt\":\"Two\",\"max_score\":\"1\",\"choices\":$choices}]}]}"
written_draft='{"title":"Upload race","audience":"level","level_id":"secondary-1","parts":[{"title":"W","kind":"file_upload","questions":[{"prompt":"","max_score":"2"}]}]}'
psqlx >/dev/null <<SQL
begin;
insert into auth.users(id) values('$AS1'),('$AS2');
update public.academy_student_profiles p set user_id=v.user_id,linked_at=now()
 from public.annual_student_records r join (values('$AR1'::uuid,'$AS1'::uuid),('$AR2'::uuid,'$AS2'::uuid)) v(record_id,user_id) on r.id=v.record_id
 where p.id=r.academy_student_profile_id;
$as_admin
select public.assignment_online_setting('$ACADEMY',true,1);
select public.create_assignment('$ACADEMY','$YEAR','$AC','$choice_draft');
select public.create_assignment('$ACADEMY','$YEAR','$AX','$choice_draft');
select public.create_assignment('$ACADEMY','$YEAR','$AK','$choice_draft');
select public.create_assignment('$ACADEMY','$YEAR','$AW','$written_draft');
commit;
SQL
cmd() { # $1 student user, $2 assignment, $3 JSON fields after academy/assignment
  echo "$(as_user "$1") select public.assignment_student_command('{\"academyId\":\"$ACADEMY\",\"assignmentId\":\"$2\",$3}');"
}
question() { psqlx -tA -c "select id from public.assignment_part_questions where assignment_id='$1' order by position limit 1"; }
choice() { psqlx -tA -c "select id from public.assignment_question_choices where question_id='$1' and is_correct"; }
T1="$(uuid)"; T2="$(uuid)"
run a0 "$(cmd "$AS1" "$AC" "\"operation\":\"claim\",\"token\":\"$T1\"")"
expect_ok a0 "the first student editor did not claim"
QC="$(question "$AC")"; CC="$(choice "$QC")"

# a1. Explicit transfer holds the draft row; the old generation's save queues behind it and is fenced.
hold a1a a1b "$(cmd "$AS1" "$AC" "\"operation\":\"claim\",\"token\":\"$T2\",\"transfer\":true")"
start a1b "$(cmd "$AS1" "$AC" "\"operation\":\"save\",\"token\":\"$T1\",\"generation\":1,\"version\":0,\"key\":\"$(uuid)\",\"answers\":{\"$QC\":\"$CC\"}")"
wait
expect_ok a1a "the explicit transfer failed"
expect_rejected a1b "a stale editor generation saved after transfer" editor_stale
psqlx -tA -c "select generation=2 and version=0 and not source_selected from edra_private.assignment_online_drafts where assignment_id='$AC' and record_id='$AR1'" \
  | grep -qx t || fail "transfer race left a stale write or wrong generation"

# a2. Two submissions of one draft with different keys: the first holds the draft, the second then
#     finds submitted work. One submission, one automatic publication, one effect.
run a2s "$(cmd "$AS1" "$AC" "\"operation\":\"save\",\"token\":\"$T2\",\"generation\":2,\"version\":0,\"key\":\"$(uuid)\",\"answers\":{\"$QC\":\"$CC\"}")"
expect_ok a2s "the transferred editor could not save"
submit_json() { echo "\"operation\":\"submit\",\"token\":\"$2\",\"generation\":$3,\"version\":$4,\"key\":\"$1\",\"scoringRevision\":${5:-1}"; }
hold a2a a2b "$(cmd "$AS1" "$AC" "$(submit_json "$(uuid)" "$T2" 2 1)")"
start a2b "$(cmd "$AS1" "$AC" "$(submit_json "$(uuid)" "$T2" 2 1)")"
wait
expect_ok a2a "the first submission failed"
expect_rejected a2b "a second submission was accepted" submitted
psqlx -tA -c "select (select count(*) from public.assignment_online_submissions where assignment_id='$AC')=1
 and (select count(*) from public.assignment_result_publications where assignment_id='$AC')=1
 and (select count(*) from public.assignment_result_effects where assignment_id='$AC')=1" | grep -qx t || fail "double submission duplicated effects"

# a3. Staff announce physical work while the student's first online save waits on the recipient;
#     the save then finds an announced result and selects no online source.
T3="$(uuid)"
run a3c "$(cmd "$AS2" "$AX" "\"operation\":\"claim\",\"token\":\"$T3\"")"
expect_ok a3c "the second student editor did not claim"
QX="$(question "$AX")"; CX="$(choice "$QX")"
PX="$(psqlx -tA -c "select id from public.assignment_parts where assignment_id='$AX'")"
run a3m "$as_admin select public.save_assignment_marks('$ACADEMY','$AX','$AR2',null,1,'{\"marks\":[{\"part_id\":\"$PX\",\"score\":\"2\"}]}',gen_random_uuid());"
expect_ok a3m "physical marks before the race failed"
hold a3a a3b "$as_admin select public.publish_assignment_results('$ACADEMY','$AX','[{\"annual_student_record_id\":\"$AR2\",\"expected_version\":2}]',gen_random_uuid());"
start a3b "$(cmd "$AS2" "$AX" "\"operation\":\"save\",\"token\":\"$T3\",\"generation\":1,\"version\":0,\"key\":\"$(uuid)\",\"answers\":{\"$QX\":\"$CX\"}")"
wait
expect_ok a3a "the physical publication failed"
expect_rejected a3b "an online draft replaced an announced physical result" result_announced
psqlx -tA -c "select not source_selected and version=0 from edra_private.assignment_online_drafts where assignment_id='$AX' and record_id='$AR2'" | grep -qx t \
  || fail "the online save wrote after the announcement"

# a4. Closing holds the assignment row; a submission queues and is refused. The draft survives.
T4="$(uuid)"
run a4c "$(cmd "$AS2" "$AK" "\"operation\":\"claim\",\"token\":\"$T4\"")"
QK="$(question "$AK")"; CK="$(choice "$QK")"
run a4s "$(cmd "$AS2" "$AK" "\"operation\":\"save\",\"token\":\"$T4\",\"generation\":1,\"version\":0,\"key\":\"$(uuid)\",\"answers\":{\"$QK\":\"$CK\"}")"
expect_ok a4s "the closure-race draft could not save"
VK="$(psqlx -tA -c "select version from public.assignments where id='$AK'")"
hold a4a a4b "$as_admin select public.change_assignment_state('$ACADEMY','$AK',$VK,'close');"
start a4b "$(cmd "$AS2" "$AK" "$(submit_json "$(uuid)" "$T4" 1 1)")"
wait
expect_ok a4a "closing the assignment failed"
expect_rejected a4b "a submission crossed a concurrent closure" assignment_closed
psqlx -tA -c "select version=1 and source_selected from edra_private.assignment_online_drafts where assignment_id='$AK' and record_id='$AR2'
 and not exists(select 1 from public.assignment_online_submissions where assignment_id='$AK')" | grep -qx t || fail "closure lost the draft or accepted work"

# a5. A key correction holds the assignment; a submission against the old scoring basis is refused.
VK="$(psqlx -tA -c "select version from public.assignments where id='$AK'")"
run a5o "$as_admin select public.change_assignment_state('$ACADEMY','$AK',$VK,'reopen');"
expect_ok a5o "reopening the assignment failed"
WRONG="$(psqlx -tA -c "select id from public.assignment_question_choices where question_id='$QK' and not is_correct")"
run a5r "$(cmd "$AS2" "$AK" "\"operation\":\"claim\",\"token\":\"$T4\"")"
hold a5a a5b "$as_admin select public.correct_assignment_key('$ACADEMY','$AK','$QK','$WRONG',1,gen_random_uuid());"
start a5b "$(cmd "$AS2" "$AK" "$(submit_json "$(uuid)" "$T4" 1 1 1)")"
wait
expect_ok a5a "the key correction failed"
expect_rejected a5b "a submission used a superseded scoring basis" draft_conflict

# a6. Twenty-one concurrent registrations for one Written Work part: the draft row serializes the
#     per-part quota, so exactly twenty pending files exist.
T6="$(uuid)"
run a6c "$(cmd "$AS1" "$AW" "\"operation\":\"claim\",\"token\":\"$T6\"")"
PW="$(psqlx -tA -c "select id from public.assignment_parts where assignment_id='$AW'")"
for n in $(seq 1 21); do
  start "a6-$n" "$(cmd "$AS1" "$AW" "\"operation\":\"register\",\"token\":\"$T6\",\"generation\":1,\"key\":\"$(uuid)\",\"partId\":\"$PW\",\"name\":\"page-$n.pdf\",\"mime\":\"application/pdf\",\"size\":1000")"
done
wait
psqlx -tA -c "select count(*)=20 from public.assignment_work_files where assignment_id='$AW' and record_id='$AR1' and state='pending'" | grep -qx t \
  || fail "concurrent registrations exceeded the per-part file limit"
grep -l file_limit "$OUT"/a6-* >/dev/null || fail "the over-limit registration was not refused with file_limit"
grep -qi deadlock "$OUT"/a1a "$OUT"/a1b "$OUT"/a2a "$OUT"/a2b "$OUT"/a3a "$OUT"/a3b "$OUT"/a4a "$OUT"/a4b "$OUT"/a5a "$OUT"/a5b && fail "a student assignment race deadlocked"

# B. Public booking (EDRA-231) in its own academy: the last place, booking against invite onboarding,
#    duplicate phones against staff creation, closure during submission and year start against closure.
# ADMIN already owns the main fixture academy; use its manager permissions here through an admin role.
BK="$(uuid)"; BK_YEAR="$(uuid)"; BK_GROUP="$(uuid)"; BK_GROUP2="$(uuid)"
BK_USER="$(uuid)"
psqlx >/dev/null <<SQL
insert into public.academies (id, name, slug, icon, subject, created_by)
  values ('$BK', 'Booking race $RUN', 'booking-race-$RUN', 'school', 'Math', '$ADMIN');
update public.academic_years set id = '$BK_YEAR', start_year = 2030,
  student_learning_started_at = now(), student_learning_start_source = 'legacy' where academy_id = '$BK';
insert into public.academy_memberships (academy_id, user_id, role, created_by) values ('$BK', '$ADMIN', 'admin', '$ADMIN');
insert into public.academy_levels (academy_id, level_id, sort_order) values ('$BK', 'secondary-1', 10);
insert into public.groups (id, academy_id, academic_year_id, level_id, name, capacity) values
  ('$BK_GROUP', '$BK', '$BK_YEAR', 'secondary-1', 'Last place', 1),
  ('$BK_GROUP2', '$BK', '$BK_YEAR', 'secondary-1', 'Shared place', 1);
insert into auth.users(id,phone,phone_confirmed_at) values('$BK_USER','201066660010',now());
update public.profiles set full_name='Booking race invitee' where id='$BK_USER';
insert into public.student_profiles(user_id,parent_phone,parent_phone_verified_at,level_id)
 values('$BK_USER','+201100000000',now(),'secondary-1');
SQL
save_booking() { # $1 expected revision, $2 open
  echo "select public.save_student_booking_settings('$BK','$BK_YEAR',$1,$2,true,'in_person','{}','{}','{}');"
}
psqlx >/dev/null -c "begin; $as_admin $(save_booking 0 true) select public.set_student_invite('$BK',true); commit;"
BK_TOKEN="$(psqlx -tA -c "select token from public.student_booking_links where academy_id='$BK'")"
BK_INVITE="$(psqlx -tA -c "select invite_token from public.student_enrollment_settings where academy_id='$BK'")"
book() { # $1 phone, $2 group or null, $3 revision
  local group="null"; [ "$2" != null ] && group="'$2'"
  echo "set local role anon; select public.submit_student_booking('$BK_TOKEN','$BK_YEAR',$3,gen_random_uuid(),'Booking race','$1','01100000000','secondary-1',null,$group,null);"
}

# B1. Two bookings compete for the last place: one registers, the other observes the full group.
hold b1a b1b "$(book 01066660001 "$BK_GROUP" 1)"
start b1b "$(book 01066660002 "$BK_GROUP" 1)"
wait
expect_ok b1a "the booking holding the last place failed"
expect_ok b1b "the competing booking failed"
grep -q registered "$OUT/b1a" && grep -q group_full "$OUT/b1b" || fail "the last-place booking race did not serialize"
psqlx -tA -c "select count(*) from public.annual_student_records where primary_group_id='$BK_GROUP'" | grep -qx 1 || fail "bookings exceeded capacity"

# B2. Invite onboarding holds the shared group lock; a booking for the same last place waits and is full.
hold b2a b2b "set local role authenticated; set local request.jwt.claim.sub='$BK_USER'; select public.complete_student_invite('$BK_INVITE',null,'$BK_GROUP2');"
start b2b "$(book 01066660003 "$BK_GROUP2" 1)"
wait
expect_ok b2a "invite onboarding holding the place failed"
expect_ok b2b "booking behind invite onboarding failed"
grep -q connected "$OUT/b2a" && grep -q group_full "$OUT/b2b" || fail "booking and invite onboarding did not compete for one place"

# B3. Staff creation holds the phone; a booking for the same phone reports already_registered.
hold b3a b3b "$as_admin select public.create_student_record('$BK','$BK_YEAR','Staff race','01066660004','01112223333','secondary-1',null,null,'in_person');"
start b3b "$(book 01066660004 null 1)"
wait
expect_ok b3a "staff creation holding the phone failed"
expect_ok b3b "booking behind staff creation failed"
grep -q already_registered "$OUT/b3b" || fail "duplicate booking phone was not reported as already registered"
psqlx -tA -c "select count(*) from public.annual_student_records where academy_id='$BK' and student_phone='+201066660004'" | grep -qx 1 \
  || fail "the duplicate-phone race created two records"

# B4. Closing the form holds the settings row; a waiting submission observes the closure.
hold b4a b4b "$as_admin $(save_booking 1 false)"
start b4b "$(book 01066660005 null 1)"
wait
expect_ok b4a "closing booking failed"
expect_ok b4b "submission behind closure failed"
grep -q '"closed"' "$OUT/b4b" || fail "a submission registered after booking closed"

# B5. A manager start holds the year row; a concurrent closure waits, and a later start is refused.
BK2="$(uuid)"; BK2_YEAR="$(uuid)"
psqlx >/dev/null <<SQL
insert into public.academies (id, name, slug, icon, subject, created_by)
  values ('$BK2', 'Year start race $RUN', 'year-start-race-$RUN', 'school', 'Math', '$ADMIN');
update public.academic_years set id = '$BK2_YEAR', start_year = 2030 where academy_id = '$BK2';
insert into public.academy_memberships (academy_id, user_id, role, created_by) values ('$BK2', '$ADMIN', 'admin', '$ADMIN');
SQL
hold b5a b5b "$as_admin select public.start_year_learning('$BK2','$BK2_YEAR');"
start b5b "update public.academic_years set closed_at = now() where id = '$BK2_YEAR';"
start b5c "$as_admin select public.start_year_learning('$BK2','$BK2_YEAR');"
wait
expect_ok b5a "the year start failed"
expect_ok b5b "closure behind the year start failed"
psqlx -tA -c "select student_learning_start_source || ':' || (closed_at is not null) from public.academic_years where id='$BK2_YEAR'" | grep -qx 'manager:true' \
  || fail "year start and closure did not both apply in order"
{ [ "$(rc b5c)" = 0 ] || grep -q year_unavailable "$OUT/b5c"; } || fail "a repeated start failed unexpectedly: $(out b5c)"
grep -qi deadlock "$OUT"/b1a "$OUT"/b1b "$OUT"/b2a "$OUT"/b2b "$OUT"/b3a "$OUT"/b3b "$OUT"/b4a "$OUT"/b4b "$OUT"/b5a "$OUT"/b5b "$OUT"/b5c && fail "a booking race deadlocked"

# LB1-LB3. Labels. Applying a label takes a share lock on it and deletion an exclusive one, so a label
#     that gains a use while deletion runs is never removed without confirmation.
LABEL_A="$(uuid)"; LABEL_B="$(uuid)"
psqlx >/dev/null -c "$as_admin select public.create_label('$ACADEMY','$LABEL_A','Race A','red'); select public.create_label('$ACADEMY','$LABEL_B','Race B','blue');"
label_uses() { psqlx -tA -c "select count(*) from public.quiz_labels where label_id = '$1'"; }
# LB1. An application holds the label; an unconfirmed deletion waits, then sees the use and changes nothing.
hold lb1a lb1b "$as_admin select public.set_assessment_label('$ACADEMY','quiz','$QUIZ','$LABEL_A',true);"
start lb1b "$as_admin select public.delete_label('$ACADEMY','$LABEL_A',false);"
wait
expect_ok lb1a "the label application holding the label failed"
expect_ok lb1b "the deletion queued behind the application failed"
grep -q '"confirm"' "$OUT/lb1b" || fail "a label that gained a use was deleted without confirmation: $(out lb1b)"
[ "$(label_uses "$LABEL_A")" = 1 ] || fail "the unconfirmed deletion removed the new use"
# LB2. A deletion holds the unused label; a concurrent application waits, then finds it gone. No dangling use.
hold lb2a lb2b "$as_admin select public.delete_label('$ACADEMY','$LABEL_B',false);"
start lb2b "$as_admin select public.set_assessment_label('$ACADEMY','quiz','$QUIZ','$LABEL_B',true);"
wait
expect_ok lb2a "the deletion holding the label failed"
expect_rejected lb2b "a label was applied after its deletion committed" label_not_found
[ "$(label_uses "$LABEL_B")" = 0 ] || fail "an application survived the deletion"
# LB3. Two staff apply the same label at once (a retry race); both succeed with one association.
hold lb3a lb3b "$as_admin select public.set_assessment_label('$ACADEMY','exam','$EXAM','$LABEL_A',true);"
start lb3b "$as_admin select public.set_assessment_label('$ACADEMY','exam','$EXAM','$LABEL_A',true);"
wait
expect_ok lb3a "the first application failed"
expect_ok lb3b "the repeated application failed"
psqlx -tA -c "select count(*) from public.exam_labels where label_id = '$LABEL_A'" | grep -qx 1 || fail "a repeated application duplicated the association"
grep -qi deadlock "$OUT"/lb1a "$OUT"/lb1b "$OUT"/lb2a "$OUT"/lb2b "$OUT"/lb3a "$OUT"/lb3b && fail "a label race deadlocked"

# LB4-LB7. Student record labels: the same lock order across a bulk selection.
LABEL_C="$(uuid)"; LABEL_D="$(uuid)"
psqlx >/dev/null -c "$as_admin select public.create_label('$ACADEMY','$LABEL_C','Race C','red','students'); select public.create_label('$ACADEMY','$LABEL_D','Race D','blue','students');"
LR_A="$(new_student 'Label race A' 01077770101 null)"
LR_B="$(new_student 'Label race B' 01077770102 null)"
student_label_uses() { psqlx -tA -c "select count(*) from public.annual_student_record_labels where label_id = '$1'"; }
# LB4. A bulk application holds the label; an unconfirmed deletion waits, then sees both uses and changes nothing.
hold lb4a lb4b "$as_admin select public.set_student_records_label('$ACADEMY',array['$LR_A','$LR_B']::uuid[],'$LABEL_C',true);"
start lb4b "$as_admin select public.delete_label('$ACADEMY','$LABEL_C',false);"
wait
expect_ok lb4a "the bulk application holding the label failed"
expect_ok lb4b "the deletion queued behind the bulk application failed"
grep -q '"uses": 2' "$OUT/lb4b" || fail "a label that gained uses was deleted without confirmation: $(out lb4b)"
[ "$(student_label_uses "$LABEL_C")" = 2 ] || fail "the unconfirmed deletion removed the new uses"
# LB5. A deletion holds the unused label; a concurrent bulk application waits, then is rejected whole.
hold lb5a lb5b "$as_admin select public.delete_label('$ACADEMY','$LABEL_D',false);"
start lb5b "$as_admin select public.set_student_records_label('$ACADEMY',array['$LR_A','$LR_B']::uuid[],'$LABEL_D',true);"
wait
expect_ok lb5a "the deletion holding the label failed"
expect_rejected lb5b "a bulk application crossed the deletion" label_not_found
[ "$(student_label_uses "$LABEL_D")" = 0 ] || fail "a bulk application survived the deletion"
# LB6. Overlapping selections in opposite orders: the command sorts its targets, so neither deadlocks.
psqlx >/dev/null -c "delete from public.annual_student_record_labels where label_id = '$LABEL_C';"
hold lb6a lb6b "$as_admin select public.set_student_records_label('$ACADEMY',array['$LR_A','$LR_B']::uuid[],'$LABEL_C',true);"
start lb6b "$as_admin select public.set_student_records_label('$ACADEMY',array['$LR_B','$LR_A']::uuid[],'$LABEL_C',true);"
wait
expect_ok lb6a "the first bulk application failed"
expect_ok lb6b "the overlapping bulk application failed"
[ "$(student_label_uses "$LABEL_C")" = 2 ] || fail "overlapping applications duplicated or lost associations"
# LB7. Two removals overlap in opposite orders.
hold lb7a lb7b "$as_admin select public.set_student_records_label('$ACADEMY',array['$LR_B','$LR_A']::uuid[],'$LABEL_C',false);"
start lb7b "$as_admin select public.set_student_records_label('$ACADEMY',array['$LR_A','$LR_B']::uuid[],'$LABEL_C',false);"
wait
expect_ok lb7a "the first bulk removal failed"
expect_ok lb7b "the overlapping bulk removal failed"
[ "$(student_label_uses "$LABEL_C")" = 0 ] || fail "overlapping removals left associations"
grep -qi deadlock "$OUT"/lb4a "$OUT"/lb4b "$OUT"/lb5a "$OUT"/lb5b "$OUT"/lb6a "$OUT"/lb6b "$OUT"/lb7a "$OUT"/lb7b && fail "a student label race deadlocked"

# SU1-SU5. Student online-access suspension. The command locks annual records (key share) then profiles
#     (update), both in id order: the same order as enrollment links and archive/restore.
SU_A="$(new_student 'Suspension race A' 01077770201 null)"
SU_B="$(new_student 'Suspension race B' 01077770202 null)"
[ -n "$SU_A" ] && [ -n "$SU_B" ] || fail "could not create suspension race students"
suspend() { # $1 JSON targets, $2 true/false
  echo "$as_admin select public.set_student_access_suspension('$ACADEMY','$1'::jsonb,$2,'race');"
}
su_target() { echo "{\"id\":\"$1\",\"revision\":$2}"; }
su_state() { psqlx -tA -c "select (p.access_suspended_at is not null)::text || ':' || p.access_suspension_revision from public.academy_student_profiles p join public.annual_student_records r on r.academy_student_profile_id = p.id where r.id = '$1'"; }
su_events() { psqlx -tA -c "select count(*) from public.student_access_suspension_events e join public.annual_student_records r on r.academy_student_profile_id = e.academy_student_profile_id where r.id = '$1'"; }
# SU1. The same suspension twice at once (a retry race): one change, one unchanged, one event.
hold su1a su1b "$(suspend "[$(su_target "$SU_A" 0)]" true)"
start su1b "$(suspend "[$(su_target "$SU_A" 0)]" true)"
wait
expect_ok su1a "the first suspension failed"
expect_ok su1b "the repeated suspension failed"
grep -q '"changed": \[\]' "$OUT/su1b" || fail "the repeated suspension changed again: $(out su1b)"
[ "$(su_state "$SU_A")" = "true:1" ] && [ "$(su_events "$SU_A")" = 1 ] || fail "a repeated suspension changed the revision or events"
# SU2. A restore holds the profile; the delayed retry of the original suspension then sees a newer revision and is rejected.
hold su2a su2b "$(suspend "[$(su_target "$SU_A" 1)]" false)"
start su2b "$(suspend "[$(su_target "$SU_A" 0)]" true)"
wait
expect_ok su2a "the restore failed"
expect_rejected su2b "a delayed retry reversed a newer restore" stale_suspension
[ "$(su_state "$SU_A")" = "false:2" ] || fail "the stale retry changed the profile: $(su_state "$SU_A")"
# SU3. Overlapping bulk selections in opposite orders and opposite actions: no deadlock; the second sees the first.
hold su3a su3b "$(suspend "[$(su_target "$SU_A" 2),$(su_target "$SU_B" 0)]" true)"
start su3b "$(suspend "[$(su_target "$SU_B" 0),$(su_target "$SU_A" 2)]" false)"
wait
expect_ok su3a "the first bulk suspension failed"
expect_rejected su3b "an opposing bulk restore with old revisions crossed the suspension" stale_suspension
[ "$(su_state "$SU_A")" = "true:3" ] && [ "$(su_state "$SU_B")" = "true:1" ] || fail "the rejected bulk restore changed a profile"
# SU4. Archiving holds the record; a concurrent manual restore waits, then both causes are as written.
hold su4a su4b "$as_admin select public.set_student_records_archived('$ACADEMY','$YEAR','[{\"id\":\"$SU_B\",\"version\":1}]',true);"
start su4b "$(suspend "[$(su_target "$SU_B" 1)]" false)"
wait
expect_ok su4a "the archive failed"
expect_ok su4b "the manual restore behind the archive failed"
psqlx -tA -c "select (archived_at is not null)::text || ':' || version from public.annual_student_records where id = '$SU_B'" | grep -qx 'true:2' \
  || fail "the manual restore changed the archived record"
[ "$(su_state "$SU_B")" = "false:2" ] || fail "the manual restore was lost behind the archive"
# SU5. An account link (record FOR SHARE, then the profile, as in enrollment) holds the profile; a suspension
#     waits, then applies to the now connected profile without changing the link.
SU_ACCOUNT="$(uuid)"
psqlx >/dev/null -c "insert into auth.users (id) values ('$SU_ACCOUNT');"
hold su5a su5b "select 1 from public.annual_student_records where id = '$SU_A' for share;
  update public.academy_student_profiles p set user_id = '$SU_ACCOUNT', linked_at = now() from public.annual_student_records r where r.id = '$SU_A' and p.id = r.academy_student_profile_id;"
start su5b "$(suspend "[$(su_target "$SU_A" 3)]" false)"
wait
expect_ok su5a "the account link failed"
expect_ok su5b "the restore behind the account link failed"
psqlx -tA -c "select p.user_id from public.academy_student_profiles p join public.annual_student_records r on r.academy_student_profile_id = p.id where r.id = '$SU_A'" | grep -qx "$SU_ACCOUNT" \
  || fail "the suspension change lost the account link"
[ "$(su_state "$SU_A")" = "false:4" ] || fail "the restore behind the link did not apply"
grep -qi deadlock "$OUT"/su1a "$OUT"/su1b "$OUT"/su2a "$OUT"/su2b "$OUT"/su3a "$OUT"/su3b "$OUT"/su4a "$OUT"/su4b "$OUT"/su5a "$OUT"/su5b && fail "a suspension race deadlocked"

# P1-P7. Scheduled publication. Every command and the worker meet on the content_lessons row: commands wait
#     for it and the worker skips a locked one, so each pair has one order and no duplicate publication.
# The cron job stays out of it: these races decide who runs the worker. The database is disposable.
psqlx >/dev/null -c "select cron.unschedule('edra-content-publication');"
PUB_N=0
pub_lesson() { # Prints a new published lesson whose saved working draft is saved as a version and scheduled; made due below.
  PUB_N=$((PUB_N + 1))
  local lesson asset; lesson="$(uuid)"; asset="$(uuid)"
  psqlx >/dev/null <<SQL
begin;
$as_admin
select public.create_content_lesson('$ACADEMY','$YEAR','secondary-1',null,'$lesson','Race lesson $PUB_N');
reset role;
insert into public.content_assets(id,academy_id,lesson_id,created_by,kind,name,mime_type,status,playback_id)
  values('$asset','$ACADEMY','$lesson','$ADMIN','video','Race video','video/mp4','ready','race-playback');
$as_admin
select public.save_content_lesson('$ACADEMY','$lesson',1,'{"title":"Live","description":"","accessDays":7,"items":[{"id":"$asset","kind":"explanation","title":"Video","assetId":"$asset"}]}');
select public.change_content_lesson('$ACADEMY','$lesson',2,'publish');
select public.save_content_lesson('$ACADEMY','$lesson',3,'{"title":"Candidate","description":"","accessDays":7,"items":[{"id":"$asset","kind":"explanation","title":"Video","assetId":"$asset"}]}');
select public.save_content_draft_version('$ACADEMY','$lesson',4);
select public.schedule_content_publication('$ACADEMY','$lesson',now()+interval '1 hour',0);
commit;
SQL
  echo "$lesson"
}
pub_due() { psqlx >/dev/null -c "update public.content_publication_schedules set scheduled_for=clock_timestamp()-interval '1 second',next_attempt_at=clock_timestamp()-interval '1 second' where lesson_id='$1';"; }
pub_doc() { psqlx -tA -c "select string_agg(document->>'title',',' order by revision) from public.content_revisions where lesson_id='$1'"; }
pub_state() { psqlx -tA -c "select state from public.content_publication_schedules where lesson_id='$1'"; }
pub_worker="select edra_private.run_content_publications(25);"

# P1. Cancellation holds the lesson; the worker skips it and, after the commit, finds nothing due.
U="$(pub_lesson)"; pub_due "$U"
hold p1a p1b "$as_admin select public.cancel_content_publication('$ACADEMY','$U',1);"
start p1b "$pub_worker"
wait
expect_ok p1a "the cancellation failed"; expect_ok p1b "the worker failed beside a cancellation"
run p1c "$pub_worker"; expect_ok p1c "the later worker failed"
[ "$(pub_doc "$U")" = "Live" ] || fail "an acknowledged cancellation still published: $(pub_doc "$U")"
[ "$(pub_state "$U")" = cancelled ] || fail "the cancellation did not stand"
# P2. The worker holds the lesson; the waiting cancellation reports the publication instead of a false cancel.
U="$(pub_lesson)"; pub_due "$U"
hold p2a p2b "$pub_worker"
start p2b "$as_admin select public.cancel_content_publication('$ACADEMY','$U',1);"
wait
expect_ok p2a "the worker holding the lesson failed"; expect_ok p2b "the queued cancellation failed"
grep -q '"state": "published"' "$OUT/p2b" || fail "a cancellation behind execution misreported: $(out p2b)"
[ "$(pub_doc "$U")" = "Live,Candidate" ] || fail "execution did not stand: $(pub_doc "$U")"
# P3. Publish now holds the lesson; the worker skips it, and the schedule is already cancelled afterwards.
U="$(pub_lesson)"; pub_due "$U"
hold p3a p3b "$as_admin select public.change_content_lesson('$ACADEMY','$U',4,'publish');"
start p3b "$pub_worker"
wait
expect_ok p3a "Publish now failed"; expect_ok p3b "the worker failed beside Publish now"
run p3c "$pub_worker"; expect_ok p3c "the later worker failed"
[ "$(pub_doc "$U")" = "Live,Candidate" ] || fail "Publish now and the worker duplicated a publication: $(pub_doc "$U")"
[ "$(pub_state "$U")" = cancelled ] || fail "Publish now left the schedule pending"
# P4. The worker holds the lesson; a queued Publish now finds that version already live and publishes nothing more.
U="$(pub_lesson)"; pub_due "$U"
hold p4a p4b "$pub_worker"
start p4b "$as_admin select public.change_content_lesson('$ACADEMY','$U',4,'publish');"
wait
expect_ok p4a "the worker holding the lesson failed"; expect_ok p4b "the queued Publish now failed"
[ "$(pub_doc "$U")" = "Live,Candidate" ] || fail "the worker and Publish now duplicated a publication: $(pub_doc "$U")"
[ "$(pub_state "$U")" = published ] || fail "the executed schedule changed afterwards"
# P5. Duplicate workers: one publication and one receipt.
U="$(pub_lesson)"; pub_due "$U"
hold p5a p5b "$pub_worker"
start p5b "$pub_worker"
start p5c "$pub_worker"
wait
expect_ok p5a "a duplicate worker failed"; expect_ok p5b "a duplicate worker failed"; expect_ok p5c "a duplicate worker failed"
[ "$(pub_doc "$U")" = "Live,Candidate" ] || fail "duplicate workers republished: $(pub_doc "$U")"
psqlx -tA -c "select count(*) from public.content_publication_events where lesson_id='$U' and kind='published'" | grep -qx 1 || fail "duplicate workers wrote two receipts"
# P6. A newer saved version holds the lesson while the worker runs; the next run selects it.
U="$(pub_lesson)"; pub_due "$U"
hold p6a p6b "$as_admin select public.save_content_lesson('$ACADEMY','$U',4,(select draft||'{\"title\":\"Newer\"}'::jsonb from public.content_lessons where id='$U')); select public.save_content_draft_version('$ACADEMY','$U',5);"
start p6b "$pub_worker"
wait
expect_ok p6a "saving the version failed"; expect_ok p6b "the worker failed beside a saved version"
run p6c "$pub_worker"; expect_ok p6c "the later worker failed"
[ "$(pub_doc "$U")" = "Live,Newer" ] || fail "the worker missed a committed saved version: $(pub_doc "$U")"
# P7. The worker holds the lesson; a queued reschedule sees the newer generation and is refused.
U="$(pub_lesson)"; pub_due "$U"
hold p7a p7b "$pub_worker"
start p7b "$as_admin select public.schedule_content_publication('$ACADEMY','$U',now()+interval '2 hours',1);"
wait
expect_ok p7a "the worker holding the lesson failed"
expect_rejected p7b "a reschedule crossed an execution" schedule_conflict
[ "$(pub_doc "$U")" = "Live,Candidate" ] || fail "execution did not stand beside a reschedule: $(pub_doc "$U")"
grep -qi deadlock "$OUT"/p[1-7]* && fail "a scheduled publication race deadlocked"

# CU1-CU2. Lesson curriculum. Commands lock the program row before checking its revision, so of two moves
#     from the same revision exactly one commits, and a lesson created meanwhile still lands at the root end.
CU_A="$(uuid)"; CU_B="$(uuid)"; CU_C="$(uuid)"; CU_S="$(uuid)"
psqlx >/dev/null -c "begin; $as_admin select public.create_content_lesson('$ACADEMY','$YEAR','secondary-1',null,'$CU_A','Curriculum A'); select public.create_content_lesson('$ACADEMY','$YEAR','secondary-1',null,'$CU_B','Curriculum B'); commit;"
CU_P="$(psqlx -tA -c "select program_id from public.content_lessons where id='$CU_A'")"
cu_rev() { psqlx -tA -c "select curriculum_revision from public.content_programs where id='$CU_P'"; }
psqlx >/dev/null -c "begin; $as_admin select public.create_curriculum_section('$ACADEMY','$CU_P',$(cu_rev),'$CU_S','Race section',null,null); commit;"
cu_move() { echo "$as_admin select public.move_curriculum_item('$ACADEMY','$CU_P',$1,'lesson','$2','$CU_S',0);"; }
cu_dense() { psqlx -tA -c "select count(*) from (select array_agg(position order by position) p, count(*) n from public.content_curriculum_placements where program_id='$CU_P' group by parent_section_id) s where s.p <> array(select generate_series(0, s.n::integer - 1))"; }
# CU1. One move holds the program; a second move from the same revision waits, then conflicts.
R="$(cu_rev)"
hold cu1a cu1b "$(cu_move "$R" "$CU_A")"
start cu1b "$(cu_move "$R" "$CU_B")"
wait
expect_ok cu1a "the first curriculum move failed"
expect_rejected cu1b "a curriculum move from a stale revision committed" curriculum_conflict
[ "$(cu_rev)" = "$((R + 1))" ] || fail "two moves from one revision changed the revision $(( $(cu_rev) - R )) times"
psqlx -tA -c "select parent_section_id is null from public.content_curriculum_placements where lesson_id='$CU_B'" | grep -qx t || fail "the rejected move changed the tree"
# CU2. A move holds the program while a lesson is created in it: the create waits, then appends at the root end.
R="$(cu_rev)"
hold cu2a cu2b "$(cu_move "$R" "$CU_B")"
start cu2b "$as_admin select public.create_content_lesson('$ACADEMY','$YEAR','secondary-1',null,'$CU_C','Curriculum C');"
wait
expect_ok cu2a "the curriculum move holding the program failed"; expect_ok cu2b "a lesson created beside a move failed"
[ "$(cu_rev)" = "$((R + 2))" ] || fail "a move and a create did not each bump the revision once"
psqlx -tA -c "select position = (select count(*) - 1 from public.content_curriculum_placements where program_id='$CU_P' and parent_section_id is null) from public.content_curriculum_placements where lesson_id='$CU_C' and parent_section_id is null" \
  | grep -qx t || fail "the concurrent lesson was not placed at the root end"
[ "$(cu_dense)" = 0 ] || fail "concurrent curriculum changes left gaps or duplicates"
# CU3. A move holds a track program while the track is removed: the removal waits behind the offering barrier and,
#      since its preview predates the move, refuses with conflict rather than applying a stale plan. A fresh preview
#      then commits and carries the moved tree into a new section of the grade program; a move from the old revision conflicts.
CU_T="$(uuid)"; CU_D="$(uuid)"; CU_E="$(uuid)"
psqlx >/dev/null -c "insert into public.academy_tracks (id, academy_id, level_id, name, sort_order) values ('$CU_T', '$ACADEMY', 'secondary-1', 'Race track', 0);"
psqlx >/dev/null -c "begin; $as_admin select public.create_content_lesson('$ACADEMY','$YEAR','secondary-1','$CU_T','$CU_D','Track D'); select public.create_content_lesson('$ACADEMY','$YEAR','secondary-1','$CU_T','$CU_E','Track E'); commit;"
CU_TP="$(psqlx -tA -c "select program_id from public.content_lessons where id='$CU_D'")"
TR="$(psqlx -tA -c "select curriculum_revision from public.content_programs where id='$CU_TP'")"
# Track transitions are released only inside the removal's own transaction.
remove_track="select set_config('edra.release', enabled::text, true) from edra_private.offering_release; update edra_private.offering_release set enabled = true;
  $as_admin select public.maintain_academy_offering('$ACADEMY', c, (p->>'revision')::bigint, p->>'fingerprint', gen_random_uuid())->>'outcome'
  from (select c, public.preview_offering_change('$ACADEMY', c) p from (select jsonb_build_object('operation','remove_track','levelId','secondary-1','trackId','$CU_T') c) x) y;
  reset role; update edra_private.offering_release set enabled = current_setting('edra.release')::boolean;"
hold cu3a cu3b "$as_admin select public.move_curriculum_item('$ACADEMY','$CU_TP',$TR,'lesson','$CU_E',null,0);"
start cu3b "$remove_track"
wait
expect_ok cu3a "the curriculum move holding the track program failed"; expect_ok cu3b "the track removal behind a move failed"
grep -qw conflict "$OUT/cu3b" || fail "a track removal previewed before a concurrent move did not refuse: $(out cu3b)"
run cu3r "$remove_track"
expect_ok cu3r "the track removal from a fresh preview failed"
grep -qw committed "$OUT/cu3r" || fail "the track removal from a fresh preview did not commit: $(out cu3r)"
psqlx -tA -c "select string_agg(l.draft->>'title', ',' order by c.position) from public.content_curriculum_placements c join public.content_lessons l on l.id = c.lesson_id
  where c.program_id = '$CU_P' and c.parent_section_id = (select s.id from public.content_curriculum_sections s where s.program_id = '$CU_P' and s.name = 'Race track')" \
  | grep -qx 'Track E,Track D' || fail "the track removal lost the committed move"
psqlx -tA -c "select count(*) from public.content_curriculum_placements where program_id = '$CU_TP'" | grep -qx 0 || fail "the removed track program kept placements"
[ "$(cu_dense)" = 0 ] || fail "the track merge left gaps or duplicates"
run cu3c "$as_admin select public.move_curriculum_item('$ACADEMY','$CU_TP',$((TR + 1)),'lesson','$CU_E',null,0);"
expect_rejected cu3c "a move from before the track removal committed" curriculum_conflict
grep -qi deadlock "$OUT"/cu[123]* && fail "a curriculum race deadlocked"

# CN1-CN5. Concern messaging. Every command locks the concern row, so sequence numbers, edits,
#          deletions and lifecycle changes serialize instead of interleaving.
CONCERN="$(uuid)"; CM1="$(uuid)"; CM2="$(uuid)"; CM3="$(uuid)"; CM4="$(uuid)"; CM5="$(uuid)"
psqlx >/dev/null -c "begin; $as_admin select public.create_concern('$ACADEMY','$CONCERN','$CM1','Race concern','Opening','{}'); commit;"
send_cm() { echo "$as_admin select public.send_concern_message('$ACADEMY','$CONCERN','$1','$2');"; }
cm_seqs() { psqlx -tA -c "select string_agg(seq::text, ',' order by seq) from public.concern_messages where concern_id = '$CONCERN'"; }
# CN1. Two sends at once get distinct consecutive sequence numbers.
hold cn1a cn1b "$(send_cm "$CM2" 'First')"
start cn1b "$(send_cm "$CM3" 'Second')"
wait
expect_ok cn1a "the holding send failed"; expect_ok cn1b "the queued send failed"
[ "$(cm_seqs)" = "1,2,3" ] || fail "concurrent sends did not serialize: $(cm_seqs)"
# CN2. A retried send racing its original creates one message.
hold cn2a cn2b "$(send_cm "$CM4" 'Retry')"
start cn2b "$(send_cm "$CM4" 'Retry')"
wait
expect_ok cn2a "the original send failed"; expect_ok cn2b "the retried send failed"
[ "$(cm_seqs)" = "1,2,3,4" ] || fail "a retried send duplicated a message: $(cm_seqs)"
# CN3. An edit holds the concern; a deletion waits, then removes the edited text.
hold cn3a cn3b "$as_admin select public.edit_concern_message('$ACADEMY','$CONCERN','$CM2','Edited');"
start cn3b "$as_admin select public.delete_concern_message('$ACADEMY','$CONCERN','$CM2');"
wait
expect_ok cn3a "the holding edit failed"; expect_ok cn3b "the deletion behind an edit failed"
psqlx -tA -c "select body is null and deleted_at is not null from public.concern_messages where id = '$CM2'" | grep -qx t \
  || fail "an edit survived a later deletion"
# CN4. A deletion holds the concern; a queued edit then finds the placeholder.
hold cn4a cn4b "$as_admin select public.delete_concern_message('$ACADEMY','$CONCERN','$CM3');"
start cn4b "$as_admin select public.edit_concern_message('$ACADEMY','$CONCERN','$CM3','Too late');"
wait
expect_ok cn4a "the holding deletion failed"
expect_rejected cn4b "an edit rewrote a deleted message" message_deleted
# CN5. Settlement (as EDRA-292 will do it, under the same lock) holds the concern; a queued send is refused.
hold cn5a cn5b "set local request.jwt.claim.sub = '$ADMIN'; select edra_private.require_concern('$ACADEMY','$CONCERN',true,true);
  update public.concerns set status = 'settled', settled_at = now(), settled_by = '$ADMIN', outcome = 'Race outcome' where id = '$CONCERN';"
start cn5b "$(send_cm "$CM5" 'After settle')"
wait
expect_ok cn5a "the settlement holding the concern failed"
expect_rejected cn5b "a message was sent into a concern settled concurrently" concern_settled
run cn5c "$(send_cm "$CM4" 'Retry')"; expect_ok cn5c "a completed send retry failed after settlement"
[ "$(cm_seqs)" = "1,2,3,4" ] || fail "settlement race changed messages: $(cm_seqs)"
psqlx -tA -c "select count(*) from public.concern_events where concern_id = '$CONCERN' and kind = 'message_sent'" | grep -qx 4 \
  || fail "message events do not match messages"
grep -qi deadlock "$OUT"/cn* && fail "a concern messaging race deadlocked"

# CN6-CN11. Concern lifecycle, membership and recovery commands take the same concern lock.
CL_ADMIN="$(uuid)"; CL_INST="$(uuid)"; CL="$(uuid)"; CL_M1="$(uuid)"; CL_M2="$(uuid)"; CL_M3="$(uuid)"
psqlx >/dev/null <<SQL
insert into auth.users (id) values ('$CL_ADMIN'), ('$CL_INST');
insert into public.academy_memberships (academy_id, user_id, role, created_by) values
  ('$ACADEMY', '$CL_ADMIN', 'admin', '$ADMIN'), ('$ACADEMY', '$CL_INST', 'instructor', '$ADMIN');
SQL
as_cl="$(as_user "$CL_ADMIN")"; as_inst="$(as_user "$CL_INST")"
psqlx >/dev/null -c "begin; $as_cl select public.create_concern('$ACADEMY','$CL','$CL_M1','Lifecycle race','Opening',array['$CL_INST']::uuid[]); commit;"
cl_count() { psqlx -tA -c "select count(*) from public.concern_events where concern_id = '$CL' and kind = '$1'"; }
settle() { echo "$as_cl select public.settle_concern('$ACADEMY','$CL','$1',$2,'$3');"; }
reopen() { echo "$as_cl select public.reopen_concern('$ACADEMY','$CL','$1',$2,'$3');"; }
# CN6. A send holds the concern; a queued settlement waits, then settles after the message.
hold cn6a cn6b "$as_inst select public.send_concern_message('$ACADEMY','$CL','$CL_M2','Before settle');"
start cn6b "$(settle 'Race outcome' 1 "$(uuid)")"
wait
expect_ok cn6a "the send holding the concern failed"; expect_ok cn6b "the settlement behind a send failed"
psqlx -tA -c "select status || ':' || version from public.concerns where id = '$CL'" | grep -qx settled:2 || fail "settlement behind a send did not apply"
# CN7. Two reopenings from the same settled version: one wins, the other is stale.
hold cn7a cn7b "$(reopen 'First reason' 2 "$(uuid)")"
start cn7b "$(reopen 'Second reason' 2 "$(uuid)")"
wait
expect_ok cn7a "the holding reopening failed"
expect_rejected cn7b "a stale reopening overwrote a newer state" stale
[ "$(cl_count reopened)" = 1 ] || fail "concurrent reopenings recorded $(cl_count reopened) events"
# CN8. A retried settlement racing its original settles once.
REQ="$(uuid)"
hold cn8a cn8b "$(settle 'Retried' 3 "$REQ")"
start cn8b "$(settle 'Retried' 3 "$REQ")"
wait
expect_ok cn8a "the original settlement failed"; expect_ok cn8b "the retried settlement failed"
[ "$(cl_count settled)" = 2 ] || fail "a retried settlement duplicated history: $(cl_count settled)"
# CN9. Settlement holds the concern; a queued participant addition is refused as settled.
run cn9r "$(reopen 'Reopen for CN9' 4 "$(uuid)")"; expect_ok cn9r "the CN9 reopening failed"
hold cn9a cn9b "$(settle 'Final' 5 "$(uuid)")"
start cn9b "$as_cl select public.add_concern_participants('$ACADEMY','$CL',array['$ADMIN']::uuid[],'$(uuid)');"
wait
expect_ok cn9a "the settlement holding the concern failed"
expect_rejected cn9b "a participant was added to a concern settled concurrently" concern_settled
run cn9c "$(reopen 'Reopen for CN10' 6 "$(uuid)")"; expect_ok cn9c "the CN10 reopening failed"
# CN10. A removal holds the concern; the removed participant's queued send is refused.
hold cn10a cn10b "$as_cl select public.remove_concern_participant('$ACADEMY','$CL','$CL_INST','$(uuid)');"
start cn10b "$as_inst select public.send_concern_message('$ACADEMY','$CL','$CL_M3','After removal');"
wait
expect_ok cn10a "the removal holding the concern failed"
expect_rejected cn10b "a removed participant sent a message" forbidden
psqlx -tA -c "select count(*) from public.concern_messages where id = '$CL_M3'" | grep -qx 0 || fail "a message from a removed participant was stored"
# CN11. Two Owner recoveries at once record one audited recovery.
hold cn11a cn11b "$as_admin select public.recover_concern('$ACADEMY','$CL','$(uuid)');"
start cn11b "$as_admin select public.recover_concern('$ACADEMY','$CL','$(uuid)');"
wait
expect_ok cn11a "the holding recovery failed"; expect_ok cn11b "the queued recovery failed"
[ "$(cl_count owner_recovered)" = 1 ] || fail "concurrent recoveries recorded $(cl_count owner_recovered) events"
grep -qi deadlock "$OUT"/cn* && fail "a concern lifecycle race deadlocked"

# CN12-CN16. Concern media binding and server acceptance share the concern lock with sends,
#            discards, deletion and settlement; expiry skips attachments a send has locked.
MC="$(uuid)"; MC_M1="$(uuid)"; MC_M2="$(uuid)"; MC_M3="$(uuid)"; MC_M4="$(uuid)"; MC_A1="$(uuid)"; MC_A2="$(uuid)"; MC_A3="$(uuid)"
psqlx >/dev/null -c "begin; $as_admin select public.create_concern('$ACADEMY','$MC','$MC_M1','Media race','Opening','{}');
  select public.reserve_concern_attachment('$ACADEMY','$MC',id,'file','race.bin',10) from unnest(array['$MC_A1','$MC_A2','$MC_A3']::uuid[]) id; commit;"
psqlx >/dev/null -c "begin; set local role service_role;
  select public.verify_concern_attachment(id,true,'application/octet-stream') from unnest(array['$MC_A1','$MC_A2','$MC_A3']::uuid[]) id; commit;"
send_media() { echo "$as_admin select public.send_concern_message('$ACADEMY','$MC','$1',null,null,'{}',array['$2']::uuid[]);"; }
# CN12. Two different sends racing for the same upload: one binds it, the other is refused.
hold cn12a cn12b "$(send_media "$MC_M2" "$MC_A1")"
start cn12b "$(send_media "$MC_M3" "$MC_A1")"
wait
expect_ok cn12a "the send holding the upload failed"
expect_rejected cn12b "one upload was bound to two messages" attachment_unavailable
psqlx -tA -c "select count(*) from public.concern_attachments where id = '$MC_A1' and message_id = '$MC_M2' and state = 'bound'" | grep -qx 1 \
  || fail "the upload is not bound exactly once"
# CN13. A deletion holds the concern; a queued retry of the same send returns the deleted original, never rebinding.
hold cn13a cn13b "$as_admin select public.delete_concern_message('$ACADEMY','$MC','$MC_M2');"
start cn13b "$(send_media "$MC_M2" "$MC_A1")"
wait
expect_ok cn13a "the deletion holding the concern failed"; expect_ok cn13b "the send retry behind a deletion failed"
psqlx -tA -c "select state from public.concern_attachments where id = '$MC_A1'" | grep -qx removed || fail "deleted media was rebound"
# CN14. A send holding an upload; expiry running beside it skips the locked row and the send binds it.
psqlx >/dev/null -c "update public.concern_attachments set created_at = now() - interval '2 days' where id = '$MC_A2'"
hold cn14a cn14b "$(send_media "$MC_M4" "$MC_A2")"
start cn14b "select edra_private.expire_concern_uploads(500);"
wait
expect_ok cn14a "the send holding an expiring upload failed"; expect_ok cn14b "expiry beside a send failed"
psqlx -tA -c "select state from public.concern_attachments where id = '$MC_A2'" | grep -qx bound || fail "expiry removed media a send bound"
# CN15. A discard holds the concern; the server's queued acceptance then finds the upload removed.
MC_A4="$(uuid)"; MC_A5="$(uuid)"
psqlx >/dev/null -c "begin; $as_admin select public.reserve_concern_attachment('$ACADEMY','$MC',id,'file','race.bin',10) from unnest(array['$MC_A4','$MC_A5']::uuid[]) id; commit;"
verify_media() { echo "set local role service_role; select public.verify_concern_attachment('$1',true,'application/octet-stream');"; }
hold cn15a cn15b "$as_admin select public.discard_concern_attachment('$ACADEMY','$MC','$MC_A4');"
start cn15b "$(verify_media "$MC_A4")"
wait
expect_ok cn15a "the discard holding the concern failed"
expect_rejected cn15b "a discarded upload was accepted" attachment_unavailable
psqlx -tA -c "select state from public.concern_attachments where id = '$MC_A4'" | grep -qx removed || fail "a discarded upload was resurrected"
# CN16. Settlement holds the concern; the server's queued acceptance is refused as settled.
hold cn16a cn16b "$as_admin select public.settle_concern('$ACADEMY','$MC','Media race outcome',1,'$(uuid)');"
start cn16b "$(verify_media "$MC_A5")"
wait
expect_ok cn16a "the settlement holding the concern failed"
expect_rejected cn16b "an upload was accepted into a concern settled concurrently" concern_settled
psqlx -tA -c "select state from public.concern_attachments where id = '$MC_A5'" | grep -qx pending || fail "settlement race accepted an upload"
grep -qi deadlock "$OUT"/cn1[3456]* && fail "a concern media race deadlocked"

# CN17-CN18. Concern notifications: dispatch claims skip leased rows, and recipients are resolved
#            under the concern lock, so a concurrent removal is honoured. Synthetic endpoint; nothing is sent.
NC="$(uuid)"; NC_M1="$(uuid)"; NC_M2="$(uuid)"; NC_M3="$(uuid)"
psqlx >/dev/null -c "begin; $as_inst select public.register_push_subscription('https://fcm.googleapis.com/fcm/send/race-$RUN',
  'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4','BTBZMqHH6r4Tts7J_aSIgg'); commit;"
psqlx >/dev/null -c "begin; $as_admin select public.create_concern('$ACADEMY','$NC','$NC_M1','Notify race','Opening',array['$CL_INST']::uuid[]);
  select public.send_concern_message('$ACADEMY','$NC','$NC_M2','Second'); commit;"
claim_nd="set local role service_role; select jsonb_array_length(public.claim_notification_deliveries(50));"
nc_deliveries() { psqlx -tA -c "select count(*) || ':' || sum(attempts) || ':' || count(*) filter (where lease_until is not null)
  from public.notification_deliveries d join public.notifications n on n.id = d.notification_id where n.concern_id = '$NC'"; }
# CN17. Two dispatch workers at once: each delivery (added + message) is leased exactly once.
hold cn17a cn17b "$claim_nd"
start cn17b "$claim_nd"
wait
expect_ok cn17a "the dispatch worker holding the leases failed"; expect_ok cn17b "the concurrent dispatch worker failed"
[ "$(nc_deliveries)" = "2:2:2" ] || fail "concurrent dispatch claimed a delivery twice: $(nc_deliveries)"
# CN18. A removal holds the concern; the queued send then notifies nobody removed.
hold cn18a cn18b "$as_admin select public.remove_concern_participant('$ACADEMY','$NC','$CL_INST','$(uuid)');"
start cn18b "$as_admin select public.send_concern_message('$ACADEMY','$NC','$NC_M3','After removal');"
wait
expect_ok cn18a "the removal holding the concern failed"; expect_ok cn18b "the send behind a removal failed"
psqlx -tA -c "select count(*) from public.notifications where message_id = '$NC_M3'" | grep -qx 0 || fail "a participant removed concurrently was notified"
grep -qi deadlock "$OUT"/cn1[78]* && fail "a concern notification race deadlocked"
# QB. Two identical question-bank import saves race (an uncertain retry): the second waits on the first and
#     reuses its question, document, section, topic and memberships instead of duplicating or failing.
QB_Q="$(uuid)"; QB_DOC="$(uuid)"
qb_save="$as_admin select public.save_question_bank_import('$ACADEMY','[{\"id\":\"$QB_Q\",\"lessonId\":null,\"section\":{\"name\":\"Race\",\"firstPage\":2,\"continues\":false},\"topics\":[\"Race topic\"],\"payload\":{\"prompt\":\"Race\",\"choices\":[],\"visuals\":[],\"source\":{\"file\":\"race.pdf\",\"page\":2}}}]','{\"id\":\"$QB_DOC\",\"name\":\"Race book\"}');"
hold qb1 qb2 "$qb_save"
start qb2 "$qb_save"
wait
expect_ok qb1 "the question-bank save holding the question failed"
expect_ok qb2 "an identical concurrent question-bank retry failed"
[ "$(psqlx -tA -c "select count(*) from public.question_bank_memberships where question_id = '$QB_Q'")" = 3 ] \
  || fail "a concurrent retry duplicated or lost question-bank memberships"
[ "$(psqlx -tA -c "select count(*) from public.question_bank_collections where academy_id = '$ACADEMY'")" = 3 ] \
  || fail "a concurrent retry duplicated question-bank collections"

# R1. Retirement: installing the quiz fence holds every quiz table; a concurrent quiz start and a
#     concurrent quiz creation wait for it, then are refused. No attempt or quiz row is written.
QUIZ_R="$(uuid)"
QUIZ_NEW="$(uuid)"
psqlx >/dev/null <<SQL
begin; $as_admin
select public.create_quiz('$ACADEMY','$YEAR','$QUIZ_R','{"title":"Retirement race","audience":"level","level_id":"secondary-1","parts":[{"title":"P","kind":"question_sheet","questions":[{"prompt":"Q","max_score":"1","choices":[{"label":"A","is_correct":true},{"label":"B"}]}]}]}');
select public.configure_quiz_availability('$ACADEMY','$QUIZ_R',1,now() - interval '1 minute',now() + interval '1 hour');
commit;
SQL
hold r1a r1b "$(quiz_fence enable)"
start r1b "select edra_private.start_quiz_attempt_for('$QUIZ_R','$QR1');"
start r1c "$as_admin select public.create_quiz('$ACADEMY','$YEAR','$QUIZ_NEW','{\"title\":\"Late quiz\",\"audience\":\"level\",\"level_id\":\"secondary-1\",\"parts\":[]}');"
wait
expect_ok r1a "installing the quiz fence failed"
expect_rejected r1b "a quiz attempt started across the retirement fence" quiz_retired
expect_rejected r1c "a quiz was created across the retirement fence" quiz_retired
psqlx -tA -c "select (select count(*) from public.quiz_attempts where quiz_id = '$QUIZ_R') + (select count(*) from public.quizzes where id = '$QUIZ_NEW')" \
  | grep -qx 0 || fail "quiz work or a quiz row was written across the retirement fence"
grep -qi deadlock "$OUT"/r1* && fail "the retirement fence deadlocked with quiz work"
# Scenario 26 still settles the legacy race quiz.
psqlx >/dev/null -c "$(quiz_fence disable)"

# DX1-DX3. Developer data CLI fixtures, in their own registered synthetic academy (so later scenarios see no
#     suppression). The exclusive exam lock serializes applications: an identical retry waits and returns the
#     original receipt, a different key for the same student is refused as existing work, and a refresh holding
#     the run row refuses the fixture without waiting.
DX_ACADEMY="$(uuid)"; DX_OWNER="$(uuid)"; DX_DEV="$(uuid)"; DX_SESSION="$(uuid)"; DX_RUN="$(uuid)"; DX_GRANT="$(uuid)"; DX_EXAM="$(uuid)"
DX_KEY1="$(uuid)"; DX_KEY2="$(uuid)"
DX_TOKEN_HASH="$(printf '%064x' 7)"
psqlx >/dev/null <<SQL
insert into auth.users (id) values ('$DX_OWNER'), ('$DX_DEV');
insert into auth.sessions (id, user_id, created_at, updated_at) values ('$DX_SESSION', '$DX_DEV', now(), now());
insert into public.academies (id, name, slug, icon, subject, created_by) values ('$DX_ACADEMY', 'DX $RUN', 'dx-$RUN', 'school', 'Math', '$DX_OWNER');
update public.academic_years set student_learning_started_at = now(), student_learning_start_source = 'legacy' where academy_id = '$DX_ACADEMY';
insert into public.academy_memberships (academy_id, user_id, role, created_by) values ('$DX_ACADEMY', '$DX_OWNER', 'owner', '$DX_OWNER'), ('$DX_ACADEMY', '$DX_DEV', 'instructor', '$DX_OWNER');
insert into public.academy_levels (academy_id, level_id, sort_order) values ('$DX_ACADEMY', 'secondary-1', 10);
insert into edra_private.dev_developers (user_id) values ('$DX_DEV') on conflict do nothing;
insert into edra_private.dev_runs (id, project_ref, recipe_version, seed, reference_date, student_count, scenario_hash, developer_id, academy_id, state, ready_at)
  values ('$DX_RUN', 'abcdefghijklmnopqrst', 'edra-dev-v8', 'dx-$RUN', current_date, 20, repeat('e', 64), '$DX_DEV', '$DX_ACADEMY', 'ready', now());
SQL
DX_YEAR="$(psqlx -tA -c "select id from public.academic_years where academy_id = '$DX_ACADEMY'")"
dx_student() { printf "begin; set local role authenticated; set local request.jwt.claim.sub = '%s'; select id from public.create_student_record('%s','%s','%s','%s','01107236000','secondary-1',null,null,'in_person'); commit;\n" \
  "$DX_OWNER" "$DX_ACADEMY" "$DX_YEAR" "$1" "$2" | psqlx -tA | grep -E '^[0-9a-f-]{36}$'; }
DXS1="$(dx_student 'DX one' 01099990001)"; DXS2="$(dx_student 'DX two' 01099990002)"
[ -n "$DX_YEAR" ] && [ -n "$DXS1" ] && [ -n "$DXS2" ] || fail "could not create the DX academy"
DX_PHONE1="+2010$(od -An -N4 -tu4 /dev/urandom | tr -d ' ' | tail -c 9 | sed -e :a -e 's/^.\{1,7\}$/0&/;ta')"
DX_PHONE2="+2011$(od -An -N4 -tu4 /dev/urandom | tr -d ' ' | tail -c 9 | sed -e :a -e 's/^.\{1,7\}$/0&/;ta')"
psqlx >/dev/null <<SQL
begin;
set local session_replication_role = replica;
update public.annual_student_records set created_at = now() - interval '10 days' where id in ('$DXS1', '$DXS2');
set local session_replication_role = origin;
insert into edra_private.dev_contacts (phone, run_id, logical_id, purpose) values ('$DX_PHONE1', '$DX_RUN', 'account:student:dx1', 'login'), ('$DX_PHONE2', '$DX_RUN', 'account:student:dx2', 'login');
insert into edra_private.dev_accounts (run_id, logical_id, kind, display_name, phone, user_id, annual_student_record_id, credential_ciphertext, state) values
  ('$DX_RUN', 'account:student:dx1', 'student', 'DX1', '$DX_PHONE1', gen_random_uuid(), '$DXS1', 'v1.a.b.c', 'loaded'),
  ('$DX_RUN', 'account:student:dx2', 'student', 'DX2', '$DX_PHONE2', gen_random_uuid(), '$DXS2', 'v1.a.b.c', 'loaded');
insert into edra_private.dev_cli_grants (id, developer_id, run_id, project_ref, session_id, redirect_uri, code_challenge, code_hash, code_expires_at,
  token_hash, sealed_token, exchanged_at, expires_at)
  values ('$DX_GRANT', '$DX_DEV', '$DX_RUN', 'abcdefghijklmnopqrst', '$DX_SESSION', 'http://127.0.0.1:51234/callback', repeat('c', 43), null, now() + interval '1 minute',
    '$DX_TOKEN_HASH', 'v1.sealed', now(), now() + interval '50 minutes');
set local role authenticated; set local request.jwt.claim.sub = '$DX_OWNER';
select public.create_exam('$DX_ACADEMY','$DX_YEAR','$DX_EXAM','{"title":"DX paper","audience":"level","level_id":"secondary-1","time_limit_minutes":30,"parts":[{"title":"W","kind":"written_work","questions":[{"prompt":"Q1","max_score":"4"},{"prompt":"Q2","max_score":"4"}]}]}');
reset role;
update public.exams set opens_at = now() - interval '5 days', closes_at = now() - interval '1 day', actual_closes_at = now() - interval '1 day' + interval '2 minutes' where id = '$DX_EXAM';
insert into public.exam_closures (exam_id, academy_id, closed_at, settled_at) select id, academy_id, actual_closes_at, actual_closes_at from public.exams where id = '$DX_EXAM';
commit;
SQL
# One receipt time for every worker: a retry is identical only with identical input.
DX_RECEIVED="$(psqlx -tA -c "select (now() - interval '3 days')::text")"
dx_apply() { # $1 key, $2 student record
  echo "select public.dev_paper_exam_fixture('$DX_GRANT','$DX_TOKEN_HASH','abcdefghijklmnopqrst','$1','paper-exam-unmarked','$DX_EXAM','$2','$DX_RECEIVED','[]',true);"
}
# DX1. The same request twice at once: the second waits on the exam lock, then replays the receipt.
hold dx1a dx1b "$(dx_apply "$DX_KEY1" "$DXS1")"
start dx1b "$(dx_apply "$DX_KEY1" "$DXS1")"
wait
expect_ok dx1a "the first fixture application failed"
expect_ok dx1b "an identical concurrent retry failed instead of replaying"
grep -q '"replayed": true' "$OUT/dx1b" || fail "the concurrent retry did not replay the original receipt: $(out dx1b)"
psqlx -tA -c "select count(*) from public.exam_submissions where exam_id = '$DX_EXAM' and annual_student_record_id = '$DXS1'" | grep -qx 1 \
  || fail "concurrent identical fixtures created more than one submission"
# DX2. A different key for a student another application holds is refused as existing work.
hold dx2a dx2b "$(dx_apply "$DX_KEY2" "$DXS2")"
start dx2b "$(dx_apply "$(uuid)" "$DXS2")"
wait
expect_ok dx2a "the fixture holding the exam lock failed"
expect_rejected dx2b "a second fixture overwrote work applied concurrently" existing_work
# DX3. A refresh holds the run row: a fixture is refused at once as busy and writes nothing.
hold dx3a dx3b "select 1 from edra_private.dev_runs where id = '$DX_RUN' for update;"
start dx3b "$(dx_apply "$(uuid)" "$DXS1")"
wait
expect_ok dx3a "the refresh lock holder failed"
expect_rejected dx3b "a fixture wrote beside a concurrent refresh" busy

# AN1-AN2. Scheduled announcements: overlapping cron runs publish a due announcement once (skip locked), and a
#          schedule cancellation racing the worker leaves exactly one outcome, never a duplicate or partial send.
an_schedule() { # $1 announcement id, $2 title
  echo "$as_admin select public.save_announcement('$ACADEMY','$1',null,'{\"title\":\"$2\",\"body\":\"Race\",\"mode\":\"students\",\"delivery\":\"both\",\"targets\":[{\"kind\":\"academy\",\"id\":null}]}'::jsonb,'schedule',now() + interval '1 hour');"
}
an_due() { echo "update public.announcements set scheduled_for = now() - interval '1 minute' where id = '$1';"; }
run_due="set local role service_role; select public.run_due_announcements(50);"
an_state() { psqlx -tA -c "select a.state || ':' || (select count(*) from public.announcement_recipients r where r.announcement_id = a.id)
  || ':' || (a.student_count + a.parent_count + a.staff_count) from public.announcements a where a.id = '$1'"; }
AN1="$(uuid)"; AN2="$(uuid)"
run an0 "$(an_schedule "$AN1" 'Race schedule')"; expect_ok an0 "scheduling the race announcement failed"
psqlx >/dev/null -c "$(an_due "$AN1")"
# AN1. Two cron workers at once: the announcement publishes once with one recipient row per recipient.
hold an1a an1b "$run_due"
start an1b "$run_due"
wait
expect_ok an1a "the cron worker holding the due announcement failed"; expect_ok an1b "the concurrent cron worker failed"
state="$(an_state "$AN1")"
[[ "$state" =~ ^published:([0-9]+):([0-9]+)$ ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -gt 0 ] \
  || fail "concurrent cron workers did not publish the announcement exactly once: $state"
# AN2. A cancellation holds the announcement; the worker behind it finds a draft and publishes nothing.
run an2 "$(an_schedule "$AN2" 'Race cancel')"; expect_ok an2 "scheduling the cancelled race announcement failed"
psqlx >/dev/null -c "$(an_due "$AN2")"
# Read the version first: staff have no table access, so the command takes it as a literal like the app does.
an2_version="$(psqlx -tA -c "select version from public.announcements where id = '$AN2'")"
hold an2a an2b "$as_admin select public.cancel_announcement_schedule('$ACADEMY','$AN2',$an2_version);"
start an2b "$run_due"
wait
expect_ok an2a "the schedule cancellation failed"; expect_ok an2b "the cron worker behind a cancellation failed"
[ "$(an_state "$AN2")" = "draft:0:0" ] || fail "a cancelled schedule published: $(an_state "$AN2")"
grep -qi deadlock "$OUT"/an* && fail "an announcement race deadlocked"

# 26. Year closure holds the year row and, through its triggers, the quiz and exam rows; a concurrent worker
#     settlement and a staff command both queue behind it (year share lock first, then the quiz) and
#     neither deadlocks. After the commit the worker finds a closed year and the command is refused.
#     Runs last: it closes the race year.
psqlx >/dev/null -c "update public.quizzes set opens_at = now() - interval '2 hours', closes_at = now() - interval '3 minutes', actual_closes_at = now() - interval '1 minute' where id = '$QUIZ';"
hold 26a 26b "update public.academic_years set closed_at = now() where id = '$YEAR';"
start 26b "select edra_private.settle_quiz_closure('$QUIZ');"
start 26c "$as_admin select public.save_quiz_marks('$ACADEMY','$QUIZ','$QR1',1,'{\"feedback\":\"late\"}',gen_random_uuid());"
start 26d "select edra_private.settle_exam_closure('$EXAM');"
start 26f "$as_admin select public.record_assignment_work('$ACADEMY','$COHORT_E','$LATE26',1,'submitted',now(),'');"
start 26g "$as_admin select public.exclude_assignment_question('$ACADEMY','$ASSIGNMENT','$AQ',4,gen_random_uuid());"
start 26e "$as_admin select public.save_exam_marks('$ACADEMY','$EXAM','$ER1',1,'{\"feedback\":\"late\"}',gen_random_uuid());"
wait
expect_rejected 26f "optional assignment work crossed year closure" year_unavailable
expect_ok 26a "the year closure holding the year and quiz rows failed"
expect_ok 26b "the worker settlement queued behind the year closure failed"
expect_rejected 26c "a staff command wrote into a year closed concurrently" year_unavailable
expect_ok 26d "the exam worker settlement queued behind the year closure failed"
expect_rejected 26g "an assignment correction wrote into a year closed concurrently" year_unavailable
expect_rejected 26e "an exam staff command wrote into a year closed concurrently" year_unavailable
psqlx -tA -c "select closed_at is not null from public.academic_years where id = '$YEAR'" | grep -qx t || fail "the year did not close"
grep -qi deadlock "$OUT/26a" "$OUT/26b" "$OUT/26c" "$OUT/26d" "$OUT/26e" "$OUT/26f" "$OUT/26g" && fail "the year closure deadlocked with quiz or exam work"

echo "concurrency checks passed"
