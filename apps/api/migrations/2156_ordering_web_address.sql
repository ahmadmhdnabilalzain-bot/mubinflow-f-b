-- A restaurant's own web address for its shop and booking page. It answers there only once the restaurant has shown
-- that the address is theirs and that it points here. Kept where the guests arrive: the cloud.
create table ordering.web_address (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null unique,
  host text not null,
  verified_at timestamptz
);
select platform.register_table('ordering.web_address', 'none');
create unique index on ordering.web_address (host) where verified_at is not null;
