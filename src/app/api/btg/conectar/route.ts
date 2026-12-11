// Início do login com o BTG: cria um "state" de uso único amarrado a quem clicou
// e devolve o endereço de autorização do BTG Id. Só Ricardo e Ju.
import { NextRequest, NextResponse } from 'next/server'
import { randomBytes } from 'crypto'
import { exigirRH } from '@/lib/rh-docs'
import { ambienteBTG, btgConfigurado, btgDb, urlAutorizacao } from '@/lib/btg'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'

export async function POST(req: NextRequest) {
  const { erro, userId } = await exigirRH(req)
  if (erro) return erro
  const supabase = btgDb()
  if (!btgConfigurado()) {
    return NextResponse.json({ error: 'Credenciais do BTG ainda não cadastradas na Vercel.' }, { status: 400 })
  }

  const state = randomBytes(24).toString('hex')
  // Limpa tentativas vencidas e grava a nova.
  await supabase.from('btg_oauth_estado').delete().lt('expira_em', new Date().toISOString())
  const { error } = await supabase
    .from('btg_oauth_estado')
    .insert({ state, user_id: userId, ambiente: ambienteBTG() })
  if (error) return NextResponse.json({ error: 'Não consegui iniciar o login.' }, { status: 500 })

  return NextResponse.json({ url: urlAutorizacao(state) })
}
