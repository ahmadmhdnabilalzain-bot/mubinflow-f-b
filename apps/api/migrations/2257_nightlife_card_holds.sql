-- A card held twice has two approval codes: both are needed to take the money.
alter table nightlife.tab add column holds jsonb not null default '[]';
