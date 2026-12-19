-- Contato de emergência do coach/estagiário (19/12/2026), editado em Coaches › Gerenciar.
-- Fica fora de coaches porque coaches é legível por qualquer login.
-- Acesso espelhado de coach_unidades (admin + coordenadora ativos).
create table if not exists public.coach_contato_emergencia (
  coach_id uuid primary key references public.coaches(id) on delete cascade,
  nome text,
  telefone text,
  atualizado_por uuid default auth.uid(),
  atualizado_em timestamptz not null default now()
);
alter table public.coach_contato_emergencia enable row level security;
revoke all on public.coach_contato_emergencia from anon;
drop policy if exists admin_coordenadora_coach_contato_emergencia on public.coach_contato_emergencia;
create policy admin_coordenadora_coach_contato_emergencia on public.coach_contato_emergencia
  for all to authenticated
  using (
    exists (
      select 1 from public.perfis
      where perfis.id = (select auth.uid())
        and perfis.role = any (array['admin'::text, 'coordenadora'::text])
        and perfis.ativo = true
    )
  )
  with check (
    exists (
      select 1 from public.perfis
      where perfis.id = (select auth.uid())
        and perfis.role = any (array['admin'::text, 'coordenadora'::text])
        and perfis.ativo = true
    )
  );
