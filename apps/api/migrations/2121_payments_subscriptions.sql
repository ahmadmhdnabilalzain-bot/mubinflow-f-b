-- Which subscription a sale paid a month of.
create table payments.subscription_sale (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  subscription_id uuid not null
);
select platform.register_table('payments.subscription_sale', 'up', true);
