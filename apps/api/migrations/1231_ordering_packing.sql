-- What was ticked into the bag of a takeaway or delivery order before it was handed over.
create table ordering.pack (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  order_id uuid not null references ordering.guest_order (id),
  -- Line ids and "extra:<name>" keys that are in the bag.
  checked jsonb not null default '[]',
  bags int not null default 1,
  packed_by text,
  packed_at timestamptz,
  -- How often labels were asked for, so that each time prints once.
  prints int not null default 0,
  unique (company_id, order_id)
);
select platform.register_table('ordering.pack', 'up');
