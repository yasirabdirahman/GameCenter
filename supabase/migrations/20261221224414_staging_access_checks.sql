-- Evaluate transaction-local actor once per statement. Unset actors see no rows.
alter policy self_profile on app.staff using (
  active and id = (select nullif(current_setting('app.actor',true),'')::uuid)
);
alter policy own_requests on app.write_requests using (
  actor = (select nullif(current_setting('app.actor',true),'')::uuid)
);

-- Staff can register customers at checkout. Only an owner may edit or delete.
create policy owner_customer_update on app.customers as restrictive for update to game_api
  using (exists (select from app.staff where role='owner'))
  with check (exists (select from app.staff where role='owner'));
create policy owner_customer_delete on app.customers as restrictive for delete to game_api
  using (exists (select from app.staff where role='owner'));

-- Index referencing columns that are checked when editing or removing linked records.
create index side_member_customer on app.side_members(customer_id);
create index cup_member_customer on app.cup_members(customer_id);
create index cup_member_registration on app.cup_members(registration_id,cup_id);
create index registrations_by_cup on app.cup_registrations(cup_id);
create index matches_by_side on app.matches(session_id,loser);
create index bill_registration_payer on app.bills(registration_id,payer_id);
create index session_activity on app.sessions(activity);
create index audit_actor on app.audit_log(actor);
create index bill_actor on app.bills(actor);
create index registration_actor on app.cup_registrations(actor);
create index discount_actor on app.discounts(actor);
create index expense_actor on app.expenses(actor);
create index match_actor on app.matches(actor);
create index reversal_actor on app.payment_reversals(actor);
create index payment_actor on app.payments(actor);
create index session_actor on app.sessions(actor);
