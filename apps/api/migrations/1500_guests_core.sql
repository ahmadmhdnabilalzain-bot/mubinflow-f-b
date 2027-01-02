-- Guests: profiles, consent, habits, loyalty, stored value, campaigns and feedback.
create schema guests;

create table guests.guest (
  id uuid primary key,
  company_id uuid not null,
  -- Short number the guest can say at the till. Random, so it says nothing about who joined when.
  regular_number integer not null,
  name text not null,
  -- Consonants of the name in either script, for finding duplicates.
  name_key text not null default '',
  language text not null default 'en' check (language in ('en', 'ar')),
  email text,
  birth_month smallint check (birth_month between 1 and 12),
  birth_day smallint check (birth_day between 1 and 31),
  birth_year smallint,
  company_name text,
  trn text,
  note text,
  tags text[] not null default '{}',
  -- Food tags the guest likes to leave out. Wishes, not health data.
  avoids text[] not null default '{}',
  vip boolean not null default false,
  blocked_reason text,
  source text not null,
  -- Everything a search looks at, in one place: names in both spellings, numbers, email, company, tags.
  search text not null default '',
  unsubscribe_token text not null,
  merged_into uuid references guests.guest (id),
  erased_at timestamptz
);
select platform.register_table('guests.guest', 'both');
-- Not unique: two servers can draw the same number while apart. The cloud then renumbers the younger guest.
create index on guests.guest (company_id, regular_number);
create index on guests.guest (company_id, name_key);
create index on guests.guest (company_id, lower(email)) where email is not null;
create index on guests.guest (unsubscribe_token);

create table guests.phone (
  id uuid primary key,
  company_id uuid not null,
  guest_id uuid not null references guests.guest (id),
  -- International form, such as +971501234567.
  number text not null,
  position smallint not null default 0,
  unique (company_id, number)
);
select platform.register_table('guests.phone', 'both');
create index on guests.phone (guest_id);

create table guests.consent (
  id uuid primary key,
  company_id uuid not null,
  guest_id uuid not null references guests.guest (id),
  purpose text not null check (purpose in ('allergy', 'marketing')),
  channel text check (channel in ('sms', 'whatsapp', 'email', 'call')),
  granted boolean not null,
  at timestamptz not null,
  source text not null,
  wording text not null,
  language text not null,
  recorded_by text
);
select platform.register_table('guests.consent', 'both', true);
create index on guests.consent (guest_id, at);

-- Allergies are health data: kept apart and encrypted. One row per guest and allergen, so that additions made on two
-- servers both survive. The id is the same everywhere for the same pair. Which allergen, and whether it was taken off
-- again, is only inside the sealed text. Rows are removed only when a person is erased.
create table guests.health (
  id uuid primary key,
  company_id uuid not null,
  guest_id uuid not null references guests.guest (id),
  sealed text not null
);
select platform.register_table('guests.health', 'both');
create index on guests.health (guest_id);

-- What this module needs to remember from each invoice and credit note. Habits are worked out from these alone.
create table guests.invoice_fact (
  id uuid primary key,
  company_id uuid not null,
  guest_id uuid not null,
  -- Not named branch_id on purpose: a guest's history is shared, so every server gets the visits to every branch.
  sold_at_branch_id uuid not null,
  invoice_id uuid not null,
  order_id uuid,
  business_day date not null,
  issued_at timestamptz not null,
  channel text not null,
  covers integer,
  total_fils bigint not null,
  lines jsonb not null,
  -- The loyalty rates on the day of the sale, so a later refund takes back exactly what was given.
  terms jsonb not null,
  unique (company_id, invoice_id)
);
select platform.register_table('guests.invoice_fact', 'both');
create index on guests.invoice_fact (guest_id);

create table guests.credit_fact (
  id uuid primary key,
  company_id uuid not null,
  credit_note_id uuid not null,
  invoice_id uuid not null,
  total_fils bigint not null,
  lines jsonb not null,
  unique (company_id, credit_note_id)
);
select platform.register_table('guests.credit_fact', 'both');
create index on guests.credit_fact (invoice_id);

-- Totals kept so a profile opens at once. Rebuilt from the facts at any time.
create table guests.habit (
  id uuid primary key,
  company_id uuid not null,
  guest_id uuid not null unique,
  computed_at timestamptz not null,
  visits integer not null,
  first_visit date,
  last_visit date,
  total_fils bigint not null,
  average_fils bigint not null,
  monthly_fils bigint not null,
  year_fils bigint not null,
  usual_weekday smallint,
  usual_hour smallint,
  usual_party integer,
  usual_branch_id uuid,
  lunch_visits integer not null default 0,
  usual_gap_days integer,
  regular boolean not null default false,
  -- Days as YYYY-MM-DD text: the driver reads text arrays as they are.
  visit_days text[] not null default '{}',
  favourites jsonb not null default '[]',
  favourite_item_ids uuid[] not null default '{}',
  channels jsonb not null default '{}'
);
-- Figures over all branches: worked out by the cloud and sent to every server. A venue only has its own sales.
select platform.register_table('guests.habit', 'both');
create index on guests.habit (company_id, last_visit);
create index on guests.habit (company_id, monthly_fils desc);

-- One row per silence of a regular: what was done about it and whether they came back.
create table guests.slip (
  id uuid primary key,
  company_id uuid not null,
  guest_id uuid not null,
  -- Not named branch_id: every server shows who is missing, wherever they usually go.
  usual_branch_id uuid,
  last_visit date not null,
  detected_on date not null,
  days_since integer not null,
  usual_days integer not null,
  action text check (action in ('called', 'messaged', 'noted', 'offer', 'dismissed')),
  action_note text,
  action_at timestamptz,
  action_by text,
  returned_on date,
  unique (company_id, guest_id, last_visit)
);
select platform.register_table('guests.slip', 'both');

-- Who is in the house and who has a reservation, as told by ordering and reservations.
create table guests.presence (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  order_id uuid not null,
  guest_id uuid,
  table_ids uuid[] not null default '{}',
  since timestamptz not null,
  left_at timestamptz,
  unique (company_id, order_id)
);
select platform.register_table('guests.presence', 'up');
create index on guests.presence (company_id, branch_id) where left_at is null;

create table guests.expected (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  reservation_id uuid not null,
  guest_id uuid,
  at timestamptz not null,
  party_size integer not null,
  status text not null check (status in ('booked', 'arrived', 'cancelled', 'no_show')),
  -- When the news happened, so a late delivery cannot undo a newer one.
  heard_at timestamptz not null,
  unique (company_id, reservation_id)
);
select platform.register_table('guests.expected', 'up');
create index on guests.expected (company_id, branch_id, at);

create table guests.reward (
  id uuid primary key,
  company_id uuid not null,
  name text not null,
  name_ar text,
  pays_with text not null check (pays_with in ('points', 'stamps')),
  cost integer not null check (cost > 0),
  gives text not null check (gives in ('item', 'amount')),
  menu_item_ids uuid[] not null default '{}',
  amount_fils integer,
  -- What giving it away is worth, for the total owed to guests.
  value_fils integer not null default 0,
  active boolean not null default true
);
select platform.register_table('guests.reward', 'both');

create table guests.loyalty_entry (
  id uuid primary key,
  company_id uuid not null,
  guest_id uuid not null,
  -- All zeros for points, otherwise the stamp card (its reward).
  card_id uuid not null,
  kind text not null check (kind in ('earn', 'reverse', 'redeem', 'cancel', 'expire', 'adjust', 'birthday', 'merge')),
  amount integer not null,
  value_fils integer not null,
  invoice_id uuid,
  redemption_id uuid,
  source_key text not null,
  reason text,
  at timestamptz not null,
  expires_on date,
  by_name text,
  unique (company_id, source_key)
);
select platform.register_table('guests.loyalty_entry', 'both', true);
create index on guests.loyalty_entry (guest_id, card_id);
create index on guests.loyalty_entry (invoice_id) where invoice_id is not null;
create index on guests.loyalty_entry (company_id, expires_on) where expires_on is not null;

create table guests.loyalty_balance (
  id uuid primary key,
  company_id uuid not null,
  guest_id uuid not null,
  card_id uuid not null,
  balance integer not null,
  value_fils bigint not null,
  unique (guest_id, card_id)
);
select platform.register_table('guests.loyalty_balance', 'none');

create function guests.add_to_balance() returns trigger language plpgsql as $$
begin
  insert into guests.loyalty_balance as b (id, company_id, guest_id, card_id, balance, value_fils)
  values (platform.stable_id(new.guest_id::text, new.card_id::text), new.company_id, new.guest_id, new.card_id,
          new.amount, new.value_fils)
  on conflict (guest_id, card_id)
  do update set balance = b.balance + excluded.balance, value_fils = b.value_fils + excluded.value_fils;
  return null;
end $$;
create trigger balance after insert on guests.loyalty_entry for each row execute function guests.add_to_balance();

create table guests.redemption (
  id uuid primary key,
  company_id uuid not null,
  guest_id uuid not null,
  reward_id uuid not null references guests.reward (id),
  check_id uuid not null,
  cost integer not null,
  status text not null check (status in ('active', 'cancelled')),
  at timestamptz not null
);
select platform.register_table('guests.redemption', 'both');
create unique index on guests.redemption (company_id, check_id, reward_id) where status = 'active';

-- Gift cards, store credit and prepaid passes. The code is only ever stored as a keyed hash.
create table guests.value_account (
  id uuid primary key,
  company_id uuid not null,
  kind text not null check (kind in ('gift_card', 'store_credit', 'pass')),
  code_hash text not null,
  code_end text not null,
  guest_id uuid,
  label text,
  menu_item_ids uuid[] not null default '{}',
  -- Fils, or uses for a pass.
  original integer not null check (original > 0),
  paid_fils integer not null,
  expires_on date,
  issued_at timestamptz not null,
  unique (company_id, code_hash)
);
select platform.register_table('guests.value_account', 'both');
create index on guests.value_account (guest_id) where guest_id is not null;

create table guests.value_entry (
  id uuid primary key,
  company_id uuid not null,
  account_id uuid not null references guests.value_account (id),
  kind text not null check (kind in ('issue', 'spend', 'refund', 'expire', 'adjust')),
  amount integer not null,
  value_fils integer not null,
  source_key text not null,
  reason text,
  at timestamptz not null,
  by_name text,
  unique (company_id, source_key)
);
select platform.register_table('guests.value_entry', 'both', true);
create index on guests.value_entry (account_id);

create table guests.segment (
  id uuid primary key,
  company_id uuid not null,
  name text not null,
  rules jsonb not null
);
select platform.register_table('guests.segment', 'both');

create table guests.campaign (
  id uuid primary key,
  company_id uuid not null,
  name text not null,
  audience jsonb not null,
  channel text not null check (channel in ('sms', 'whatsapp', 'email')),
  message_en text not null,
  message_ar text not null,
  send_at timestamptz not null,
  status text not null check (status in ('scheduled', 'prepared', 'cancelled')),
  prepared_at timestamptz,
  created_by text
);
select platform.register_table('guests.campaign', 'both');

create table guests.campaign_message (
  id uuid primary key,
  company_id uuid not null,
  campaign_id uuid not null references guests.campaign (id),
  guest_id uuid not null,
  channel text not null,
  address text not null,
  language text not null,
  body text not null,
  status text not null check (status in ('pending', 'sent', 'failed', 'cancelled')),
  due_at timestamptz not null,
  sent_at timestamptz,
  unique (campaign_id, guest_id)
);
select platform.register_table('guests.campaign_message', 'both');
create index on guests.campaign_message (company_id, status, due_at);
create index on guests.campaign_message (guest_id, due_at);

create table guests.feedback (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  guest_id uuid,
  invoice_id uuid,
  rating smallint not null check (rating between 1 and 5),
  comment text,
  source text not null,
  at timestamptz not null,
  handled_note text,
  handled_by text,
  handled_at timestamptz
);
select platform.register_table('guests.feedback', 'both');
create index on guests.feedback (company_id, at desc);

-- The address printed as a QR code, one per branch.
create table guests.join_link (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null unique,
  code text not null unique
);
select platform.register_table('guests.join_link', 'both');

-- What this server has already dealt with for a profile that was erased or merged away.
create table guests.forgotten (
  id uuid primary key,
  company_id uuid not null,
  guest_id uuid not null,
  what text not null check (what in ('erased', 'merged')),
  into_id uuid,
  unique (company_id, guest_id, what)
);
select platform.register_table('guests.forgotten', 'none');
