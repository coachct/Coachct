-- Aplicado em 03/12/2026 (migration financeiro_anexos_bucket).
-- Boletos/contas anexados às despesas (Contas a Pagar). Privado: sem policy, só via /api/admin/financeiro/boleto.
-- O caminho do arquivo fica em despesas.anexo_url.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('financeiro-anexos', 'financeiro-anexos', false, 10485760, array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
