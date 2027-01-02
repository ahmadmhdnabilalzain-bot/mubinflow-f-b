-- Codes sent to mobiles outside the country cost the venue more and are capped on their own.
alter table reservations.phone_code add column abroad boolean not null default false;
