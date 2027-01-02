-- Money that belongs to no branch still belongs to one of the companies: what an account pays, and the VAT paid to the
-- tax office. Empty means what it meant before: the company of the branch, or the business itself.
alter table ledger.line add column for_entity_id uuid;
alter table ledger.receipt add column entity_id uuid;
