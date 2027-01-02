-- Which courier companies there are is a list in the code, and each restaurant brings its own account.
alter table channels.courier drop constraint courier_provider_check;

-- The keys of that account. A rider is booked by the server in charge of the branch, and a sealed value can only be
-- opened by the server that sealed it: so these are typed in on that server and never travel.
create table channels.courier_connection (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  courier_id uuid not null references channels.courier (id),
  fields jsonb not null default '{}',
  sealed_fields text,
  secret_keys text[] not null default '{}',
  unique (courier_id)
);
select platform.register_table('channels.courier_connection', 'none');
