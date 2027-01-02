-- Texts of the staff screens that a native speaker has read and confirmed. Everything else is machine-made.
-- The seller's own table: it belongs to no company.
create table operator.checked_text (
  lang text not null,
  key text not null,
  -- What was confirmed, and the English it was checked against. When either changes, it is unchecked again.
  text text not null,
  english text not null,
  -- The speaker who read it, as the member of staff wrote their name.
  checked_by text not null,
  at timestamptz not null,
  primary key (lang, key)
);
alter table operator.checked_text enable row level security;
alter table operator.checked_text force row level security;
create policy system_only on operator.checked_text using ((select platform.is_system())) with check ((select platform.is_system()));
grant select, insert, update, delete on operator.checked_text to mubinflow_app;
