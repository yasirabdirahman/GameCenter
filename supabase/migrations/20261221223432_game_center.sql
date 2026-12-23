-- Run once as the migration administrator. The API never owns these objects.
create schema app;
revoke all on schema app from public, anon, authenticated;
set search_path to app, public;
create table staff (
  id uuid primary key references auth.users(id), name text not null check(length(trim(name)) between 1 and 80),
  role text not null check(role in ('owner','employee')), active boolean not null default true
);
create unique index one_active_staff_per_role on staff(role) where active;
create table settings (
  id integer primary key default 1 check(id=1), name text not null, version integer not null default 1
);
insert into settings(name) values ('Game Center');
create table prices (
  activity text primary key check(activity in ('PS5','Pool 1v1','Pool 2v2')),
  rate int not null check(rate>0)
);
insert into prices values ('PS5',3000),('Pool 1v1',3000),('Pool 2v2',4000);
create table stations (
  id uuid primary key default gen_random_uuid(), name text not null unique,
  kind text not null check(kind in ('PS5','Pool')), active boolean not null default true,
  version int not null default 1, created_at timestamptz not null default now()
);
create table customers (
  id uuid primary key default gen_random_uuid(), name text not null check(length(trim(name)) between 1 and 80),
  phone text, version int not null default 1, created_at timestamptz not null default now()
);
create index customer_names on customers(lower(name));
create table sessions (
  id uuid primary key default gen_random_uuid(), station_id uuid not null references stations,
  activity text not null references prices, rate int not null check(rate>0),
  state text not null default 'open' check(state in ('open','closed','reopened')),
  opened_at timestamptz not null default now(), closed_at timestamptz,
  actor uuid not null references staff, version int not null default 1,
  check((state='closed')=(closed_at is not null))
);
create unique index station_busy on sessions(station_id) where state<>'closed';
create index station_history on sessions(station_id,opened_at desc);
create table session_sides (
  session_id uuid references sessions, label text check(label in ('A','B')),
  primary key(session_id,label)
);
create table side_members (
  session_id uuid, label text not null, customer_id uuid references customers,
  primary key(session_id,customer_id), foreign key(session_id,label) references session_sides,
  unique(session_id,label,customer_id)
);
create table matches (
  id uuid primary key default gen_random_uuid(), session_id uuid not null,
  seq int not null check(seq>0), loser text not null, played_at timestamptz not null default now(),
  removed_at timestamptz, actor uuid not null references staff,
  foreign key(session_id,loser) references session_sides, unique(session_id,seq)
);
create index match_day on matches(played_at) where removed_at is null;
create table cups (
  id uuid primary key default gen_random_uuid(), name text not null, format text not null check(format in ('1v1','2v2')),
  fee int not null check(fee>0), created_at timestamptz not null default now(), version int not null default 1
);
create table cup_registrations (
  id uuid primary key default gen_random_uuid(), cup_id uuid not null references cups,
  fee int not null check(fee>0), created_at timestamptz not null default now(),
  actor uuid not null references staff, unique(id,cup_id)
);
create table cup_members (
  registration_id uuid not null, cup_id uuid not null, customer_id uuid not null references customers,
  foreign key(registration_id,cup_id) references cup_registrations(id,cup_id),
  primary key(cup_id,customer_id), unique(registration_id,customer_id)
);
create table bills (
  id uuid primary key default gen_random_uuid(), reference integer generated always as identity (start 1001) unique,
  session_id uuid, label text, registration_id uuid unique, payer_id uuid not null references customers,
  gross int not null check(gross>0), actor uuid not null references staff, created_at timestamptz not null default now(),
  version int not null default 1, voided_at timestamptz,
  check((session_id is not null and label is not null and registration_id is null)
     or (session_id is null and label is null and registration_id is not null)),
  foreign key(session_id,label) references session_sides,
  foreign key(registration_id,payer_id) references cup_members(registration_id,customer_id)
);
create unique index one_side_bill on bills(session_id,label) where voided_at is null;
create index customer_bills on bills(payer_id);
create index billed_day on bills(created_at desc);
create table payments (
  id uuid primary key default gen_random_uuid(), bill_id uuid not null references bills,
  amount int not null check(amount>0), method text not null check(method in ('ZAAD','eDahab','Cash')),
  actor uuid not null references staff, posted_at timestamptz not null default now()
);
create index bill_payments on payments(bill_id);
create index payment_day on payments(posted_at);
create table payment_reversals (
  payment_id uuid primary key references payments, reason text not null check(length(trim(reason))>0),
  actor uuid not null references staff, posted_at timestamptz not null default now()
);
create table discounts (
  id uuid primary key default gen_random_uuid(), bill_id uuid not null references bills,
  amount int not null check(amount>0), reason text not null check(length(trim(reason))>0),
  actor uuid not null references staff, posted_at timestamptz not null default now()
);
create index bill_discounts on discounts(bill_id);
create table expenses (
  id uuid primary key default gen_random_uuid(), description text not null, amount int not null check(amount>0),
  incurred_at timestamptz not null default now(), replaces_id uuid unique references expenses,
  reason text, actor uuid not null references staff, created_at timestamptz not null default now(),
  check(replaces_id is null or length(trim(coalesce(reason,'')))>0)
);
create index expense_day on expenses(incurred_at);
create table audit_log (
  id uuid primary key default gen_random_uuid(), actor uuid not null references staff,
  action text not null, record_id uuid not null, before_data jsonb, after_data jsonb,
  reason text not null check(length(trim(reason))>0), created_at timestamptz not null default now()
);
create index audit_record on audit_log(record_id,created_at);
create table write_requests (
  actor uuid references staff, request_id uuid, fingerprint text not null, result jsonb,
  created_at timestamptz not null default now(), primary key(actor,request_id)
);

-- No browser role has schema access. The API sets app.actor locally per transaction.
create role game_api nologin nosuperuser nobypassrls;
grant usage on schema app to game_api;
grant select on all tables in schema app to game_api;
grant insert on stations,customers,sessions,session_sides,side_members,matches,cups,cup_registrations,
  cup_members,bills,payments,payment_reversals,discounts,expenses,audit_log,write_requests to game_api;
grant update on settings,prices,stations,customers,sessions,matches,cups,bills,write_requests to game_api;
grant delete on side_members,customers to game_api;
grant usage on all sequences in schema app to game_api;
alter table staff enable row level security;
create policy self_profile on staff for select to game_api using (id=nullif(current_setting('app.actor',true),'')::uuid and active);
do $$
declare t text;
begin
  foreach t in array array['settings','prices','stations','customers','sessions','session_sides','side_members',
    'matches','bills','payments','cups','cup_registrations','cup_members','payment_reversals','discounts','expenses','audit_log','write_requests']
  loop
    execute format('alter table app.%I enable row level security',t);
    execute format('create policy staff_access on app.%I to game_api using (exists(select 1 from app.staff))',t);
  end loop;
  foreach t in array array['expenses','audit_log','cups','cup_registrations','cup_members']
  loop
    execute format('create policy owner_only on app.%I as restrictive to game_api using (exists(select 1 from app.staff where role=''owner''))',t);
  end loop;
  foreach t in array array['settings','prices','stations','discounts','payment_reversals']
  loop
    execute format('create policy owner_changes on app.%I as restrictive to game_api using (true) with check (exists(select 1 from app.staff where role=''owner''))',t);
  end loop;
end $$;
create policy own_requests on write_requests as restrictive to game_api using (actor=nullif(current_setting('app.actor',true),'')::uuid);
reset search_path;
