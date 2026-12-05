-- club-trava-capacidade-running-sem-posicao.sql  (05/12/2026)
-- FURO: no Running a trava de capacidade saía cedo ("índice único protege").
-- O índice só protege reserva COM posição. Reserva Running sem posição (ex.: agendar
-- pela ficha do cliente na recepção) entrava mesmo com a aula lotada — caso real:
-- 10:30 de 05/12/2026, 20 reservas para 19 vagas (R07 bloqueada).
--
-- AJUSTE: Running COM posição segue igual (índice único). Running SEM posição passa
-- pela mesma checagem de capacidade, descontando posições bloqueadas (globais ativas
-- da unidade + pontuais da ocorrência, sem duplicar). Lift/LFG: sem mudança.
--
-- ROLLBACK: reaplicar a função de supabase/club-trava-capacidade.sql (PASSO 1).
CREATE OR REPLACE FUNCTION public.club_reservas_check_capacidade()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tipo          text;
  v_capacidade    int;
  v_cap_oc        int;
  v_unidade       uuid;
  v_bloqueadas    int;
  v_ocupadas      int;
  v_cap_efetiva   int;
  v_adiciona_vaga boolean;
BEGIN
  -- Reserva que veio do app do parceiro (Wellhub/TotalPass) já existe lá e não
  -- dá pra desfazer: entra sempre, senão a pessoa chega sem constar na lista.
  IF COALESCE(NEW.via_app, false) OR NEW.criado_via IN ('wellhub','totalpass') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_adiciona_vaga := NEW.status IN ('reservado','presente');
  ELSE
    v_adiciona_vaga := (OLD.status IS DISTINCT FROM NEW.status)
                       AND NEW.status IN ('reservado','presente')
                       AND OLD.status NOT IN ('reservado','presente');
  END IF;

  IF NOT v_adiciona_vaga THEN
    RETURN NEW;
  END IF;

  SELECT a.tipo, a.capacidade, o.capacidade, a.unidade_id, COALESCE(o.vagas_bloqueadas,0)
    INTO v_tipo, v_capacidade, v_cap_oc, v_unidade, v_bloqueadas
  FROM club_ocorrencias o
  JOIN club_aulas a ON a.id = o.aula_id
  WHERE o.id = NEW.ocorrencia_id;

  IF v_tipo IS NULL THEN
    RETURN NEW;
  END IF;

  IF v_tipo = 'running_funcional' THEN
    -- Com posição: índice único parcial já protege.
    IF NEW.posicao IS NOT NULL THEN
      RETURN NEW;
    END IF;
    v_capacidade := COALESCE(v_cap_oc, v_capacidade);
    SELECT count(*) INTO v_bloqueadas FROM (
      SELECT p.tipo || lpad(p.numero::text, 2, '0') AS pos
        FROM club_posicoes p
       WHERE p.unidade_id = v_unidade AND p.ativo AND p.bloqueado
      UNION
      SELECT b.posicao FROM club_posicoes_bloqueios_ocorrencia b
       WHERE b.ocorrencia_id = NEW.ocorrencia_id
    ) x;
  END IF;

  -- Serializa reservas simultâneas da mesma aula.
  PERFORM pg_advisory_xact_lock(hashtext('club_reservas_cap'), hashtext(NEW.ocorrencia_id::text));

  v_cap_efetiva := GREATEST(0, v_capacidade - v_bloqueadas);

  SELECT count(*) INTO v_ocupadas
  FROM club_reservas
  WHERE ocorrencia_id = NEW.ocorrencia_id
    AND status IN ('reservado','presente')
    AND id <> NEW.id;

  IF v_ocupadas + 1 > v_cap_efetiva THEN
    RAISE EXCEPTION 'AULA_LOTADA: esta aula está lotada (capacidade %, % reservas).', v_cap_efetiva, v_ocupadas
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;
