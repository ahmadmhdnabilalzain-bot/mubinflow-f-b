-- The report shelf (E91): which period's report a person ticked as done. Rows are only added; the latest one counts.
create table compliance.report_mark (
  id uuid primary key,
  company_id uuid not null,
  -- Null for a report the company files as a whole.
  branch_id uuid,
  report_key text not null,
  period text not null,
  done boolean not null,
  -- Which tick of this report and period it is: two in the same instant still have an order.
  turn integer not null,
  marked_by_name text not null,
  marked_at timestamptz not null
);
create index report_mark_latest on compliance.report_mark (company_id, report_key, period, turn);
select platform.register_table('compliance.report_mark', 'both', true);
