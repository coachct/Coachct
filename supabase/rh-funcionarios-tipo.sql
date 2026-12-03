-- RH etapa 1 (03/12/2026): separa estagiário de funcionário no cadastro CLT.
-- Antes só dava para saber pelo cargo, que é texto livre ("Estagio", "Estágio recepção"...).
-- Já aplicado em produção (migration rh_funcionarios_tipo).
alter table public.funcionarios
  add column if not exists tipo text not null default 'funcionario'
  check (tipo in ('funcionario', 'estagiario'));

update public.funcionarios
   set tipo = 'estagiario'
 where cargo ~* '^est[aá]gi';
