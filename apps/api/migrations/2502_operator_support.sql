-- Support access: the customer lets the seller's support look at the account for a limited time, sees who looked at
-- what, and can end it at once.
create table operator.support_grant (
  id uuid primary key,
  company_id uuid not null,
  granted_by uuid,
  granted_by_name text not null,
  reason text,
  starts_at timestamptz not null,
  expires_at timestamptz not null,
  ended_at timestamptz,
  ended_by_name text
);
select platform.register_table('operator.support_grant', 'none');

-- What was looked at. Only ever added to.
create table operator.support_view (
  id uuid primary key,
  company_id uuid not null,
  grant_id uuid not null,
  staff_id uuid not null,
  staff_name text not null,
  at timestamptz not null,
  path text not null
);
select platform.register_table('operator.support_view', 'none', true);
create index on operator.support_view (company_id, at desc);
