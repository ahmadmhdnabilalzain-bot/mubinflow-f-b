-- The family card: children, only with the parent's yes, and as little as possible about each. First name, birth month
-- and year (the day if the parent likes) and allergies, all of it inside the sealed text.
create table guests.child (
  id uuid primary key,
  company_id uuid not null,
  guest_id uuid not null references guests.guest (id),
  sealed text not null
);
select platform.register_table('guests.child', 'both');
create index on guests.child (guest_id);

-- The parent's yes is a consent like the others: written down with the words they were told.
alter table guests.consent drop constraint consent_purpose_check;
alter table guests.consent add constraint consent_purpose_check check (purpose in ('allergy', 'marketing', 'family'));
