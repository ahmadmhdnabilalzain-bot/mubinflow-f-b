-- Insights: alert rules, and the summary made at closing time.
create table insights.alert_rule (
  id uuid primary key,
  company_id uuid not null,
  kind text not null,
  enabled boolean not null,
  threshold bigint,
  -- Empty: everyone who may receive alerts.
  user_id uuid,
  unique (company_id, kind)
);
select platform.register_table('insights.alert_rule', 'both');

create table insights.day_summary (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  business_day date not null,
  made_at timestamptz not null,
  figures jsonb not null,
  unique (branch_id, business_day)
);
select platform.register_table('insights.day_summary', 'up', true);

-- The last price of each ingredient, to notice when a bill asks more.
create table insights.ingredient_price (
  id uuid primary key,
  company_id uuid not null,
  ingredient_id uuid not null,
  bill_id uuid not null,
  date date not null,
  -- Fils per 1000 base units (milli units of the bill), so that small prices keep their digits.
  unit_price_micro bigint not null,
  unique (company_id, ingredient_id, bill_id)
);
select platform.register_table('insights.ingredient_price', 'none', true);
create index on insights.ingredient_price (company_id, ingredient_id, date);

-- When a till or kitchen screen last called. Only for the server it talks to, so it does not travel.
create table insights.screen_seen (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  device_id uuid not null,
  seen_at timestamptz not null,
  unique (company_id, device_id)
);
select platform.register_table('insights.screen_seen', 'none');
