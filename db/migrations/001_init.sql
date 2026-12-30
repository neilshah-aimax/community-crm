-- Community CRM database. Money is stored in paise (Rs 1 = 100). Times are stored with time zone.
-- Never edit this file after go-live. Add 002_something.sql instead; it runs once, on the next deploy.

create table staff (
  id uuid primary key default gen_random_uuid(),
  name text not null, email text not null unique, phone text,
  role text not null default 'team' check (role in ('admin','team')),
  password_hash text, totp_secret text, totp_on boolean not null default false, totp_last_step int not null default 0,
  active boolean not null default true, invite_hash text unique, invite_expires timestamptz,
  created_at timestamptz not null default now());

create table sessions (
  id text primary key, staff_id uuid not null references staff on delete cascade,
  created_at timestamptz not null default now(), expires_at timestamptz not null);

create table rate_hits (key text not null, at timestamptz not null default now());
create index on rate_hits (key, at);

-- Who did what. The trigger below stops anyone, including the app, from changing past entries.
create table audit_log (
  id bigint generated always as identity primary key, at timestamptz not null default now(),
  staff_id uuid, staff_name text not null, action text not null, entity text, entity_id text, detail jsonb);
create index on audit_log (entity_id, at);
create function audit_is_append_only() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and old.at < now() - interval '3 years' then return old; end if;
  raise exception 'audit_log is append-only';
end $$;
create trigger audit_locked before update or delete on audit_log for each row execute function audit_is_append_only();

create table settings (key text primary key, value jsonb not null, updated_at timestamptz not null default now());

create table people (
  id uuid primary key default gen_random_uuid(),
  name text not null, phone text unique, email text, birth_date date, area text, language text,
  work_status text, family_note text, interests text,
  source text not null default 'Added by team', referrer_id uuid references people on delete set null,
  app_user_id text unique, not_interested boolean not null default false,
  is_sample boolean not null default false, erased_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index on people (created_at);

-- Family members who may pay or be called on a member's behalf.
create table family_contacts (
  id uuid primary key default gen_random_uuid(), person_id uuid not null references people on delete cascade,
  name text not null, relation text, phone text);
create index on family_contacts (phone);

-- Every yes and no is kept, so the company can show when permission was given or withdrawn.
create table consents (
  id bigint generated always as identity primary key, person_id uuid not null references people on delete cascade,
  purpose text not null check (purpose in ('whatsapp','profile')), granted boolean not null,
  source text not null, notice_version text not null, staff_id uuid references staff, at timestamptz not null default now());
create index on consents (person_id, purpose, id desc);

create table events (
  id uuid primary key default gen_random_uuid(), code text not null unique,
  title text not null, type text not null, description text, area text, venue text,
  starts_at timestamptz not null, ends_at timestamptz not null, capacity int check (capacity > 0),
  price int not null default 0 check (price >= 0),
  status text not null default 'draft' check (status in ('draft','published','cancelled')),
  pay_mode text not null default 'auto' check (pay_mode in ('auto','shared')), payment_url text,
  owner_id uuid references staff, attendance_closed_at timestamptz, attendance_closed_by uuid references staff,
  is_sample boolean not null default false, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (ends_at > starts_at));
create index on events (starts_at);

create table bookings (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events on delete cascade, person_id uuid not null references people on delete cascade,
  status text not null default 'booked' check (status in ('booked','waitlist','cancelled')),
  source text not null check (source in ('team','app','payment','walk-in','import')),
  price int not null default 0, payment_status text not null default 'unpaid'
    check (payment_status in ('unpaid','paid','free','membership','refunded')),
  payment_link_id text, payment_url text, attended boolean, marked_at timestamptz,
  created_at timestamptz not null default now(), unique (event_id, person_id));
create index on bookings (person_id);

create table plans (
  id uuid primary key default gen_random_uuid(), name text not null, price int not null check (price >= 0),
  months int not null check (months > 0), discount_percent int not null default 100 check (discount_percent between 0 and 100),
  included_per_month int, active boolean not null default true);

create table memberships (
  id uuid primary key default gen_random_uuid(), person_id uuid not null references people on delete cascade,
  plan_id uuid not null references plans, starts_on date not null, ends_on date not null,
  status text not null default 'awaiting payment' check (status in ('awaiting payment','active','cancelled')),
  price int not null, payment_link_id text, payment_url text, created_at timestamptz not null default now());
create index on memberships (person_id);

create table payments (
  id uuid primary key default gen_random_uuid(), provider_id text not null unique, amount int not null,
  method text, payer_name text, payer_phone text, payer_email text, paid_at timestamptz not null,
  status text not null default 'captured' check (status in ('captured','refunded')),
  person_id uuid references people on delete set null, event_id uuid references events on delete set null,
  booking_id uuid references bookings on delete set null, membership_id uuid references memberships on delete set null,
  match text not null default 'review' check (match in ('matched','review','ignored')), reason text,
  is_sample boolean not null default false, created_at timestamptz not null default now());
create index on payments (person_id);

create table messages (
  id uuid primary key default gen_random_uuid(), person_id uuid references people on delete cascade,
  staff_id uuid references staff on delete cascade, direction text not null check (direction in ('out','in')),
  template text, params jsonb, body text not null,
  status text not null check (status in ('queued','sent','delivered','read','failed','received','by hand')),
  provider_id text unique, error text, sent_by uuid references staff, created_at timestamptz not null default now());
create index on messages (person_id, created_at);

create table notes (
  id uuid primary key default gen_random_uuid(), person_id uuid not null references people on delete cascade,
  kind text not null, body text not null, staff_id uuid references staff, at timestamptz not null default now());
create index on notes (person_id);

create table followups (key text primary key, staff_id uuid references staff, done_at timestamptz not null default now());

create table notifications (
  id bigint generated always as identity primary key, staff_id uuid not null references staff on delete cascade,
  title text not null, href text not null, dedupe text not null, created_at timestamptz not null default now(), read_at timestamptz,
  unique (staff_id, dedupe));

-- Work waiting to go out to Razorpay, Interakt or the member app. Failed work retries by itself.
create table outbox (
  id bigint generated always as identity primary key, kind text not null, payload jsonb not null, dedupe text unique,
  status text not null default 'pending' check (status in ('pending','running','done','failed')),
  attempts int not null default 0, next_at timestamptz not null default now(), last_error text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index on outbox (status, next_at);

-- Everything other tools send in, kept 90 days so it can be replayed.
create table inbound (
  id bigint generated always as identity primary key, source text not null, event_key text not null, kind text,
  payload jsonb not null, status text not null check (status in ('processed','ignored','failed')), error text,
  at timestamptz not null default now(), unique (source, event_key));

create table error_log (
  ref text primary key, at timestamptz not null default now(), place text not null, message text not null, detail text, fixed_at timestamptz);

-- Hosted Postgres services such as Supabase can expose tables over a public web API.
-- Turning on row security with no policies closes that door. The app itself connects as the owner and is unaffected.
do $$ declare t record; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;
