-- Plano Ilimitado JustClub: crédito do plano não paga aula com data DEPOIS do
-- fim do plano (validade do último lote).
--
-- Por quê: a reserva só confere se o crédito vale NO DIA EM QUE O CLIENTE
-- RESERVA. Com sobra no último lote, dava pra reservar aula até a janela de
-- agendamento alcançar (uns 13 dias) depois do plano ter acabado.
--
-- O que NÃO muda: reservar para depois da renovação, dentro do plano, segue
-- liberado (crédito do ciclo atual paga aula do ciclo seguinte).
--
-- Vale para qualquer origem (site, recepção, admin, fila) — é regra do produto,
-- igual à ILIMITADO_1_POR_AULA. Gatilho separado: não toca nas funções de
-- atribuição/consumo de crédito que já existem.

-- Fim do plano do cliente = validade do último lote que ele ainda vai receber.
--   assinatura ativa:    proxima_renovacao + 30 dias por renovação restante
--   assinatura encerrada: proxima_renovacao (fim do último lote entregue)
-- Com mais de uma assinatura (recompra), vale a que acaba por último.
CREATE OR REPLACE FUNCTION public.ilimitado_club_fim_plano(p_cliente_id uuid)
 RETURNS date
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT max(CASE WHEN a.ativa
                  THEN a.proxima_renovacao + 30 * a.renovacoes_restantes
                  ELSE a.proxima_renovacao END)
  FROM assinaturas_ilimitado_club a
  WHERE a.cliente_id = p_cliente_id;
$function$;

CREATE OR REPLACE FUNCTION public.club_ilimitado_trava_fim_plano()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_fim   date;
  v_data  date;
  v_outro uuid;
BEGIN
  IF NEW.status = 'cancelado' OR NEW.credito_avulso_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Só reserva nova: insert, troca de aula ou reativação de cancelada.
  IF TG_OP = 'UPDATE'
     AND OLD.ocorrencia_id = NEW.ocorrencia_id
     AND OLD.status <> 'cancelado' THEN
    RETURN NEW;
  END IF;

  BEGIN
    -- O crédito vinculado é do plano ilimitado?
    IF NOT EXISTS (
      SELECT 1 FROM creditos_avulsos ca
      JOIN produtos p ON p.nome = ca.observacao AND p.subtipo = 'ilimitado_club'
      WHERE ca.id = NEW.credito_avulso_id
    ) THEN
      RETURN NEW;
    END IF;

    v_fim := public.ilimitado_club_fim_plano(NEW.cliente_id);
    IF v_fim IS NULL THEN RETURN NEW; END IF;   -- crédito sem assinatura: sem trava

    SELECT co.data INTO v_data FROM club_ocorrencias co WHERE co.id = NEW.ocorrencia_id;
    IF v_data IS NULL OR v_data <= v_fim THEN
      RETURN NEW;
    END IF;

    -- Aula depois do fim do plano. Se o cliente tem crédito COMPRADO (pacote)
    -- no mesmo pote, a reserva usa esse em vez do ilimitado.
    IF NEW.tipo_credito = 'avulso' THEN
      SELECT ca.id INTO v_outro
      FROM creditos_avulsos ca
      WHERE ca.cliente_id = NEW.cliente_id
        AND ca.unidade_id IS NULL
        AND ca.usado = false
        AND ca.validade >= CURRENT_DATE
        AND (ca.observacao IS NULL OR ca.observacao NOT LIKE 'Migração%')
        AND NOT EXISTS (SELECT 1 FROM produtos p
                        WHERE p.nome = ca.observacao AND p.subtipo = 'ilimitado_club')
        AND NOT EXISTS (SELECT 1 FROM club_reservas cr2
                        WHERE cr2.credito_avulso_id = ca.id
                          AND cr2.status <> 'cancelado'
                          AND cr2.id <> NEW.id)
      ORDER BY ca.validade ASC, ca.comprado_em ASC, ca.id ASC
      LIMIT 1;

      IF v_outro IS NOT NULL THEN
        NEW.credito_avulso_id := v_outro;
        RETURN NEW;
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RETURN NEW;  -- falha inesperada na conferência nunca derruba a reserva
  END;

  RAISE EXCEPTION 'ILIMITADO_FIM_PLANO: seu plano ilimitado vale até % e esta aula é depois dessa data.',
    to_char(v_fim, 'DD/MM/YYYY')
    USING ERRCODE = 'P0001';
END;
$function$;

-- Nome depois de trg_atribuir_credito_avulso_club (ordem alfabética): roda já
-- com o crédito vinculado.
DROP TRIGGER IF EXISTS trg_club_ilimitado_fim_plano ON public.club_reservas;
CREATE TRIGGER trg_club_ilimitado_fim_plano
  BEFORE INSERT OR UPDATE OF ocorrencia_id, status ON public.club_reservas
  FOR EACH ROW EXECUTE FUNCTION club_ilimitado_trava_fim_plano();
