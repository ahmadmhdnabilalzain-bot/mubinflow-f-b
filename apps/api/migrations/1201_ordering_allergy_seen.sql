-- Which allergies the kitchen has said it saw on a ticket. A ticket with one it has not seen cannot move on.
alter table ordering.ticket add column allergy_seen text[] not null default '{}';
alter table ordering.ticket add column allergy_seen_by text;
