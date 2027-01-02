-- The fines book. One row per fine, its steps (objection, answer, payment, what was done) only ever added.
create table compliance.fine (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  -- Set when it came from a violation of an inspection visit: the same fine is never written twice.
  visit_violation_id uuid,
  authority text not null,
  reference text,
  category text not null check (category in ('food_safety', 'licence', 'municipality', 'labour', 'tax',
    'alcohol_shisha', 'traffic', 'other')),
  what text not null,
  place text,
  issued_on date not null,
  amount_fils bigint not null check (amount_fils > 0),
  pay_by date,
  object_by date,
  file_ids uuid[] not null default '{}',
  prevention text,
  prevention_user_id uuid,
  prevention_due date,
  recorded_by_name text not null
);
select platform.register_table('compliance.fine', 'up');
create index on compliance.fine (company_id, branch_id, issued_on);

create table compliance.fine_step (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  fine_id uuid not null references compliance.fine(id),
  kind text not null check (kind in ('objected', 'decided', 'paid', 'prevented', 'withdrawn')),
  happened_on date not null,
  outcome text check (outcome in ('upheld', 'reduced', 'cancelled')),
  amount_fils bigint check (amount_fils > 0),
  pay_by date,
  paid_from text,
  reference text,
  note text,
  proof_ids uuid[] not null default '{}',
  by_name text not null
);
select platform.register_table('compliance.fine_step', 'up', true);
create index on compliance.fine_step (company_id, fine_id);

-- Fines already written on inspection violations come into the book. The same ids on every server.
select set_config('app.system', 'on', true);
insert into compliance.fine (id, company_id, branch_id, visit_violation_id, authority, category, what, issued_on,
  amount_fils, file_ids, recorded_by_name)
select platform.stable_id(x.company_id::text, 'compliance.fine', x.id::text), x.company_id, x.branch_id, x.id,
  v.authority, 'food_safety', x.text, v.visited_on, x.fine_fils, x.photo_ids, v.recorded_by_name
  from compliance.violation x join compliance.visit v on v.id = x.visit_id
 where x.fine_fils > 0
on conflict do nothing;
select set_config('app.system', '', true);
