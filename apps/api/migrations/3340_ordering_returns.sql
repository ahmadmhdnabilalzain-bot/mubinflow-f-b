-- The mistakes and returns book. A dish that came back is written once; what is learned later is added as notes.
create table ordering.dish_return (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  order_id uuid not null references ordering.guest_order (id),
  -- The line that was sent to the kitchen, which is what stock knows.
  line_id uuid not null references ordering.order_line (id),
  qty integer not null check (qty > 0),
  name text not null,
  name_ar text,
  problem text not null check (problem in
    ('not_liked', 'wrong_dish', 'cold', 'burnt_or_raw', 'foreign_object', 'allergy', 'late', 'wrong_table', 'other')),
  source text not null check (source in ('kitchen', 'service', 'taste', 'supplier', 'unknown')),
  outcome text not null check (outcome in ('remade', 'swapped', 'removed', 'nothing')),
  -- May say something about a guest's health, so it is encrypted.
  note_sealed text,
  photo_file_id uuid,
  station_id uuid,
  waiter_id uuid,
  waiter_name text,
  cook_id uuid,
  cook_name text,
  lost_fils bigint not null default 0,
  recorded_by uuid,
  recorded_by_name text not null,
  business_day date not null,
  at timestamptz not null
);
select platform.register_table('ordering.dish_return', 'up', true);
create index on ordering.dish_return (company_id, branch_id, business_day);
create index on ordering.dish_return (line_id);

create table ordering.dish_return_note (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  return_id uuid not null references ordering.dish_return (id),
  text_sealed text,
  source text check (source in ('kitchen', 'service', 'taste', 'supplier', 'unknown')),
  by_id uuid,
  by_name text not null,
  at timestamptz not null
);
select platform.register_table('ordering.dish_return_note', 'up', true);
create index on ordering.dish_return_note (return_id);

-- Made a second time: first in line, and marked so on screen and paper.
alter table ordering.ticket add column again boolean not null default false;
-- How many are made again. Empty: as many as the line.
alter table ordering.ticket_line add column again_qty integer;
-- Who started cooking, so that the cook can be shown their own returns and add their side.
alter table ordering.ticket add column started_by_id uuid;
