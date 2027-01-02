-- Whether the venue buys from this supplier: "buy only from approved suppliers" (DM FoodWatch, research 02 §3 FS4).
-- Everybody already on the books stays approved.
alter table purchasing.supplier
  add column approval text not null default 'approved' check (approval in ('approved', 'pending', 'suspended'));
