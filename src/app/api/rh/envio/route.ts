// Link público de envio de documentos do estagiário. Sem login: o token do link
// é a credencial (32 hex aleatórios, validade de 30 dias, gerado no RH).
//
// POST { token, acao }:
//   'ver'       primeiro nome + o que já foi enviado + se o termo assinado já voltou
//   'iniciar'   prepara o upload direto pro Storage
//   'confirmar' registra o arquivo enviado
//   'baixar'    URL temporária do termo assinado (único arquivo que o link devolve)
import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/api-admin'
import { RH_BUCKET, TIPOS_ESTAGIARIO, pessoaExiste, iniciarUpload, confirmarUpload, type Base } from '@/lib/rh-docs'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const invalido = () => NextResponse.json({ error: 'Link inválido ou expirado.' }, { status: 404 })

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({} as any))
    const token = String(body.token || '').trim()
    if (!/^[0-9a-f]{32}$/i.test(token)) return invalido()

    const supabase = supabaseAdmin()
    const { data: convite } = await supabase
      .from('rh_convites')
      .select('id, base, pessoa_id, expira_em, revogado')
      .eq('token', token)
      .maybeSingle()
    if (!convite || convite.revogado || new Date(convite.expira_em).getTime() < Date.now()) return invalido()

    const base = convite.base as Base
    const pessoaId = convite.pessoa_id as string
    const acao = String(body.acao || '')

    if (acao === 'ver') {
      const pessoa = await pessoaExiste(supabase, base, pessoaId)
      if (!pessoa) return invalido()
      const { data: docs } = await supabase
        .from('rh_documentos')
        .select('tipo, arquivo_nome, criado_em')
        .eq('base', base).eq('pessoa_id', pessoaId)
        .order('criado_em', { ascending: false })
      const lista = docs || []
      return NextResponse.json({
        nome: String(pessoa.nome || '').trim().split(/\s+/)[0] || '',
        enviados: lista.filter((d) => (TIPOS_ESTAGIARIO as readonly string[]).includes(d.tipo)),
        termo_assinado: lista.some((d) => d.tipo === 'termo_assinado'),
      })
    }

    if (acao === 'baixar') {
      const { data: doc } = await supabase
        .from('rh_documentos')
        .select('arquivo_path')
        .eq('base', base).eq('pessoa_id', pessoaId).eq('tipo', 'termo_assinado')
        .order('criado_em', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (!doc) return NextResponse.json({ error: 'Ainda não disponível.' }, { status: 404 })
      const { data, error } = await supabase.storage.from(RH_BUCKET).createSignedUrl(doc.arquivo_path, 600)
      if (error || !data?.signedUrl) return NextResponse.json({ error: 'Arquivo não encontrado.' }, { status: 404 })
      return NextResponse.json({ url: data.signedUrl })
    }

    const tipo = String(body.tipo || '')
    if (!(TIPOS_ESTAGIARIO as readonly string[]).includes(tipo)) {
      return NextResponse.json({ error: 'Tipo de documento inválido.' }, { status: 400 })
    }

    if (acao === 'iniciar') {
      const r = await iniciarUpload(supabase, base, pessoaId, tipo, body.nome, String(body.mime || ''), Number(body.tamanho))
      if (r.erro) return NextResponse.json({ error: r.erro }, { status: 400 })
      return NextResponse.json({ path: r.path, uploadToken: r.uploadToken })
    }

    if (acao === 'confirmar') {
      const r = await confirmarUpload(supabase, {
        base, pessoaId, tipo, path: body.path, nome: body.nome, mime: String(body.mime || ''),
        origem: 'link', conviteId: convite.id,
      })
      if (r.erro) return NextResponse.json({ error: r.erro }, { status: 400 })
      return NextResponse.json({ ok: true })
    }

    return NextResponse.json({ error: 'Ação inválida.' }, { status: 400 })
  } catch (e: any) {
    console.error('[rh/envio]', e?.message)
    return NextResponse.json({ error: 'Erro ao processar.' }, { status: 500 })
  }
}
