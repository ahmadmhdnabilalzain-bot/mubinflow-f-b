-- Whether guests may ask this branch for a room or the whole venue from the booking page.
create table segments.private_page (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null unique,
  is_open boolean not null default false
);
select platform.register_table('segments.private_page', 'both');
