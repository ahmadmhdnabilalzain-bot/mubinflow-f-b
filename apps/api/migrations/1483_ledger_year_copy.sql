-- What a year came to when it was closed, and what a venue's server sent of it afterwards.
alter table ledger.year_step add column snapshot jsonb;

-- An entry that arrived from another server after its year was closed. Its own time of posting says nothing of that.
create table ledger.year_late (
  id uuid primary key,
  company_id uuid not null,
  entry_id uuid not null,
  unique (company_id, entry_id)
);
select platform.register_table('ledger.year_late', 'none', true);
