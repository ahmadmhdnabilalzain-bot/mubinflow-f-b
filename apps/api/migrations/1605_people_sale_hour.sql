-- When each sale was paid and how many sat there, for suggesting a rota from how busy each hour usually is.
alter table people.sale add column local_hour integer;
alter table people.sale add column covers integer;
