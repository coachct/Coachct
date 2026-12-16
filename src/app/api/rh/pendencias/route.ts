// Pendências do RH — só Ricardo e Ju (exigirRH). Só leitura.
import { NextRequest, NextResponse } from 'next/server'
import { exigirRH } from '@/lib/rh-docs'
import { calcularPendencias } from '@/lib/rh-pendencias'
import { pendenciasContabilidade } from '@/lib/contabilidade-conciliar'
import { DONO_USER_ID } from '@/lib/dono'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    const { erro, supabase, userId } = await exigirRH(req)
    if (erro) return erro
    const itens = await calcularPendencias(supabase)
    // Contas da contabilidade (Zen) ainda não lançadas: só no login do Ricardo (pedido dele, 16/12).
    if (userId === DONO_USER_ID) itens.push(...(await pendenciasContabilidade(supabase).catch(() => [])))
    // Sem cache: a lista muda assim que o cadastro muda (16/12: lista velha depois de trocar cargo).
    return NextResponse.json({ itens }, { headers: { 'Cache-Control': 'no-store, max-age=0' } })
  } catch (e: any) {
    console.error('[rh/pendencias]', e?.message)
    return NextResponse.json({ error: 'Não foi possível calcular as pendências.' }, { status: 500 })
  }
}
