// src/app/api/admin/nfeio/emitir/route.ts
//
// POST { venda_ids: string[] } — só admin. Emite NFS-e na NFE.io para as vendas
// escolhidas na tela "Notas Fiscais" (balcão e Pagar.me desde 01/11/2026). Uma por
// vez (sem paralelo); a tela manda em lotes pequenos pra caber no tempo da função.
// As travas ficam em src/lib/nfeio-emissao.ts (mesmas da rotina automática).

import { NextRequest, NextResponse } from 'next/server'
import { exigirAdmin, supabaseAdmin } from '@/lib/api-admin'
import { nfeioAmbiente, nfeioAtivo, nfeioCompanyId } from '@/lib/nfeio'
import { emitirVenda, type ResultadoNota } from '@/lib/nfeio-emissao'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MAX_POR_CHAMADA = 5

export async function POST(req: NextRequest) {
  const supabase = supabaseAdmin()
  const { erro, userId } = await exigirAdmin(req, supabase)
  if (erro) return erro

  if (!nfeioAtivo())
    return NextResponse.json({ error: 'Emissão desligada (NFEIO_ATIVO). Nada foi enviado.' }, { status: 409 })

  const body = await req.json().catch(() => ({}))
  const ids: string[] = Array.isArray(body?.venda_ids) ? [...new Set(body.venda_ids as string[])] : []
  if (!ids.length) return NextResponse.json({ error: 'Nenhuma venda informada' }, { status: 400 })
  if (ids.length > MAX_POR_CHAMADA)
    return NextResponse.json({ error: `Máximo de ${MAX_POR_CHAMADA} vendas por chamada` }, { status: 400 })

  let companyId: string
  try {
    companyId = await nfeioCompanyId()
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Empresa não encontrada na NFE.io' }, { status: 502 })
  }
  const ambiente = nfeioAmbiente()

  const resultados: ResultadoNota[] = []
  for (const vendaId of ids) {
    resultados.push(await emitirVenda(supabase, vendaId, companyId, ambiente, userId))
  }
  return NextResponse.json({ resultados })
}
