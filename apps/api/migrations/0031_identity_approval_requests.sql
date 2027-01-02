-- Asking a manager to approve something from their own phone, instead of typing their PIN at the screen.
create table identity.approval_request (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid,
  permission text not null,
  -- Where it was asked, as the screen said it, such as the table.
  what text,
  requested_by uuid not null,
  requested_name text not null,
  asked_at timestamptz not null,
  expires_at timestamptz not null,
  state text not null default 'waiting' check (state in ('waiting', 'approved', 'refused', 'used')),
  decided_by uuid,
  decided_name text
);
select platform.register_table('identity.approval_request', 'none');
create index on identity.approval_request (company_id, state, expires_at);
