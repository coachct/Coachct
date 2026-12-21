// Cron: puxa os documentos que a Contabem manda pelo Questor Zen para
// contabilidade_documentos e guarda os PDFs no bucket financeiro-anexos.
// SÓ LEITURA no Zen e não cria despesa: a despesa nasce quando alguém confere
// e lança na tela (Fase 2). GET = cron da Vercel (Bearer CRON_SECRET).
// POST = botão "Buscar agora" na tela Docs da contabilidade (admin/coordenadora; 21/12/2026).
// ?desde=AAAA-MM-DD puxa desde essa data (carga inicial); padrão = últimos 45 dias.
import { NextRequest, NextResponse } from 'next/server'
import { exigirAdmin, supabaseAdmin } from '@/lib/api-admin'
import { PDFDocument } from 'pdf-lib'
import { conciliarDocumentos, lerDocumentosPendentes } from '@/lib/contabilidade-conciliar'
import { EMPRESAS_ZEN, SessaoZen, dataZen, ehZip, pdfsDoZip, refDownload, tipoDoDocumento, zenConfigurado } from '@/lib/zen'

// .zip do Zen → um PDF só com todos os PDFs de dentro (null se não tiver PDF).
async function pdfUnico(zip: Buffer): Promise<Buffer | null> {
  const pdfs = pdfsDoZip(zip)
  if (pdfs.length === 0) return null
  if (pdfs.length === 1) return pdfs[0].bytes
  const final = await PDFDocument.create()
  for (const p of pdfs) {
    try {
      const doc = await PDFDocument.load(p.bytes, { ignoreEncryption: true })
      const paginas = await final.copyPages(doc, doc.getPageIndices())
      paginas.forEach(pg => final.addPage(pg))
    } catch (e) {
      console.error('[zen-sync] pdf do zip ilegível', p.nome)
    }
  }
  return final.getPageCount() ? Buffer.from(await final.save()) : null
}

function hojeSP(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
}

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'
export const maxDuration = 300

const CRON_SECRET = process.env.CRON_SECRET || ''
const BUCKET = 'financeiro-anexos'
const MIMES_OK = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
const DIAS_PADRAO = 45
const MAX_DOWNLOADS = 60 // por execução; o resto fica para a próxima
const PRAZO_MS = 150_000 // downloads; a leitura das guias vai até 270 s
const MAX_LEITURAS = 20

export async function GET(req: NextRequest) {
  if (!CRON_SECRET || req.headers.get('authorization') !== `Bearer ${CRON_SECRET}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  return sincronizar(req)
}

export async function POST(req: NextRequest) {
  const { erro } = await exigirAdmin(req, supabaseAdmin(), ['admin', 'coordenadora'])
  if (erro) return erro
  return sincronizar(req)
}

async function sincronizar(req: NextRequest) {
  if (!zenConfigurado()) return NextResponse.json({ ok: true, pulado: 'sem ZEN_TOKEN' })

  const inicio = Date.now()
  const supabase = supabaseAdmin()
  const desdeParam = req.nextUrl.searchParams.get('desde')
  const desde = desdeParam && /^\d{4}-\d{2}-\d{2}$/.test(desdeParam)
    ? new Date(`${desdeParam}T12:00:00-03:00`)
    : new Date(Date.now() - DIAS_PADRAO * 86400_000)
  const ate = new Date(Date.now() + 86400_000)

  const zen = new SessaoZen()
  let novos = 0
  let baixados = 0
  const porEmpresa: Record<string, number> = {}

  try {
    await zen.entrar()
    try {
      for (const e of EMPRESAS_ZEN) {
        await zen.trocarEmpresa(e.companyId)
        // Trava: só grava se o portal confirmou que está na empresa certa.
        const cnpj = await zen.empresaAtual()
        if (cnpj !== e.cnpj) throw new Error(`Zen: esperava ${e.cnpj}, portal está em ${cnpj}`)

        const docs = await zen.listar(desde, ate)
        porEmpresa[e.empresa] = docs.length
        const hoje = hojeSP()
        const quinzeDiasAtras = new Date(Date.now() - 15 * 86400_000).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
        const linhas = docs
          .map(d => ({
            // Arquivado no Zen = alguém já baixou. Se já venceu (ou é antigo, sem vencimento),
            // entra como "ignorado" para não encher o "a conferir" com conta já paga.
            // Dá para voltar pelo botão "Voltar para conferir".
            situacao:
              d.arquivado && (dataZen(d.DateExpire) ? dataZen(d.DateExpire)! < hoje : (dataZen(d.DateCreation) || '') < quinzeDiasAtras)
                ? 'ignorado'
                : 'novo',
            zen_id: d.Id,
            empresa: e.empresa,
            cnpj: e.cnpj,
            titulo: (d.Title || '').trim() || '(sem título)',
            categoria: (d.CategoryDescription || '').trim() || 'Sem categoria',
            tipo: tipoDoDocumento(d.CategoryDescription || ''),
            enviado_em: dataZen(d.DateCreation),
            vencimento: dataZen(d.DateExpire),
            competencia: (d.Competence || '').trim() || null,
            enviado_por: d.UserCreateName || null,
            arquivo_nome: d.DownloadFilename || null,
            zen_download_ref: refDownload(d),
            anexo_path: refDownload(d) ? null : '',
          }))
          .filter(l => l.enviado_em)
        if (linhas.length) {
          // ignoreDuplicates: documento já puxado não é tocado (situação/despesa ficam como estão).
          const { data, error } = await supabase
            .from('contabilidade_documentos')
            .upsert(linhas, { onConflict: 'zen_id', ignoreDuplicates: true })
            .select('id')
          if (error) throw new Error(`gravar documentos: ${error.message}`)
          novos += data?.length || 0
        }

        // Baixa os arquivos que ainda faltam desta empresa.
        const { data: faltam } = await supabase
          .from('contabilidade_documentos')
          .select('id, zen_id, enviado_em, arquivo_nome, zen_download_ref')
          .eq('empresa', e.empresa)
          .is('anexo_path', null)
          .order('enviado_em', { ascending: false })
          .limit(MAX_DOWNLOADS)
        for (const f of faltam || []) {
          if (baixados >= MAX_DOWNLOADS || Date.now() - inicio > PRAZO_MS) break
          if (!f.zen_download_ref) continue
          let path = ''
          try {
            let { bytes, mime } = await zen.baixar(f.zen_download_ref)
            if (ehZip(bytes)) {
              const pdf = await pdfUnico(bytes)
              if (pdf) {
                bytes = pdf
                mime = 'application/pdf'
                f.arquivo_nome = (f.arquivo_nome || 'documento').replace(/\.zip$/i, '') + '.pdf'
              }
            }
            if (MIMES_OK.includes(mime)) {
              const safe = (f.arquivo_nome || 'documento').replace(/[^\w.\-]+/g, '_').slice(-80)
              path = `zen/${String(f.enviado_em).slice(0, 7)}/${f.zen_id}-${safe}`
              const { error: upErr } = await supabase.storage.from(BUCKET)
                .upload(path, bytes, { contentType: mime, upsert: true })
              if (upErr) throw new Error(upErr.message)
            }
            // mime fora da lista (xml, zip...) fica '' = abrir no portal
          } catch (err) {
            console.error('[zen-sync] download', f.zen_id, err instanceof Error ? err.message : err)
            continue // tenta de novo na próxima execução
          }
          await supabase.from('contabilidade_documentos').update({ anexo_path: path }).eq('id', f.id)
          baixados++
        }
      }
    } finally {
      // Deixa o usuário do portal na Matriz, como estava.
      await zen.trocarEmpresa(EMPRESAS_ZEN[0].companyId).catch(() => {})
    }

    // Lê as guias novas e confere se já estão no Contas a Pagar.
    const lidos = await lerDocumentosPendentes(supabase, MAX_LEITURAS, inicio + 270_000)
    await conciliarDocumentos(supabase)

    const { count } = await supabase
      .from('contabilidade_documentos')
      .select('id', { count: 'exact', head: true })
      .is('anexo_path', null)
    await supabase.from('contabilidade_sync_log').insert({ ok: true, novos, pendentes_download: count || 0 })
    return NextResponse.json({ ok: true, novos, baixados, lidos, pendentes_download: count || 0, porEmpresa })
  } catch (e) {
    const erro = e instanceof Error ? e.message : 'erro'
    await supabase.from('contabilidade_sync_log').insert({ ok: false, novos, erro })
    return NextResponse.json({ ok: false, erro, novos, baixados }, { status: 500 })
  }
}
