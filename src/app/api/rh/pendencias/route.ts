// Pendências do RH — só Ricardo e Ju (exigirRH). Só leitura.
import { NextRequest, NextResponse } from 'next/server'
import { exigirRH } from '@/lib/rh-docs'
import { calcularPendencias } from '@/lib/rh-pendencias'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    const { erro, supabase } = await exigirRH(req)
    if (erro) return erro
    const itens = await calcularPendencias(supabase)
    return NextResponse.json({ itens })
  } catch (e: any) {
    console.error('[rh/pendencias]', e?.message)
    return NextResponse.json({ error: 'Não foi possível calcular as pendências.' }, { status: 500 })
  }
}
