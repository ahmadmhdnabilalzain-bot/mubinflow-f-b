-- Who changed which setting and what it was before, so that a change of the last day can be taken back. Only changes a
-- person made on a screen are written here.
create table platform.setting_change (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid,
  key text not null,
  -- Null: the setting did not exist, and taking back removes it again.
  before jsonb,
  after jsonb not null,
  -- The right that was needed to change it, and is needed to take it back.
  permission text not null,
  by_user_id uuid,
  by_name text not null,
  at timestamptz not null,
  taken_back_by text,
  taken_back_at timestamptz
);
select platform.register_table('platform.setting_change', 'both');
create index on platform.setting_change (company_id, at desc);
