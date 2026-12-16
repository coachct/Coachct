-- Documentos que a Contabem manda pelo portal Questor Zen, puxados pelo cron
-- /api/contabilidade/zen-sync (token do usuário em ZEN_TOKEN, só leitura no Zen).
-- Não mexe em despesas: a despesa só nasce quando alguém confere e clica "Lançar"
-- (Fase 2), e aí grava despesa_id aqui. Sem policy: só o servidor lê e grava.
create table if not exists public.contabilidade_documentos (
  id uuid primary key default gen_random_uuid(),
  zen_id text not null unique,
  -- empresa no Zen: matriz (VO), filial_2 (Pinheiros), filial_3 (Just CT)
  empresa text not null check (empresa in ('matriz', 'filial_2', 'filial_3')),
  cnpj text not null,
  titulo text not null,
  categoria text not null,
  -- pagamento = guias, boletos, DARF, recibos de NF; comunicado = circulares/publicações
  tipo text not null check (tipo in ('pagamento', 'comunicado')),
  enviado_em date not null,
  vencimento date,
  competencia text,
  enviado_por text,
  arquivo_nome text,
  -- "Id|DownloadId|DownloadFilename|ShouldToFile" do Zen, para baixar depois
  zen_download_ref text,
  -- caminho no bucket financeiro-anexos; null = ainda não baixado; '' = sem arquivo baixável
  anexo_path text,
  situacao text not null default 'novo' check (situacao in ('novo', 'lancado', 'ignorado')),
  despesa_id uuid references public.despesas(id),
  tratado_por uuid,
  tratado_em timestamptz,
  puxado_em timestamptz not null default now(),
  -- leitura da IA feita pelo cron: { nao_eh_conta, contas: [{ descricao, valor, vencimento }] }
  leitura jsonb,
  lido_em timestamptz,
  -- por que o sistema marcou lançado/ignorado sozinho (ex.: "Já estava no Contas a Pagar: ...")
  motivo text
);

create index if not exists contabilidade_documentos_fila_idx
  on public.contabilidade_documentos (tipo, situacao, enviado_em desc);

alter table public.contabilidade_documentos enable row level security;

-- Uma linha por execução do cron, para a sentinela/admin ver se parou de puxar.
create table if not exists public.contabilidade_sync_log (
  id bigint generated always as identity primary key,
  rodou_em timestamptz not null default now(),
  ok boolean not null,
  novos int not null default 0,
  pendentes_download int not null default 0,
  erro text
);

alter table public.contabilidade_sync_log enable row level security;
