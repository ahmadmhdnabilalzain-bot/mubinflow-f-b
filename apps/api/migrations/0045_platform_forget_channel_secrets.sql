-- Answers that carried a booking partner's secret were kept for repeated requests. They are forgotten.
delete from platform.idempotency
 where route in ('PUT /reservations/channels/:id', 'POST /reservations/channels/:id/secret');
