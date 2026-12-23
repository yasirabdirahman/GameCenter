-- Owner authentication stays in Supabase. Employee IDs retain staff history.
alter table app.staff add column pin_only boolean not null default false,
  add constraint only_employees_use_pin check (not pin_only or role='employee');
alter table app.staff add column auth_id uuid generated always as (case when not pin_only then id end) stored references auth.users(id);
alter table app.staff drop constraint staff_id_fkey;
create unique index one_active_owner on app.staff(role) where active and role='owner';
drop index app.one_active_staff_per_role;
create table app.employee_logins (
  id uuid primary key default gen_random_uuid() references app.staff,
  name text not null check(length(trim(name)) between 1 and 80),
  pin_key text unique, token_hash text unique, expires_at timestamptz,
  created_at timestamptz not null default now()
);
insert into app.employee_logins(id,name) select id,name from app.staff where role='employee' and active;
alter table app.employee_logins enable row level security;
grant select, insert(name,pin_key), update(pin_key,token_hash,expires_at), delete on app.employee_logins to game_api;
create policy manage_employees on app.employee_logins to game_api using (exists(select from app.staff where role='owner')) with check (exists(select from app.staff where role='owner'));
create policy pin_lookup on app.employee_logins for select to game_api using (
  pin_key=nullif((select current_setting('app.pin_key',true)),'') or
  token_hash=nullif((select current_setting('app.pin_token',true)),''));
create policy issue_session on app.employee_logins for update to game_api
  using (pin_key=nullif((select current_setting('app.pin_key',true)),''))
  with check (pin_key=nullif((select current_setting('app.pin_key',true)),''));
create policy close_session on app.employee_logins for update to game_api
  using (id=nullif((select current_setting('app.actor',true)),'')::uuid)
  with check (token_hash is null and expires_at is null);
create policy self_login on app.employee_logins for select to game_api using(id=nullif((select current_setting('app.actor',true)),'')::uuid);

-- Only this private trigger can create an employee actor or retire one. No client staff writes.
create function app.sync_employee_actor() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if not exists(select from app.staff where id=nullif(current_setting('app.actor',true),'')::uuid and role='owner' and active) then
    raise insufficient_privilege;
  end if;
  if tg_op='UPDATE' then return new; end if;
  if tg_op='INSERT' then
    insert into app.staff(id,name,role,pin_only) values(new.id,new.name,'employee',true);
    return new;
  end if;
  update app.staff set active=false where id=old.id and role='employee';
  return old;
end $$;
revoke all on function app.sync_employee_actor() from public,anon,authenticated,game_api;
create trigger employee_actor before insert or update of pin_key or delete on app.employee_logins for each row execute function app.sync_employee_actor();

create table app.waiting (
  id uuid primary key default gen_random_uuid(), kind text not null check(kind in ('Pool','PS5')),
  name text not null check(length(trim(name)) between 1 and 80),
  actor uuid not null references app.staff, created_at timestamptz not null default now()
);
create index waiting_order on app.waiting(kind,created_at);
create index waiting_actor on app.waiting(actor);
alter table app.waiting enable row level security;
grant select,insert,delete on app.waiting to game_api;
create policy queue_staff on app.waiting to game_api using(exists(select from app.staff))
  with check(actor=nullif((select current_setting('app.actor',true)),'')::uuid and exists(select from app.staff));

alter table app.cups add column capacity int check(capacity between 2 and 256),
  add column round_no int not null default 0 check(round_no>=0),
  add column champion_id uuid,
  add constraint champion_in_cup foreign key(champion_id,id) references app.cup_registrations(id,cup_id);
alter table app.cup_registrations add column round_no int not null default 1,
  add column eliminated_round int;
grant update(round_no,eliminated_round) on app.cup_registrations to game_api;
create table app.cup_results (
  id uuid primary key default gen_random_uuid(), cup_id uuid not null references app.cups,
  round_no int not null check(round_no>0),winner_id uuid not null, loser_id uuid,
  actor uuid not null references app.staff,created_at timestamptz not null default now(),
  check(winner_id<>loser_id), unique(cup_id,round_no,winner_id),unique(cup_id,loser_id),
  foreign key(winner_id,cup_id) references app.cup_registrations(id,cup_id),
  foreign key(loser_id,cup_id) references app.cup_registrations(id,cup_id)
);
create index result_actor on app.cup_results(actor);
create index result_winner on app.cup_results(winner_id,cup_id);
create index result_loser on app.cup_results(loser_id,cup_id);
alter table app.cup_results enable row level security;
grant select,insert on app.cup_results to game_api;
create policy owner_results on app.cup_results to game_api using(exists(select from app.staff where role='owner'));
alter table app.payments add column payment_group uuid;
create index payment_group_idx on app.payments(payment_group) where payment_group is not null;
