-- Leaving, and what the seller tells everybody.

create table operator.closure (
  id uuid primary key,
  company_id uuid not null unique,
  requested_by_name text not null,
  reason text,
  -- The account closes when this day starts. Until then the customer can change their mind and take their data.
  close_on date not null,
  closed_at timestamptz,
  erased_guests integer
);
select platform.register_table('operator.closure', 'none');

-- Messages to all customers, shown on the status page and inside the product. In both languages.
create table operator.notice (
  id uuid primary key,
  kind text not null check (kind in ('info', 'maintenance', 'incident')),
  title_en text not null,
  title_ar text not null,
  body_en text not null,
  body_ar text not null,
  starts_at timestamptz not null,
  ends_at timestamptz,
  -- Planned work keeps outside service hours unless it cannot wait.
  emergency boolean not null default false,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
alter table operator.notice enable row level security;
alter table operator.notice force row level security;
create policy read_all on operator.notice for select using (true);
create policy system_only on operator.notice using ((select platform.is_system())) with check ((select platform.is_system()));
grant select, insert, update on operator.notice to mubinflow_app;
