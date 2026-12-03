import { DONO_USER_ID } from '@/lib/dono'

// Quem enxerga a área de RH: por ora só o Ricardo e a Ju (decisão de 03/12/2026).
// Os outros logins de admin/coordenadora abrem o /admin mas não veem o grupo RH.
// Isto esconde o menu e as telas; as tabelas de base (coaches, funcionarios)
// continuam com a RLS que já tinham.
const JU_USER_ID = '5e01a3a4-f426-4824-8776-450d3bcf6d78'

export const RH_USER_IDS = [DONO_USER_ID, JU_USER_ID]

// Quem assina o quê (decisão de 03/12/2026): o Ricardo assina pela empresa;
// a Ju assina como supervisora, quando precisar.
export type PapelAssinatura = 'empresa' | 'supervisora'
export function papelAssinatura(userId?: string | null): PapelAssinatura | null {
  if (userId === DONO_USER_ID) return 'empresa'
  if (userId === JU_USER_ID) return 'supervisora'
  return null
}

export function podeVerRH(userId?: string | null): boolean {
  return !!userId && RH_USER_IDS.includes(userId)
}
