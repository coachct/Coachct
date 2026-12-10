-- =====================================================================
-- dados-bancarios.sql
-- Dados bancários de coaches, funcionários e fornecedores.
-- Base para o envio de pagamentos em lote via API bancária (fase 3).
-- Aplicar no SQL Editor do Supabase.
-- =====================================================================

create table if not exists public.dados_bancarios (
  id uuid primary key default gen_random_uuid(),

  -- Titular: exatamente um dos três deve estar preenchido
  coach_id       uuid references public.coaches(id)      on delete cascade,
  funcionario_id uuid references public.funcionarios(id) on delete cascade,
  fornecedor_id  uuid references public.fornecedores(id) on delete cascade,

  -- Pix
  pix_chave text,
  pix_tipo  text check (pix_tipo in ('cpf','cnpj','email','telefone','aleatoria')),

  -- Conta bancária (necessária para a API de Folha de Pagamento do BTG)
  banco_codigo text,                 -- COMPE, 3 dígitos. Ex.: '077' Inter, '208' BTG
  banco_nome   text,
  agencia      text,
  agencia_dv   text,
  conta        text,
  conta_dv     text,
  conta_tipo   text check (conta_tipo in ('corrente','poupanca','pagamento')),

  -- Titularidade (preencher só quando a conta NÃO for da própria pessoa)
  titular_nome      text,
  titular_documento text,            -- CPF/CNPJ apenas dígitos

  ativo       boolean not null default true,
  observacao  text,
  criado_por  uuid references public.perfis(id),
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),

  -- Exatamente um titular
  constraint dados_bancarios_um_titular check (
    (coach_id is not null)::int
  + (funcionario_id is not null)::int
  + (fornecedor_id is not null)::int = 1
  ),

  -- Precisa ter ao menos uma forma de pagamento utilizável
  constraint dados_bancarios_tem_destino check (
    (pix_chave is not null and pix_tipo is not null)
    or (banco_codigo is not null and agencia is not null
        and conta is not null and conta_tipo is not null)
  )
);

comment on table public.dados_bancarios is
  'Dados bancários de beneficiários (coach, funcionário, fornecedor). Usado no envio de pagamentos em lote via API bancária.';

-- Um registro ATIVO por titular
create unique index if not exists dados_bancarios_coach_ativo_uniq
  on public.dados_bancarios (coach_id)       where ativo and coach_id is not null;
create unique index if not exists dados_bancarios_funcionario_ativo_uniq
  on public.dados_bancarios (funcionario_id) where ativo and funcionario_id is not null;
create unique index if not exists dados_bancarios_fornecedor_ativo_uniq
  on public.dados_bancarios (fornecedor_id)  where ativo and fornecedor_id is not null;

alter table public.dados_bancarios enable row level security;

drop policy if exists fin_equipe_all on public.dados_bancarios;
create policy fin_equipe_all on public.dados_bancarios
  for all
  using (
    exists (
      select 1 from perfis
      where perfis.id = auth.uid()
        and perfis.role = any (array['admin'::text, 'coordenadora'::text])
    )
  )
  with check (
    exists (
      select 1 from perfis
      where perfis.id = auth.uid()
        and perfis.role = any (array['admin'::text, 'coordenadora'::text])
    )
  );
