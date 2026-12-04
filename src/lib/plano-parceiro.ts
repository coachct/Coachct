// Plano que o cliente declara ter no app parceiro (Wellhub / TotalPass).
// Os apps não repassam essa informação: o cliente marca uma vez no site
// (ativação do plano ou reserva) e fica gravado em cliente_plano_parceiro.

export type AppParceiro = 'wellhub' | 'totalpass'
export type OrigemPlanoParceiro = 'reserva_ct' | 'reserva_club' | 'ativacao'

// Mesma lista da constraint do banco (supabase/cliente-plano-parceiro.sql).
export const PLANOS_PARCEIRO: Record<AppParceiro, string[]> = {
  wellhub: ['Gold', 'Gold+', 'Platinum', 'Diamond'],
  totalpass: ['TP3', 'TP4', 'TP5', 'TP6'],
}

export const NOME_APP_PARCEIRO: Record<AppParceiro, string> = {
  wellhub: 'Wellhub',
  totalpass: 'TotalPass',
}

/** 'wellhub_just_ct' → 'wellhub'; crédito que não é de app parceiro → null. */
export function appDoTipoCredito(tipoCredito: string | null | undefined): AppParceiro | null {
  const t = String(tipoCredito || '').toLowerCase()
  if (t.startsWith('wellhub')) return 'wellhub'
  if (t.startsWith('totalpass')) return 'totalpass'
  return null
}

/**
 * Apps em que o cliente já informou o plano. Devolve null se a consulta falhar:
 * nesse caso quem chama NÃO pergunta (a coleta nunca pode travar a reserva).
 */
export async function appsComPlanoInformado(supabase: any, clienteId: string): Promise<AppParceiro[] | null> {
  try {
    const { data, error } = await supabase.from('cliente_plano_parceiro').select('app').eq('cliente_id', clienteId)
    if (error) return null
    return Array.from(new Set((data || []).map((r: any) => r.app))) as AppParceiro[]
  } catch {
    return null
  }
}

/** Grava a resposta. Devolve false se falhar; quem chama segue o fluxo do mesmo jeito. */
export async function gravarPlanoParceiro(
  supabase: any,
  p: { clienteId: string; app: AppParceiro; plano: string; origem: OrigemPlanoParceiro; unidadeId?: string | null },
): Promise<boolean> {
  try {
    const { error } = await supabase.from('cliente_plano_parceiro').insert({
      cliente_id: p.clienteId,
      app: p.app,
      plano: p.plano,
      origem: p.origem,
      unidade_id: p.unidadeId || null,
    })
    if (error) { console.error('plano parceiro não gravado', error); return false }
    return true
  } catch (e) {
    console.error('plano parceiro não gravado', e)
    return false
  }
}
