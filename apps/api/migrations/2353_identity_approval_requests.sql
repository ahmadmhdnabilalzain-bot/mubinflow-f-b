-- An approval asked of a manager's phone. Like identity.approval it stays on the server it was asked on. The number
-- is from the range of the session that built it, as it has to run after the identity tables exist.
create table identity.approval_request (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid,
  permission text not null,
  requested_by uuid not null,
  requested_name text not null,
  state text not null check (state in ('waiting', 'approved', 'refused', 'taken')),
  approver_id uuid,
  approver_name text,
  expires_at timestamptz not null
);
select platform.register_table('identity.approval_request', 'none');
