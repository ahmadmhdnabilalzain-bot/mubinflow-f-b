-- How a venue compares with similar venues (E85). Only companies that agreed take part, and only they are shown it.
create table insights.comparison_consent (
  id uuid primary key,
  company_id uuid not null,
  agreed boolean not null,
  by_name text not null,
  at timestamptz not null
);
select platform.register_table('insights.comparison_consent', 'up', true);
create index on insights.comparison_consent (company_id, at);

-- A company's own figures of one finished month, one row for each kind of venue it runs. Worked out in the cloud
-- once and then left alone, so that the group of a month does not change under the reader. Removed again when a
-- company takes its yes back.
create table insights.comparison_figure (
  id uuid primary key,
  company_id uuid not null,
  month date not null,
  venue_type text not null,
  emirate text not null,
  avg_bill_fils bigint not null,
  -- Null when too few of the dishes sold have a known cost to say.
  food_cost_bp integer,
  discount_bp integer not null,
  cancelled_bp integer not null,
  unique (company_id, month, venue_type)
);
select platform.register_table('insights.comparison_figure', 'none');
create index on insights.comparison_figure (month, venue_type);
