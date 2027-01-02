-- One public page per branch, at /v/<slug>. Edited in the cloud, which is where guests arrive.
create schema publicpage;

create table publicpage.page (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null unique,
  slug text not null unique check (slug = lower(slug)),
  published boolean not null default false,
  content jsonb not null default '{}'
);
select platform.register_table('publicpage.page', 'both');

-- One row for each step a visitor takes, with nothing about the visitor.
create table publicpage.visit (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  source text not null check (source in ('direct', 'instagram', 'google', 'print')),
  step text not null check (step in ('view', 'dine_in', 'delivery', 'pickup', 'booked')),
  at timestamptz not null
);
create index on publicpage.visit (company_id, branch_id, at);
select platform.register_table('publicpage.visit', 'none');
