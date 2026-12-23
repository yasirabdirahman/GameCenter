-- Keep the original foreign key for named payers. A walk-in must belong to a game session.
alter table app.bills alter column payer_id drop not null;
alter table app.bills add constraint walk_in_session_only
  check (payer_id is not null or (session_id is not null and registration_id is null));
alter table app.customers add column archived_at timestamptz;
