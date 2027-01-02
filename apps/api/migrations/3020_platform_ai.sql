-- Language and image models: a venue's own keys, and what every call cost. The work is done in the cloud.
create table platform.ai_key (
  -- Made from company and provider.
  id uuid primary key,
  company_id uuid not null,
  provider text not null check (provider in ('anthropic', 'gemini', 'openai', 'fal')),
  sealed_key text not null,
  unique (company_id, provider)
);
select platform.register_table('platform.ai_key', 'up');

create table platform.ai_use (
  id uuid primary key,
  company_id uuid not null,
  at timestamptz not null,
  -- The month in the UAE, which the limit counts by.
  month text not null,
  purpose text not null,
  provider text not null,
  model text not null,
  key_source text not null check (key_source in ('seller', 'own')),
  input_tokens integer not null,
  output_tokens integer not null,
  images integer not null default 0,
  cost_micro bigint not null check (cost_micro >= 0)
);
select platform.register_table('platform.ai_use', 'up', true);
create index on platform.ai_use (company_id, month);

-- Work for a model that somebody is waiting for. The call is made outside any transaction.
create table platform.ai_job (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid,
  kind text not null,
  input jsonb not null,
  status text not null check (status in ('waiting', 'working', 'done', 'failed')),
  problem text,
  result jsonb,
  claimed_at timestamptz,
  made_by text not null
);
select platform.register_table('platform.ai_job', 'up');
create index on platform.ai_job (status, created_at) where status in ('waiting', 'working');
