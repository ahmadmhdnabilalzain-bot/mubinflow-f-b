-- Coffee and meal plans a guest pays a month at a time. Each month is a prepaid pass.
create table guests.meal_plan (
  id uuid primary key,
  company_id uuid not null,
  name text not null,
  name_ar text,
  price_fils bigint not null check (price_fils > 0),
  uses integer not null check (uses > 0),
  menu_item_ids uuid[] not null,
  active boolean not null default true
);
select platform.register_table('guests.meal_plan', 'both');

create table guests.subscription (
  id uuid primary key,
  company_id uuid not null,
  plan_id uuid not null references guests.meal_plan (id),
  guest_id uuid not null,
  -- The pass of the latest month paid for.
  account_id uuid not null,
  -- The secret part of the guest's own link.
  token text not null,
  status text not null default 'active' check (status in ('active', 'paused', 'ended')),
  period_start date not null,
  period_end date not null,
  -- While paused: the days that were left, to be given when it goes on.
  days_left integer
);
select platform.register_table('guests.subscription', 'both');
create index on guests.subscription (token);
create index on guests.subscription (company_id, guest_id);
