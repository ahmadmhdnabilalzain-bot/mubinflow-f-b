-- The same order again on chosen weekdays. It makes an ordinary order, which a person still sends.
create table purchasing.standing_order (
  -- Made from the order it repeats, so that repeating it again changes the days.
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  supplier_id uuid not null references purchasing.supplier (id),
  -- 0 is Sunday.
  weekdays integer[] not null,
  lines jsonb not null,
  note text,
  active boolean not null default true,
  last_made_on date
);
select platform.register_table('purchasing.standing_order', 'up');
create index on purchasing.standing_order (branch_id);
