-- Identity: companies, branches, brands, people who log in, roles and registered devices.
create schema identity;

create table identity.company (
  id uuid primary key,
  company_id uuid generated always as (id) stored,
  name text not null,
  legal_name text not null,
  legal_name_ar text,
  -- 15 digits, present when registered for VAT.
  trn text check (trn ~ '^1[0-9]{13}3$'),
  trade_licence_no text,
  country text not null default 'AE',
  language text not null default 'en' check (language in ('en', 'ar')),
  -- Decides the e-invoicing start date: AED 50 million yearly revenue or more goes first.
  large_taxpayer boolean not null default false,
  status text not null default 'trial' check (status in ('trial', 'active', 'suspended', 'closed')),
  setup_completed_at timestamptz,
  deleted_at timestamptz
);
select platform.register_table('identity.company', 'both');

create table identity.brand (
  id uuid primary key,
  company_id uuid not null,
  name text not null,
  name_ar text,
  logo_file_id uuid,
  color text,
  deleted_at timestamptz
);
select platform.register_table('identity.brand', 'both');
create index on identity.brand (company_id);

create table identity.branch (
  id uuid primary key,
  company_id uuid not null,
  name text not null,
  name_ar text,
  emirate text not null check (emirate in ('AUH', 'DXB', 'SHJ', 'AJM', 'UAQ', 'RAK', 'FUJ')),
  -- mainland, or a zone with its own rules such as DIFC or ADGM.
  zone text not null default 'mainland',
  area text,
  address text,
  address_ar text,
  phone text,
  email text,
  trade_licence_no text,
  venue_types text[] not null default '{restaurant}',
  inside_hotel boolean not null default false,
  alcohol_licensed boolean not null default false,
  shisha_licensed boolean not null default false,
  seats integer,
  closing_hour integer not null default 5 check (closing_hour between 0 and 23),
  -- cloud: this branch works directly on the cloud. venue: a server in the venue is in charge of its sales.
  run_mode text not null default 'cloud' check (run_mode in ('cloud', 'venue')),
  node_id uuid,
  status text not null default 'active' check (status in ('active', 'paused', 'closed')),
  deleted_at timestamptz
);
select platform.register_table('identity.branch', 'both');
create index on identity.branch (company_id);

create table identity.app_user (
  id uuid primary key,
  company_id uuid not null,
  name text not null,
  name_ar text,
  email text,
  phone text,
  language text not null default 'en' check (language in ('en', 'ar')),
  password_hash text,
  pin_hash text,
  totp_secret text,
  status text not null default 'active' check (status in ('active', 'disabled')),
  deleted_at timestamptz
);
create unique index on identity.app_user (company_id, lower(email)) where deleted_at is null and email is not null;
create index on identity.app_user (lower(email)) where deleted_at is null;
select platform.register_table('identity.app_user', 'both');

-- Built-in roles are defined in code and referred to by key. This table holds roles a company makes itself.
create table identity.role (
  id uuid primary key,
  company_id uuid not null,
  name text not null,
  permissions text[] not null,
  deleted_at timestamptz
);
select platform.register_table('identity.role', 'both');

create table identity.user_role (
  id uuid primary key,
  company_id uuid not null,
  user_id uuid not null references identity.app_user (id),
  -- Empty means every branch.
  branch_id uuid,
  builtin_role text,
  role_id uuid references identity.role (id),
  check ((builtin_role is null) <> (role_id is null)),
  unique nulls not distinct (user_id, branch_id, builtin_role, role_id)
);
select platform.register_table('identity.user_role', 'both');

create table identity.device (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  name text not null,
  kind text not null check (kind in ('till', 'waiter', 'kitchen', 'customer_display', 'door', 'bridge')),
  config jsonb not null default '{}',
  pairing_code_hash text,
  pairing_expires_at timestamptz,
  paired_at timestamptz,
  last_seen_at timestamptz,
  revoked_at timestamptz
);
select platform.register_table('identity.device', 'both');
create index on identity.device (company_id, branch_id);

-- A manager's PIN gives one approval for one action, for a short time.
create table identity.approval (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid,
  permission text not null,
  approver_id uuid not null,
  requested_by uuid,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz
);
select platform.register_table('identity.approval', 'none');

-- Wrong PIN and password attempts, to slow down guessing.
create table identity.login_attempt (
  id uuid primary key default gen_random_uuid(),
  company_id uuid,
  subject text not null,
  at timestamptz not null default now()
);
create index on identity.login_attempt (subject, at);
grant select, insert, delete on identity.login_attempt to mubinflow_app;

-- People who run the product itself.
create table identity.operator_user (
  id uuid primary key,
  email text not null unique,
  name text not null,
  password_hash text not null,
  totp_secret text,
  disabled_at timestamptz,
  created_at timestamptz not null default now()
);
grant select, insert, update on identity.operator_user to mubinflow_app;
