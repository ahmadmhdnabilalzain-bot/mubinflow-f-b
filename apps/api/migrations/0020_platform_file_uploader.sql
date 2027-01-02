-- Who uploaded a file. Only they can make it part of a private record, which takes it away from everybody else.
alter table platform.file add column uploaded_by uuid;
