-- A rule of the law that changed, as the seller writes it up for everybody, and which branch has read it.
create table operator.rule_change (
  id uuid primary key,
  title_en text not null,
  title_ar text not null,
  body_en text not null,
  body_ar text not null,
  source_url text not null,
  source_date date not null,
  starts_on date not null,
  -- Empty: every emirate, or every kind of venue.
  emirates text[] not null default '{}',
  venue_types text[] not null default '{}',
  -- The settings and papers it touches, by name of area.
  areas text[] not null default '{}',
  published_at timestamptz not null,
  withdrawn_at timestamptz
);
alter table operator.rule_change enable row level security;
alter table operator.rule_change force row level security;
create policy read_all on operator.rule_change for select using (true);
create policy system_only on operator.rule_change using ((select platform.is_system())) with check ((select platform.is_system()));
grant select, insert, update on operator.rule_change to mubinflow_app;

create table operator.rule_read (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  rule_id uuid not null references operator.rule_change (id),
  by_name text not null,
  at timestamptz not null,
  unique (company_id, branch_id, rule_id)
);
select platform.register_table('operator.rule_read', 'up');
