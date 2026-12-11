-- =====================================================================
-- btg-conexao.sql
-- Conexão do sistema com a API do BTG Pactual Empresas (login BTG Id,
-- Authorization Code). Guarda os tokens e o "state" do login.
--
-- Nenhuma policy de propósito: só o servidor (service_role) lê e grava.
-- Cliente logado (nem admin) não enxerga token nenhum.
-- =====================================================================

create table if not exists public.btg_conexao (
  ambiente           text primary key check (ambiente in ('sandbox','producao')),
  access_token       text not null,
  refresh_token      text not null,
  access_expira_em   timestamptz not null,
  refresh_expira_em  timestamptz not null,   -- refresh token dura 10 dias (renovável)
  escopo             text,
  conectado_por      uuid references auth.users(id),
  conectado_em       timestamptz not null default now(),
  atualizado_em      timestamptz not null default now(),
  ultimo_erro        text
);

alter table public.btg_conexao enable row level security;

-- "state" de cada tentativa de login: amarra o retorno do BTG a quem clicou em
-- Conectar e expira em 10 minutos. Uso único.
create table if not exists public.btg_oauth_estado (
  state      text primary key,
  user_id    uuid not null references auth.users(id),
  ambiente   text not null check (ambiente in ('sandbox','producao')),
  criado_em  timestamptz not null default now(),
  expira_em  timestamptz not null default now() + interval '10 minutes'
);

alter table public.btg_oauth_estado enable row level security;
