-- ============================================================================
-- TETO MENSAL DO APP (Wellhub / TotalPass): saldo certo pro aluno + trava no banco
-- ============================================================================
-- Problema (caso Larissa, VO, 23/12/2026): 12/12 usados na tela do admin, mas o
-- site mostrou 1 crédito e deixou reservar a 13ª aula.
--
-- Causa: saldo_creditos_cliente roda com a permissão de quem chama, e a RLS só
-- mostra ao aluno club_aulas com ativo = true e club_ocorrencias 'ativa'. Treino
-- feito numa aula que depois saiu da grade sumia da conta dele (e não da do admin).
-- Além disso, nada no banco conferia o teto na hora de gravar a reserva.
--
-- O que muda:
--  1. treinos_app_no_mes: contagem única, SECURITY DEFINER (não depende da RLS).
--  2. saldo_creditos_cliente usa essa contagem. O resto dela está idêntico ao que
--     estava em produção em 23/12/2026.
--  3. Trigger em club_reservas barra reserva nova (ou reativada) acima do teto.
--
-- Mesmas exceções da trava de 1 treino por dia (origem_sujeita_trava_app): admin
-- passa, e reserva vinda do app do parceiro também (o webhook/pull já confere o
-- teto em src/lib/parceiro-limite-mensal.ts). Vale para site, WhatsApp, recepção
-- e promoção da fila de espera (quem está no teto é pulado).
--
-- Idempotente. Não altera nenhuma reserva existente.
-- ============================================================================

-- 1) Treinos que consomem o pote do app no mês (Coach CT + Club da unidade).
--    Cancelado não conta. Falta não conta, exceto a de reserva do app TotalPass.
CREATE OR REPLACE FUNCTION public.treinos_app_no_mes(
  p_cliente_id uuid,
  p_tipo text,
  p_unidade_id uuid,
  p_mes integer,
  p_ano integer,
  p_ignorar_reserva_id uuid DEFAULT NULL
)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
  SELECT COUNT(*)::int FROM (
    SELECT a.id
    FROM agendamentos a
    JOIN unidades u ON u.id = a.unidade_id
    WHERE a.cliente_id = p_cliente_id
      AND a.unidade_id = p_unidade_id
      AND a.tipo_credito = p_tipo || '_' || u.slug
      AND EXTRACT(MONTH FROM a.data) = p_mes
      AND EXTRACT(YEAR FROM a.data) = p_ano
      AND a.status NOT IN ('cancelado')
      AND NOT (p_tipo IN ('wellhub','totalpass') AND a.status = 'falta')
    UNION ALL
    SELECT cr.id
    FROM club_reservas cr
    JOIN club_ocorrencias co ON co.id = cr.ocorrencia_id
    JOIN club_aulas ca ON ca.id = co.aula_id
    JOIN unidades u ON u.id = ca.unidade_id
    WHERE cr.cliente_id = p_cliente_id
      AND ca.unidade_id = p_unidade_id
      AND cr.tipo_credito IN (p_tipo || '_' || u.slug, p_tipo || '_app')
      AND EXTRACT(MONTH FROM co.data) = p_mes
      AND EXTRACT(YEAR FROM co.data) = p_ano
      AND cr.status NOT IN ('cancelado')
      AND NOT (p_tipo IN ('wellhub','totalpass') AND cr.status = 'falta' AND cr.tipo_credito <> 'totalpass_app')
      AND (p_ignorar_reserva_id IS NULL OR cr.id <> p_ignorar_reserva_id)
  ) usados
$function$;

REVOKE ALL ON FUNCTION public.treinos_app_no_mes(uuid, text, uuid, integer, integer, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.treinos_app_no_mes(uuid, text, uuid, integer, integer, uuid) TO authenticated, service_role;

-- 2) Saldo: só a contagem de v_usado do pote mensal mudou.
CREATE OR REPLACE FUNCTION public.saldo_creditos_cliente(p_cliente_id uuid, p_mes integer, p_ano integer, p_unidade_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
AS $function$
DECLARE
  resultado jsonb := '{}'::jsonb;
  r record;
  v_usado int;
  v_disponivel int;
  v_plano_ativo boolean;
  v_hoje date := CURRENT_DATE;
  v_mes_atual int := EXTRACT(MONTH FROM v_hoje)::int;
  v_ano_atual int := EXTRACT(YEAR FROM v_hoje)::int;
  v_mes_prox int := CASE WHEN v_mes_atual = 12 THEN 1 ELSE v_mes_atual + 1 END;
  v_ano_prox int := CASE WHEN v_mes_atual = 12 THEN v_ano_atual + 1 ELSE v_ano_atual END;
  v_unidade_tipo text;
  v_imp_total int; v_imp_bruto int; v_imp_usado int;
  v_imp_unidade uuid; v_imp_unidade_nome text; v_imp_nome text;
  v_av_total int; v_av_bruto int; v_av_usado int; v_av_nome text;
BEGIN
  IF (p_mes = v_mes_atual AND p_ano = v_ano_atual)
     OR (p_mes = v_mes_prox AND p_ano = v_ano_prox) THEN
    PERFORM garantir_creditos_cliente(p_cliente_id, p_mes, p_ano);
  END IF;

  FOR r IN
    SELECT cc.tipo, cc.unidade_id, cc.total, u.slug AS unidade_slug, u.nome AS unidade_nome
    FROM cliente_creditos cc
    JOIN unidades u ON u.id = cc.unidade_id
    WHERE cc.cliente_id = p_cliente_id
      AND cc.mes = p_mes AND cc.ano = p_ano
      AND (p_unidade_id IS NULL OR cc.unidade_id = p_unidade_id)
  LOOP
    SELECT EXISTS (
      SELECT 1 FROM cliente_planos cp
      JOIN planos_disponiveis pd ON pd.id = cp.plano_id
      WHERE cp.cliente_id = p_cliente_id AND cp.ativo = true
        AND pd.tipo = r.tipo AND pd.unidade_id = r.unidade_id
    ) INTO v_plano_ativo;
    IF NOT v_plano_ativo THEN CONTINUE; END IF;

    v_usado := public.treinos_app_no_mes(p_cliente_id, r.tipo, r.unidade_id, p_mes, p_ano);

    v_disponivel := GREATEST(0, r.total - v_usado);
    resultado := resultado || jsonb_build_object(
      r.tipo || '_' || r.unidade_slug,
      jsonb_build_object('total', r.total, 'usado', v_usado, 'disponivel', v_disponivel,
        'tipo_plano', r.tipo, 'unidade_id', r.unidade_id, 'unidade_nome', r.unidade_nome));
  END LOOP;

  IF p_unidade_id IS NOT NULL THEN
    SELECT tipo INTO v_unidade_tipo FROM unidades WHERE id = p_unidade_id;
  ELSE
    v_unidade_tipo := NULL;
  END IF;

  -- Avulso importado (migração): usado = usado. Sem contar reserva.
  IF p_unidade_id IS NULL OR v_unidade_tipo = 'club' THEN
    SELECT COUNT(*),
      COUNT(*) FILTER (WHERE ca.usado = false AND ca.validade >= CURRENT_DATE),
      COUNT(*) FILTER (WHERE ca.usado = true),
      CASE WHEN COUNT(DISTINCT ca.observacao) = 1
           THEN regexp_replace(MAX(ca.observacao), '^Migração[^A-Za-z0-9]*', '')
           ELSE NULL END
    INTO v_imp_total, v_imp_bruto, v_imp_usado, v_imp_nome
    FROM creditos_avulsos ca
    WHERE ca.cliente_id = p_cliente_id AND ca.observacao LIKE 'Migração%';

    IF v_imp_total > 0 THEN
      IF p_unidade_id IS NOT NULL THEN
        v_imp_unidade := p_unidade_id;
      ELSE
        SELECT ca.unidade_id INTO v_imp_unidade
        FROM creditos_avulsos ca
        WHERE ca.cliente_id = p_cliente_id AND ca.observacao LIKE 'Migração%'
        ORDER BY ca.unidade_id LIMIT 1;
      END IF;
      SELECT nome INTO v_imp_unidade_nome FROM unidades WHERE id = v_imp_unidade;

      resultado := resultado || jsonb_build_object('avulso_importado',
        jsonb_build_object('total', v_imp_total, 'usado', v_imp_usado,
          'disponivel', v_imp_bruto, 'tipo_plano', 'avulso',
          'nome_pacote', COALESCE(NULLIF(TRIM(v_imp_nome), ''), 'Avulso'),
          'unidade_id', v_imp_unidade, 'unidade_nome', v_imp_unidade_nome));
    END IF;
  END IF;

  -- Avulso por unidade. No CT (tipo 'ct') só conta credito_coach: crédito de
  -- treino é walk-in e nunca vale para agendar Coach CT.
  FOR r IN
    SELECT ca.unidade_id, u.slug AS unidade_slug, u.nome AS unidade_nome,
      COUNT(*) FILTER (WHERE ca.usado = false AND ca.validade >= CURRENT_DATE) AS disponivel_bruto,
      COUNT(*) FILTER (WHERE ca.usado = true) AS usado_marcado,
      COUNT(*) AS total,
      CASE WHEN COUNT(DISTINCT ca.observacao) = 1 THEN MAX(ca.observacao) ELSE NULL END AS nome_pacote
    FROM creditos_avulsos ca
    JOIN unidades u ON u.id = ca.unidade_id
    WHERE ca.cliente_id = p_cliente_id
      AND (ca.observacao IS NULL OR ca.observacao NOT LIKE 'Migração%')
      AND (p_unidade_id IS NULL OR ca.unidade_id = p_unidade_id)
      AND (u.tipo <> 'ct' OR ca.tipo = 'credito_coach')
    GROUP BY ca.unidade_id, u.slug, u.nome
  LOOP
    resultado := resultado || jsonb_build_object('avulso_' || r.unidade_slug,
      jsonb_build_object('total', r.total, 'usado', r.usado_marcado,
        'disponivel', r.disponivel_bruto, 'tipo_plano', 'avulso',
        'nome_pacote', COALESCE(r.nome_pacote, 'Avulso'),
        'unidade_id', r.unidade_id, 'unidade_nome', r.unidade_nome));
  END LOOP;

  -- Pote de avulso sem unidade (vale em Club e consultas gerais, nunca no Coach CT).
  IF p_unidade_id IS NULL OR v_unidade_tipo = 'club' THEN
    SELECT COUNT(*),
      COUNT(*) FILTER (WHERE ca.usado = false AND ca.validade >= CURRENT_DATE),
      COUNT(*) FILTER (WHERE ca.usado = true),
      CASE WHEN COUNT(DISTINCT ca.observacao) = 1 THEN MAX(ca.observacao) ELSE NULL END
    INTO v_av_total, v_av_bruto, v_av_usado, v_av_nome
    FROM creditos_avulsos ca
    WHERE ca.cliente_id = p_cliente_id
      AND ca.unidade_id IS NULL
      AND (ca.observacao IS NULL OR ca.observacao NOT LIKE 'Migração%');

    IF v_av_total > 0 THEN
      resultado := resultado || jsonb_build_object('avulso',
        jsonb_build_object('total', v_av_total, 'usado', v_av_usado,
          'disponivel', v_av_bruto, 'tipo_plano', 'avulso',
          'nome_pacote', COALESCE(v_av_nome, 'Avulso'),
          'unidade_id', null, 'unidade_nome', 'Todas as unidades'));
    END IF;
  END IF;

  -- Planos acumulativos (Coach CT Pro): a conta é a janela do plano, e só entram
  -- os agendamentos criados a partir de cp.contar_desde (marco da compra).
  FOR r IN
    SELECT pd.id AS plano_id, pd.tipo AS plano_tipo, pd.total_creditos,
      pd.unidade_id, u.slug AS unidade_slug, u.nome AS unidade_nome,
      cp.inicio, cp.fim, cp.contar_desde
    FROM cliente_planos cp
    JOIN planos_disponiveis pd ON pd.id = cp.plano_id
    JOIN unidades u ON u.id = pd.unidade_id
    WHERE cp.cliente_id = p_cliente_id AND cp.ativo = true
      AND pd.creditos_acumulativos = true AND pd.total_creditos IS NOT NULL
      AND CURRENT_DATE BETWEEN cp.inicio AND cp.fim
      AND (p_unidade_id IS NULL OR pd.unidade_id = p_unidade_id)
  LOOP
    SELECT COUNT(*) INTO v_usado
    FROM agendamentos a
    WHERE a.cliente_id = p_cliente_id
      AND a.tipo_credito = r.plano_tipo || '_' || r.unidade_slug
      AND a.unidade_id = r.unidade_id
      AND a.data BETWEEN r.inicio AND r.fim
      AND a.status NOT IN ('cancelado')
      AND (r.contar_desde IS NULL OR a.criado_em >= r.contar_desde);

    v_disponivel := GREATEST(0, r.total_creditos - v_usado);
    resultado := resultado || jsonb_build_object(
      r.plano_tipo || '_' || r.unidade_slug,
      jsonb_build_object('total', r.total_creditos, 'usado', v_usado, 'disponivel', v_disponivel,
        'tipo_plano', r.plano_tipo, 'unidade_id', r.unidade_id,
        'unidade_nome', r.unidade_nome, 'fim', r.fim));
  END LOOP;

  RETURN resultado;
END;
$function$;

-- 3) Trava do teto na gravação da reserva de Club.
CREATE OR REPLACE FUNCTION public.validar_teto_app_reserva_club()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_app     text;
  v_data    date;
  v_unidade uuid;
  v_mes     int;
  v_ano     int;
  v_teto    int;
BEGIN
  IF NEW.status = 'cancelado' THEN RETURN NEW; END IF;

  -- No UPDATE só interessa a reativação. Presença, falta e troca de horário no
  -- mesmo dia não consomem treino novo.
  IF TG_OP = 'UPDATE' AND OLD.status <> 'cancelado' THEN RETURN NEW; END IF;

  v_app := public.app_parceiro_do_credito(NEW.tipo_credito);
  IF v_app IS NULL THEN RETURN NEW; END IF;
  IF NOT public.origem_sujeita_trava_app(NEW.criado_via, NEW.via_app) THEN RETURN NEW; END IF;

  SELECT co.data, ca.unidade_id INTO v_data, v_unidade
  FROM club_ocorrencias co
  JOIN club_aulas ca ON ca.id = co.aula_id
  WHERE co.id = NEW.ocorrencia_id;
  IF v_data IS NULL THEN RETURN NEW; END IF;

  v_mes := EXTRACT(MONTH FROM v_data)::int;
  v_ano := EXTRACT(YEAR FROM v_data)::int;

  -- Duas reservas simultâneas do mesmo aluno não passam juntas pelo último crédito.
  PERFORM pg_advisory_xact_lock(hashtext('teto_app:' || NEW.cliente_id::text));

  -- Teto: pote do mês; se ainda não foi gerado, o do plano ativo; senão 12
  -- (mesmo padrão de src/lib/parceiro-limite-mensal.ts).
  SELECT COALESCE(cc.total, pd.creditos_mes) INTO v_teto
  FROM cliente_planos cp
  JOIN planos_disponiveis pd ON pd.id = cp.plano_id
  LEFT JOIN cliente_creditos cc
    ON cc.cliente_id = cp.cliente_id AND cc.tipo = pd.tipo AND cc.unidade_id = pd.unidade_id
   AND cc.mes = v_mes AND cc.ano = v_ano
  WHERE cp.cliente_id = NEW.cliente_id AND cp.ativo = true
    AND pd.tipo = v_app AND pd.unidade_id = v_unidade
  ORDER BY 1 DESC NULLS LAST
  LIMIT 1;
  IF COALESCE(v_teto, 0) <= 0 THEN v_teto := 12; END IF;

  IF public.treinos_app_no_mes(NEW.cliente_id, v_app, v_unidade, v_mes, v_ano, NEW.id) >= v_teto THEN
    RAISE EXCEPTION 'TETO_MES_APP: Você não tem saldo nesse plano para reservar essa aula.'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_validar_teto_app_reserva_club ON public.club_reservas;
CREATE TRIGGER trg_validar_teto_app_reserva_club
  BEFORE INSERT OR UPDATE ON public.club_reservas
  FOR EACH ROW EXECUTE FUNCTION public.validar_teto_app_reserva_club();
