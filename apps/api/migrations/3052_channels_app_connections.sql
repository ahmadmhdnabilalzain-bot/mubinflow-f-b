-- The keys of a connected delivery app. Kept in the cloud, which receives the orders and answers the app: no column
-- called branch_id, so no venue computer receives them.
create table channels.app_connection (
  id uuid primary key,
  company_id uuid not null,
  app_id uuid not null references channels.app (id),
  connector text not null,
  fields jsonb not null default '{}',
  sealed_fields text,
  secret_keys text[] not null default '{}',
  unique (app_id)
);
select platform.register_table('channels.app_connection', 'up');
