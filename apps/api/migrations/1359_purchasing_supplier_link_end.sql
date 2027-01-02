-- A link ends by itself: after 90 days without use, or when its supplier is switched off.
alter table purchasing.supplier_link add column last_used_at timestamptz, add column ended_at timestamptz;
