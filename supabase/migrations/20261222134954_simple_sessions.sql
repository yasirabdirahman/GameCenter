alter table app.sessions add column cancelled_at timestamptz,
  add column single_bill boolean not null default false,
  add constraint cancelled_closed check (cancelled_at is null or state='closed');

-- A login page may request the center name without a staff identity.
create policy login_brand on app.settings for select to game_api
  using ((select current_setting('app.branding',true)) = 'on');
