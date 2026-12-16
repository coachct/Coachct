// Documentos da contabilidade (Questor Zen) — admin e coordenadora.
//
// GET: lista os documentos puxados pelo cron + última execução do cron.
//   Antes de listar, marca como "lançado" o documento cujo PDF já virou anexo
//   de uma despesa (é assim que o Lançar da tela de Contas a Pagar fica registrado).
// GET ?ler=<id>: lê o PDF guardado com a IA e devolve os dados para PREENCHER
//   a despesa em Contas a Pagar. Não lança nada.
// POST { id, acao: 'ignorar' | 'reabrir' }.
import { NextRequest, NextResponse } from 'next/server'
import { exigirAdmin, supabaseAdmin } from '@/lib/api-admin'
import { lerConta } from '@/lib/ler-conta'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const BUCKET = 'financeiro-anexos'
const PAPEIS = ['admin', 'coordenadora']

const EMPRESA_LABEL: Record<string, string> = {
  matriz: 'Matriz (Vila Olímpia)',
  filial_2: 'Filial 2 (Pinheiros)',
  filial_3: 'Filial 3 (Just CT)',
}

async function marcarLancados(supabase: ReturnType<typeof supabaseAdmin>) {
  // Despesa excluída: o documento volta para "a conferir" (se nenhuma outra despesa usa o PDF).
  const { data: lancados } = await supabase
    .from('contabilidade_documentos')
    .select('id, anexo_path')
    .eq('situacao', 'lancado')
    .like('anexo_path', 'zen/%')
  const pathsL = (lancados || []).map((d: any) => d.anexo_path as string)
  if (pathsL.length) {
    const { data: vivas } = await supabase.from('despesas').select('id, anexo_url').in('anexo_url', pathsL).is('excluido_em', null)
    for (const doc of lancados || []) {
      const viva = (vivas || []).find((v: any) => v.anexo_url === doc.anexo_path)
      if (!viva) {
        await supabase.from('contabilidade_documentos')
          .update({ situacao: 'novo', despesa_id: null, tratado_por: null, tratado_em: null })
          .eq('id', doc.id).eq('situacao', 'lancado')
      }
    }
  }

  const { data: abertos } = await supabase
    .from('contabilidade_documentos')
    .select('id, anexo_path')
    .eq('situacao', 'novo')
    .like('anexo_path', 'zen/%')
  const paths = (abertos || []).map((d: any) => d.anexo_path as string)
  if (!paths.length) return
  const { data: desp } = await supabase
    .from('despesas')
    .select('id, anexo_url, criado_por, criado_em')
    .in('anexo_url', paths)
    .is('excluido_em', null)
  for (const d of desp || []) {
    const doc = (abertos || []).find((a: any) => a.anexo_path === d.anexo_url)
    if (!doc) continue
    await supabase
      .from('contabilidade_documentos')
      .update({ situacao: 'lancado', despesa_id: d.id, tratado_por: d.criado_por, tratado_em: d.criado_em })
      .eq('id', doc.id)
      .eq('situacao', 'novo')
  }
}

export async function GET(req: NextRequest) {
  const supabase = supabaseAdmin()
  const { erro } = await exigirAdmin(req, supabase, PAPEIS)
  if (erro) return erro

  const lerId = req.nextUrl.searchParams.get('ler')
  if (lerId) {
    const { data: doc } = await supabase
      .from('contabilidade_documentos')
      .select('id, titulo, categoria, competencia, vencimento, anexo_path, situacao')
      .eq('id', lerId)
      .maybeSingle()
    if (!doc) return NextResponse.json({ error: 'Documento não encontrado' }, { status: 404 })
    if (!doc.anexo_path) return NextResponse.json({ error: 'Este documento não tem arquivo para ler.' }, { status: 400 })
    // extra=1: "Lançar outra conta" de um documento que já tem uma despesa (ex.: rescisão).
    if (doc.situacao === 'lancado' && req.nextUrl.searchParams.get('extra') !== '1') {
      return NextResponse.json({ error: 'Este documento já foi lançado.' }, { status: 409 })
    }

    const { data: blob, error } = await supabase.storage.from(BUCKET).download(doc.anexo_path)
    if (error || !blob) return NextResponse.json({ error: 'Não consegui abrir o arquivo.' }, { status: 500 })
    const mime = blob.type || 'application/pdf'
    const bytes = Buffer.from(await blob.arrayBuffer())
    const contexto =
      `Documento enviado pela contabilidade: "${doc.titulo}" (categoria "${doc.categoria}"` +
      (doc.competencia ? `, competência ${doc.competencia}` : '') + '). ' +
      'Se for guia de imposto (DAS, DARF, GPS, ISS etc.), o beneficiário é o órgão (Receita Federal, Prefeitura...) ' +
      'e a descrição deve dizer o imposto e a competência (ex.: "DAS Simples Nacional 11/2026").'
    const r = await lerConta(supabase, bytes, mime, contexto)
    const base = { ok: true, path: doc.anexo_path, documento: { titulo: doc.titulo, competencia: doc.competencia, vencimento: doc.vencimento } }
    if (!r.lido) {
      return NextResponse.json({
        ...base,
        lido: false,
        aviso: r.naoEhConta
          ? 'Este arquivo não parece ser uma guia ou conta a pagar. Confira antes de lançar (ou ignore o documento).'
          : 'Não foi possível ler o arquivo automaticamente. Preencha à mão.',
      })
    }
    return NextResponse.json({ ...base, lido: true, dados: r.dados })
  }

  await marcarLancados(supabase)
  const [{ data: docs, error }, { data: ultimo }] = await Promise.all([
    supabase
      .from('contabilidade_documentos')
      .select('id, empresa, titulo, categoria, tipo, enviado_em, vencimento, competencia, enviado_por, anexo_path, situacao, despesa_id, tratado_em')
      .order('enviado_em', { ascending: false })
      .limit(1000),
    supabase.from('contabilidade_sync_log').select('rodou_em, ok, erro').order('id', { ascending: false }).limit(1).maybeSingle(),
  ])
  if (error) return NextResponse.json({ error: 'Erro ao carregar' }, { status: 500 })
  return NextResponse.json({
    documentos: (docs || []).map((d: any) => ({ ...d, empresa_label: EMPRESA_LABEL[d.empresa] || d.empresa })),
    ultimaSync: ultimo || null,
  })
}

export async function POST(req: NextRequest) {
  const supabase = supabaseAdmin()
  const { erro, userId } = await exigirAdmin(req, supabase, PAPEIS)
  if (erro) return erro
  const body = await req.json().catch(() => ({}))
  const id = String(body?.id || '')
  const acao = String(body?.acao || '')
  if (!id || !['ignorar', 'reabrir'].includes(acao)) return NextResponse.json({ error: 'Pedido inválido' }, { status: 400 })

  const q = supabase.from('contabilidade_documentos')
  const { error } =
    acao === 'ignorar'
      ? await q.update({ situacao: 'ignorado', tratado_por: userId, tratado_em: new Date().toISOString() }).eq('id', id).eq('situacao', 'novo')
      : await q.update({ situacao: 'novo', tratado_por: null, tratado_em: null }).eq('id', id).eq('situacao', 'ignorado')
  if (error) return NextResponse.json({ error: 'Erro ao salvar' }, { status: 500 })
  return NextResponse.json({ ok: true })
}
