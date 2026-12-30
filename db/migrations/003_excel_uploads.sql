-- An uploaded Excel file waits here while someone checks it. Deleted once brought in, discarded, or a day old.
create table uploads (
  id uuid primary key default gen_random_uuid(), staff_id uuid not null references staff on delete cascade,
  file_name text not null, sheets jsonb not null, at timestamptz not null default now());
alter table uploads enable row level security;
