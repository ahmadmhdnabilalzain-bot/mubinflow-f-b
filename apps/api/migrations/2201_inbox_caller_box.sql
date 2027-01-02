-- A caller ID box on the venue's telephone line, read by a bridge, is a phone system of its own.
alter table inbox.phone_line drop constraint phone_line_system_check;
alter table inbox.phone_line add constraint phone_line_system_check
  check (system in ('generic', '3cx', 'yeastar', 'box'));
