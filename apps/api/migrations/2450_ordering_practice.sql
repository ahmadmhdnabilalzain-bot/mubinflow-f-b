-- Practise mode. An order opened by somebody who is practising is marked for good: its bill gets no tax invoice and
-- nothing about it is announced, so stock, the ledger, guests, staff figures and reports never hear of it.
alter table ordering.guest_order add column practice boolean not null default false;

create table ordering.training (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  user_id uuid not null,
  user_name text not null,
  started_by text not null,
  started_at timestamptz not null,
  -- Ends by itself, so that nobody sells a real evening in practise mode by forgetting it.
  ends_at timestamptz not null,
  ended_at timestamptz
);
select platform.register_table('ordering.training', 'up');
create unique index on ordering.training (branch_id, user_id) where ended_at is null;
