-- Running + Funcional em dois formatos (06/12/2026, pedido do Ricardo):
--   tradicional  = 20 posições, mapa de sala, reserva de lugar (sem_posicao = false)
--   estilo Hybrid = 40 vagas, sem marcar lugar               (sem_posicao = true)
-- A modalidade continua 'running_funcional' (nome, créditos, parceiros, relatórios
-- e valor do coach iguais). Só muda o caminho de vaga: com sem_posicao a aula anda
-- pelo mesmo caminho de contador do Lift / Running & Hybrid.

alter table club_aulas add column if not exists sem_posicao boolean not null default false;

-- 1) Funções que decidem "posição x contador" pelo tipo: passam a olhar a marca.
do $mig$
declare
  r record;
  d text;
begin
  for r in
    select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in (
      '_taxa_troca_opcoes','_taxa_trocar_club','opcoes_troca_cliente','trocar_aula_club',
      'trocar_aula_club_cliente','club_realocar_reservas_posicao_bloqueada',
      'processar_fila_espera_club','saude_integracoes','totalpass_slot_numbers','wellhub_slot_numbers')
  loop
    d := pg_get_functiondef(r.oid);
    if d like '%sem_posicao, false)%' then continue; end if; -- já migrada
    d := regexp_replace(d, '(\n\s+)a\.tipo,(\s*\n\s+case when a\.tipo)', '\1a.tipo, a.sem_posicao,\2', 'g');
    d := replace(d, 'a.capacidade, a.tipo, a.unidade_id', 'a.capacidade, a.tipo, a.sem_posicao, a.unidade_id');
    d := replace(d, 'ca.capacidade, ca.tipo,', 'ca.capacidade, ca.tipo, ca.sem_posicao,');
    d := regexp_replace(d, '(\m[a-z_]+)\.tipo\s*=\s*''running_funcional''',
                        '(\1.tipo = ''running_funcional'' and not coalesce(\1.sem_posicao, false))', 'g');
    execute d;
  end loop;
end $mig$;

-- 2) Trava de capacidade: aula sem posição conta vaga (capacidade − vagas_bloqueadas)
--    e nunca guarda posição, venha de onde vier a reserva.
create or replace function public.club_reservas_check_capacidade()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
DECLARE
  v_tipo          text;
  v_capacidade    int;
  v_cap_oc        int;
  v_unidade       uuid;
  v_bloqueadas    int;
  v_ocupadas      int;
  v_cap_efetiva   int;
  v_adiciona_vaga boolean;
  v_sem_posicao   boolean;
BEGIN
  IF NEW.posicao IS NOT NULL AND EXISTS (
       SELECT 1 FROM club_ocorrencias o JOIN club_aulas a ON a.id = o.aula_id
        WHERE o.id = NEW.ocorrencia_id AND a.sem_posicao) THEN
    NEW.posicao := NULL;
  END IF;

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

  SELECT a.tipo, a.capacidade, o.capacidade, a.unidade_id, COALESCE(o.vagas_bloqueadas,0), COALESCE(a.sem_posicao,false)
    INTO v_tipo, v_capacidade, v_cap_oc, v_unidade, v_bloqueadas, v_sem_posicao
  FROM club_ocorrencias o
  JOIN club_aulas a ON a.id = o.aula_id
  WHERE o.id = NEW.ocorrencia_id;

  IF v_tipo IS NULL THEN
    RETURN NEW;
  END IF;

  IF v_tipo = 'running_funcional' AND NOT v_sem_posicao THEN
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
$function$;
