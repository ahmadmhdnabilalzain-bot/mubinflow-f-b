alter table reservations.reservation
  -- What the party agreed to spend at least, and the rule it came from. Paid online comes off the bill.
  add column min_spend_fils bigint not null default 0,
  add column spend_terms jsonb,
  -- A booking made on the page that has to be paid stops holding its table after this.
  add column pay_by timestamptz,
  add column chosen_by_guest boolean not null default false,
  -- The youngest age the guest said everybody has.
  add column age_confirmed integer,
  -- What the venue wrote when it moved the guest. Shown on the guest's page.
  add column venue_note text,
  add column email text;
