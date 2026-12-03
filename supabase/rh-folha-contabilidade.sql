-- RH (03/12/2026): folha da contabilidade (PDF "Relação de Cálculo"), uma por competência.
-- Já aplicado em produção (migration rh_folha_contabilidade).
-- Leitura só para Ricardo e Ju (eh_rh); a gravação é feita pela rota
-- /api/rh/folha com service_role.
create table if not exists public.rh_folhas (
  id uuid primary key default gen_random_uuid(),
  competencia date not null unique,
  arquivo_path text not null,
  arquivo_nome text not null,
  total_liquido numeric,
  total_funcionarios integer,
  conferido boolean not null default false,
  guias jsonb not null default '{}'::jsonb,
  enviado_por uuid,
  criado_em timestamptz not null default now()
);
alter table public.rh_folhas enable row level security;
create policy rh_folhas_rh on public.rh_folhas for select to authenticated using ((select public.eh_rh()));

create table if not exists public.rh_folha_linhas (
  id uuid primary key default gen_random_uuid(),
  folha_id uuid not null references public.rh_folhas(id) on delete cascade,
  codigo text not null,
  nome text not null,
  cargo text,
  filial text,
  admissao date,
  demissao date,
  situacao text,
  salario_base numeric not null default 0,
  proventos numeric not null default 0,
  descontos numeric not null default 0,
  liquido numeric not null default 0,
  liquido_rescisao numeric,
  pro_labore boolean not null default false,
  funcionario_id uuid references public.funcionarios(id) on delete set null,
  unique (folha_id, codigo)
);
create index if not exists rh_folha_linhas_func_idx on public.rh_folha_linhas (funcionario_id);
alter table public.rh_folha_linhas enable row level security;
create policy rh_folha_linhas_rh on public.rh_folha_linhas for select to authenticated using ((select public.eh_rh()));
