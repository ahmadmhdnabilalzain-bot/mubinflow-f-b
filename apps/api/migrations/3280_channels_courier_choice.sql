-- Choosing among a venue's couriers: where each goes, how long it usually takes, and which is preferred. No courier
-- publishes a time to ask for, so the venue says what it has seen.
alter table channels.courier
  add column areas text[] not null default '{}',
  add column eta_minutes integer check (eta_minutes between 5 and 240),
  add column priority integer not null default 1 check (priority between 1 and 99);
