-- Days and times a person says suit them (the CRM also works out when they actually come).
alter table people add column availability text;
-- What each note changed or suggested. The note itself is never altered.
create table note_changes (
  id uuid primary key default gen_random_uuid(), note_id uuid not null references notes on delete cascade,
  field text not null check (field in ('area','language','email','work_status','interests','family_note','availability','birth_date')),
  old_value text, new_value text not null,
  status text not null check (status in ('filled','suggested','dismissed','undone')),
  staff_id uuid references staff, at timestamptz not null default now());
create index on note_changes (note_id);
alter table note_changes enable row level security;
