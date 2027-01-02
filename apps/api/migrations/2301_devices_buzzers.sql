-- Guest buzzers: a transmitter at the counter that a bridge can tell which buzzer to ring, and which order each one
-- was handed out with.
alter table devices.peripheral drop constraint peripheral_kind_check;
alter table devices.peripheral add constraint peripheral_kind_check
  check (kind in ('printer', 'terminal', 'scale', 'pager'));
alter table devices.job drop constraint job_kind_check;
alter table devices.job add constraint job_kind_check check (
  kind in ('ticket', 'receipt', 'report', 'label', 'test', 'drawer', 'terminal_sale', 'terminal_cancel',
           'terminal_inquiry', 'weigh', 'page')
);

create table devices.buzzer (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  order_id uuid not null,
  number int not null check (number between 1 and 999),
  unique (branch_id, number)
);
select platform.register_table('devices.buzzer', 'up');
create index on devices.buzzer (company_id, order_id);
