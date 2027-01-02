-- Contests the manager runs for the staff of a branch. The standings are worked out from the sales each time they are
-- read, so a refund takes its share back and nothing is kept that could differ from the books.
create table insights.contest (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  name text not null,
  prize text not null,
  metric text not null check (metric in ('sales', 'dishes')),
  item_ids uuid[] not null default '{}',
  starts_on date not null,
  ends_on date not null check (ends_on >= starts_on),
  created_by_name text not null
);
select platform.register_table('insights.contest', 'both');
create index on insights.contest (company_id, branch_id, ends_on);
