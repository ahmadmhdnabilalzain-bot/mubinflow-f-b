-- The packs for one kind of venue each, priced per branch and month like the other extras.
insert into operator.plan (code, kind, monthly_fils, yearly_fils, sort) values
  ('hotel', 'addon', 19900, 199000, 6),
  ('catering', 'addon', 19900, 199000, 7),
  ('bakery', 'addon', 9900, 99000, 8),
  ('counter', 'addon', 9900, 99000, 9),
  ('groups', 'addon', 29900, 299000, 10);
