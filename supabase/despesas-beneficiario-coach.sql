-- 22/12/2026: coach que recebe uma despesa avulsa (ex.: recesso), escolhido em Pagamentos do dia.
-- Separado de coach_pagamento_id, que é do fechamento mensal.
alter table public.despesas add column if not exists beneficiario_coach_id uuid references public.coaches(id) on delete set null;
create index if not exists despesas_beneficiario_coach_idx on public.despesas (beneficiario_coach_id) where beneficiario_coach_id is not null;
