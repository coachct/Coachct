// Documentos do RH — lado da equipe. Só Ricardo e Ju (exigirRH).
//
// GET  → todos os documentos e os links ativos (a tela monta o resumo por pessoa).
// POST → { acao }:
//   'link'      cria (ou reaproveita) o link de envio da pessoa
//   'iniciar'   prepara o upload direto pro Storage
//   'confirmar' registra o arquivo enviado
//   'abrir'     devolve URL temporária para ver/baixar
//   'excluir'   apaga o documento (arquivo + registro)
import { NextRequest, NextResponse } from 'next/server'
import { randomBytes } from 'crypto'
import {
  RH_BUCKET, TIPOS_EQUIPE, baseValida, uuidValido, exigirRH, pessoaExiste, iniciarUpload, confirmarUpload,
} from '@/lib/rh-docs'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
// Sem isso o Next guarda as consultas do supabase-js no Data Cache e a lista fica velha.
export const fetchCache = 'force-no-store'

const VALIDADE_LINK_DIAS = 30

export async function GET(req: NextRequest) {
  const { erro, supabase } = await exigirRH(req)
  if (erro) return erro
  const [docs, convites, assin] = await Promise.all([
    supabase
      .from('rh_documentos')
      .select('id, base, pessoa_id, tipo, arquivo_nome, mime, origem, gerado_de, criado_em')
      .order('criado_em', { ascending: false })
      .limit(5000),
    supabase
      .from('rh_convites')
      .select('base, pessoa_id, token, expira_em')
      .eq('revogado', false)
      .gt('expira_em', new Date().toISOString()),
    supabase.from('rh_assinaturas').select('documento_id, papel, nome, assinado_em').limit(5000),
  ])
  if (docs.error || convites.error || assin.error) return NextResponse.json({ error: 'Erro ao carregar' }, { status: 500 })
  return NextResponse.json({ documentos: docs.data, convites: convites.data, assinaturas: assin.data })
}

export async function POST(req: NextRequest) {
  try {
    const { erro, supabase, userId } = await exigirRH(req)
    if (erro) return erro
    const body = await req.json().catch(() => ({} as any))
    const acao = String(body.acao || '')

    if (acao === 'abrir' || acao === 'excluir') {
      if (!uuidValido(body.id)) return NextResponse.json({ error: 'Documento inválido' }, { status: 400 })
      const { data: doc } = await supabase
        .from('rh_documentos').select('id, arquivo_path').eq('id', body.id).maybeSingle()
      if (!doc) return NextResponse.json({ error: 'Documento não encontrado' }, { status: 404 })
      if (acao === 'abrir') {
        const { data, error } = await supabase.storage.from(RH_BUCKET).createSignedUrl(doc.arquivo_path, 600)
        if (error || !data?.signedUrl) return NextResponse.json({ error: 'Arquivo não encontrado' }, { status: 404 })
        return NextResponse.json({ url: data.signedUrl })
      }
      await supabase.storage.from(RH_BUCKET).remove([doc.arquivo_path])
      await supabase.from('rh_documentos').delete().eq('id', doc.id)
      return NextResponse.json({ ok: true })
    }

    const { base, pessoa_id } = body
    if (!baseValida(base) || !uuidValido(pessoa_id)) {
      return NextResponse.json({ error: 'Pessoa inválida' }, { status: 400 })
    }
    if (!(await pessoaExiste(supabase, base, pessoa_id))) {
      return NextResponse.json({ error: 'Pessoa não encontrada' }, { status: 404 })
    }

    if (acao === 'link') {
      const { data: atual } = await supabase
        .from('rh_convites')
        .select('token, expira_em')
        .eq('base', base).eq('pessoa_id', pessoa_id).eq('revogado', false)
        .gt('expira_em', new Date().toISOString())
        .order('expira_em', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (atual) return NextResponse.json({ token: atual.token, expira_em: atual.expira_em })

      const token = randomBytes(16).toString('hex')
      const expira = new Date(Date.now() + VALIDADE_LINK_DIAS * 86400000).toISOString()
      const { error } = await supabase.from('rh_convites').insert({
        base, pessoa_id, token, expira_em: expira, criado_por: userId,
      })
      if (error) return NextResponse.json({ error: 'Não consegui criar o link' }, { status: 500 })
      return NextResponse.json({ token, expira_em: expira })
    }

    const tipo = String(body.tipo || '')
    if (!(TIPOS_EQUIPE as readonly string[]).includes(tipo)) {
      return NextResponse.json({ error: 'Tipo de documento inválido' }, { status: 400 })
    }

    if (acao === 'iniciar') {
      const r = await iniciarUpload(supabase, base, pessoa_id, tipo, body.nome, String(body.mime || ''), Number(body.tamanho))
      if (r.erro) return NextResponse.json({ error: r.erro }, { status: 400 })
      return NextResponse.json({ path: r.path, uploadToken: r.uploadToken })
    }

    if (acao === 'confirmar') {
      const r = await confirmarUpload(supabase, {
        base, pessoaId: pessoa_id, tipo, path: body.path, nome: body.nome, mime: String(body.mime || ''),
        origem: 'equipe', enviadoPor: userId,
      })
      if (r.erro) return NextResponse.json({ error: r.erro }, { status: 400 })
      return NextResponse.json({ ok: true })
    }

    return NextResponse.json({ error: 'Ação inválida' }, { status: 400 })
  } catch (e: any) {
    console.error('[rh/documentos]', e?.message)
    return NextResponse.json({ error: 'Erro ao processar' }, { status: 500 })
  }
}
