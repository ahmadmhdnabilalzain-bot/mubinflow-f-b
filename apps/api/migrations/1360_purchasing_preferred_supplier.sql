-- Whom a thing is bought from first, and whom when they have no price for it. Without a choice, the cheapest.
create table purchasing.preference (
  id uuid primary key,
  company_id uuid not null,
  ingredient_id uuid not null,
  preferred_id uuid references purchasing.supplier (id),
  backup_id uuid references purchasing.supplier (id),
  unique (company_id, ingredient_id),
  check (preferred_id is distinct from backup_id or preferred_id is null)
);
select platform.register_table('purchasing.preference', 'both');
