-- 09/12/2026: no Club, check-in que VALIDA no parceiro tem que virar presença.
-- A validação vale de 1h antes do início até 1h depois do fim da aula
-- (club-checkin-janela-aula.sql). A reversão de falta era só início → +1h30;
-- agora usa a mesma janela. O ramo 'reservado' não muda (já cobre a janela).

CREATE OR REPLACE FUNCTION public.wellhub_marcar_presenca_por_checkin(p_gympass_id text, p_gym_id text, p_email text DEFAULT NULL::text, p_nome text DEFAULT NULL::text, p_checkin_em timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_unidade  uuid;
  v_cliente  uuid;
  v_ids      uuid[];
  v_checkin  timestamp := coalesce(p_checkin_em at time zone 'America/Sao_Paulo',
                                   now()        at time zone 'America/Sao_Paulo');
  v_hoje     date      := v_checkin::date;
  v_marcadas integer   := 0;
begin
  select id into v_unidade from unidades where wellhub_gym_id = p_gym_id;
  if v_unidade is null then return 0; end if;

  select array_agg(distinct r.cliente_id) into v_ids
  from club_reservas r
  join club_ocorrencias o on o.id = r.ocorrencia_id
  join club_aulas a       on a.id = o.aula_id
  join clientes c         on c.id = r.cliente_id
  where a.unidade_id = v_unidade and o.data = v_hoje
    and r.status in ('reservado','falta') and r.tipo_credito ilike 'wellhub%'
    and ( c.wellhub_id = p_gympass_id
          or (coalesce(p_email,'') <> '' and (lower(c.email) = lower(p_email) or lower(c.wellhub_email) = lower(p_email))) );
  if array_length(v_ids,1) = 1 then v_cliente := v_ids[1]; end if;

  if v_cliente is null and coalesce(p_nome,'') <> '' then
    select array_agg(distinct r.cliente_id) into v_ids
    from club_reservas r
    join club_ocorrencias o on o.id = r.ocorrencia_id
    join club_aulas a       on a.id = o.aula_id
    join clientes c         on c.id = r.cliente_id
    where a.unidade_id = v_unidade and o.data = v_hoje
      and r.status in ('reservado','falta') and r.tipo_credito ilike 'wellhub%'
      and lower(c.nome) = lower(p_nome);
    if array_length(v_ids,1) = 1 then v_cliente := v_ids[1]; end if;
  end if;

  if v_cliente is null then return 0; end if;

  update clientes set wellhub_id = null where wellhub_id = p_gympass_id and id <> v_cliente;
  update clientes set wellhub_id = p_gympass_id where id = v_cliente and coalesce(wellhub_id,'') <> p_gympass_id;

  with alvo as (
    select r.id,
           r.status              as status_ant,
           (o.data + a.horario)  as inicio
    from club_reservas r
    join club_ocorrencias o on o.id = r.ocorrencia_id
    join club_aulas a       on a.id = o.aula_id
    where r.cliente_id = v_cliente and a.unidade_id = v_unidade
      and o.data = v_hoje and r.tipo_credito ilike 'wellhub%'
      and (
        ( r.status = 'reservado'
          and (o.data + a.horario) between v_checkin - interval '3 hours'
                                       and v_checkin + interval '1 hour' )
        or
        -- 09/12/2026: mesma janela da validação (1h antes do início → 1h depois do fim)
        ( r.status = 'falta'
          and v_checkin >= (o.data + a.horario) - interval '1 hour'
          and v_checkin <= (o.data + a.horario)
                           + make_interval(mins => coalesce(a.duracao_min, 60)) + interval '1 hour' )
      )
  ),
  upd as (
    update club_reservas r set status = 'presente'
    from alvo
    where r.id = alvo.id and r.status in ('reservado','falta')
    returning r.id, r.cliente_id, alvo.inicio, alvo.status_ant
  ),
  ins as (
    insert into presenca_reversao_log
      (origem, registro_id, cliente_id, inicio_aula, status_anterior, parceiro, checkin_em)
    select 'club', u.id, u.cliente_id, u.inicio, u.status_ant, 'wellhub', v_checkin
    from upd u where u.status_ant = 'falta'
    returning 1
  )
  select count(*) into v_marcadas from upd;

  return v_marcadas;
end $function$;

CREATE OR REPLACE FUNCTION public.totalpass_marcar_presenca_por_checkin(p_cpf text, p_checkin_em timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_checkin  timestamp := coalesce(p_checkin_em at time zone 'America/Sao_Paulo',
                                   now()        at time zone 'America/Sao_Paulo');
  v_hoje     date      := v_checkin::date;
  v_cpf      text      := regexp_replace(coalesce(p_cpf,''), '\D', '', 'g');
  v_marcadas int := 0;
begin
  if v_cpf = '' then
    return 0;
  end if;

  with alvo as (
    select r.id,
           r.status             as status_ant,
           (o.data + a.horario) as inicio
    from club_reservas r
    join club_ocorrencias o on o.id = r.ocorrencia_id
    join club_aulas a       on a.id = o.aula_id
    join clientes c         on c.id = r.cliente_id
    where regexp_replace(coalesce(c.cpf,''), '\D', '', 'g') = v_cpf
      and o.data = v_hoje
      and r.tipo_credito ilike 'totalpass%'
      and (
        ( r.status = 'reservado'
          and (o.data + a.horario) between v_checkin - interval '3 hours'
                                       and v_checkin + interval '2 hours' )
        or
        -- 09/12/2026: mesma janela da validação (1h antes do início → 1h depois do fim)
        ( r.status = 'falta'
          and v_checkin >= (o.data + a.horario) - interval '1 hour'
          and v_checkin <= (o.data + a.horario)
                           + make_interval(mins => coalesce(a.duracao_min, 60)) + interval '1 hour' )
      )
  ),
  upd as (
    update club_reservas r set status = 'presente'
    from alvo
    where r.id = alvo.id and r.status in ('reservado','falta')
    returning r.id, r.cliente_id, alvo.inicio, alvo.status_ant
  ),
  ins as (
    insert into presenca_reversao_log
      (origem, registro_id, cliente_id, inicio_aula, status_anterior, parceiro, checkin_em)
    select 'club', u.id, u.cliente_id, u.inicio, u.status_ant, 'totalpass', v_checkin
    from upd u where u.status_ant = 'falta'
    returning 1
  )
  select count(*) into v_marcadas from upd;

  return v_marcadas;
end $function$;
