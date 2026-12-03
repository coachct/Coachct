-- RH etapa 3 (03/12/2026): vigência do contrato de estágio, histórico de
-- remuneração e data de desligamento do funcionário.
-- Já aplicado em produção (migration rh_etapa3_vigencia_historico_saida).
-- A rescisão CLT NÃO é calculada aqui: fica com a contabilidade.

-- Só Ricardo e Ju (mesmos ids de src/lib/rh.ts).
create or replace function public.eh_rh() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() in (
    '8865c4fe-1da3-4517-b1b4-fdf521e5dc03'::uuid,
    '5e01a3a4-f426-4824-8776-450d3bcf6d78'::uuid
  );
$$;
revoke all on function public.eh_rh() from public, anon;
grant execute on function public.eh_rh() to authenticated;

-- Vigência do contrato de estágio (uma linha por pessoa).
create table if not exists public.rh_estagio (
  base text not null check (base in ('coaches', 'funcionarios')),
  pessoa_id uuid not null,
  inicio date,
  fim date,
  atualizado_por uuid default auth.uid(),
  atualizado_em timestamptz not null default now(),
  primary key (base, pessoa_id),
  check (inicio is null or fim is null or fim >= inicio)
);
alter table public.rh_estagio enable row level security;
create policy rh_estagio_rh on public.rh_estagio for all to authenticated
  using ((select public.eh_rh())) with check ((select public.eh_rh()));

-- Histórico de remuneração: cada mudança de valor vira uma linha.
create table if not exists public.rh_remuneracao_historico (
  id uuid primary key default gen_random_uuid(),
  base text not null check (base in ('coaches', 'funcionarios')),
  pessoa_id uuid not null,
  campo text not null,
  detalhe text,
  valor_anterior numeric,
  valor_novo numeric,
  alterado_por uuid,
  alterado_em timestamptz not null default now()
);
create index if not exists rh_remuneracao_historico_pessoa_idx
  on public.rh_remuneracao_historico (base, pessoa_id, alterado_em desc);
alter table public.rh_remuneracao_historico enable row level security;
create policy rh_remuneracao_historico_rh on public.rh_remuneracao_historico for select to authenticated
  using ((select public.eh_rh()));

-- Gatilhos de histórico. Nunca atrapalham a gravação do cadastro: qualquer
-- erro aqui é engolido, o salário é salvo do mesmo jeito.
create or replace function public.rh_hist_registrar(p_base text, p_pessoa uuid, p_campo text, p_detalhe text, p_ant numeric, p_novo numeric)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_ant is not distinct from p_novo then return; end if;
  insert into rh_remuneracao_historico (base, pessoa_id, campo, detalhe, valor_anterior, valor_novo, alterado_por)
  values (p_base, p_pessoa, p_campo, p_detalhe, p_ant, p_novo, auth.uid());
exception when others then
  null;
end;
$$;
revoke all on function public.rh_hist_registrar(text, uuid, text, text, numeric, numeric) from public, anon, authenticated;

create or replace function public.trg_rh_hist_coaches() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform rh_hist_registrar('coaches', new.id, 'salario_fixo', null, old.salario_fixo, new.salario_fixo);
  perform rh_hist_registrar('coaches', new.id, 'valor_hora', null, old.valor_hora, new.valor_hora);
  return new;
exception when others then
  return new;
end;
$$;
drop trigger if exists trg_rh_hist_coaches on public.coaches;
create trigger trg_rh_hist_coaches after update of salario_fixo, valor_hora on public.coaches
  for each row execute function public.trg_rh_hist_coaches();

create or replace function public.trg_rh_hist_funcionarios() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform rh_hist_registrar('funcionarios', new.id, 'salario', null, old.salario, new.salario);
  perform rh_hist_registrar('funcionarios', new.id, 'vale_transporte', null, old.vale_transporte, new.vale_transporte);
  perform rh_hist_registrar('funcionarios', new.id, 'vale_alimentacao', null, old.vale_alimentacao, new.vale_alimentacao);
  return new;
exception when others then
  return new;
end;
$$;
drop trigger if exists trg_rh_hist_funcionarios on public.funcionarios;
create trigger trg_rh_hist_funcionarios after update of salario, vale_transporte, vale_alimentacao on public.funcionarios
  for each row execute function public.trg_rh_hist_funcionarios();

create or replace function public.trg_rh_hist_coach_valores() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_det text;
begin
  select coalesce(u.nome, '') || ' · ' || new.tipo_aula into v_det from unidades u where u.id = new.unidade_id;
  perform rh_hist_registrar('coaches', new.coach_id, 'valor_por_aula', coalesce(v_det, new.tipo_aula),
    case when tg_op = 'UPDATE' then old.valor_por_aula else null end, new.valor_por_aula);
  return new;
exception when others then
  return new;
end;
$$;
drop trigger if exists trg_rh_hist_coach_valores on public.coach_valores;
create trigger trg_rh_hist_coach_valores after insert or update of valor_por_aula on public.coach_valores
  for each row execute function public.trg_rh_hist_coach_valores();

revoke all on function public.trg_rh_hist_coaches() from public, anon, authenticated;
revoke all on function public.trg_rh_hist_funcionarios() from public, anon, authenticated;
revoke all on function public.trg_rh_hist_coach_valores() from public, anon, authenticated;

-- Saída do funcionário: só a data. Quem calcula a rescisão é a contabilidade.
alter table public.funcionarios add column if not exists data_desligamento date;
