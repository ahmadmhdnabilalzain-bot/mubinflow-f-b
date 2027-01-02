-- Tickets sold from the venue's own page: kinds of ticket with a price and a number of places.
create table nightlife.ticket_tier (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  event_id uuid not null references nightlife.event (id),
  name text not null,
  name_ar text,
  price_fils bigint not null check (price_fils > 0),
  places integer not null check (places > 0),
  position integer not null default 0
);
select platform.register_table('nightlife.ticket_tier', 'up');
create index on nightlife.ticket_tier (company_id, event_id);

alter table nightlife.event add column online boolean not null default false;
alter table nightlife.list_entry add column tier_id uuid references nightlife.ticket_tier (id);
-- Set on a ticket a guest bought for themselves: the id their page made, which only they know.
alter table nightlife.list_entry add column request_id uuid;
create unique index on nightlife.list_entry (company_id, request_id) where request_id is not null;
