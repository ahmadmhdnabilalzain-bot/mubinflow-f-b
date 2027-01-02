-- "How was your shift?": one tap, and no name, sign-in, device or time kept with it. An answer holds its branch and
-- its week, nothing else.
create table people.pulse (
  -- Random, never made from the time: an id that sorts by time would tell who answered by who left when.
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  week date not null,
  answer text not null check (answer in ('good', 'okay', 'hard'))
);
select platform.register_table('people.pulse', 'both', true);
create index on people.pulse (company_id, branch_id, week);

-- Every row is stamped with the moment it was written. Here that moment would point at a person, so it is replaced by
-- the start of the week.
create function people.blur_pulse() returns trigger language plpgsql as $$
begin
  new.created_at := new.week::timestamp at time zone 'UTC';
  new.updated_at := new.created_at;
  new.row_version := (extract(epoch from new.created_at) * 1000000)::bigint;
  return new;
end $$;
-- Triggers run in the order of their names: after the stamp.
create trigger zzz_blur before insert on people.pulse for each row execute function people.blur_pulse();
