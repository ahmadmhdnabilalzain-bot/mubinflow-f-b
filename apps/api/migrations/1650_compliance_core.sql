-- Compliance: licences and permits, food safety checks, equipment, traceability, incidents, inspections.
-- Every table belongs to one branch. Its rows travel to that branch's server and back, also those from before the
-- server was connected, so it can show an inspector its papers and records without internet. 'up' also means a
-- venue server cannot write another branch's records.
create schema compliance;

-- The yes or no answers a branch gave, on top of what the branch record already says.
create table compliance.profile (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  answers jsonb not null default '{}',
  -- True once the owner has answered the questions, not only when defaults were used.
  answered boolean not null default false,
  unique (company_id, branch_id)
);
select platform.register_table('compliance.profile', 'up');

-- One thing that has to be held or done: a licence, permit, certificate, contract or standing duty.
create table compliance.item (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  -- The entry in packages/uae-rules. Null for one the owner added.
  rule_key text,
  title text,
  title_ar text,
  holder text not null default 'branch' check (holder in ('branch', 'staff', 'vehicle', 'event')),
  -- The person, vehicle or event. Empty for the branch itself.
  holder_name text not null default '',
  essential boolean not null default false,
  lead_days integer not null default 30 check (lead_days between 0 and 365),
  -- False when the branch's answers no longer call for it. The history stays.
  applies boolean not null default true,
  dismissed_reason text,
  responsible_user_id uuid,
  note text
);
select platform.register_table('compliance.item', 'up');
create unique index on compliance.item (company_id, branch_id, rule_key, holder_name) where rule_key is not null;
create index on compliance.item (company_id, branch_id);

-- One period of validity. A renewal or a correction adds a row, so the old certificate is kept.
create table compliance.item_record (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  item_id uuid not null references compliance.item (id),
  number text,
  issued_on date,
  expires_on date,
  note text,
  file_ids uuid[] not null default '{}',
  recorded_by uuid,
  recorded_by_name text not null,
  recorded_at timestamptz not null,
  device_id uuid
);
select platform.register_table('compliance.item_record', 'up', true);
create index on compliance.item_record (company_id, item_id, recorded_at desc);

create table compliance.renewal_step (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  item_id uuid not null references compliance.item (id),
  -- The record being renewed, so that the next renewal starts with empty ticks.
  cycle_id uuid not null,
  step text not null,
  done boolean not null,
  done_by_name text not null,
  done_at timestamptz not null,
  unique (company_id, item_id, cycle_id, step)
);
select platform.register_table('compliance.renewal_step', 'up');

create table compliance.equipment (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  kind text not null check (kind in ('fridge', 'freezer', 'hot_holding', 'fryer', 'thermometer', 'grease_trap', 'water_tank', 'other')),
  name text not null,
  location text,
  serial text,
  service_every_months integer check (service_every_months between 1 and 120),
  active boolean not null default true
);
select platform.register_table('compliance.equipment', 'up');
create index on compliance.equipment (company_id, branch_id);

create table compliance.equipment_event (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  equipment_id uuid not null references compliance.equipment (id),
  kind text not null check (kind in ('service', 'repair', 'note')),
  on_date date not null,
  note text,
  file_ids uuid[] not null default '{}',
  recorded_by_name text not null,
  recorded_at timestamptz not null
);
select platform.register_table('compliance.equipment_event', 'up', true);

-- What has to be checked and when. A change ends the old plan and starts a new one,
-- so missed checks of the past stay what they were.
create table compliance.check_plan (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  kind text not null,
  -- Same work, same key: "cleaning:floors", "equipment:<id>", "pest".
  key text not null,
  equipment_id uuid references compliance.equipment (id),
  title text,
  title_ar text,
  -- Times of day in UAE time, in service order. Empty when the check is every so many days.
  times text[] not null default '{}',
  -- 0 is Sunday. Empty means every day.
  days integer[] not null default '{}',
  every_days integer check (every_days between 1 and 366),
  starts_at timestamptz not null,
  ends_at timestamptz
);
select platform.register_table('compliance.check_plan', 'up');
create unique index on compliance.check_plan (company_id, branch_id, key) where ends_at is null;

-- The food safety record. Only added: a correction is a new row that points at the old one.
create table compliance.safety_log (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  kind text not null,
  plan_id uuid references compliance.check_plan (id),
  equipment_id uuid references compliance.equipment (id),
  -- The food, task or supplier.
  subject text,
  -- The scheduled time this answers, when it was scheduled.
  due_at timestamptz,
  business_day date not null,
  temp_tenth_c integer check (temp_tenth_c between -1000 and 4000),
  data jsonb not null default '{}',
  result text not null check (result in ('ok', 'fail')),
  problem text,
  corrective_action text,
  note text,
  file_ids uuid[] not null default '{}',
  -- Cooling: the reading this one continues.
  follows_id uuid references compliance.safety_log (id),
  corrects_id uuid references compliance.safety_log (id),
  correction_reason text,
  recheck_of uuid references compliance.safety_log (id),
  user_id uuid,
  user_name text not null,
  device_id uuid,
  device_name text,
  -- What the device's clock said. The record's own time is recorded_at, from the server.
  device_at timestamptz,
  recorded_at timestamptz not null
);
select platform.register_table('compliance.safety_log', 'up', true);
create index on compliance.safety_log (company_id, branch_id, business_day);
create index on compliance.safety_log (company_id, equipment_id, recorded_at);
-- One answer per scheduled check, even when two tablets send it.
create unique index on compliance.safety_log (company_id, plan_id, due_at) where due_at is not null and corrects_id is null;
create unique index on compliance.safety_log (company_id, corrects_id) where corrects_id is not null;
create unique index on compliance.safety_log (company_id, recheck_of) where recheck_of is not null and corrects_id is null;

-- What arrived, from the goods received event.
create table compliance.batch (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  receipt_id uuid not null,
  line_no integer not null,
  supplier_id uuid not null,
  supplier_name text,
  ingredient_id uuid not null,
  ingredient_name text,
  stock_batch_id uuid,
  batch_code text,
  qty bigint not null,
  received_on date not null,
  expires_on date,
  temperature_tenth_c integer,
  storage text check (storage in ('chilled', 'frozen', 'hot', 'ambient')),
  too_warm boolean not null default false,
  unique (company_id, receipt_id, line_no)
);
select platform.register_table('compliance.batch', 'up', true);
create index on compliance.batch (company_id, branch_id, received_on desc);

-- What went to the kitchen, from the lines sent event. Used to trace a batch to days and orders.
create table compliance.sent_line (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  order_id uuid not null,
  line_id uuid not null,
  -- A set is stored as itself (0) and each dish in it, counted from 1.
  part integer not null default 0,
  menu_item_id uuid,
  qty bigint not null,
  channel text not null,
  business_day date not null,
  sent_at timestamptz not null,
  unique (company_id, line_id, part)
);
select platform.register_table('compliance.sent_line', 'up', true);
create index on compliance.sent_line (company_id, branch_id, business_day);

create table compliance.recall (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  batch_id uuid not null references compliance.batch (id),
  reason text not null,
  blocked_by_name text not null,
  blocked_at timestamptz not null,
  released_at timestamptz
);
select platform.register_table('compliance.recall', 'up');
create unique index on compliance.recall (company_id, batch_id) where released_at is null;

create table compliance.recall_action (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  recall_id uuid not null references compliance.recall (id),
  action text not null check (action in ('counted', 'returned', 'disposed', 'authority_told', 'guests_told', 'note', 'released')),
  qty bigint check (qty >= 0),
  note text,
  by_name text not null,
  at timestamptz not null
);
select platform.register_table('compliance.recall_action', 'up', true);

create table compliance.incident (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  number integer not null,
  kind text not null check (kind in ('food_poisoning', 'allergic_reaction', 'foreign_object', 'injury', 'complaint')),
  happened_at timestamptz not null,
  summary text not null,
  guest_name text,
  guest_phone text,
  order_ref text,
  menu_item_id uuid,
  facts jsonb not null default '{}',
  steps_done integer[] not null default '{}',
  status text not null default 'open' check (status in ('open', 'closed')),
  unique (company_id, branch_id, number)
);
select platform.register_table('compliance.incident', 'up');

-- The history of an incident, including what was changed. Only added.
create table compliance.incident_note (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  incident_id uuid not null references compliance.incident (id),
  text text not null,
  file_ids uuid[] not null default '{}',
  by_name text not null,
  at timestamptz not null
);
select platform.register_table('compliance.incident_note', 'up', true);

create table compliance.chemical (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  name text not null,
  used_for text,
  dilution text,
  supplier text,
  hazard text,
  sds_file_id uuid,
  active boolean not null default true
);
select platform.register_table('compliance.chemical', 'up');

create table compliance.visit (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  visited_on date not null,
  authority text not null,
  inspector text,
  result text not null check (result in ('passed', 'conditions', 'failed')),
  score integer check (score between 0 and 100),
  grade text,
  note text,
  file_ids uuid[] not null default '{}',
  recorded_by_name text not null,
  recorded_at timestamptz not null
);
select platform.register_table('compliance.visit', 'up');

create table compliance.violation (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  visit_id uuid not null references compliance.visit (id),
  text text not null,
  severity text not null check (severity in ('minor', 'major', 'critical')),
  deadline date,
  fine_fils bigint not null default 0 check (fine_fils >= 0),
  photo_ids uuid[] not null default '{}',
  status text not null default 'open' check (status in ('open', 'closed')),
  closed_note text,
  closed_at timestamptz,
  closed_by_name text,
  proof_ids uuid[] not null default '{}'
);
select platform.register_table('compliance.violation', 'up');
create index on compliance.violation (company_id, branch_id, status);

-- ID checks and refused sales. No picture of the ID is kept.
create table compliance.id_check (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  kind text not null check (kind in ('alcohol', 'shisha')),
  outcome text not null check (outcome in ('passed', 'refused')),
  document text not null check (document in ('emirates_id', 'passport', 'driving_licence', 'gcc_id', 'none')),
  reason text check (reason in ('under_age', 'no_id', 'intoxicated', 'outside_hours', 'outside_area')),
  order_ref text,
  user_id uuid,
  user_name text not null,
  device_id uuid,
  at timestamptz not null
);
select platform.register_table('compliance.id_check', 'up', true);
create index on compliance.id_check (company_id, branch_id, at desc);
