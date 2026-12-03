-- Aplicado em 03/12/2026 (migration rh_tarefas_e_desligamento_automatico).
-- Tarefas anotadas à mão no card do dashboard (Ricardo e Ju, cada um vê só as suas).
create table if not exists public.rh_tarefas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid(),
  texto text not null check (char_length(texto) between 1 and 300),
  data date,
  feita_em timestamptz,
  criado_em timestamptz not null default now()
);
create index if not exists rh_tarefas_user_idx on public.rh_tarefas (user_id, feita_em);
alter table public.rh_tarefas enable row level security;
revoke all on public.rh_tarefas from anon;
drop policy if exists "RH: cada um as suas tarefas" on public.rh_tarefas;
create policy "RH: cada um as suas tarefas" on public.rh_tarefas for all to authenticated
  using ((select public.eh_rh()) and user_id = (select auth.uid()))
  with check ((select public.eh_rh()) and user_id = (select auth.uid()));

-- Funcionário com desligamento marcado para data futura: desativa sozinho quando a data chega
-- (mesma coisa que a tela Contratos e saídas já faz quando a data é hoje ou passada).
-- Roda todo dia 03:10 (São Paulo). Para desligar: select cron.unschedule('rh-desativar-funcionario-desligado');
select cron.schedule('rh-desativar-funcionario-desligado', '10 6 * * *', $$
  update public.funcionarios set ativo = false
   where ativo and data_desligamento is not null
     and data_desligamento <= (now() at time zone 'America/Sao_Paulo')::date
$$);
