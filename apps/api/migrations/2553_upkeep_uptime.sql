-- One row for every minute this server was running, kept for a quarter of a year. About the machine, not about any
-- company, so it has no company and is never synced.
create table upkeep.beat (
  minute timestamptz primary key
);
grant select, insert, delete on upkeep.beat to mubinflow_app;
