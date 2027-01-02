-- What is on in town that moves business: a match, a concert, the school holidays, a long weekend. Typed or imported by
-- the venue. The forecast learns from what the same thing did before.
create table insights.town_event (
  id uuid primary key,
  company_id uuid not null,
  -- Null: every branch.
  branch_id uuid,
  kind text not null check (kind in ('match', 'concert', 'school_holiday', 'long_weekend', 'other')),
  title text not null,
  from_day date not null,
  to_day date not null check (to_day >= from_day),
  removed boolean not null default false
);
select platform.register_table('insights.town_event', 'both');
create index on insights.town_event (company_id, from_day);
