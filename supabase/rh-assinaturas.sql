-- RH etapa 2b (03/12/2026): assinatura eletrônica simples dentro do sistema.
-- Já aplicado em produção (migration rh_assinaturas).
-- Sem policy, como as outras tabelas do RH: só as rotas /api/rh/* acessam.

-- Dados de quem assina (preenchidos pela própria pessoa na 1ª assinatura).
create table if not exists public.rh_assinantes (
  user_id uuid primary key,
  nome text not null,
  cpf text not null,
  empresa_nome text,
  empresa_cnpj text,
  atualizado_em timestamptz not null default now()
);
alter table public.rh_assinantes enable row level security;

-- Uma linha por assinatura de um documento. Guarda a foto dos dados na hora.
create table if not exists public.rh_assinaturas (
  id uuid primary key default gen_random_uuid(),
  documento_id uuid not null references public.rh_documentos(id) on delete cascade,
  papel text not null check (papel in ('empresa', 'supervisora')),
  user_id uuid not null,
  nome text not null,
  cpf text not null,
  empresa_nome text,
  empresa_cnpj text,
  ip text,
  user_agent text,
  hash_sha256 text not null,
  assinado_em timestamptz not null default now(),
  unique (documento_id, papel)
);
alter table public.rh_assinaturas enable row level security;

-- O PDF assinado aponta para o documento original de onde foi gerado.
alter table public.rh_documentos
  add column if not exists gerado_de uuid references public.rh_documentos(id) on delete set null;
