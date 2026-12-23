-- Texto do aviso do Hybrid 25/12 (Ricardo, 23/12/2026). Só muda a mensagem; a trava é a mesma.
CREATE OR REPLACE FUNCTION public.club_preferencia_msg(p_ocorrencia_id uuid, p_tipo text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case
    when p_tipo = 'fechada' then
      'PREFERENCIA_FECHADA: Reservas abrem '
        || to_char(j.abre_em at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24"hr"')
    when j.so_treino_avulso and o.data = date '2026-12-25' and j.libera_em >= (o.data::timestamp at time zone 'America/Sao_Paulo') then
      'PREFERENCIA_AVULSO: Treino especial Queima-ceia, reservas somente com Treino Avulso.'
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
$function$;
