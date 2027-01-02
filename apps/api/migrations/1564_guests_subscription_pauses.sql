-- Each time a subscription waited: a venue limits how often, and for how short a time.
create table guests.subscription_pause (
  id uuid primary key,
  company_id uuid not null,
  subscription_id uuid not null references guests.subscription (id),
  paused_on date not null,
  resumed_on date
);
select platform.register_table('guests.subscription_pause', 'both');
create index on guests.subscription_pause (subscription_id);
