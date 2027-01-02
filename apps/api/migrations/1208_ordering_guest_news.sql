-- When a guest last ordered from their phone, and when somebody of the staff last looked.
alter table ordering.guest_order add column guest_news_at timestamptz;
alter table ordering.guest_order add column guest_seen_at timestamptz;
