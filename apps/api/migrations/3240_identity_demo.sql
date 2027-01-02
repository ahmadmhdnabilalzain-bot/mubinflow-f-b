-- A company made to show the product. Its screens say so, and only a database holding nothing else may be rebuilt.
alter table identity.company add column demo boolean not null default false;
