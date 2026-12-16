// Contas a Pagar — ler boleto/conta por foto ou PDF (admin e coordenadora).
//
// POST (formData: file): guarda o arquivo no bucket privado "financeiro-anexos",
//   pede ao Claude para ler e devolve os dados para PREENCHER a despesa na tela.
//   Nada é lançado aqui: quem subiu confere, escolhe a unidade e salva.
// GET ?path=...: URL assinada temporária para abrir o anexo.
// DELETE ?path=...: apaga o arquivo se nenhuma despesa estiver usando (leitura descartada).
//   Arquivos da contabilidade (zen/...) nunca são apagados por aqui.
//
// A leitura em si fica em src/lib/ler-conta.ts (usada também pelos documentos da contabilidade).
import { NextRequest, NextResponse } from 'next/server'
import { exigirAdmin, supabaseAdmin } from '@/lib/api-admin'
import { lerConta } from '@/lib/ler-conta'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const BUCKET = 'financeiro-anexos'
// A Vercel corta corpo de requisição acima de ~4,5 MB; a tela reduz a foto antes de enviar.
const MAX_BYTES = 4 * 1024 * 1024
const TIPOS_OK = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
const PAPEIS = ['admin', 'coordenadora']

async function autenticar(req: NextRequest) {
  const supabase = supabaseAdmin()
  const { erro, userId } = await exigirAdmin(req, supabase, PAPEIS)
  return { erro, userId, supabase }
}

function caminhoValido(p: string): boolean {
  return /^(zen\/)?\d{4}-\d{2}\/[\w.\-]+$/.test(p)
}

// Arquivos puxados do Questor Zen (contabilidade): nunca apagar por aqui.
function ehDoZen(p: string): boolean {
  return p.startsWith('zen/')
}

export async function POST(req: NextRequest) {
  try {
    const { erro, supabase } = await autenticar(req)
    if (erro) return erro

    const form = await req.formData()
    const file = form.get('file') as File | null
    if (!file) return NextResponse.json({ error: 'Arquivo ausente' }, { status: 400 })
    const mime = file.type || 'application/octet-stream'
    if (!TIPOS_OK.includes(mime)) return NextResponse.json({ error: 'Envie o boleto em PDF ou imagem (JPG/PNG).' }, { status: 400 })
    if (file.size > MAX_BYTES) return NextResponse.json({ error: 'Arquivo muito grande (máx 4 MB).' }, { status: 400 })

    const bytes = Buffer.from(await file.arrayBuffer())
    const safe = (file.name || 'boleto').replace(/[^\w.\-]+/g, '_').slice(-80)
    const path = `${new Date().toISOString().slice(0, 7)}/${Date.now()}-${safe}`
    const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, bytes, { contentType: mime, upsert: false })
    if (upErr) return NextResponse.json({ error: 'Não consegui guardar o arquivo.' }, { status: 500 })

    const r = await lerConta(supabase, bytes, mime)
    if (!r.lido && r.naoEhConta) {
      await supabase.storage.from(BUCKET).remove([path])
      return NextResponse.json({ error: 'O arquivo não parece ser um boleto ou uma conta.' }, { status: 400 })
    }
    if (!r.lido) {
      return NextResponse.json({ ok: true, path, lido: false, aviso: 'Não foi possível ler o arquivo automaticamente. Preencha à mão.' })
    }
    return NextResponse.json({ ok: true, path, lido: true, dados: r.dados })
  } catch (e: any) {
    console.error('[financeiro/boleto]', e?.message)
    return NextResponse.json({ error: 'Erro ao processar o arquivo.' }, { status: 500 })
  }
}

export async function GET(req: NextRequest) {
  try {
    const { erro, supabase } = await autenticar(req)
    if (erro) return erro
    const p = String(req.nextUrl.searchParams.get('path') ?? '').trim()
    if (!caminhoValido(p)) return NextResponse.json({ error: 'Caminho inválido' }, { status: 400 })
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(p, 600)
    if (error || !data?.signedUrl) return NextResponse.json({ error: 'Arquivo não encontrado' }, { status: 404 })
    return NextResponse.json({ url: data.signedUrl })
  } catch {
    return NextResponse.json({ error: 'Erro' }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { erro, supabase } = await autenticar(req)
    if (erro) return erro
    const p = String(req.nextUrl.searchParams.get('path') ?? '').trim()
    if (!caminhoValido(p)) return NextResponse.json({ error: 'Caminho inválido' }, { status: 400 })
    if (ehDoZen(p)) return NextResponse.json({ ok: true })
    const { count } = await supabase.from('despesas').select('id', { count: 'exact', head: true }).eq('anexo_url', p)
    if ((count || 0) > 0) return NextResponse.json({ error: 'Arquivo em uso' }, { status: 409 })
    await supabase.storage.from(BUCKET).remove([p])
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Erro' }, { status: 500 })
  }
}
