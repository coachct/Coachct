-- Quarta 09/12/2026, JustClub Vila Olímpia (pedido do Ricardo em 06/12, já aplicado):
-- as 3 aulas de Running + Funcional (06:00, 07:00, 12:15) viram 40 vagas sem marcar lugar,
-- SÓ nesse dia. As reservas existentes ficam; só a posição é anulada.
-- A grade de quarta (aulas antigas, 20 posições) segue igual para as outras semanas:
-- por isso cada ocorrência de 09/12 passa para uma aula NOVA (sem_posicao) de 1 ocorrência só.

do $$
declare r record; v_nova uuid;
begin
  for r in
    select o.id oc_id, a.* from club_ocorrencias o join club_aulas a on a.id = o.aula_id
    where o.id in ('b28fde46-7499-4723-9d29-0103148167a0','be23afc9-d29a-4db2-87b9-809f36ad6201','0c7c219e-def0-40af-b35b-571352b85525')
      and o.data = '2026-12-09' and a.tipo = 'running_funcional' and not a.sem_posicao
  loop
    insert into club_aulas (unidade_id, tipo, grupo_muscular_id, coach_id, dia_semana, horario, duracao_min, capacidade, so_mulheres, ativo, sem_posicao)
    values (r.unidade_id, r.tipo, r.grupo_muscular_id, r.coach_id, r.dia_semana, r.horario, r.duracao_min, 40, r.so_mulheres, true, true)
    returning id into v_nova;
    update club_ocorrencias set aula_id = v_nova, capacidade = 40 where id = r.oc_id;
    update club_reservas set posicao = null where ocorrencia_id = r.oc_id and posicao is not null and status <> 'cancelado';
  end loop;
end $$;

-- Fila da 06:00 (3 pessoas) entra direto nas vagas novas, pela regra normal da fila.
select processar_fila_espera_club('b28fde46-7499-4723-9d29-0103148167a0') from generate_series(1, 3);

-- Capacidade nova para a TotalPass.
insert into totalpass_slot_sync_queue (ocorrencia_id, enfileirado_em)
select m.ocorrencia_id, now() from totalpass_slot_map m
where m.ocorrencia_id in ('b28fde46-7499-4723-9d29-0103148167a0','be23afc9-d29a-4db2-87b9-809f36ad6201','0c7c219e-def0-40af-b35b-571352b85525')
on conflict (ocorrencia_id) do update set enfileirado_em = now(), tentativas = 0, ultimo_erro = null;

-- As 3 aulas novas só existem para 09/12: saem da grade em 10/12 00:00 (SP).
select cron.schedule('vo-running-0912-sem-posicao-desativa', '0 3 10 12 *', $c$
  update public.club_aulas set ativo = false
   where id in ('cd58e01a-d340-4610-b706-438b1e3d4aa5','7f014221-6b11-468c-8950-4b3852885b8c','b6b8b4e6-1efa-49ce-8cd2-c9a26732f47b');
  select cron.unschedule('vo-running-0912-sem-posicao-desativa');
$c$);
