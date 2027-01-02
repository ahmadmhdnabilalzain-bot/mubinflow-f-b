-- When the oil of a fryer is to be changed, counted from what was fried since the last change.
create table compliance.fryer_rule (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  equipment_id uuid not null references compliance.equipment (id),
  change_after_baskets integer not null check (change_after_baskets between 1 and 100000),
  portions_per_basket integer not null check (portions_per_basket between 1 and 100),
  unique (equipment_id)
);
select platform.register_table('compliance.fryer_rule', 'up');

-- Only added to: each time the oil was changed.
create table compliance.oil_change (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  equipment_id uuid not null references compliance.equipment (id),
  changed_at timestamptz not null,
  by_name text not null
);
select platform.register_table('compliance.oil_change', 'up', true);
create index on compliance.oil_change (equipment_id, changed_at desc);
