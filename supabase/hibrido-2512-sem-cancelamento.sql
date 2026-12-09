-- Running & Hybrid 25/12/2026 (09:30 e 10:30): reserva SEM cancelamento e SEM troca, em
-- qualquer prazo (pedido do Ricardo 09/12/2026). Se não for, perde o crédito.
-- Vale para o cliente no site (grátis ou pagando taxa), troca de horário e bot do WhatsApp.
-- Admin, cancelamento da aula inteira e apps parceiros (domínio deles) continuam passando.

alter table public.club_ocorrencias
  add column if not exists sem_cancelamento boolean not null default false;

create or replace function public.club_trava_sem_cancelamento()
returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
begin
  if not exists (select 1 from club_ocorrencias o
                  where o.id = old.ocorrencia_id and o.sem_cancelamento) then
    return new;
  end if;
  if old.status not in ('reservado') then return new; end if;
  if exists (select 1 from perfis where id = (select auth.uid()) and role = 'admin') then
    return new;
  end if;

  -- Cancelamento pelo cliente (site, site com taxa, WhatsApp) ou troca de aula pelo cliente.
  if (new.status = 'cancelado'
        and coalesce(new.cancelado_via, '') in ('site_cliente', 'site_cliente_taxa', 'whatsapp'))
     or (new.ocorrencia_id is distinct from old.ocorrencia_id
        and coalesce(new.cancelado_via, '') not in ('admin', 'aula_cancelada')) then
    raise exception 'SEM_CANCELAMENTO: Esta aula não tem cancelamento nem troca, em nenhum prazo. Se não comparecer, o treino é perdido.'
      using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists trg_ab_club_sem_cancelamento on public.club_reservas;
create trigger trg_ab_club_sem_cancelamento
  before update of status, ocorrencia_id on public.club_reservas
  for each row execute function public.club_trava_sem_cancelamento();

update public.club_ocorrencias set sem_cancelamento = true
 where id in ('eb465a16-d6e1-404a-9103-66a0e5479de7','4f436274-d151-4792-962d-c63b94392d87');

-- Texto novo do aviso da janela só-Treino-Avulso (Ricardo, 09/12).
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
        || ', esta aula é exclusiva para reservas com o produto "Treino Avulso". Pacotes, planos e apps liberam a partir dessa data.'
    else
      'PREFERENCIA_FREQUENTES: Ops, somente clientes Just frequentes, possuem preferencia de agendamento até dia 26/11 às 12:00. Após isso, todos conseguem agendar livremente.'
  end
  from club_preferencia_janela j where j.ocorrencia_id = p_ocorrencia_id
$$;
revoke all on function public.club_preferencia_msg(uuid, text) from public, anon, authenticated;
