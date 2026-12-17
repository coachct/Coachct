-- Registro de cada pagamento enviado ao BTG pela tela "Pagamentos do dia".
-- Não altera despesas: a despesa só vira "paga" quando o BTG confirmar (etapa
-- seguinte). Sem policy: só o servidor (service_role) lê e grava.
create table if not exists public.btg_pagamentos (
  id uuid primary key default gen_random_uuid(),
  ambiente text not null check (ambiente in ('sandbox', 'producao')),
  despesa_id uuid not null references public.despesas(id),
  external_id uuid not null unique,
  valor numeric(12, 2) not null,
  beneficiario_nome text not null,
  pix_chave text not null,
  data_pagamento date not null,
  -- enviado = BTG recebeu e aguarda aprovação no app; recusado = BTG devolveu erro.
  status text not null default 'enviado'
    check (status in ('enviado', 'recusado', 'aprovado', 'confirmado', 'falhou', 'cancelado')),
  batch_id text,
  payment_id text,
  http_status int,
  resposta jsonb,
  erro text,
  enviado_por uuid not null,
  enviado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- Trava contra pagar duas vezes: uma despesa só pode ter um envio "vivo" por ambiente.
create unique index if not exists btg_pagamentos_despesa_viva_uniq
  on public.btg_pagamentos (ambiente, despesa_id)
  where status in ('enviado', 'aprovado', 'confirmado');

create index if not exists btg_pagamentos_data_idx on public.btg_pagamentos (ambiente, data_pagamento);

alter table public.btg_pagamentos enable row level security;

-- 17/12/2026: status cru do BTG (CREATED, CONFIRMED, FAILED...) e hora da última consulta.
-- A rotina /api/btg/status-pagamentos consulta os envios vivos e dá baixa na despesa no CONFIRMED.
alter table public.btg_pagamentos add column if not exists btg_status text,
  add column if not exists consultado_em timestamptz;
