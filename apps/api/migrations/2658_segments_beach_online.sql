-- Whether guests may book sunbeds and day passes of a branch from their own phones, and which passes.
create table segments.beach_page (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  online boolean not null default false,
  pass_item_ids uuid[] not null default '{}',
  unique (company_id, branch_id)
);
select platform.register_table('segments.beach_page', 'both');
create index on segments.beach_page (branch_id);
