-- An incident that another part of the system opened is opened once, however often it is told.
alter table compliance.incident add column source_id uuid;
create unique index on compliance.incident (company_id, branch_id, source_id) where source_id is not null;
