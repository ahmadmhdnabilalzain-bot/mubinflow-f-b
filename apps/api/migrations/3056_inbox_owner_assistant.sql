-- A person who works here may link their own WhatsApp number and ask the system from it. Linked from their signed-in
-- account, so that the number is proved to be theirs. Kept in the cloud, which receives WhatsApp.
create table inbox.owner_phone (
  id uuid primary key,
  company_id uuid not null,
  user_id uuid not null,
  -- The sign-in generation at the time: "sign out everywhere" and a new password end the link too.
  epoch integer not null,
  code_hash text,
  code_expires_at timestamptz,
  phone text,
  paired_at timestamptz,
  -- A change that waits for "yes".
  pending jsonb,
  pending_expires_at timestamptz,
  unique (company_id, user_id),
  unique (company_id, phone)
);
select platform.register_table('inbox.owner_phone', 'up');

-- What was taken in, so that a message Meta repeats is answered once.
create table inbox.owner_message (
  id uuid primary key,
  company_id uuid not null,
  at timestamptz not null
);
select platform.register_table('inbox.owner_message', 'none');
