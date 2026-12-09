-- Running & Hybrid de 25/12/2026 (VO, Dani) — 09:30 e 10:30. Pedido do Ricardo em 09/12/2026.
--
--   antes de 10/12 19:00 SP  ninguém reserva; o site mostra "Reservas abertas em 10/12 às 19hr"
--   10/12 19:00 → 23/12 19:00 só reserva quem tem crédito do produto "Treino Avulso"
--                            (venda do produto Treino Avulso). Pacotes, Summer Mode, Black November,
--                            Treinos Extras, Ilimitado, migrações e apps NÃO passam — no banco todos
--                            esses são tipo_credito 'avulso', por isso a trava olha o produto da venda
--                            e a reserva é amarrada a ESSE crédito (nunca o do pacote).
--   23/12 19:00 SP           a trava expira sozinha; TotalPass recebe as aulas (job 18:59 SP).
--
-- Reaproveita club_preferencia_janela (abre_em / libera_em) com a coluna nova so_treino_avulso.
-- Admin passa; recepção não; reserva que nasce no app do parceiro passa (igual à trava antiga),
-- mas a aula não está publicada no TotalPass até 23/12 e o Wellhub está desligado na VO.

-- 1) 09:15 → 09:30. A aula tem uma única ocorrência (25/12), sem reservas.
update public.club_aulas set horario = '09:30'
 where id = 'a55e3db3-1379-4b8a-9123-104e249e30b6' and horario = '09:15';

-- 2) Coluna nova
alter table public.club_preferencia_janela
  add column if not exists so_treino_avulso boolean not null default false;

-- Crédito de Treino Avulso livre do cliente (venda do produto Treino Avulso, válido, sem reserva viva).
create or replace function public.club_credito_treino_avulso_livre(p_cliente_id uuid, p_excluir_reserva uuid default null)
returns uuid
language sql stable security definer
set search_path to 'public'
as $$
  select ca.id
    from creditos_avulsos ca
    join vendas v   on v.id = ca.venda_id
    join produtos p on p.id = v.produto_id
   where ca.cliente_id = p_cliente_id
     and p.tipo = 'credito_treino' and p.subtipo = 'credito' and p.nome = 'Treino Avulso'
     and ca.usado = false
     and ca.validade >= current_date
     and v.excluido_em is null
     and not exists (select 1 from club_reservas r
                      where r.credito_avulso_id = ca.id and r.status <> 'cancelado'
                        and r.id is distinct from p_excluir_reserva)
   order by ca.validade, ca.comprado_em, ca.id
   limit 1
$$;
revoke all on function public.club_credito_treino_avulso_livre(uuid, uuid) from public, anon, authenticated;

-- 3) club_preferencia_barra: janela "só Treino Avulso" barra quem não tem esse crédito.
create or replace function public.club_preferencia_barra(p_ocorrencia_id uuid, p_cliente_id uuid)
returns boolean
language plpgsql stable security definer
set search_path to 'public'
as $$
declare
  v_j     club_preferencia_janela%rowtype;
  v_desde date;
  v_n     int;
begin
  select * into v_j from club_preferencia_janela where ocorrencia_id = p_ocorrencia_id;
  if not found or now() >= v_j.libera_em then return false; end if;

  if exists (select 1 from perfis where id = (select auth.uid()) and role = 'admin') then
    return false;
  end if;

  if p_cliente_id is null then return true; end if;

  if v_j.so_treino_avulso then
    return public.club_credito_treino_avulso_livre(p_cliente_id) is null;
  end if;

  v_desde := ((now() at time zone 'America/Sao_Paulo')::date - make_interval(months => v_j.meses))::date;

  select
    (select count(*) from club_reservas r
       join club_ocorrencias o on o.id = r.ocorrencia_id
      where r.cliente_id = p_cliente_id and r.status = 'presente'
        and r.classpass_nome is null and o.data >= v_desde)
    +
    (select count(*) from agendamentos a
      where a.cliente_id = p_cliente_id and a.status = 'realizado' and a.data >= v_desde)
  into v_n;

  return v_n < v_j.min_presencas;
end $$;
revoke all on function public.club_preferencia_barra(uuid, uuid) from public, anon, authenticated;

-- Texto das travas (data tirada da própria janela, não fixa).
create or replace function public.club_preferencia_msg(p_ocorrencia_id uuid, p_tipo text)
returns text
language sql stable security definer
set search_path to 'public'
as $$
  select case
    when p_tipo = 'fechada' then
      'PREFERENCIA_FECHADA: Reservas abertas em '
        || to_char(j.abre_em at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24"hr"')
    when j.so_treino_avulso then
      'PREFERENCIA_AVULSO: Até ' || to_char(j.libera_em at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24"hr"')
        || ', esta aula é exclusiva para quem tem Treino Avulso. Pacotes, planos e apps liberam a partir dessa data.'
    else
      'PREFERENCIA_FREQUENTES: Ops, somente clientes Just frequentes, possuem preferencia de agendamento até dia 26/11 às 12:00. Após isso, todos conseguem agendar livremente.'
  end
  from club_preferencia_janela j where j.ocorrencia_id = p_ocorrencia_id
$$;
revoke all on function public.club_preferencia_msg(uuid, text) from public, anon, authenticated;

-- 4) Trigger de reserva: mesma estrutura + na janela só-avulso amarra o crédito do Treino Avulso.
create or replace function public.club_preferencia_trava_reserva()
returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_so_avulso boolean;
  v_cred uuid;
begin
  if coalesce(new.via_app, false) or new.criado_via in ('wellhub','totalpass') then
    return new;
  end if;
  if new.status not in ('reservado','presente') then return new; end if;
  if tg_op = 'UPDATE' and old.ocorrencia_id = new.ocorrencia_id
     and old.status in ('reservado','presente') then
    return new;
  end if;
  if public.club_preferencia_fechada(new.ocorrencia_id) then
    raise exception '%', public.club_preferencia_msg(new.ocorrencia_id, 'fechada') using errcode = 'P0001';
  end if;
  if public.club_preferencia_barra(new.ocorrencia_id, new.cliente_id) then
    raise exception '%', public.club_preferencia_msg(new.ocorrencia_id, 'barra') using errcode = 'P0001';
  end if;

  -- Janela só-Treino-Avulso ativa (e não é admin, senão barra já teria liberado acima sem checar):
  select true into v_so_avulso from club_preferencia_janela j
   where j.ocorrencia_id = new.ocorrencia_id and j.so_treino_avulso and now() < j.libera_em;
  if coalesce(v_so_avulso, false)
     and not exists (select 1 from perfis where id = (select auth.uid()) and role = 'admin') then
    if coalesce(new.tipo_credito, '') <> 'avulso' then
      raise exception '%', public.club_preferencia_msg(new.ocorrencia_id, 'barra') using errcode = 'P0001';
    end if;
    perform pg_advisory_xact_lock(hashtext('cred_avulso:' || new.cliente_id::text));
    v_cred := public.club_credito_treino_avulso_livre(new.cliente_id, new.id);
    if v_cred is null then
      raise exception '%', public.club_preferencia_msg(new.ocorrencia_id, 'barra') using errcode = 'P0001';
    end if;
    new.credito_avulso_id := v_cred;  -- trg_atribuir_credito_avulso_club respeita vínculo já feito
  end if;
  return new;
end $$;

create or replace function public.club_preferencia_trava_fila()
returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
begin
  if new.ocorrencia_id is null then return new; end if;
  if public.club_preferencia_fechada(new.ocorrencia_id) then
    raise exception '%', public.club_preferencia_msg(new.ocorrencia_id, 'fechada') using errcode = 'P0001';
  end if;
  if public.club_preferencia_barra(new.ocorrencia_id, new.cliente_id) then
    raise exception '%', public.club_preferencia_msg(new.ocorrencia_id, 'barra') using errcode = 'P0001';
  end if;
  return new;
end $$;

-- A trava precisa rodar ANTES de trg_atribuir_credito_avulso_club (BEFORE triggers rodam em
-- ordem alfabética): renomeia para trg_aa_... para amarrar o crédito do Treino Avulso primeiro.
drop trigger if exists trg_club_preferencia_reserva on public.club_reservas;
drop trigger if exists trg_aa_club_preferencia_reserva on public.club_reservas;
create trigger trg_aa_club_preferencia_reserva
  before insert or update of ocorrencia_id, status on public.club_reservas
  for each row execute function public.club_preferencia_trava_reserva();

-- 5) Dados: as duas ocorrências de 25/12.
insert into public.club_preferencia_janela (ocorrencia_id, abre_em, libera_em, min_presencas, meses, so_treino_avulso) values
  ('eb465a16-d6e1-404a-9103-66a0e5479de7', '2026-12-10 19:00:00-03', '2026-12-23 19:00:00-03', 0, 0, true),
  ('4f436274-d151-4792-962d-c63b94392d87', '2026-12-10 19:00:00-03', '2026-12-23 19:00:00-03', 0, 0, true)
on conflict (ocorrencia_id) do update
  set abre_em = excluded.abre_em, libera_em = excluded.libera_em, so_treino_avulso = true;

-- Fora do TotalPass até a liberação geral (já estavam com 0).
update public.club_ocorrencias set vagas_totalpass = 0
 where id in ('eb465a16-d6e1-404a-9103-66a0e5479de7','4f436274-d151-4792-962d-c63b94392d87');

-- 23/12 18:59 SP (21:59 GMT): devolve as vagas do TotalPass a tempo do publish das 19:00.
select cron.schedule('hibrido-2512-totalpass-2312', '59 21 23 12 *', $job$
  update public.club_ocorrencias set vagas_totalpass = null
   where id in ('eb465a16-d6e1-404a-9103-66a0e5479de7','4f436274-d151-4792-962d-c63b94392d87');
  select cron.unschedule('hibrido-2512-totalpass-2312');
$job$);
