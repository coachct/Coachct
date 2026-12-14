-- Vale-transporte combinado com cada pessoa, por dia ou por mês (14/12/2026).
-- Fica fora de coaches/funcionarios porque coaches é legível por qualquer login.
-- A folha dos funcionarios usa este valor (dias x valor) quando gerada por Ricardo ou Ju.
create table if not exists public.rh_vale_transporte (
  base text not null check (base in ('coaches', 'funcionarios')),
  pessoa_id uuid not null,
  periodicidade text not null check (periodicidade in ('dia', 'mes')),
  valor numeric(10, 2) not null check (valor > 0),
  atualizado_por uuid default auth.uid(),
  atualizado_em timestamptz not null default now(),
  primary key (base, pessoa_id)
);
alter table public.rh_vale_transporte enable row level security;
drop policy if exists rh_vale_transporte_rh on public.rh_vale_transporte;
create policy rh_vale_transporte_rh on public.rh_vale_transporte for all to authenticated
  using ((select public.eh_rh())) with check ((select public.eh_rh()));

-- Mudança de valor entra no mesmo histórico de remuneração.
create or replace function public.trg_rh_hist_vt() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    perform rh_hist_registrar(old.base, old.pessoa_id, 'vt_combinado',
      case old.periodicidade when 'dia' then 'por dia' else 'por mês' end, old.valor, null);
    return old;
  end if;
  perform rh_hist_registrar(new.base, new.pessoa_id, 'vt_combinado',
    case new.periodicidade when 'dia' then 'por dia' else 'por mês' end,
    case when tg_op = 'UPDATE' and old.periodicidade = new.periodicidade then old.valor else null end, new.valor);
  return new;
exception when others then
  return coalesce(new, old);
end;
$$;
revoke all on function public.trg_rh_hist_vt() from public, anon, authenticated;
drop trigger if exists trg_rh_hist_vt on public.rh_vale_transporte;
create trigger trg_rh_hist_vt after insert or update or delete on public.rh_vale_transporte
  for each row execute function public.trg_rh_hist_vt();
