-- RH etapa 2 (03/12/2026): documentos da equipe e link de envio do estagiário.
-- Já aplicado em produção (migration rh_documentos_convites).
-- Sem policy de propósito: RLS ligada e nenhum acesso direto. Tudo passa pelas
-- rotas /api/rh/*, que usam service_role e só respondem ao Ricardo e à Ju.

create table if not exists public.rh_convites (
  id uuid primary key default gen_random_uuid(),
  base text not null check (base in ('coaches', 'funcionarios')),
  pessoa_id uuid not null,
  token text not null unique,
  expira_em timestamptz not null,
  revogado boolean not null default false,
  criado_por uuid,
  criado_em timestamptz not null default now()
);
create index if not exists rh_convites_pessoa_idx on public.rh_convites (base, pessoa_id);
alter table public.rh_convites enable row level security;

create table if not exists public.rh_documentos (
  id uuid primary key default gen_random_uuid(),
  base text not null check (base in ('coaches', 'funcionarios')),
  pessoa_id uuid not null,
  tipo text not null check (tipo in ('termo_compromisso', 'documento', 'seguro', 'termo_assinado', 'outro')),
  arquivo_path text not null unique,
  arquivo_nome text not null,
  mime text,
  origem text not null check (origem in ('link', 'equipe')),
  convite_id uuid references public.rh_convites(id) on delete set null,
  enviado_por uuid,
  criado_em timestamptz not null default now()
);
create index if not exists rh_documentos_pessoa_idx on public.rh_documentos (base, pessoa_id);
alter table public.rh_documentos enable row level security;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('rh-documentos', 'rh-documentos', false, 15728640,
        array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
