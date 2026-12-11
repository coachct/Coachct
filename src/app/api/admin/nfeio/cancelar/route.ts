// src/app/api/admin/nfeio/cancelar/route.ts
//
// POST { nota_id } — só admin. Pede o cancelamento de uma nota EMITIDA na NFE.io.
// O cancelamento é assíncrono: a linha vai pra 'cancelando' e vira 'cancelada'
// quando a NFE.io confirmar (consulta na hora, depois "Atualizar status"/webhook).
// Se a prefeitura recusar, a nota volta pra 'emitida' com o motivo em mensagem_erro.

import { NextRequest, NextResponse } from 'next/server'
import { exigirAdmin, supabaseAdmin } from '@/lib/api-admin'
import { nfeioAtivo } from '@/lib/nfeio'
import { cancelarNota } from '@/lib/nfeio-emissao'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST(req: NextRequest) {
  const supabase = supabaseAdmin()
  const { erro, userId } = await exigirAdmin(req, supabase)
  if (erro) return erro

  if (!nfeioAtivo())
    return NextResponse.json({ error: 'Emissão desligada (NFEIO_ATIVO). Nada foi enviado.' }, { status: 409 })

  const body = await req.json().catch(() => ({}))
  if (!body?.nota_id) return NextResponse.json({ error: 'nota_id obrigatório' }, { status: 400 })

  const r = await cancelarNota(supabase, body.nota_id, userId)
  if (r.erro) return NextResponse.json({ error: r.erro }, { status: r.http })
  return NextResponse.json({ ok: true, status: r.status })
}
