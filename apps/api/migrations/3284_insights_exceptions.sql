-- Drawers opened without a sale, and what the person concerned had to say about anything worth a look.
create table insights.drawer_open (
  -- The cash movement's id.
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  business_day date not null,
  at timestamptz not null,
  reason text not null,
  by_name text not null
);
select platform.register_table('insights.drawer_open', 'up', true);
create index on insights.drawer_open (company_id, business_day);

create table insights.side (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  -- Which kind of fact, and which one.
  about text not null,
  ref text not null,
  said text not null,
  written_by text not null,
  at timestamptz not null
);
select platform.register_table('insights.side', 'both', true);
create index on insights.side (company_id, about, ref);
