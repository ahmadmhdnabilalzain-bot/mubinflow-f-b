-- An option may ask one more question: the dressing of whoever takes the salad. The column is the menu's, but the
-- number is from ordering's range, where this was built.
alter table catalog.option add column follow_group_id uuid references catalog.option_group (id);
