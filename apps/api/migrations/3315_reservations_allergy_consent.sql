-- When a guest said yes to keeping the allergies of a booking that staff or a booking partner entered. Without it
-- they are there for the visit and removed after it.
alter table reservations.reservation add column allergy_consent_at timestamptz;
