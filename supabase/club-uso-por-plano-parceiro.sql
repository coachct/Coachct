-- Uso do Club por plano declarado (Wellhub / TotalPass): 1 linha por app + plano.
-- Conta só presença confirmada, nos p_dias dias completos até ontem, e só pelo
-- mesmo app do plano. plano = null → treinos de quem ainda não informou o plano.
create or replace function public.club_uso_por_plano_parceiro(p_dias int default 30)
returns table (app text, plano text, clientes int, treinos int)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not exists (
    select 1 from public.perfis where id = auth.uid() and role in ('admin', 'coordenadora', 'recepcao')
  ) then
    raise exception 'sem_permissao';
  end if;

  return query
  with uso as (
    select r.cliente_id,
           case when r.tipo_credito like 'wellhub%' then 'wellhub' else 'totalpass' end as app,
           count(*) as n
    from public.club_ocorrencias o
    join public.club_reservas r on r.ocorrencia_id = o.id
    where o.status = 'ativa'
      and o.data >= v_hoje - p_dias
      and o.data < v_hoje
      and r.status = 'presente'
      and r.cliente_id is not null
      and (r.tipo_credito like 'wellhub%' or r.tipo_credito like 'totalpass%')
    group by 1, 2
  )
  select uso.app, p.plano, count(*)::int, sum(uso.n)::int
  from uso
  left join public.cliente_plano_parceiro_atual p
    on p.cliente_id = uso.cliente_id and p.app = uso.app
  group by uso.app, p.plano;
end;
$$;

revoke execute on function public.club_uso_por_plano_parceiro(int) from public, anon;
grant execute on function public.club_uso_por_plano_parceiro(int) to authenticated;
