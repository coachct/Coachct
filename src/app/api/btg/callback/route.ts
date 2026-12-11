// Retorno do login do BTG Id (URI cadastrada no app do BTG). Confere o "state",
// troca o código pelos tokens e volta para a tela de Dados bancários.
import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/api-admin'
import { podeVerRH } from '@/lib/rh'
import { concluirLogin } from '@/lib/btg'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const TELA = 'https://www.justclubct.com.br/admin/financeiro/dados-bancarios'

function voltar(resultado: 'ok' | 'erro', motivo?: string) {
  const u = new URL(TELA)
  u.searchParams.set('btg', resultado)
  if (motivo) u.searchParams.set('motivo', motivo)
  return NextResponse.redirect(u.toString(), 302)
}

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get('code')
  const state = req.nextUrl.searchParams.get('state')
  if (!code || !state) return voltar('erro', 'retorno_incompleto')

  const supabase = supabaseAdmin()
  // Uso único: apaga e devolve na mesma operação.
  const { data: est } = await supabase
    .from('btg_oauth_estado')
    .delete()
    .eq('state', state)
    .select('user_id, expira_em')
    .maybeSingle()

  if (!est) return voltar('erro', 'state_invalido')
  if (new Date(est.expira_em).getTime() < Date.now()) return voltar('erro', 'state_expirado')
  if (!podeVerRH(est.user_id)) return voltar('erro', 'sem_permissao')

  try {
    await concluirLogin(supabase, code, est.user_id)
  } catch (e) {
    console.error('[btg/callback]', e instanceof Error ? e.message : e)
    return voltar('erro', 'troca_token')
  }
  return voltar('ok')
}
