alter table app.prices drop constraint prices_activity_check,
  add constraint prices_activity_check check (activity in ('PS5','PS5 2v2','PS5 1 hour','Pool 1v1','Pool 2v2'));
insert into app.prices(activity,rate) values ('PS5 2v2',5000);

-- opened_at is the first hour. Preserve the start of every additional paid hour
-- so a booking that spans midnight can be reported on the correct local dates.
alter table app.sessions
  add column extra_hours timestamptz[] not null default '{}';
alter table app.sessions
  add column rental_hours integer generated always as (1+cardinality(extra_hours)) stored,
  add constraint valid_extra_hours check (
    cardinality(extra_hours)=0 or
    (activity='PS5 1 hour' and (1+cardinality(extra_hours))*rate::bigint <= 2147483647)
  );
