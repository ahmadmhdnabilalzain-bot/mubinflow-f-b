-- Cars left with the valet. The guest's link is worked out from the ticket, so nothing that asks for a car is stored.
create table nightlife.valet_ticket (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  business_date date not null,
  number integer not null,
  plate text not null,
  car text,
  order_id uuid,
  status text not null default 'parked' check (status in ('parked', 'asked', 'ready', 'returned')),
  parked_at timestamptz not null,
  asked_at timestamptz,
  returned_at timestamptz
);
select platform.register_table('nightlife.valet_ticket', 'up');
create index on nightlife.valet_ticket (company_id, branch_id) where status <> 'returned';
