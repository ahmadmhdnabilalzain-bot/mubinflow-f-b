-- How many days back a person may look in dated lists and reports. Empty: no limit.
alter table identity.app_user add column report_days int check (report_days between 1 and 3650);
