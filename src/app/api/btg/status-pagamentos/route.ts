// Baixa automática dos Pix enviados ao BTG (17/12/2026).
// GET  = cron da Vercel a cada 10 min (Bearer CRON_SECRET).
// POST = botão "Atualizar status do BTG" em Pagamentos do dia (só Ricardo e Ju).
// Consulta cada envio vivo; no CONFIRMED marca a despesa como paga.
import { NextRequest, NextResponse } from 'next/server'
import { exigirRH } from '@/lib/rh-docs'
import { btgConfigurado, btgDb, statusBTG } from '@/lib/btg'
import { atualizarStatusPagamentos } from '@/lib/btg-pagamentos'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'
export const maxDuration = 60

const CRON_SECRET = process.env.CRON_SECRET || ''

async function rodar() {
  if (!btgConfigurado()) return NextResponse.json({ ok: true, pulado: 'sem credenciais' })
  const supabase = btgDb()
  const st = await statusBTG(supabase)
  if (!st.conectado) return NextResponse.json({ ok: true, pulado: 'não conectado' })
  try {
    return NextResponse.json({ ok: true, ...(await atualizarStatusPagamentos(supabase)) })
  } catch (e) {
    return NextResponse.json({ ok: false, erro: e instanceof Error ? e.message : 'erro' }, { status: 500 })
  }
}

export async function GET(req: NextRequest) {
  if (!CRON_SECRET || req.headers.get('authorization') !== `Bearer ${CRON_SECRET}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  return rodar()
}

export async function POST(req: NextRequest) {
  const { erro } = await exigirRH(req)
  if (erro) return erro
  return rodar()
}
