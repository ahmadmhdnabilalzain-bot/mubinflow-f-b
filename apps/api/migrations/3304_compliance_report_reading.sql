-- Inspection reports (E89): the words of the paper, and who puts each remark right.
alter table compliance.visit add column report_text text;
alter table compliance.violation add column assignee_name text;
