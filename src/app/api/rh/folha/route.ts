// Folha da contabilidade — só Ricardo e Ju (exigirRH).
//
// POST (formData: file, forcar?) → guarda o PDF, lê cada pessoa (rh-folha-parser),
// casa com o cadastro de funcionários pelo nome e grava em rh_folhas /
// rh_folha_linhas. Uma folha por competência: reenviar o mês substitui.
// Nada é alterado no cadastro nem no Contas a Pagar aqui — isso é decidido na tela.
import { NextRequest, NextResponse } from 'next/server'
import { RH_BUCKET, exigirRH } from '@/lib/rh-docs'
import { parseFolha } from '@/lib/rh-folha-parser'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MAX_BYTES = 4 * 1024 * 1024

function chaveNome(s: string): string {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim()
}

export async function POST(req: NextRequest) {
  try {
    const { erro, supabase, userId } = await exigirRH(req)
    if (erro) return erro

    const form = await req.formData()
    const file = form.get('file') as File | null
    const forcar = String(form.get('forcar') || '') === '1'
    if (!file) return NextResponse.json({ error: 'Arquivo ausente' }, { status: 400 })
    if (file.type !== 'application/pdf') return NextResponse.json({ error: 'Envie a folha em PDF.' }, { status: 400 })
    if (file.size > MAX_BYTES) return NextResponse.json({ error: 'Arquivo muito grande (máx 4 MB).' }, { status: 400 })

    const bytes = Buffer.from(await file.arrayBuffer())
    let texto = ''
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      // O pdf-parse carrega este arquivo por caminho montado em tempo de execução;
      // o require explícito garante que ele vá junto no deploy.
      require('pdf-parse/lib/pdf.js/v1.10.100/build/pdf.js')
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const pdfParse = require('pdf-parse/lib/pdf-parse.js')
      texto = (await pdfParse(bytes)).text || ''
    } catch {
      return NextResponse.json({ error: 'Não consegui ler este PDF.' }, { status: 400 })
    }

    const folha = parseFolha(texto)
    if (!folha.competencia || folha.linhas.length === 0) {
      return NextResponse.json(
        { error: 'Não reconheci este arquivo como a folha da contabilidade (Relação de Cálculo).' },
        { status: 400 }
      )
    }

    const { data: existente } = await supabase
      .from('rh_folhas').select('id, arquivo_path, total_funcionarios').eq('competencia', folha.competencia).maybeSingle()
    // Proteção contra subir o arquivo de uma filial por cima da unificada.
    if (existente && !forcar && (existente.total_funcionarios || 0) > folha.linhas.length) {
      return NextResponse.json({
        error: `Já existe a folha deste mês com ${existente.total_funcionarios} pessoas e este arquivo tem ${folha.linhas.length}. Envie a folha unificada.`,
        pode_forcar: true,
      }, { status: 409 })
    }

    const { data: funcs } = await supabase.from('funcionarios').select('id, nome')
    const porNome = new Map<string, string>()
    for (const f of funcs || []) porNome.set(chaveNome(f.nome), f.id)

    const safe = (file.name || 'folha.pdf').replace(/[^\w.\-]+/g, '_').slice(-80)
    const path = `folha/${folha.competencia.slice(0, 7)}/${Date.now()}-${safe}`
    const { error: errUp } = await supabase.storage.from(RH_BUCKET).upload(path, bytes, { contentType: 'application/pdf', upsert: false })
    if (errUp) return NextResponse.json({ error: 'Não consegui guardar o arquivo.' }, { status: 500 })

    const cabecalho = {
      competencia: folha.competencia,
      arquivo_path: path,
      arquivo_nome: (file.name || 'folha.pdf').slice(0, 200),
      total_liquido: folha.total_liquido,
      total_funcionarios: folha.linhas.length,
      conferido: folha.conferido,
      guias: folha.guias,
      enviado_por: userId,
      criado_em: new Date().toISOString(),
    }

    let folhaId: string
    if (existente) {
      const { error } = await supabase.from('rh_folhas').update(cabecalho).eq('id', existente.id)
      if (error) return NextResponse.json({ error: 'Não consegui registrar a folha.' }, { status: 500 })
      await supabase.from('rh_folha_linhas').delete().eq('folha_id', existente.id)
      await supabase.storage.from(RH_BUCKET).remove([existente.arquivo_path])
      folhaId = existente.id
    } else {
      const { data, error } = await supabase.from('rh_folhas').insert(cabecalho).select('id').single()
      if (error || !data) return NextResponse.json({ error: 'Não consegui registrar a folha.' }, { status: 500 })
      folhaId = data.id
    }

    const { error: errLin } = await supabase.from('rh_folha_linhas').insert(
      folha.linhas.map((l) => ({
        folha_id: folhaId,
        codigo: l.codigo,
        nome: l.nome,
        cargo: l.cargo,
        filial: l.filial,
        admissao: l.admissao,
        demissao: l.demissao,
        situacao: l.situacao,
        salario_base: l.salario_base,
        proventos: l.proventos,
        descontos: l.descontos,
        liquido: l.liquido,
        liquido_rescisao: l.liquido_rescisao,
        pro_labore: l.pro_labore,
        funcionario_id: porNome.get(chaveNome(l.nome)) || null,
      }))
    )
    if (errLin) return NextResponse.json({ error: 'Não consegui registrar as pessoas da folha.' }, { status: 500 })

    return NextResponse.json({ ok: true, competencia: folha.competencia, pessoas: folha.linhas.length, conferido: folha.conferido })
  } catch (e: any) {
    console.error('[rh/folha]', e?.message)
    return NextResponse.json({ error: 'Erro ao processar a folha.' }, { status: 500 })
  }
}
