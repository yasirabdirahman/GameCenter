alter table app.prices drop constraint prices_activity_check,
  add constraint prices_activity_check check (activity in ('PS5','PS5 1 hour','Pool 1v1','Pool 2v2'));

insert into app.prices(activity, rate) values ('PS5 1 hour', 18000);
