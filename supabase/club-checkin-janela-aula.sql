-- 09/12/2026: no Club, o check-in do parceiro só é VALIDADO de volta se cair na
-- janela da aula reservada: de 1h antes do início até 1h depois do fim.
-- Antes bastava ter reserva no DIA — uma reserva das 07:00 (até com falta)
-- validava um check-in das 19:48. A regra das 22h é só do Coach CT.

CREATE OR REPLACE FUNCTION public.wellhub_club_tem_reserva(p_gympass_id text, p_gym_id text, p_email text DEFAULT NULL::text, p_nome text DEFAULT NULL::text, p_checkin_em timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1
    from club_reservas r
    join club_ocorrencias o on o.id = r.ocorrencia_id
    join club_aulas a       on a.id = o.aula_id
    join clientes c         on c.id = r.cliente_id
    join unidades u         on u.id = a.unidade_id
    where u.wellhub_gym_id = p_gym_id
      and o.status <> 'cancelada'
      and r.status in ('reservado', 'presente', 'falta')
      -- 01/10/2026: só valida se a reserva foi feita com crédito Wellhub
      -- (avulso/treinos extras/ClassPass não podem gerar validação no app)
      and r.tipo_credito like 'wellhub%'
      -- 09/12/2026: janela da aula — 1h antes do início até 1h depois do fim
      and coalesce(p_checkin_em, now())
          between ((o.data + a.horario) at time zone 'America/Sao_Paulo') - interval '1 hour'
              and ((o.data + a.horario) at time zone 'America/Sao_Paulo')
                  + make_interval(mins => coalesce(a.duracao_min, 60)) + interval '1 hour'
      and (
        (coalesce(p_gympass_id, '') <> '' and c.wellhub_id = p_gympass_id)
        or (coalesce(p_email, '') <> '' and (
              lower(c.email) = lower(p_email) or lower(c.wellhub_email) = lower(p_email)
            ))
        or (coalesce(p_nome, '') <> '' and lower(c.nome) = lower(p_nome))
      )
  );
$function$;

CREATE OR REPLACE FUNCTION public.totalpass_club_tem_reserva(p_cpf text, p_unidade_id uuid, p_checkin_em timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1
    from club_reservas r
    join club_ocorrencias o on o.id = r.ocorrencia_id
    join club_aulas a       on a.id = o.aula_id
    join clientes c         on c.id = r.cliente_id
    where a.unidade_id = p_unidade_id
      and o.status <> 'cancelada'
      and r.status in ('reservado', 'presente', 'falta')
      -- 01/10/2026: só valida se a reserva foi feita com crédito TotalPass
      and r.tipo_credito like 'totalpass%'
      -- 09/12/2026: janela da aula — 1h antes do início até 1h depois do fim
      and coalesce(p_checkin_em, now())
          between ((o.data + a.horario) at time zone 'America/Sao_Paulo') - interval '1 hour'
              and ((o.data + a.horario) at time zone 'America/Sao_Paulo')
                  + make_interval(mins => coalesce(a.duracao_min, 60)) + interval '1 hour'
      and regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g') <> ''
      and regexp_replace(coalesce(c.cpf, ''), '\D', '', 'g')
        = regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g')
  );
$function$;
