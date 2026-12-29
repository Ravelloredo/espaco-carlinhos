-- Espaço Carlinho's: executar uma vez no projeto exclusivo do salão.
-- Não contém dados reais, credenciais ou contas.
begin;
create table public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admin_users enable row level security;
revoke all on public.admin_users from public, anon, authenticated;
grant select (user_id) on public.admin_users to authenticated;
create policy admin_self on public.admin_users for select to authenticated using (user_id = (select auth.uid()));

create table public.reservations (
  id uuid primary key default gen_random_uuid(),
  event_date date not null,
  customer_name text not null default '' check (char_length(customer_name) <= 120),
  phone text not null default '' check (phone = '' or phone ~ '^[0-9]{10,11}$'),
  event_type text not null default 'Outro' check (event_type in ('Aniversário','Casamento','Confraternização','Festa infantil','Chá de bebê','Outro','Bloqueio')),
  notes text not null default '' check (char_length(notes) <= 600),
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled','blocked')),
  total numeric(12,2) not null default 0 check (total >= 0),
  deposit numeric(12,2) not null default 0 check (deposit >= 0 and deposit <= total),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint booking_required_fields check (status = 'blocked' or status = 'cancelled' or (char_length(btrim(customer_name)) >= 2 and phone ~ '^[0-9]{10,11}$'))
);
create unique index one_active_reservation_per_day on public.reservations(event_date) where status in ('pending','approved','blocked');
create index reservations_date_idx on public.reservations(event_date);
alter table public.reservations enable row level security;
revoke all on public.reservations from public, anon, authenticated;
-- Público: datas/status apenas. Sem acesso a nomes, telefones, valores ou observações.
grant select (event_date,status) on public.reservations to anon;
grant insert (event_date,customer_name,phone,event_type,notes) on public.reservations to anon;
create policy public_calendar on public.reservations for select to anon using (status in ('pending','approved','blocked') and event_date >= (now() at time zone 'America/Sao_Paulo')::date);
create policy public_request on public.reservations for insert to anon with check (
  status='pending' and total=0 and deposit=0 and event_type <> 'Bloqueio'
  and event_date between (now() at time zone 'America/Sao_Paulo')::date and ((now() at time zone 'America/Sao_Paulo')::date + interval '2 years')::date
  and char_length(btrim(customer_name)) >= 2 and phone ~ '^[0-9]{10,11}$'
);
-- Login sozinho não concede acesso aos dados; inclusão do UUID na lista de administradores é obrigatória.
grant select, insert, update on public.reservations to authenticated;
create policy admin_read on public.reservations for select to authenticated using (exists (select 1 from public.admin_users a where a.user_id = (select auth.uid())));
create policy admin_add on public.reservations for insert to authenticated with check (exists (select 1 from public.admin_users a where a.user_id = (select auth.uid())));
create policy admin_change on public.reservations for update to authenticated using (exists (select 1 from public.admin_users a where a.user_id = (select auth.uid()))) with check (exists (select 1 from public.admin_users a where a.user_id = (select auth.uid())));
create function public.update_reservation_timestamp() returns trigger language plpgsql security invoker set search_path = '' as $$ begin new.updated_at = now(); return new; end; $$;
revoke all on function public.update_reservation_timestamp() from public, anon, authenticated;
create trigger reservation_timestamp before update on public.reservations for each row execute function public.update_reservation_timestamp();
commit;
