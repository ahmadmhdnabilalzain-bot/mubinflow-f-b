-- The assistant that answers a venue's telephone. Its keys stay in the cloud, which the telephone service calls: no
-- column called branch_id, so no venue computer receives them.
create table inbox.assistant (
  id uuid primary key,
  company_id uuid not null,
  outlet_branch_id uuid not null,
  provider text not null,
  -- Where a caller is passed when a person is wanted.
  handover_phone text not null,
  sealed_fields text,
  secret_keys text[] not null default '{}',
  last_called_at timestamptz,
  unique (company_id, outlet_branch_id)
);
select platform.register_table('inbox.assistant', 'up');

-- Where one call stands, while it lasts.
create table inbox.assistant_call (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  step text not null,
  data jsonb not null,
  expires_at timestamptz not null
);
select platform.register_table('inbox.assistant_call', 'none');
