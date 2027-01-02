-- Money set aside for pictures that are being made, so that two batches cannot both pass a month's limit.
create table platform.ai_hold (
  id uuid primary key,
  company_id uuid not null,
  month text not null,
  at timestamptz not null,
  micro bigint not null check (micro >= 0)
);
select platform.register_table('platform.ai_hold', 'up');
create index on platform.ai_hold (company_id, month);
