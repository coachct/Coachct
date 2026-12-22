-- Envio de boleto ao BTG pelo "Pagamentos do dia" (22/12/2026).
-- Pix continua igual: tipo 'pix' com pix_chave. Boleto: tipo 'boleto' com linha_digitavel.
alter table public.btg_pagamentos
  add column if not exists tipo text not null default 'pix',
  add column if not exists linha_digitavel text;

alter table public.btg_pagamentos alter column pix_chave drop not null;

alter table public.btg_pagamentos drop constraint if exists btg_pagamentos_tipo_check;
alter table public.btg_pagamentos add constraint btg_pagamentos_tipo_check check (
  (tipo = 'pix' and pix_chave is not null) or (tipo = 'boleto' and linha_digitavel is not null)
);

-- O mesmo boleto não pode ter dois envios vivos, mesmo lançado em duas despesas.
create unique index if not exists btg_pagamentos_boleto_vivo_uniq
  on public.btg_pagamentos (ambiente, linha_digitavel)
  where linha_digitavel is not null and status in ('enviado', 'aprovado', 'confirmado');
