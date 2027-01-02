-- Dish Library. The library itself is a file in the repository; a company only keeps which of its files holds which
-- picture, so that adding a hundred dishes does not store the same drawing a hundred times.
create schema library;

create table library.picture_file (
  id uuid primary key,
  company_id uuid not null,
  picture_key text not null,
  file_id uuid not null,
  unique (company_id, picture_key)
);
select platform.register_table('library.picture_file', 'both');
