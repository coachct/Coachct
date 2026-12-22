-- ═══════════════════════════════════════════════════════════════════════════
-- CALENDÁRIO DO CELULAR (Club + Coach CT)
--
-- iPhone: o aluno assina um link secreto e as reservas entram sozinhas.
-- Android: botão por reserva (abre o Google Agenda preenchido), sem banco.
--
-- ISOLAMENTO: só objetos NOVOS. Nada aqui escreve em reserva, check-in ou
-- pagamento. Com ativo = false, só quem está em clientes_teste vê o botão.
--
-- duracao_ct_min nulo = duração do Coach CT ainda não definida pelo Ricardo:
-- o evento do CT sai só com o horário de início.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.calendario_config (
  id             int primary key default 1 check (id = 1),
  ativo          boolean not null default false,
  clientes_teste uuid[]  not null default '{}',
  duracao_ct_min int check (duracao_ct_min > 0)
);
insert into public.calendario_config (id) values (1) on conflict do nothing;

-- Sem unique em cliente_id de propósito: ao unificar cadastros, os links dos
-- dois passam pro cadastro mantido e nenhum iPhone perde a assinatura.
create table if not exists public.calendario_links (
  id         uuid primary key default gen_random_uuid(),
  token      text not null unique
             default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  cliente_id uuid not null references public.clientes(id) on delete cascade,
  criado_em  timestamptz not null default now()
);
create index if not exists idx_calendario_links_cliente on public.calendario_links (cliente_id);

-- Sem policy: cliente nenhum lê as tabelas direto, só pela função abaixo.
alter table public.calendario_config enable row level security;
alter table public.calendario_links  enable row level security;
revoke all on public.calendario_config, public.calendario_links from anon, authenticated;

create or replace function public.calendario_meu_link()
returns json
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_cli   uuid;
  v_token text;
  c       calendario_config%rowtype;
begin
  -- ClassPass é uma conta só que agenda por vários clientes: fica de fora.
  select k.id into v_cli from clientes k
   where k.user_id = auth.uid() and coalesce(k.is_classpass, false) = false;
  select * into c from calendario_config where id = 1;
  if v_cli is null or not (c.ativo or v_cli = any(c.clientes_teste)) then
    return json_build_object('ativo', false);
  end if;

  select l.token into v_token from calendario_links l
   where l.cliente_id = v_cli order by l.criado_em limit 1;
  if v_token is null then
    insert into calendario_links (cliente_id) values (v_cli) returning token into v_token;
  end if;
  return json_build_object('ativo', true, 'token', v_token, 'duracao_ct_min', c.duracao_ct_min);
end;
$function$;
revoke all on function public.calendario_meu_link() from public, anon;
grant execute on function public.calendario_meu_link() to authenticated;
