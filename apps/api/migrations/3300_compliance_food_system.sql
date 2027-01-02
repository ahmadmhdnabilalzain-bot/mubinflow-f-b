-- The food safety system of a branch: its hazard analysis and HACCP plan, contractors' visits, who was kept off
-- food because of illness, cameras' flags (Dubai Transparent Kitchen) and the Abu Dhabi rating on display.
-- All 'up' with their branch, like the rest of compliance.

-- One step of the process with one hazard, as the owner analyses it. A plan changes, so rows are edited; what
-- was approved on a day is kept whole in haccp_review.
create table compliance.haccp_step (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  position integer not null default 0,
  step text not null,
  hazard_kind text not null check (hazard_kind in ('biological', 'chemical', 'physical', 'allergen')),
  hazard text not null,
  -- 1 to 3. Empty until the owner has judged it.
  likelihood smallint check (likelihood between 1 and 3),
  severity smallint check (severity between 1 and 3),
  control text not null default '',
  is_ccp boolean not null default false,
  critical_limit text not null default '',
  monitoring text not null default '',
  corrective_action text not null default '',
  verification text not null default '',
  removed boolean not null default false
);
select platform.register_table('compliance.haccp_step', 'up');
create index on compliance.haccp_step (company_id, branch_id);

create table compliance.haccp_review (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  steps jsonb not null,
  note text,
  reviewed_by_name text not null,
  reviewed_at timestamptz not null
);
select platform.register_table('compliance.haccp_review', 'up', true);
create index on compliance.haccp_review (company_id, branch_id, reviewed_at desc);

create table compliance.contractor_visit (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  kind text not null check (kind in ('pest', 'grease_trap', 'water_tank', 'used_oil', 'hood', 'fire', 'other')),
  contractor text not null,
  technician text,
  visited_on date not null,
  findings text,
  next_due_on date,
  file_ids uuid[] not null default '{}',
  recorded_by_name text not null,
  recorded_at timestamptz not null
);
select platform.register_table('compliance.contractor_visit', 'up', true);
create index on compliance.contractor_visit (company_id, branch_id, visited_on desc);

-- Health data: who and what is sealed.
create table compliance.illness (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  person_sealed text not null,
  symptoms_sealed text not null,
  reported_on date not null,
  action text not null check (action in ('excluded', 'restricted', 'no_restriction')),
  recorded_by_name text not null,
  recorded_at timestamptz not null
);
select platform.register_table('compliance.illness', 'up', true);
create index on compliance.illness (company_id, branch_id, reported_on desc);

create table compliance.illness_return (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  illness_id uuid not null references compliance.illness (id),
  returned_on date not null,
  note_sealed text,
  file_ids uuid[] not null default '{}',
  recorded_by_name text not null,
  recorded_at timestamptz not null,
  unique (company_id, illness_id)
);
select platform.register_table('compliance.illness_return', 'up', true);

create table compliance.camera_flag (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  business_day date not null,
  flagged_at timestamptz not null,
  what text not null,
  corrective_action text not null,
  recorded_by_name text not null,
  recorded_at timestamptz not null
);
select platform.register_table('compliance.camera_flag', 'up', true);
create index on compliance.camera_flag (company_id, branch_id, business_day);

create table compliance.rating (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  level smallint not null check (level between 1 and 4),
  -- What the QR code of the sticker opens.
  link text,
  awarded_on date not null,
  recorded_by_name text not null,
  recorded_at timestamptz not null
);
select platform.register_table('compliance.rating', 'up', true);
