-- Keep receipts and tournament results even when the customer profile is gone.
alter table app.bills
  add column payer_deleted boolean not null default false,
  drop constraint walk_in_session_only,
  add constraint valid_payer check (
    (payer_deleted and payer_id is null) or
    (not payer_deleted and (payer_id is not null or (session_id is not null and registration_id is null)))
  );

alter table app.side_members drop constraint side_members_customer_id_fkey,
  add constraint side_members_customer_id_fkey foreign key (customer_id)
    references app.customers(id) on delete cascade;

-- A team can have two deleted players. Preserve a slot for each of them.
alter table app.cup_members drop constraint cup_members_customer_id_fkey,
  drop constraint cup_members_pkey;
alter table app.cup_members
  alter column customer_id drop not null,
  add column id uuid default gen_random_uuid() primary key,
  add constraint unique_cup_player unique (cup_id,customer_id),
  add constraint cup_members_customer_id_fkey foreign key (customer_id)
    references app.customers(id) on delete set null;

create function app.guard_customer_delete() returns trigger
language plpgsql security invoker set search_path='' as $$
declare due bigint;
begin
  -- Wait for any payment, reversal or discount, then read the settled balances.
  perform id from app.bills where payer_id=old.id order by id for update;
  select coalesce(sum(greatest(0,b.gross
    - coalesce((select sum(d.amount) from app.discounts d where d.bill_id=b.id),0)
    - coalesce((select sum(p.amount) from app.payments p
        left join app.payment_reversals r on r.payment_id=p.id
        where p.bill_id=b.id and r.payment_id is null),0))),0)
    into due from app.bills b where b.payer_id=old.id and b.voided_at is null;
  if due>0 then
    raise exception using errcode='GC001', message='Outstanding customer balance', detail=due::text;
  end if;
  update app.bills set payer_id=null,payer_deleted=true,version=version+1 where payer_id=old.id;
  return old;
end $$;
revoke all on function app.guard_customer_delete() from public,anon,authenticated,game_api;
create trigger check_customer_balance before delete on app.customers
  for each row execute function app.guard_customer_delete();
