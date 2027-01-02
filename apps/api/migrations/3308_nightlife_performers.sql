-- Who performs on a night, as the event permit asks for them. The passport number is sealed.
create table nightlife.performer (
  id uuid primary key,
  company_id uuid not null,
  branch_id uuid not null,
  event_id uuid not null references nightlife.event (id),
  name text not null,
  name_ar text not null,
  nationality text not null,
  profession text not null,
  passport_sealed text not null,
  added_at timestamptz not null
);
select platform.register_table('nightlife.performer', 'up');
create index on nightlife.performer (company_id, event_id);
