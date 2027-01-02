-- A member brings a friend. The code is the end of the member's own sign-up link; the row below follows one friend from
-- signing up to the first bill that earns both of them their reward.
create table guests.friend_code (
  id uuid primary key,
  company_id uuid not null,
  guest_id uuid not null,
  code text not null,
  unique (company_id, guest_id)
);
select platform.register_table('guests.friend_code', 'both');
create index on guests.friend_code (company_id, code);

create table guests.referral (
  id uuid primary key,
  company_id uuid not null,
  friend_id uuid not null,
  referrer_id uuid not null,
  -- Set once the friend has typed in the code sent to their number. Nothing counts before.
  proven_at timestamptz,
  rewarded_at timestamptz,
  referrer_fils integer not null default 0,
  friend_fils integer not null default 0,
  -- How often the reward has been given or taken back, so that each time is written once.
  rounds integer not null default 0,
  unique (company_id, friend_id)
);
select platform.register_table('guests.referral', 'both');
create index on guests.referral (company_id, referrer_id);
