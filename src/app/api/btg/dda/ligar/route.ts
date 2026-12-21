// Ligação manual boleto do DDA ↔ despesa (21/12/2026). Só Ricardo e Ju.
// POST { id, despesaId }       → liga (vinculo 'manual'); se o boleto já saiu como pago, dá baixa.
// POST { id, despesaId: null } → desliga e marca para a ligação automática não religar.
import { NextRequest, NextResponse } from 'next/server'
import { exigirRH } from '@/lib/rh-docs'
import { ambienteBTG, btgDb } from '@/lib/btg'
import { hojeSP } from '@/lib/btg-pagamentos'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'

export async function POST(req: NextRequest) {
  const { erro } = await exigirRH(req)
  if (erro) return erro
  const body = await req.json().catch(() => ({}))
  const id = String(body.id || '')
  const despesaId: string | null = body.despesaId ? String(body.despesaId) : null
  if (!id) return NextResponse.json({ error: 'Boleto não informado.' }, { status: 400 })

  const supabase = btgDb()
  const amb = ambienteBTG()
  const { data: b } = await supabase.from('btg_dda').select('id, situacao').eq('ambiente', amb).eq('id', id).maybeSingle()
  if (!b) return NextResponse.json({ error: 'Boleto não encontrado.' }, { status: 404 })

  if (despesaId) {
    const { data: d } = await supabase.from('despesas').select('id').eq('id', despesaId).is('excluido_em', null).maybeSingle()
    if (!d) return NextResponse.json({ error: 'Despesa não encontrada.' }, { status: 404 })
    const { data: outro } = await supabase.from('btg_dda').select('id').eq('ambiente', amb)
      .eq('despesa_id', despesaId).neq('id', id).limit(1)
    if (outro?.length) return NextResponse.json({ error: 'Essa despesa já está ligada a outro boleto.' }, { status: 409 })
  }

  const u = await supabase.from('btg_dda').update({ despesa_id: despesaId, vinculo: 'manual' }).eq('ambiente', amb).eq('id', id)
  if (u.error) return NextResponse.json({ error: u.error.message }, { status: 500 })

  let baixa = false
  if (despesaId && b.situacao === 'pago') {
    const r = await supabase.from('despesas').update({ pago: true, pago_em: hojeSP() })
      .eq('id', despesaId).eq('pago', false).select('id')
    baixa = !!r.data?.length
  }
  return NextResponse.json({ ok: true, baixa })
}
