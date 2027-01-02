-- Energy and water: what each bill said, and meter readings. The money is booked where the bill is entered; this is
-- only read against sales.
create table insights.energy_bill (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  utility text not null check (utility in ('electricity', 'water', 'gas', 'cooling')),
  period_from date not null,
  period_to date not null,
  units_milli bigint not null check (units_milli > 0),
  cost_fils bigint not null check (cost_fils > 0),
  -- The supplier bill it was read from, when entered in purchasing.
  purchasing_bill_id uuid,
  check (period_to >= period_from)
);
select platform.register_table('insights.energy_bill', 'both');
create index on insights.energy_bill (company_id, branch_id, period_to);

create table insights.meter_reading (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  utility text not null check (utility in ('electricity', 'water', 'gas', 'cooling')),
  at timestamptz not null,
  value_milli bigint not null check (value_milli >= 0),
  moment text not null check (moment in ('closing', 'opening')),
  by_name text not null
);
select platform.register_table('insights.meter_reading', 'both', true);
create index on insights.meter_reading (company_id, branch_id, utility, at);
