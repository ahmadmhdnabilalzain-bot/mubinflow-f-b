-- Codes on the slips that go out with an order, and what came back of them.
create table ordering.offer_code (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  code text not null,
  -- The order the slip went out with.
  order_id uuid not null references ordering.guest_order (id),
  percent_bp int not null,
  min_order_fils bigint not null,
  issued_at timestamptz not null,
  expires_on date not null,
  -- Which offer it belongs to, so that each guest takes each offer once.
  offer_key text not null,
  redeemed_order_id uuid references ordering.guest_order (id),
  redeemed_at timestamptz,
  guest_hash text,
  discount_fils bigint,
  sales_fils bigint,
  unique (company_id, code),
  unique (company_id, order_id)
);
create unique index on ordering.offer_code (company_id, branch_id, offer_key, guest_hash) where guest_hash is not null;
create index on ordering.offer_code (company_id, branch_id, issued_at);
select platform.register_table('ordering.offer_code', 'up');
