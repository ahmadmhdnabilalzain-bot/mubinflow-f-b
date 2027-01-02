-- Money the system sends back by itself: food paid ahead that will not be served.
alter table payments.owed_refund add column by_itself boolean not null default false;

-- The practice payment company remembers what it sent back, and can be told to lose its answer.
alter table payments.test_session add column refunds jsonb not null default '{}';
alter table payments.test_session drop constraint test_session_state_check;
alter table payments.test_session add constraint test_session_state_check
  check (state in ('pending', 'paid', 'failed', 'unreachable', 'refuses', 'drops'));
