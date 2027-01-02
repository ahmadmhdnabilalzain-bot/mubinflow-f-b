-- Reports sent by themselves every day, week or month. Made and sent in the cloud.
create table insights.report_schedule (
  id uuid primary key,
  company_id uuid not null,
  report text not null,
  -- One branch, or every branch the receiver may see. Not called branch_id: no venue needs these rows.
  for_branch_id uuid,
  compare text not null default 'none',
  every text not null check (every in ('day', 'week', 'month')),
  user_ids uuid[] not null,
  -- The last period that was sent, so that each is sent once.
  last_sent text
);
select platform.register_table('insights.report_schedule', 'up');
