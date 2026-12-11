-- Rastrear entrega das respostas do Instagram.
-- Antes, o envio do Direct falhava em silêncio (console.error) e a resposta
-- ficava salva como se tivesse ido — sumia só pro cliente (caso real 11/12).
-- Agora o envio retorna sucesso/erro; se falhar, marcamos entregue=false + erro.
alter table instagram_mensagens
  add column if not exists entregue boolean not null default true,
  add column if not exists erro_envio text;
