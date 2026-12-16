-- Grava o IP de quem aceita o Termo de Adesão (cláusula 12.3).
-- As telas inserem direto do navegador, então o IP vem do cabeçalho da requisição.
-- O valor é sempre definido aqui, para o navegador não poder informar outro.
-- Se o IP não puder ser lido, o aceite é gravado normalmente, sem IP.
-- Só vale para aceites novos: os antigos não têm como ser recuperados.
create or replace function public.termos_aceites_grava_ip()
returns trigger
language plpgsql
set search_path to 'public'
as $$
declare
  h json;
begin
  new.ip_origem := null;
  begin
    h := nullif(current_setting('request.headers', true), '')::json;
    new.ip_origem := coalesce(
      nullif(trim(h->>'cf-connecting-ip'), ''),
      nullif(trim(split_part(h->>'x-forwarded-for', ',', 1)), '')
    );
  exception when others then
    new.ip_origem := null;
  end;
  return new;
end;
$$;

drop trigger if exists trg_termos_aceites_grava_ip on public.termos_aceites;
create trigger trg_termos_aceites_grava_ip
  before insert on public.termos_aceites
  for each row execute function public.termos_aceites_grava_ip();

-- Desfazer:
--   drop trigger if exists trg_termos_aceites_grava_ip on public.termos_aceites;
--   drop function if exists public.termos_aceites_grava_ip();
