-- The licence of a venue's own server, and what it reports about its backups.

-- The cloud signs what it knows about the account, and the venue's server keeps selling by it while it cannot reach the
-- cloud. Forged or changed, the signature does not match.
create table operator.licence (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  body text not null,
  signature text not null,
  public_key text not null,
  unique (company_id, branch_id)
);
select platform.register_table('operator.licence', 'both');

-- The seller's signing key. The private part is encrypted with the server's secret.
create table operator.signing_key (
  singleton boolean primary key default true check (singleton),
  private_sealed text not null,
  public_key text not null
);
alter table operator.signing_key enable row level security;
alter table operator.signing_key force row level security;
create policy system_only on operator.signing_key using ((select platform.is_system())) with check ((select platform.is_system()));
grant select, insert on operator.signing_key to mubinflow_app;

-- On a venue's server: the key of the seller it was first told, so another cannot sign licences for it later.
create table operator.trusted_key (
  singleton boolean primary key default true check (singleton),
  public_key text not null
);
alter table operator.trusted_key enable row level security;
alter table operator.trusted_key force row level security;
create policy system_only on operator.trusted_key using ((select platform.is_system())) with check ((select platform.is_system()));
grant select, insert on operator.trusted_key to mubinflow_app;

-- Called by the nightly backup of a venue's server (deploy/nightly.sh), so the seller hears of a failed one.
create function operator.note_backup(ok boolean, detail text default null) returns void
  language plpgsql security definer set search_path = platform, operator, pg_temp as $$
declare
  link record;
begin
  perform set_config('app.system', 'on', true);
  select company_id, branch_id into link from platform.sync_peer
    where kind = 'cloud' and revoked_at is null and branch_id is not null;
  if found then
    insert into operator.backup_report (id, company_id, branch_id, at, ok, detail)
    values (gen_random_uuid(), link.company_id, link.branch_id, now(), ok, detail);
  end if;
  perform set_config('app.system', '', true);
end $$;
revoke all on function operator.note_backup from public;
