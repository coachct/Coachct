-- Plano que o cliente declara ter no app parceiro (Wellhub / TotalPass).
-- Os apps não repassam essa informação; o cliente marca no site (ativação do
-- plano ou reserva). Só inserção: cada resposta vira uma linha (histórico) e a
-- mais recente por cliente+app é a que vale (view cliente_plano_parceiro_atual).

create table if not exists public.cliente_plano_parceiro (
  id          uuid primary key default gen_random_uuid(),
  cliente_id  uuid not null references public.clientes(id) on delete cascade,
  app         text not null check (app in ('wellhub', 'totalpass')),
  plano       text not null,
  origem      text not null check (origem in ('reserva_ct', 'reserva_club', 'ativacao')),
  unidade_id  uuid references public.unidades(id),
  created_at  timestamptz not null default now(),
  constraint cliente_plano_parceiro_plano_valido check (
    (app = 'wellhub'   and plano in ('Gold', 'Gold+', 'Platinum', 'Diamond')) or
    (app = 'totalpass' and plano in ('TP3', 'TP4', 'TP5', 'TP6'))
  )
);

create index if not exists cliente_plano_parceiro_cliente_idx
  on public.cliente_plano_parceiro (cliente_id, app, created_at desc);

alter table public.cliente_plano_parceiro enable row level security;

drop policy if exists cliente_insere_proprio_plano_parceiro on public.cliente_plano_parceiro;
create policy cliente_insere_proprio_plano_parceiro on public.cliente_plano_parceiro
  for insert to authenticated
  with check (cliente_id in (select c.id from public.clientes c where c.user_id = (select auth.uid())));

drop policy if exists cliente_le_proprio_plano_parceiro on public.cliente_plano_parceiro;
create policy cliente_le_proprio_plano_parceiro on public.cliente_plano_parceiro
  for select to authenticated
  using (cliente_id in (select c.id from public.clientes c where c.user_id = (select auth.uid())));

drop policy if exists staff_le_plano_parceiro on public.cliente_plano_parceiro;
create policy staff_le_plano_parceiro on public.cliente_plano_parceiro
  for select to authenticated
  using (exists (
    select 1 from public.perfis p
    where p.id = (select auth.uid()) and p.role = any (array['admin', 'coordenadora', 'recepcao'])
  ));

-- Plano atual (resposta mais recente) por cliente e app. Respeita a RLS de quem consulta.
create or replace view public.cliente_plano_parceiro_atual
with (security_invoker = true) as
select distinct on (cliente_id, app)
  cliente_id, app, plano, origem, unidade_id, created_at as informado_em
from public.cliente_plano_parceiro
order by cliente_id, app, created_at desc;
