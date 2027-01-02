-- The sale folder (E87): sealed figures, contracts and licences, read through links that end, with a record of every
-- opening. Business of the whole company, so nothing goes to a venue's server ('up' with no branch).
create schema dealroom;

create table dealroom.folder (
  id uuid primary key,
  company_id uuid not null,
  name text not null,
  -- The figures as they were at sealing. Never written again.
  snapshot jsonb,
  sealed_at timestamptz,
  digest text,
  made_by_name text not null
);
select platform.register_table('dealroom.folder', 'up');

create table dealroom.document (
  id uuid primary key,
  company_id uuid not null,
  folder_id uuid not null references dealroom.folder(id),
  title text not null,
  kind text not null check (kind in ('contract', 'licence', 'other')),
  file_id uuid not null,
  sha256 text,
  removed boolean not null default false
);
select platform.register_table('dealroom.document', 'up');
create index on dealroom.document (company_id, folder_id);

create table dealroom.link (
  id uuid primary key,
  company_id uuid not null,
  folder_id uuid not null references dealroom.folder(id),
  who text not null,
  -- Only a fingerprint of the link's secret is kept.
  token_hash text not null unique,
  ends_at timestamptz not null,
  ended_at timestamptz
);
select platform.register_table('dealroom.link', 'up');
create index on dealroom.link (company_id, folder_id);

create table dealroom.opening (
  id uuid primary key,
  company_id uuid not null,
  link_id uuid not null references dealroom.link(id),
  -- Null: the folder's own page.
  document_id uuid references dealroom.document(id),
  opened_at timestamptz not null
);
select platform.register_table('dealroom.opening', 'up', true);
create index on dealroom.opening (company_id, link_id, opened_at);
