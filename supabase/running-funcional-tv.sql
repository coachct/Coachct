-- TV do Running + Funcional (teste a partir de 09/12/2026, pedido do Ricardo em 07/12).
-- A Ju cadastra o treino em blocos (Bloco 1, Bloco 2…): cada bloco tem os exercícios e o tempo.
-- Na TV cada bloco roda 2 vezes, com a troca no meio (quem começa no funcional faz, depois quem desce da esteira).
-- Tabelas próprias, separadas do Running & Hybrid.

create table if not exists public.running_tv_treinos (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  unidade_id uuid not null references public.unidades(id),
  aquecimento_desc text,
  aquecimento_seg int not null default 0,
  explicacao_desc text,
  explicacao_seg int not null default 0,
  transicao_seg int not null default 0,
  -- [{ id, exercicios, duracao_seg }] na ordem da aula
  blocos jsonb not null default '[]'::jsonb,
  criado_por uuid,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists public.running_tv_programacao (
  data date not null,
  unidade_id uuid not null references public.unidades(id),
  treino_id uuid not null references public.running_tv_treinos(id) on delete cascade,
  criado_em timestamptz not null default now(),
  primary key (data, unidade_id)
);

revoke all on public.running_tv_treinos, public.running_tv_programacao from anon;
grant select, insert, update, delete on public.running_tv_treinos, public.running_tv_programacao to authenticated;
grant all on public.running_tv_treinos, public.running_tv_programacao to service_role;

alter table public.running_tv_treinos enable row level security;
alter table public.running_tv_programacao enable row level security;

-- Leitura e escrita só para admin/coordenadora. A TV da sala passa pela API (service role, PIN dos coaches).
drop policy if exists running_tv_treinos_admin on public.running_tv_treinos;
create policy running_tv_treinos_admin on public.running_tv_treinos for all to authenticated
  using (exists (select 1 from perfis where id = (select auth.uid()) and role in ('admin', 'coordenadora')))
  with check (exists (select 1 from perfis where id = (select auth.uid()) and role in ('admin', 'coordenadora')));

drop policy if exists running_tv_programacao_admin on public.running_tv_programacao;
create policy running_tv_programacao_admin on public.running_tv_programacao for all to authenticated
  using (exists (select 1 from perfis where id = (select auth.uid()) and role in ('admin', 'coordenadora')))
  with check (exists (select 1 from perfis where id = (select auth.uid()) and role in ('admin', 'coordenadora')));
