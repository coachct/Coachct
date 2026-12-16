-- =============================================
-- RETROSPECTIVA DO ALUNO (aba Perfil de /minha-conta)
-- Aplicado em produção em 2026-12-16.
-- =============================================
--
-- Não altera nenhuma tabela existente. Duas funções e um cache:
--   retrospectiva_calcular(cliente, ano) → interna, sem grant para ninguém do site
--   minha_retrospectiva()                → o que o site chama; só devolve dados do
--                                          próprio usuário logado (auth.uid())
--
-- LIBERAÇÃO: aberto a todos com 5+ aulas no ano desde 16/12/2026. Para tirar do
-- ar na hora, sem deploy: troque v_aberto para false em minha_retrospectiva().
--
-- O QUE CONTA COMO AULA
--   Clubs: club_reservas 'presente'. Coach CT: agendamentos 'realizado'.
--   + treino do CT finalizado e com carga registrada em dia sem agendamento
--   realizado: cobre maio/2026, antes do agendamento pelo site.
-- O cliente coringa "Reserva Classpass" fica de fora (junta dezenas de pessoas).
--
-- CARGAS: exige 3+ treinos válidos do exercício. Para barrar erro de digitação
-- (ex.: 6020 kg), descarta acima de 500 kg e o que fugir de 1/3 a 3x da mediana
-- da própria pessoa naquele exercício.

create or replace function public.retrospectiva_calcular(p_cliente uuid, p_ano int)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with lim as (
    select make_date(p_ano,1,1) ini,
           least(make_date(p_ano,12,31), (now() at time zone 'America/Sao_Paulo')::date) fim
  ),
  base as (
    select r.cliente_id, o.data, a.horario, a.tipo::text tipo,
           coalesce(o.coach_id, a.coach_id) coach, coalesce(a.duracao_min,50) dur
    from club_reservas r
    join club_ocorrencias o on o.id = r.ocorrencia_id
    join club_aulas a on a.id = o.aula_id
    cross join lim
    where r.status = 'presente' and o.data between lim.ini and lim.fim
      and r.cliente_id <> '66f7e3a4-ba7f-4cbb-9a05-5cbead08cc25'
    union all
    select g.cliente_id, g.data, g.horario, 'coach_ct', g.coach_id, 60
    from agendamentos g cross join lim
    where g.status = 'realizado' and g.data between lim.ini and lim.fim
  ),
  treinos as (
    select distinct on (au.cliente_id, (au.horario_agendado at time zone 'America/Sao_Paulo')::date)
           au.cliente_id, (au.horario_agendado at time zone 'America/Sao_Paulo')::date data,
           (au.horario_agendado at time zone 'America/Sao_Paulo')::time horario, au.coach_id
    from aulas au
    where au.status = 'finalizada' and au.cliente_id is not null
      and exists (select 1 from registros_carga rc where rc.aula_id = au.id)
    order by 1, 2, au.horario_agendado
  ),
  tudo as (
    select * from base
    union all
    select t.cliente_id, t.data, t.horario, 'coach_ct', t.coach_id, 60
    from treinos t cross join lim
    where t.data between lim.ini and lim.fim
      and not exists (select 1 from agendamentos g
                      where g.cliente_id = t.cliente_id and g.data = t.data and g.status = 'realizado')
  ),
  ranking as (
    select cliente_id, rank() over (order by count(*) desc) pos, count(*) over () total
    from tudo group by cliente_id
  ),
  meu as (select * from tudo where cliente_id = p_cliente),
  semanas as (select distinct date_trunc('week', data)::date s from meu),
  grupos as (select s - (7 * row_number() over (order by s))::int g from semanas),
  cg as (
    select e.nome, (au.horario_agendado at time zone 'America/Sao_Paulo')::date d, max(rc.carga_kg) kg
    from registros_carga rc
    join aulas au on au.id = rc.aula_id
    join exercicios e on e.id = rc.exercicio_id
    cross join lim
    where au.cliente_id = p_cliente and au.status <> 'cancelada'
      and (au.horario_agendado at time zone 'America/Sao_Paulo')::date between lim.ini and lim.fim
      and rc.carga_kg > 0 and rc.carga_kg <= 500
    group by 1, 2
  ),
  med as (select nome, percentile_cont(0.5) within group (order by kg) m from cg group by nome),
  ok as (select cg.* from cg join med using (nome) where cg.kg between med.m / 3 and med.m * 3),
  evol as (
    select trim(nome) nome, (array_agg(kg order by d))[1] de, max(kg) para
    from ok group by nome having count(*) >= 3
  )
  select case when not exists (select 1 from meu) then null else jsonb_build_object(
    'ano', p_ano,
    'nome', (select nome from clientes where id = p_cliente),
    'sexo', (select sexo from clientes where id = p_cliente),
    'aulas', (select count(*) from meu),
    'dias', (select count(distinct data) from meu),
    'minutos', (select sum(dur) from meu),
    'coaches', (select count(distinct coach) from meu),
    'antes8', (select count(*) from meu where horario < '08:00'),
    'horario', (select to_char(mode() within group (order by horario), 'HH24:MI') from meu),
    'semanas', (select max(q) from (select count(*) q from grupos group by g) x),
    'posicao', (select pos from ranking where cliente_id = p_cliente),
    'alunos', (select total from ranking where cliente_id = p_cliente),
    'mes_ini', (select extract(month from min(data))::int from tudo),
    'mes_fim', (select extract(month from fim)::int from lim),
    'meses', (select jsonb_object_agg(m, q) from (select extract(month from data)::int m, count(*) q from meu group by 1) x),
    'modalidades', (select jsonb_agg(jsonb_build_object('tipo', tipo, 'n', q) order by q desc, tipo)
                    from (select tipo, count(*) q from meu group by 1) x),
    'cargas', coalesce((select jsonb_agg(jsonb_build_object('nome', nome, 'de', de, 'para', para) order by para - de desc, nome)
                        from (select * from evol where para > de order by para - de desc, nome limit 4) x), '[]'::jsonb)
  ) end;
$$;

revoke all on function public.retrospectiva_calcular(uuid, int) from public, anon, authenticated;

-- Cache: calcular varre o ano de todos os alunos por causa do ranking (~0,2 s).
-- Como roda a cada abertura de /minha-conta, guarda o resultado por 1 hora.
create table if not exists public.retrospectiva_cache (
  cliente_id uuid primary key references public.clientes(id) on delete cascade,
  dados jsonb,
  gerado_em timestamptz not null default now()
);
alter table public.retrospectiva_cache enable row level security;
-- Sem policy e sem grant para o site: só a função abaixo lê e grava.
revoke all on public.retrospectiva_cache from public, anon, authenticated;
grant all on public.retrospectiva_cache to service_role;

create or replace function public.minha_retrospectiva()
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_aberto  constant boolean := true; -- liberado para todos em 16/12/2026
  v_cliente uuid;
  v         jsonb;
begin
  if not v_aberto or auth.uid() is null then return null; end if;
  select id into v_cliente from clientes where user_id = auth.uid() limit 1;
  if v_cliente is null or v_cliente = '66f7e3a4-ba7f-4cbb-9a05-5cbead08cc25' then return null; end if;

  select dados into v from retrospectiva_cache
  where cliente_id = v_cliente and gerado_em > now() - interval '1 hour';
  if found then return v; end if;

  -- Quem claramente não chega a 5 aulas sai antes do cálculo pesado
  if (select count(*) from club_reservas where cliente_id = v_cliente and status = 'presente')
   + (select count(*) from agendamentos where cliente_id = v_cliente and status = 'realizado')
   + (select count(*) from aulas where cliente_id = v_cliente and status = 'finalizada') < 5
  then return null; end if;

  v := retrospectiva_calcular(v_cliente, 2026);
  if (v->>'aulas')::int < 5 then v := null; end if;

  insert into retrospectiva_cache (cliente_id, dados, gerado_em) values (v_cliente, v, now())
  on conflict (cliente_id) do update set dados = excluded.dados, gerado_em = excluded.gerado_em;
  return v;
end;
$$;

revoke all on function public.minha_retrospectiva() from public, anon;
grant execute on function public.minha_retrospectiva() to authenticated;
