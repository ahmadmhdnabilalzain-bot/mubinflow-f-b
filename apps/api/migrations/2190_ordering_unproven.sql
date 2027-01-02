-- Online orders whose sender nobody vouches for: no number proven with a code, and not a guest the venue served before.
-- Only these count towards the limits of the online shop, until staff accept them or money arrives.
alter table ordering.guest_order add column unproven boolean not null default false;
create index on ordering.guest_order (branch_id, opened_at) where unproven;
