-- Who the bill was for, to see the same guest on many bills of one person. Empty for sales noted before this.
alter table insights.sale add column guest_id uuid;
create index on insights.sale (company_id, business_day, guest_id) where guest_id is not null;
