-- Which number each code went to, beside when, so that a page that changes its number cannot reset the count.
alter table ordering.guest_visit add column phone_sent_to text[] not null default '{}';
