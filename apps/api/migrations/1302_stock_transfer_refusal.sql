-- Why a branch did not take goods another branch sent, with pictures. Only added. It has no column called branch_id, so
-- that the venue of the sending branch gets it too.
create table stock.transfer_refusal (
  id uuid primary key,
  company_id uuid not null,
  transfer_id uuid not null,
  refused_branch_id uuid not null,
  reason text not null,
  photo_file_ids uuid[] not null default '{}',
  by_name text
);
select platform.register_table('stock.transfer_refusal', 'both', true);
create index on stock.transfer_refusal (transfer_id);
