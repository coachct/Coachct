// Cron: puxa os documentos que a Contabem manda pelo Questor Zen para
// contabilidade_documentos e guarda os PDFs no bucket financeiro-anexos.
// SÓ LEITURA no Zen e não cria despesa: a despesa nasce quando alguém confere
// e lança na tela (Fase 2). GET = cron da Vercel (Bearer CRON_SECRET).
// ?desde=AAAA-MM-DD puxa desde essa data (carga inicial); padrão = últimos 45 dias.
import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/api-admin'
import { EMPRESAS_ZEN, SessaoZen, dataZen, refDownload, tipoDoDocumento, zenConfigurado } from '@/lib/zen'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'
export const maxDuration = 300

const CRON_SECRET = process.env.CRON_SECRET || ''
const BUCKET = 'financeiro-anexos'
const MIMES_OK = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
const DIAS_PADRAO = 45
const MAX_DOWNLOADS = 60 // por execução; o resto fica para a próxima
const PRAZO_MS = 240_000

export async function GET(req: NextRequest) {
  if (!CRON_SECRET || req.headers.get('authorization') !== `Bearer ${CRON_SECRET}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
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
        const linhas = docs
          .map(d => ({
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
            const { bytes, mime } = await zen.baixar(f.zen_download_ref)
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

    const { count } = await supabase
      .from('contabilidade_documentos')
      .select('id', { count: 'exact', head: true })
      .is('anexo_path', null)
    await supabase.from('contabilidade_sync_log').insert({ ok: true, novos, pendentes_download: count || 0 })
    return NextResponse.json({ ok: true, novos, baixados, pendentes_download: count || 0, porEmpresa })
  } catch (e) {
    const erro = e instanceof Error ? e.message : 'erro'
    await supabase.from('contabilidade_sync_log').insert({ ok: false, novos, erro })
    return NextResponse.json({ ok: false, erro, novos, baixados }, { status: 500 })
  }
}
