-- What a guest wants to know of an area before choosing a table: when it is in the sun and how loud it is.
alter table floor.area
  add column sun_from text check (sun_from ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  add column sun_to text check (sun_to ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  add column noise text check (noise in ('quiet', 'lively', 'loud'));
