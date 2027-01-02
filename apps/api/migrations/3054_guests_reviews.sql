-- Reviews left on public sites stand beside our own feedback: the same table, with what the site calls them and the
-- answer a person approved. The cloud fetches and sends; a venue may read and approve.
alter table guests.feedback
  add column external_id text,
  add column author_name text,
  add column reply_draft text,
  add column reply_text text,
  add column reply_by text,
  add column reply_approved_at timestamptz,
  add column reply_sent_at timestamptz,
  add column reply_problem text,
  add column reply_attempts integer not null default 0;

-- The keys of a venue's account with a review site. No column called branch_id: no venue computer receives them.
create table guests.review_account (
  id uuid primary key,
  company_id uuid not null,
  outlet_branch_id uuid not null,
  provider text not null,
  fields jsonb not null default '{}',
  sealed_fields text,
  secret_keys text[] not null default '{}',
  fetched_at timestamptz,
  problem text,
  unique (company_id, outlet_branch_id)
);
select platform.register_table('guests.review_account', 'up');
