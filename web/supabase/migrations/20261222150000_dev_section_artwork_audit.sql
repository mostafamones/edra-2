-- Corrects 20261222130000_dev_section_artwork: its receipts are recorded as operation 'section-artwork', which the
-- dev_cli_writes check did not allow, so every applied section-artwork write rolled back. Extends the allowed list.
begin;

alter table edra_private.dev_cli_writes drop constraint dev_cli_writes_operation_check;
alter table edra_private.dev_cli_writes add constraint dev_cli_writes_operation_check
  check (operation in ('paper-exam-unmarked', 'paper-exam-partial', 'lesson-create', 'lesson-progress', 'progress-timeline', 'section-artwork'));

commit;
