-- supabase/grade-vo-0712.sql
--
-- Grade da JustClub Vila Olímpia de 07/12 a 23/12/2026 (pedido do Ricardo, 01/12). JÁ APLICADO em 01/12.
--   Seg e Qui manhã, Running & Hybrid: 05:45 / 06:45 / 07:45 (antes 06:00 / 07:00), mesmo coach do dia.
--   Noite 18:30 e 19:30 de seg a sex: tudo Running & Hybrid (ter/qua/sex eram Running + Funcional),
--   mesmos coaches. Sexta só tem 18:30.
--   24 a 28/12 não muda (grade especial já acertada em 01/12).
--
-- Padrão das outras viradas: nada é editado nem apagado; os horários/tipos novos são aulas NOVAS e as
-- ocorrências antigas do período são canceladas (o trigger despublica no parceiro).
-- Noite: não havia reserva. Manhã: 18 reservas canceladas com e-mail (decisão do Ricardo), menos a da
-- conta proxy do ClassPass.

-- ── 1) Noite ter/qua/sex → Running & Hybrid ─────────────────────────────────
do $$
declare
  v_antigas uuid[] := array[
    '634a9743-6d94-4dc7-af66-a5e4aa0ed86b', -- Ter 18:30 Running (Gracy)
    'b9f410d2-ed02-492c-a471-097497a06d73', -- Ter 19:30 Running (Gracy)
    '3dcf7c95-4886-4e67-85ca-ec16265bcc6f', -- Qua 18:30 Running (Gracy)
    'c87736cf-b042-4cd3-a6a5-72adc9d2f6f5', -- Qua 19:30 Running (Gracy)
    'd456ab37-d0e6-43be-9441-c1a77bfc7633'  -- Sex 18:30 Running (Lucy)
  ]::uuid[];
  v_res int;
begin
  select count(*) into v_res
    from club_reservas r join club_ocorrencias o on o.id = r.ocorrencia_id
   where o.aula_id = any(v_antigas) and o.data between '2026-12-07' and '2026-12-23' and r.status <> 'cancelado';
  if v_res > 0 then raise exception 'Existem % reservas nas aulas da noite; abortado', v_res; end if;

  create temp table _map (antiga uuid, nova uuid, dia int, coach uuid) on commit drop;
  insert into _map
  select a.id, gen_random_uuid(), a.dia_semana, a.coach_id from club_aulas a where a.id = any(v_antigas);

  insert into club_aulas (id, unidade_id, tipo, grupo_muscular_id, coach_id, dia_semana, horario, duracao_min, capacidade, so_mulheres, ativo)
  select m.nova, a.unidade_id, 'treino_hibrido', null, a.coach_id, a.dia_semana, a.horario, 50, 40, false, true
    from _map m join club_aulas a on a.id = m.antiga;

  insert into club_ocorrencias (aula_id, data, status, coach_id)
  select m.nova, d::date, 'ativa', m.coach
    from _map m
    join generate_series('2026-12-07'::date, '2026-12-23'::date, interval '1 day') d on extract(dow from d) = m.dia;

  update club_ocorrencias set status = 'cancelada'
   where aula_id = any(v_antigas) and data between '2026-12-07' and '2026-12-23' and status <> 'cancelada';

  -- Ainda têm aula nesta semana (até sex 04/12): desativa em 05/12 00:00 SP.
  perform cron.schedule('vo-running-noite-antigo-desativa-0512', '0 3 5 12 *', $job$
    update public.club_aulas set ativo = false
     where id in ('634a9743-6d94-4dc7-af66-a5e4aa0ed86b','b9f410d2-ed02-492c-a471-097497a06d73',
                  '3dcf7c95-4886-4e67-85ca-ec16265bcc6f','c87736cf-b042-4cd3-a6a5-72adc9d2f6f5',
                  'd456ab37-d0e6-43be-9441-c1a77bfc7633');
    select cron.unschedule('vo-running-noite-antigo-desativa-0512');
  $job$);
end $$;

-- ── 2) Manhã seg/qui → 05:45 / 06:45 / 07:45 ────────────────────────────────
do $$
declare
  v_antigas uuid[] := array[
    'bfc10e26-45b2-421c-b6dc-98a8c3298326', -- Seg 06:00 Hybrid (Gracy)
    '812f42c4-db83-4e09-9b2f-04332e41f5d5', -- Seg 07:00 Hybrid (Gracy)
    'a160d58b-0e32-48ee-be78-d99226dc85c2', -- Qui 06:00 Hybrid (Dani)
    'b31fc5f5-a2b7-44f4-a5dc-e4827c4fc18a'  -- Qui 07:00 Hybrid (Dani)
  ]::uuid[];
  v_unidade uuid := '05eeab3e-5eae-4140-bc3a-1c1d56ac95be';
begin
  create temp table _ocs on commit drop as
  select o.id from club_ocorrencias o
   where o.aula_id = any(v_antigas) and o.data between '2026-12-07' and '2026-12-23' and o.status <> 'cancelada';

  create temp table _novas (id uuid, dia int, coach uuid) on commit drop;
  with base as (
    select a.dia_semana, a.coach_id from club_aulas a
     where a.id in ('bfc10e26-45b2-421c-b6dc-98a8c3298326','a160d58b-0e32-48ee-be78-d99226dc85c2')
  ), ins as (
    insert into club_aulas (unidade_id, tipo, grupo_muscular_id, coach_id, dia_semana, horario, duracao_min, capacidade, so_mulheres, ativo)
    select v_unidade, 'treino_hibrido', null, b.coach_id, b.dia_semana, h.horario, 50, 40, false, true
      from base b cross join (values ('05:45'::time), ('06:45'::time), ('07:45'::time)) h(horario)
    returning id, dia_semana, coach_id
  )
  insert into _novas select id, dia_semana, coach_id from ins;

  insert into club_ocorrencias (aula_id, data, status, coach_id)
  select n.id, d::date, 'ativa', n.coach
    from _novas n
    join generate_series('2026-12-07'::date, '2026-12-23'::date, interval '1 day') d on extract(dow from d) = n.dia;

  -- Reservas que existiam: fila pausada, e-mail (1 por cliente), cancela.
  -- ATENÇÃO: o trigger trg_notificar_imediatamente dispara 1 chamada por linha inserida; com 14 de uma
  -- vez o Resend recusou 11 por limite (10 req/s). Foram recolocadas como 'pendente' pro cron reenviar.
  update club_ocorrencias set fila_pausada = true where id in (select id from _ocs);

  insert into notificacoes_pendentes (cliente_id, tipo, canal, destino, mensagem, unidade_id)
  select distinct on (r.cliente_id)
         r.cliente_id, 'aula_cancelada', 'email', c.email,
         'A sua reserva teve que ser cancelada por ajustes na grade. A partir de 07/12, as aulas de Running & Hybrid da manhã de segunda e quinta passam a ser às 05:45, 06:45 e 07:45. Entre novamente e refaça a reserva caso o novo horário te atenda.',
         v_unidade
    from club_reservas r join clientes c on c.id = r.cliente_id
   where r.ocorrencia_id in (select id from _ocs) and r.status <> 'cancelado'
     and r.classpass_reserva_id is null and coalesce(c.email, '') <> ''
   order by r.cliente_id;

  update club_reservas set status = 'cancelado', cancelado_em = now(), cancelado_via = 'aula_cancelada'
   where ocorrencia_id in (select id from _ocs) and status <> 'cancelado';

  update club_ocorrencias set status = 'cancelada' where id in (select id from _ocs);

  -- Segunda já sem ocorrência ativa; quinta ainda tem 03/12 → desativa em 04/12 00:00 SP.
  update club_aulas set ativo = false
   where id in ('bfc10e26-45b2-421c-b6dc-98a8c3298326','812f42c4-db83-4e09-9b2f-04332e41f5d5')
     and not exists (select 1 from club_ocorrencias o where o.aula_id = club_aulas.id and o.status = 'ativa' and o.data >= current_date);

  perform cron.schedule('vo-hybrid-manha-antigo-desativa-0412', '0 3 4 12 *', $job$
    update public.club_aulas set ativo = false
     where id in ('bfc10e26-45b2-421c-b6dc-98a8c3298326','812f42c4-db83-4e09-9b2f-04332e41f5d5',
                  'a160d58b-0e32-48ee-be78-d99226dc85c2','b31fc5f5-a2b7-44f4-a5dc-e4827c4fc18a');
    select cron.unschedule('vo-hybrid-manha-antigo-desativa-0412');
  $job$);
end $$;
