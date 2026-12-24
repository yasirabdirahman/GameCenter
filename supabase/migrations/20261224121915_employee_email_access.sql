-- Keep staff identities and their transactions. Legacy employees need owner setup.
alter table app.employee_logins
  add column email text unique,
  add column password_hash text,
  add constraint email_access_pair check (
    (email is null and password_hash is null) or
    (email is not null and password_hash is not null and email=lower(trim(email))
      and length(email) between 3 and 254 and password_hash ~ '^[a-f0-9]{32}:[a-f0-9]{128}$')
  );
grant insert(email,password_hash),update(email,password_hash) on app.employee_logins to game_api;
revoke insert(pin_key),update(pin_key) on app.employee_logins from game_api;

-- Do not grant the application access to auth.users or return any owner profile data.
create function app.is_owner_email(candidate text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (
    select from app.staff s join auth.users u on u.id=s.id
    where s.active and s.role='owner' and lower(u.email)=lower(candidate)
  )
$$;
revoke all on function app.is_owner_email(text) from public,anon,authenticated;
grant execute on function app.is_owner_email(text) to game_api;

drop trigger employee_actor on app.employee_logins;
create trigger employee_actor before insert or update of email,password_hash or delete
on app.employee_logins for each row execute function app.sync_employee_actor();

drop policy pin_lookup on app.employee_logins;
drop policy issue_session on app.employee_logins;
create policy email_lookup on app.employee_logins for select to game_api using (
  email=nullif((select current_setting('app.login_email',true)),'') or
  (email is not null and token_hash=nullif((select current_setting('app.employee_token',true)),''))
);
create policy issue_session on app.employee_logins for update to game_api
  using (email=nullif((select current_setting('app.login_email',true)),''))
  with check (email=nullif((select current_setting('app.login_email',true)),''));
create policy reserve_owner_email on app.employee_logins as restrictive for insert to game_api
  with check (email is not null and not app.is_owner_email(email));
