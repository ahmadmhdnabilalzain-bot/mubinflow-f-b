-- Which of a company's option groups came from which library group, so that the next latte joins the "Milk" the last
-- one got, with the venue's own prices, instead of making another.
create table library.option_group (
  id uuid primary key,
  company_id uuid not null,
  group_key text not null,
  group_id uuid not null,
  unique (company_id, group_key)
);
select platform.register_table('library.option_group', 'both');
