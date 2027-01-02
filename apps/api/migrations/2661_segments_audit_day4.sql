-- The buyer's emirate, which an e-invoice needs.
alter table segments.event add column emirate text;
-- Lists read in Arabic too.
alter table segments.event_item add column name_ar text;
-- Money given back on a sunbed or day pass: once it covers the bill, the booking can be cancelled.
alter table segments.spot_booking add column returned_fils integer not null default 0;
-- A charge the hotel never took and that was then given back: it is not to be sent any more.
alter table segments.room_posting drop constraint room_posting_state_check;
alter table segments.room_posting add constraint room_posting_state_check
  check (state in ('waiting', 'sent', 'failed', 'by_hand', 'dropped'));
