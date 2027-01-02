-- Tables whose rows belong to one branch are 'up': a venue server holds and writes only its own branch's rows.
-- People: staff files, documents, rota, attendance, leave and checklists.
create schema people;

create table people.staff (
  id uuid primary key,
  company_id uuid not null,
  -- The identity person who signs in, when there is one. No foreign key: another module owns it.
  user_id uuid,
  name text not null,
  name_ar text,
  job text not null,
  home_branch_id uuid,
  branch_ids uuid[] not null default '{}',
  start_date date not null,
  end_date date,
  end_reason text,
  contract_type text not null,
  weekly_hours integer not null,
  daily_hours integer not null,
  rest_day integer not null check (rest_day between 0 and 6),
  shift_worker boolean not null default false,
  outdoor boolean not null default false,
  birth_date date,
  phone text
);
select platform.register_table('people.staff', 'both');
create unique index on people.staff (company_id, user_id) where user_id is not null;

-- What only pay and company rules need. 'up' with no branch, so no venue server ever gets it.
create table people.staff_terms (
  id uuid primary key,
  company_id uuid not null,
  staff_id uuid not null references people.staff (id),
  nationality text check (nationality in ('uae', 'gcc', 'other')),
  skilled boolean not null,
  tip_points integer not null,
  commission_bp integer not null,
  unique (company_id, staff_id)
);
select platform.register_table('people.staff_terms', 'up');

-- Pay from a date. A change is a new row, so earlier months keep their figures.
create table people.pay (
  id uuid primary key,
  company_id uuid not null,
  staff_id uuid not null references people.staff (id),
  from_date date not null,
  basic_fils bigint not null check (basic_fils >= 0),
  housing_fils bigint not null check (housing_fils >= 0),
  transport_fils bigint not null check (transport_fils >= 0),
  other_fils bigint not null check (other_fils >= 0)
);
-- Salaries and bank details are not copied to venue servers: written in the cloud only.
select platform.register_table('people.pay', 'up', true);
create index on people.pay (company_id, staff_id, from_date);

create table people.bank (
  id uuid primary key,
  company_id uuid not null,
  staff_id uuid not null references people.staff (id),
  -- Numbers are stored sealed (ctx.seal).
  labour_person_id_sealed text,
  routing_code text,
  iban_sealed text,
  salary_card_sealed text,
  unique (company_id, staff_id)
);
select platform.register_table('people.bank', 'up');

create table people.document (
  id uuid primary key,
  company_id uuid not null,
  staff_id uuid not null references people.staff (id),
  kind text not null,
  number_sealed text,
  issued_on date,
  expires_on date,
  file_id uuid,
  removed_at timestamptz
);
select platform.register_table('people.document', 'both');
create index on people.document (company_id, staff_id);
create index on people.document (company_id, expires_on) where removed_at is null;

create table people.shift (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  staff_id uuid references people.staff (id),
  -- The day the shift starts, even when it ends after midnight.
  day date not null,
  start_time text not null,
  end_time text not null,
  break_minutes integer not null,
  job text not null,
  published_at timestamptz
);
select platform.register_table('people.shift', 'up');
create index on people.shift (company_id, branch_id, day);
create index on people.shift (company_id, staff_id, day);

create table people.shift_template (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  name text not null,
  start_time text not null,
  end_time text not null,
  break_minutes integer not null
);
select platform.register_table('people.shift_template', 'up');

create table people.need (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  weekday integer not null,
  from_hour integer not null,
  to_hour integer not null,
  job text not null,
  count integer not null
);
select platform.register_table('people.need', 'up');

create table people.swap (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  shift_id uuid not null,
  from_staff_id uuid not null,
  to_staff_id uuid,
  status text not null check (status in ('requested', 'accepted', 'approved', 'rejected', 'cancelled'))
);
select platform.register_table('people.swap', 'up');
-- One open swap per shift is kept by the use case. A unique index could stop sync: a phone and the venue can both ask.
create index on people.swap (company_id, shift_id);

-- Punches are only added. A correction adds new ones and rows that cancel the old ones, so both stay.
create table people.punch (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  staff_id uuid not null references people.staff (id),
  -- The day the shift started: a punch at 01:00 belongs to the evening before.
  day date not null,
  kind text not null check (kind in ('in', 'break_start', 'break_end', 'out')),
  at timestamptz not null,
  source text not null check (source in ('device', 'phone', 'correction')),
  device_id uuid,
  latitude double precision,
  longitude double precision,
  correction_id uuid,
  -- Set on a row that cancels an earlier punch.
  voids_id uuid
);
select platform.register_table('people.punch', 'up', true);
create index on people.punch (company_id, staff_id, day);
create index on people.punch (company_id, branch_id, day);
create unique index on people.punch (company_id, branch_id, voids_id) where voids_id is not null;

create table people.correction (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  staff_id uuid not null references people.staff (id),
  day date not null,
  from_time text not null,
  to_time text not null,
  break_minutes integer not null,
  reason text not null,
  status text not null check (status in ('requested', 'approved', 'rejected')),
  requested_by uuid,
  decided_by uuid,
  decided_at timestamptz
);
select platform.register_table('people.correction', 'up');

create table people.leave_request (
  id uuid primary key,
  company_id uuid not null,
  staff_id uuid not null references people.staff (id),
  kind text not null,
  from_date date not null,
  to_date date not null check (to_date >= from_date),
  note text,
  file_id uuid,
  status text not null check (status in ('requested', 'approved', 'rejected', 'cancelled')),
  decided_by uuid,
  decided_at timestamptz
);
select platform.register_table('people.leave_request', 'both');
create index on people.leave_request (company_id, staff_id, from_date);

create table people.leave_adjustment (
  id uuid primary key,
  company_id uuid not null,
  staff_id uuid not null references people.staff (id),
  days_milli integer not null,
  reason text not null
);
select platform.register_table('people.leave_adjustment', 'both', true);

-- A company's own list for a year, replacing the built-in estimate.
create table people.holiday_year (
  id uuid primary key,
  company_id uuid not null,
  year integer not null,
  days jsonb not null,
  ramadan_from date,
  ramadan_to date,
  unique (company_id, year)
);
select platform.register_table('people.holiday_year', 'both');

create table people.checklist (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  name text not null,
  name_ar text,
  moment text not null check (moment in ('opening', 'closing', 'daily')),
  job text,
  active boolean not null default true
);
select platform.register_table('people.checklist', 'up');

create table people.checklist_item (
  id uuid primary key,
  company_id uuid not null,
  checklist_id uuid not null references people.checklist (id),
  title text not null,
  title_ar text,
  photo_required boolean not null default false,
  position integer not null,
  removed_at timestamptz
);
select platform.register_table('people.checklist_item', 'up');

create table people.tick (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  item_id uuid not null references people.checklist_item (id),
  day date not null,
  user_id uuid not null,
  user_name text not null,
  at timestamptz not null,
  photo_file_id uuid,
  unique (company_id, branch_id, item_id, day)
);
select platform.register_table('people.tick', 'up');
