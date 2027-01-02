-- The email account that purchasing kept is now the company's one account (platform.mail_account, migration 0040).
insert into platform.mail_account (id, company_id, provider, url, from_address, from_name, sealed_token)
  select id, company_id, provider, url, from_address, from_name, sealed_token from purchasing.mail_account
  on conflict do nothing;
delete from platform.table_registry where table_name = 'purchasing.mail_account';
drop table purchasing.mail_account;
