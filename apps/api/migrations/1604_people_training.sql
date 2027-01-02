-- A training record is a document of kind food_training that also says which course it was and who gave it.
alter table people.document add column course text;
alter table people.document add column provider text;
