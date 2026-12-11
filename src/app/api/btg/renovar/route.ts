// Cron diário: renova o acesso ao BTG para o refresh token (10 dias) nunca vencer.
// Sem conexão feita ainda, não faz nada. GET = cron da Vercel (Bearer CRON_SECRET).
import { NextRequest, NextResponse } from 'next/server'
import { ambienteBTG, btgConfigurado, btgDb, renovar } from '@/lib/btg'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'

const CRON_SECRET = process.env.CRON_SECRET || ''

export async function GET(req: NextRequest) {
  if (!CRON_SECRET || req.headers.get('authorization') !== `Bearer ${CRON_SECRET}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  if (!btgConfigurado()) return NextResponse.json({ ok: true, pulado: 'sem credenciais' })

  const supabase = btgDb()
  const { data } = await supabase
    .from('btg_conexao')
    .select('ambiente')
    .eq('ambiente', ambienteBTG())
    .maybeSingle()
  if (!data) return NextResponse.json({ ok: true, pulado: 'não conectado' })

  try {
    await renovar(supabase)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ ok: false, erro: e instanceof Error ? e.message : 'erro' }, { status: 500 })
  }
}
