-- Every payment company is a file in the server now, so the database no longer lists them.
alter table payments.gateway drop constraint gateway_provider_check;
alter table payments.gateway
  add constraint gateway_provider_check check (provider ~ '^[a-z0-9_]{2,30}$');
-- What a company's account needs beside the secret key and the webhook secret. Secret values are sealed.
alter table payments.gateway add column fields jsonb not null default '{}';
-- For companies whose page is reached by posting a form from the guest's browser: what to post, and where the guest
-- belongs afterwards.
alter table payments.attempt add column pay_page jsonb;
alter table payments.gateway_event add column currency text;
