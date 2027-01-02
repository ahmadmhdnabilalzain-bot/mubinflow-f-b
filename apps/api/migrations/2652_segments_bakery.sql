-- Orders for a later day: cakes and sweets with design notes, a photo and a deposit.
create table segments.cake_order (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  number integer not null,
  status text not null default 'ordered' check (status in ('ordered', 'ready', 'collected', 'cancelled')),
  due_day date not null,
  due_time text,
  name text not null,
  phone text,
  lines jsonb not null,
  design_note text,
  photo_file_id uuid,
  deposit_fils bigint not null default 0,
  deposit_payment_id uuid,
  order_id uuid,
  check_id uuid,
  created_at timestamptz not null
);
select platform.register_table('segments.cake_order', 'up');
create index on segments.cake_order (branch_id, status, due_day);
create index on segments.cake_order (order_id);
