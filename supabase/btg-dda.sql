-- Boletos do DDA do BTG (21/12/2026). Espelho do que o BTG lista no DDA da empresa,
-- ligado (quando bate) à despesa do Contas a Pagar. Gravado só pelo servidor (service role).
-- A API do BTG não lista boleto pago: quando um boleto some da lista antes de expirar,
-- ele foi pago (status 'pago'); se some depois da expiração, 'expirado'.
create table if not exists btg_dda (
  id text not null,                       -- id do débito no BTG
  ambiente text not null,
  valor numeric(12,2) not null,
  vencimento date,
  expiracao date,
  linha_digitavel text,
  emissor_doc text,
  emissor_nome text,
  status_btg text,                        -- CREATED, OVERDUE, SCHEDULED, PAYMENT_PENDING_APPROVAL...
  oculto boolean not null default false,
  situacao text not null default 'aberto' check (situacao in ('aberto','pago','expirado')),
  despesa_id uuid references despesas(id) on delete set null,
  vinculo text check (vinculo in ('auto','manual')),
  visto_em timestamptz not null default now(),
  saiu_em timestamptz,
  criado_em timestamptz not null default now(),
  primary key (ambiente, id)
);
create index if not exists btg_dda_despesa on btg_dda(despesa_id);
create index if not exists btg_dda_situacao on btg_dda(situacao);

alter table btg_dda enable row level security;
drop policy if exists btg_dda_rh on btg_dda;
create policy btg_dda_rh on btg_dda for select using (eh_rh());

-- 21/12/2026: "Ciente" — boleto que não vou lançar sai do alerta do dashboard.
alter table public.btg_dda add column if not exists ciente_em timestamptz;

-- 21/12/2026: "Ciente" numa conta vencida — sai do alerta do dashboard, continua em aberto.
alter table public.despesas add column if not exists ciente_vencida_em timestamptz;
