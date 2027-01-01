-- Double entry. Entries and lines are only ever added; a mistake is corrected by an opposite entry.
create schema ledger;

create table ledger.account (
  id uuid primary key,
  company_id uuid not null,
  code text not null,
  name text not null,
  name_ar text not null,
  type text not null check (type in ('asset', 'liability', 'equity', 'income', 'expense')),
  grp text not null check (grp in ('sales', 'food', 'staff', 'other', 'balance')),
  -- Set for accounts the system posts to by itself.
  key text,
  money boolean not null default false,
  unique (company_id, code),
  unique (company_id, key)
);
select platform.register_table('ledger.account', 'both');

create table ledger.entry (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid,
  date date not null,
  memo_key text not null,
  memo jsonb not null default '{}',
  note text,
  -- Where it came from. The same source is posted once, however often its event arrives.
  source_type text not null,
  source_key text not null,
  reverses_id uuid references ledger.entry (id),
  line_count integer not null check (line_count >= 2),
  -- A cost of a whole month, such as wages: a single day shows its share.
  spread_from date,
  spread_to date,
  posted_by uuid,
  posted_at timestamptz not null,
  unique (company_id, source_type, source_key),
  unique (reverses_id)
);
select platform.register_table('ledger.entry', 'up', true);
create index on ledger.entry (company_id, date);

create table ledger.line (
  id uuid primary key,
  company_id uuid not null,
  entry_id uuid not null references ledger.entry (id),
  position integer not null,
  account_id uuid not null references ledger.account (id),
  date date not null,
  -- Which branch the amount counts for. Not called branch_id on purpose: a line goes where its entry goes, and one
  -- company-wide entry, such as a payroll, has lines for several branches.
  for_branch_id uuid,
  brand_id uuid,
  party_id uuid,
  debit_fils bigint not null default 0 check (debit_fils >= 0),
  credit_fils bigint not null default 0 check (credit_fils >= 0),
  check ((debit_fils = 0) <> (credit_fils = 0))
);
select platform.register_table('ledger.line', 'up', true);
create index on ledger.line (entry_id);
create index on ledger.line (company_id, account_id, date);
create index on ledger.line (company_id, date);

create table ledger.period_lock (
  id uuid primary key,
  company_id uuid not null,
  through date not null,
  locked_at timestamptz not null,
  locked_by uuid
);
select platform.register_table('ledger.period_lock', 'both', true);

-- Checked when the transaction commits: every entry has exactly its lines and they balance.
create function ledger.check_entry() returns trigger language plpgsql as $$
declare
  wanted integer;
  target uuid := case when tg_table_name = 'entry' then (to_jsonb(new) ->> 'id')::uuid
                     else (to_jsonb(new) ->> 'entry_id')::uuid end;
  found record;
begin
  -- Rows copied from another server are checked there.
  if coalesce(current_setting('app.sync_apply', true), '') = 'on' then return null; end if;
  select line_count into wanted from ledger.entry where id = target;
  select count(*) as lines, coalesce(sum(debit_fils), 0) as debit, coalesce(sum(credit_fils), 0) as credit
    into found from ledger.line where entry_id = target;
  if found.lines <> wanted or found.debit <> found.credit then
    raise exception 'Journal entry % does not balance: % lines of %, debit %, credit %',
      target, found.lines, wanted, found.debit, found.credit using errcode = 'check_violation';
  end if;
  return null;
end $$;
create constraint trigger balanced after insert on ledger.entry deferrable initially deferred
  for each row execute function ledger.check_entry();
create constraint trigger balanced after insert on ledger.line deferrable initially deferred
  for each row execute function ledger.check_entry();

create function ledger.refuse_closed() returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('app.sync_apply', true), '') <> 'on' and exists (
    select 1 from ledger.period_lock l where l.company_id = new.company_id and l.through >= new.date
  ) then
    raise exception 'The books are closed for %', new.date using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger closed_period before insert on ledger.entry for each row execute function ledger.refuse_closed();
