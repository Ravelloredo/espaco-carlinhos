-- Migração incremental. Requer weekly_prices, special_prices e booking_price existentes.
-- Já aplicada ao banco de produção; não executar novamente.
begin;
create table public.calendar_closures (
  scope text not null check (scope in ('month','day')),
  start_date date not null,
  primary key (scope,start_date),
  constraint first_day_of_month check (scope='day' or extract(day from start_date)=1)
);
alter table public.calendar_closures enable row level security;
revoke all on public.calendar_closures from public, anon, authenticated;
grant select on public.calendar_closures to anon, authenticated;
grant insert, delete on public.calendar_closures to authenticated;
create policy calendar_closures_read on public.calendar_closures for select to anon,authenticated using (true);
create policy calendar_closures_add on public.calendar_closures for insert to authenticated with check (exists (select 1 from public.admin_users a where a.user_id=(select auth.uid())));
create policy calendar_closures_remove on public.calendar_closures for delete to authenticated using (exists (select 1 from public.admin_users a where a.user_id=(select auth.uid())));
create or replace function public.set_public_booking_price() returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if current_user='anon' then
    if exists (select 1 from public.calendar_closures c where (c.scope='day' and c.start_date=new.event_date) or (c.scope='month' and c.start_date=date_trunc('month',new.event_date)::date)) then
      raise exception using errcode='P0001', message='Data fechada para locação';
    end if;
    new.total := public.booking_price(new.event_date);
  end if;
  return new;
end;
$$;
commit;
