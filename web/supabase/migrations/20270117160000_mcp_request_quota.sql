-- AI assistant (MCP) requests use their own per-member bucket, api:mcp. consume_api_quota only accepts buckets listed
-- by edra_private.quota_limit, which never included it, so every authorized MCP request failed with 'validation'.
-- Adds api:mcp at 120 requests a minute; every other limit is unchanged.
--
-- Non-destructive: replaces the function with one more case. CREATE OR REPLACE keeps its existing privileges.

begin;

create or replace function edra_private.quota_limit(p_bucket text)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case p_bucket
    when 'api:read' then 300
    when 'api:write' then 120
    -- AI assistant (MCP) tool requests, per member.
    when 'api:mcp' then 120
    when 'op:attendance_check_in' then 600
    when 'op:attendance_change' then 240
    when 'op:attendance_publish' then 60
    -- Assignment authoring and lifecycle commands.
    when 'op:assignment_author' then 120
    -- Mark saves and recorded work (fast entry).
    when 'op:assignment_mark' then 600
    -- Result publication.
    when 'op:assignment_publish' then 60
    -- Quiz preparation, availability, archive and corrections.
    when 'op:quiz_author' then 120
    -- Physical entry, confirmation and marks.
    when 'op:quiz_mark' then 600
    -- Result announcement.
    when 'op:quiz_publish' then 60
    -- Student answer saves, departures and final submissions.
    when 'op:quiz_answer' then 600
    -- Exam preparation, availability, archive and corrections.
    when 'op:exam_author' then 120
    -- Physical entry, confirmation and marks.
    when 'op:exam_mark' then 600
    -- Result announcement.
    when 'op:exam_publish' then 60
    -- Student answer saves, departures and final submissions.
    when 'op:exam_answer' then 600
    -- Student editor claims, heartbeats, releases and answering reads.
    when 'op:exam_editor' then 120
    -- Student question-image authorization.
    when 'op:exam_image' then 120
  end;
$function$;

commit;
