// "Ciente" num boleto do DDA (21/12/2026): sai do alerta do dashboard sem precisar
// lançar despesa. Continua na lista, marcado. Só Ricardo e Ju.
// POST { id, ciente: true|false }
import { NextRequest, NextResponse } from 'next/server'
import { exigirRH } from '@/lib/rh-docs'
import { ambienteBTG, btgDb } from '@/lib/btg'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'

export async function POST(req: NextRequest) {
  const { erro } = await exigirRH(req)
  if (erro) return erro
  const body = await req.json().catch(() => ({}))
  const id = String(body.id || '')
  if (!id) return NextResponse.json({ error: 'Boleto não informado.' }, { status: 400 })

  const supabase = btgDb()
  const u = await supabase.from('btg_dda')
    .update({ ciente_em: body.ciente === false ? null : new Date().toISOString() })
    .eq('ambiente', ambienteBTG()).eq('id', id).select('id')
  if (u.error) return NextResponse.json({ error: u.error.message }, { status: 500 })
  if (!u.data?.length) return NextResponse.json({ error: 'Boleto não encontrado.' }, { status: 404 })
  return NextResponse.json({ ok: true })
}
