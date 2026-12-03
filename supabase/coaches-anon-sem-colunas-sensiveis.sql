-- Aplicado em 03/12/2026 (migration coaches_anon_sem_colunas_sensiveis).
-- Quem não está logado (anon) deixa de ler cpf, email, contrato e valores dos coaches.
-- Continua lendo o que as telas públicas usam (id, nome, user_id, ativo...).
-- Quem está logado (authenticated) não muda.
-- Coluna nova em coaches NÃO fica visível para anon: se uma tela pública precisar, incluir no grant.
-- Para desfazer: grant select on public.coaches to anon;
revoke select on public.coaches from anon;
grant select (id, user_id, nome, ativo, criado_em, cargo, data_inicio_horas, genero, data_saida, data_inicio)
  on public.coaches to anon;
