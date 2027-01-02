-- What a party needs, told once: a step-free way in, a quiet corner, the prayer room (docs/EXTRAS.md, E48).
alter table reservations.reservation add column needs text[] not null default '{}';
