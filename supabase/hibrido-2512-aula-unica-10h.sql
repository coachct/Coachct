-- 16/12/2026 (pedido do Ricardo): Hybrid 25/12 vira AULA ÚNICA às 10:00 (era 09:30 + 10:30)
-- e fica exclusiva para Treino Avulso de vez (sem liberação geral em 23/12, sem apps).
begin;

-- 1) Cancela as 4 reservas (09:30 e 10:30). cancelado_via='aula_cancelada' passa pela trava
--    sem_cancelamento; o trigger consumir_credito_avulso_club devolve o crédito (usado=false).
update club_reservas
   set status = 'cancelado', cancelado_em = now(), cancelado_via = 'aula_cancelada'
 where ocorrencia_id in ('eb465a16-d6e1-404a-9103-66a0e5479de7', '4f436274-d151-4792-962d-c63b94392d87')
   and status = 'reservado';

-- 2) 10:30 cancelada
update club_ocorrencias set status = 'cancelada'
 where id = '4f436274-d151-4792-962d-c63b94392d87';

-- 3) A aula das 09:30 (só tem a ocorrência de 25/12) passa a ser 10:00
update club_aulas set horario = '10:00'
 where id = 'a55e3db3-1379-4b8a-9123-104e249e30b6';

-- 4) Sem apps: zera vagas Wellhub/TotalPass e desliga o job que devolvia vagas TotalPass em 23/12
update club_ocorrencias set vagas_totalpass = 0, vagas_wellhub = 0
 where id = 'eb465a16-d6e1-404a-9103-66a0e5479de7';
select cron.unschedule('hibrido-2512-totalpass-2312')
 where exists (select 1 from cron.job where jobname = 'hibrido-2512-totalpass-2312');

-- 5) Só Treino Avulso até depois da aula (não libera mais em 23/12)
update club_preferencia_janela set libera_em = '2026-12-26 03:00:00+00'
 where ocorrencia_id = 'eb465a16-d6e1-404a-9103-66a0e5479de7';

-- 6) Mensagem da trava: se a janela só libera depois do dia da aula, a aula é exclusiva (sem data)
create or replace function public.club_preferencia_msg(p_ocorrencia_id uuid, p_tipo text)
returns text language sql stable security definer set search_path = public as $fn$
  select case
    when p_tipo = 'fechada' then
      'PREFERENCIA_FECHADA: Reservas abrem '
        || to_char(j.abre_em at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24"hr"')
    when j.so_treino_avulso and j.libera_em >= (o.data::timestamp at time zone 'America/Sao_Paulo') then
      'PREFERENCIA_AVULSO: Esta aula é exclusiva para reservas com o produto "Treino Avulso".'
    when j.so_treino_avulso then
      'PREFERENCIA_AVULSO: Até ' || to_char(j.libera_em at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24"hr"')
        || ', esta aula é exclusiva para reservas com o produto "Treino Avulso". Pacotes, planos e apps liberam a partir dessa data.'
    else
      'PREFERENCIA_FREQUENTES: Ops, somente clientes Just frequentes, possuem preferencia de agendamento até dia 26/11 às 12:00. Após isso, todos conseguem agendar livremente.'
  end
  from club_preferencia_janela j
  join club_ocorrencias o on o.id = j.ocorrencia_id
  where j.ocorrencia_id = p_ocorrencia_id
$fn$;

commit;
