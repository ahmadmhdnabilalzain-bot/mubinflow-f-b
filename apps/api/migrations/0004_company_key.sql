-- The key that encrypts what a company keeps secret, such as allergies. The same on all servers of the company, and
-- stored here encrypted with the server's own secret. A venue server receives it when it is connected, never by sync.
create table platform.company_key (
  id uuid primary key,
  company_id uuid not null unique,
  sealed text not null
);
select platform.register_table('platform.company_key', 'none');
