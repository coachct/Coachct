-- ============================================================================
-- Emissão automática de NFS-e das vendas do Pagar.me (site + multas + taxas)
-- Dezembro/2026: o app NFe.io do Hub do Pagar.me saiu do ar (webhook desativado
-- em 05/11/2026), então o nosso sistema assume. Rotina: /api/nfeio/automatico.
--
--   * Chave liga/desliga em nfeio_auto_config. Nasce DESLIGADA.
--   * Ao ligar, "desde" = agora: atrasada NUNCA sai sozinha, só pela tela.
--   * PIX do site é opção à parte (incluir_pix): o app antigo só emitia cartão.
--   * Venda Pagar.me antes de 01/11/2026 fica fora (já tratada pelo app antigo).
--
-- Rollback: desligar a chave; tirar o cron do vercel.json;
--   DROP FUNCTION public.nfeio_auto_fila(int); DROP TABLE public.nfeio_auto_config;
--   ALTER TABLE public.notas_fiscais DROP COLUMN pagarme_order_id;
--   e recriar notas_fiscais_vendas de supabase/notas-fiscais.sql.
-- ============================================================================

-- Preenchido = nota de venda do Pagar.me (serve pra achar estorno). Nulo = balcão.
ALTER TABLE public.notas_fiscais ADD COLUMN IF NOT EXISTS pagarme_order_id text;
CREATE INDEX IF NOT EXISTS notas_fiscais_order_idx
  ON public.notas_fiscais (pagarme_order_id) WHERE pagarme_order_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.nfeio_auto_config (
  id               boolean PRIMARY KEY DEFAULT true CHECK (id),
  ativo            boolean NOT NULL DEFAULT false,
  incluir_pix      boolean NOT NULL DEFAULT false,
  desde            timestamptz,
  pix_desde        timestamptz,
  ultima_execucao  timestamptz,
  ultimo_resumo    jsonb,
  atualizado_em    timestamptz NOT NULL DEFAULT now(),
  atualizado_por   uuid
);
INSERT INTO public.nfeio_auto_config (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

-- Ligou (ou religou) = conta a partir de agora. O navegador não escolhe a data.
CREATE OR REPLACE FUNCTION public.nfeio_auto_config_touch()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.desde := OLD.desde;
  NEW.pix_desde := OLD.pix_desde;
  IF NEW.ativo AND NOT OLD.ativo THEN NEW.desde := now(); END IF;
  IF NEW.incluir_pix AND NOT OLD.incluir_pix THEN NEW.pix_desde := now(); END IF;
  IF NEW.ativo IS DISTINCT FROM OLD.ativo OR NEW.incluir_pix IS DISTINCT FROM OLD.incluir_pix THEN
    NEW.atualizado_em := now();
    NEW.atualizado_por := auth.uid();
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS nfeio_auto_config_touch ON public.nfeio_auto_config;
CREATE TRIGGER nfeio_auto_config_touch BEFORE UPDATE ON public.nfeio_auto_config
  FOR EACH ROW EXECUTE FUNCTION public.nfeio_auto_config_touch();

REVOKE ALL ON public.nfeio_auto_config FROM anon, authenticated;
GRANT SELECT ON public.nfeio_auto_config TO authenticated;
GRANT UPDATE (ativo, incluir_pix) ON public.nfeio_auto_config TO authenticated;
GRANT SELECT, UPDATE ON public.nfeio_auto_config TO service_role;
ALTER TABLE public.nfeio_auto_config ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS nfeio_auto_admin_select ON public.nfeio_auto_config;
CREATE POLICY nfeio_auto_admin_select ON public.nfeio_auto_config FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.perfis p WHERE p.id = auth.uid() AND p.role = 'admin'));
DROP POLICY IF EXISTS nfeio_auto_admin_update ON public.nfeio_auto_config;
CREATE POLICY nfeio_auto_admin_update ON public.nfeio_auto_config FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.perfis p WHERE p.id = auth.uid() AND p.role = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.perfis p WHERE p.id = auth.uid() AND p.role = 'admin'));

-- Fila da rotina: vendas Pagar.me desde que a chave foi ligada, sem nenhuma linha
-- de nota (erro e cancelada não voltam sozinhas). Passou de 7 dias, só pela tela.
-- Desligada, devolve as últimas 24h: é o que a simulação mostra, nada é emitido.
CREATE OR REPLACE FUNCTION public.nfeio_auto_fila(p_limite int DEFAULT 100)
RETURNS TABLE (venda_id uuid, vendido_em timestamptz, cliente_nome text, valor numeric, forma_pagamento text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT v.id, v.vendido_em, c.nome, v.valor_total, v.forma_pagamento
  FROM vendas v
  CROSS JOIN nfeio_auto_config cfg
  JOIN clientes c ON c.id = v.cliente_id
  WHERE v.excluido_em IS NULL
    AND v.valor_total > 0
    AND coalesce(v.forma_pagamento, '') <> 'cortesia'
    AND v.vendido_em >= CASE WHEN cfg.ativo THEN greatest(cfg.desde, now() - interval '7 days')
                             ELSE now() - interval '24 hours' END
    AND (coalesce(v.forma_pagamento, '') <> 'pix'
         OR (cfg.incluir_pix AND (NOT cfg.ativo OR v.vendido_em >= cfg.pix_desde)))
    AND (coalesce(v.observacao, '') ~ 'order_id or_'
         OR EXISTS (SELECT 1 FROM pagamentos_pendentes pp WHERE pp.venda_id = v.id))
    AND NOT EXISTS (SELECT 1 FROM notas_fiscais n WHERE n.venda_id = v.id AND n.ambiente = 'producao')
  ORDER BY v.vendido_em
  LIMIT p_limite
$$;
REVOKE ALL ON FUNCTION public.nfeio_auto_fila(int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nfeio_auto_fila(int) TO service_role;

-- Lista da tela: ganha a coluna "origem" (balcao | site | multa) e passa a trazer
-- as vendas do Pagar.me de 01/11/2026 em diante.
DROP FUNCTION IF EXISTS public.notas_fiscais_vendas(date, date, uuid);
CREATE FUNCTION public.notas_fiscais_vendas(p_inicio date, p_fim date, p_unidade uuid DEFAULT NULL)
RETURNS TABLE (
  venda_id uuid, vendido_em timestamptz, unidade_id uuid, unidade_nome text,
  cliente_id uuid, cliente_nome text, cpf_mascarado text, tem_cpf boolean, tem_email boolean,
  produto_id uuid, produto_nome text, valor numeric, forma_pagamento text,
  nota_id uuid, nota_status text, nota_ambiente text, numero_nota text, pdf_url text,
  mensagem_erro text, origem text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM perfis p WHERE p.id = auth.uid() AND p.role = 'admin') THEN
    RAISE EXCEPTION 'acesso_negado';
  END IF;

  RETURN QUERY
  SELECT
    v.id, v.vendido_em, v.unidade_id, u.nome, c.id, c.nome,
    CASE WHEN length(regexp_replace(coalesce(c.cpf, ''), '\D', '', 'g')) = 11
         THEN '***.' || substr(regexp_replace(c.cpf, '\D', '', 'g'), 4, 3) || '.***-**'
         ELSE NULL END,
    length(regexp_replace(coalesce(c.cpf, ''), '\D', '', 'g')) = 11,
    coalesce(trim(c.email), '') LIKE '%_@_%.%',
    v.produto_id, pr.nome, v.valor_total, v.forma_pagamento,
    nf.id, nf.status, nf.ambiente, nf.numero_nota, nf.pdf_url, nf.mensagem_erro,
    o.origem
  FROM vendas v
  LEFT JOIN unidades u  ON u.id  = v.unidade_id
  LEFT JOIN clientes c  ON c.id  = v.cliente_id
  LEFT JOIN produtos pr ON pr.id = v.produto_id
  CROSS JOIN LATERAL (
    SELECT CASE
      WHEN EXISTS (SELECT 1 FROM pagamentos_pendentes pp WHERE pp.venda_id = v.id) THEN 'site'
      WHEN coalesce(v.observacao, '') ~ 'order_id or_' THEN 'multa'
      ELSE 'balcao' END AS origem
  ) o
  LEFT JOIN LATERAL (
    SELECT n.id, n.status, n.ambiente, n.numero_nota, n.pdf_url, n.mensagem_erro
    FROM notas_fiscais n
    WHERE n.venda_id = v.id
    ORDER BY (n.status <> 'cancelada') DESC, n.created_at DESC
    LIMIT 1
  ) nf ON true
  WHERE v.excluido_em IS NULL
    AND v.valor_total > 0
    AND coalesce(v.forma_pagamento, '') <> 'cortesia'
    AND (v.vendido_em AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN p_inicio AND p_fim
    AND (p_unidade IS NULL OR v.unidade_id = p_unidade)
    AND (o.origem = 'balcao' OR v.vendido_em >= '2026-11-01 00:00:00-03'::timestamptz)
  ORDER BY v.vendido_em DESC;
END $$;
REVOKE ALL ON FUNCTION public.notas_fiscais_vendas(date, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.notas_fiscais_vendas(date, date, uuid) TO authenticated, service_role;
