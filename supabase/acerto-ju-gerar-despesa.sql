-- Financeiro Coordenação (acerto da Ju) — botão "Gerar despesa" (16/12/2026).
-- Lança no Contas a Pagar UMA despesa por unidade: 2% do faturamento dos apps
-- (Wellhub + TotalPass) da unidade + R$ 1.000. Vence dia 15 do mês seguinte.
-- Só o Ricardo (mesma trava da acerto_ju). Não gera duas vezes o mesmo mês.

create or replace function public.acerto_ju_gerar_despesa(p_competencia date)
returns int
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_dono constant uuid := '8865c4fe-1da3-4517-b1b4-fdf521e5dc03'; -- ricardo@justclub.com.br
  v_percentual constant numeric := 0.02;
  v_fixo_por_unidade constant numeric := 1000;
  v_comp date := date_trunc('month', p_competencia)::date;
  v_venc date := (date_trunc('month', p_competencia) + interval '1 month' + interval '14 days')::date;
  v_mes text := (array['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto',
                       'Setembro','Outubro','Novembro','Dezembro'])[extract(month from v_comp)::int]
                || '/' || extract(year from v_comp)::int;
  v_categoria uuid;
  v_qtd int;
begin
  if auth.uid() is distinct from v_dono then
    raise exception 'ACESSO_NEGADO' using errcode = '42501';
  end if;

  if exists (
    select 1 from despesas
     where origem = 'coordenacao' and competencia = v_comp and excluido_em is null
  ) then
    raise exception 'JA_GERADA';
  end if;

  select id into v_categoria from categorias_despesa where nome = 'Folha / Equipe' limit 1;

  insert into despesas (unidade_id, categoria_id, descricao, valor, competencia, vencimento,
                        pago, origem, observacao, criado_por)
  select
    x.id,
    v_categoria,
    'Coordenação Ju — ' || v_mes,
    round(x.fat * v_percentual, 2) + v_fixo_por_unidade,
    v_comp,
    v_venc,
    false,
    'coordenacao',
    '2% de R$ ' || translate(to_char(x.fat, 'FM999,999,990.00'), ',.', '.,') || ' (apps) + R$ 1.000,00 fixo',
    auth.uid()
  from (
    select u.id, coalesce(sum(r.valor), 0) as fat
      from unidades u
      left join receitas r
        on r.unidade_id = u.id
       and r.excluido_em is null
       and r.competencia = v_comp
       and r.origem in ('wellhub', 'totalpass')
     group by u.id
  ) x;

  get diagnostics v_qtd = row_count;
  return v_qtd;
end;
$function$;

revoke all on function public.acerto_ju_gerar_despesa(date) from public, anon;
grant execute on function public.acerto_ju_gerar_despesa(date) to authenticated;

-- Para a tela saber se o mês já foi lançado.
create or replace function public.acerto_ju_despesa_gerada(p_competencia date)
returns boolean
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  if auth.uid() is distinct from '8865c4fe-1da3-4517-b1b4-fdf521e5dc03'::uuid then
    raise exception 'ACESSO_NEGADO' using errcode = '42501';
  end if;
  return exists (
    select 1 from despesas
     where origem = 'coordenacao'
       and competencia = date_trunc('month', p_competencia)::date
       and excluido_em is null
  );
end;
$function$;

revoke all on function public.acerto_ju_despesa_gerada(date) from public, anon;
grant execute on function public.acerto_ju_despesa_gerada(date) to authenticated;
