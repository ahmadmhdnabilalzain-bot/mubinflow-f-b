-- Discounts and prices brought down count against the same nightly limit as comps and drink tokens.
alter table nightlife.comp drop constraint comp_kind_check;
alter table nightlife.comp add constraint comp_kind_check check (kind in ('comp', 'token', 'discount'));
-- The discount, or the repriced line, that a row of kind 'discount' is about.
alter table nightlife.comp add column source_id uuid;
create index on nightlife.comp (company_id, source_id) where source_id is not null;
