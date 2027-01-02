-- That a visit or a receipt was rated already: one answer each. The answer itself is the guests' feedback.
create table ordering.visit_rating (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  about uuid not null,
  at timestamptz not null,
  unique (branch_id, about)
);
select platform.register_table('ordering.visit_rating', 'up', true);
