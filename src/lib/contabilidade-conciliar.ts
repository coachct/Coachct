// Documentos da contabilidade (Questor Zen) × Contas a Pagar.
// Só servidor (service_role). Não cria nem altera despesas: só marca o documento.
//
// lerDocumentosPendentes: a IA lê os PDFs de pagamento ainda não lidos e guarda
//   as contas encontradas em contabilidade_documentos.leitura.
// conciliarDocumentos: para cada documento "a conferir", procura no Contas a Pagar.
//   • despesa com o PDF anexado (Lançar/Vincular) → lançado
//   • todas as contas lidas têm despesa de mesmo valor (±1 centavo) vencendo até
//     10 dias perto → lançado ("Já estava no Contas a Pagar")
//   • a IA disse que não é conta (ex.: demonstrativo) → ignorado
//   • despesa do documento foi excluída → volta para "a conferir"
// O que sobrar "a conferir" vira pendência no card de Tarefas do Ricardo.
import type { SupabaseClient } from '@supabase/supabase-js'
import { lerConta } from '@/lib/ler-conta'

const BUCKET = 'financeiro-anexos'
const JANELA_DIAS = 10

type ContaLida = { descricao: string | null; valor: number; vencimento: string | null }
type Leitura = { nao_eh_conta: boolean; contas: ContaLida[] }

function dia(s: string): number {
  return new Date(`${s}T12:00:00Z`).getTime() / 86400000
}
function br(s: string | null): string {
  if (!s) return '—'
  const [a, m, d] = s.slice(0, 10).split('-')
  return `${d}/${m}/${a}`
}

export async function lerDocumentosPendentes(supabase: SupabaseClient, limite: number, prazoFim: number): Promise<number> {
  const { data: docs } = await supabase
    .from('contabilidade_documentos')
    .select('id, titulo, categoria, competencia, anexo_path')
    .eq('tipo', 'pagamento')
    .eq('situacao', 'novo')
    .is('lido_em', null)
    .like('anexo_path', 'zen/%')
    .order('enviado_em', { ascending: false })
    .limit(limite)
  let lidos = 0
  for (const d of docs || []) {
    if (Date.now() > prazoFim) break
    try {
      const { data: blob, error } = await supabase.storage.from(BUCKET).download(d.anexo_path)
      if (error || !blob) continue
      const contexto =
        `Documento enviado pela contabilidade: "${d.titulo}" (categoria "${d.categoria}"` +
        (d.competencia ? `, competência ${d.competencia}` : '') + ').'
      const r = await lerConta(supabase, Buffer.from(await blob.arrayBuffer()), blob.type || 'application/pdf', contexto)
      if (!r.lido && !r.naoEhConta) continue // falhou a leitura: tenta na próxima execução
      const contas: ContaLida[] = r.dados
        ? [r.dados, ...(r.dados.adicionais || [])]
            .filter((c) => c.valor)
            .map((c) => ({ descricao: c.descricao, valor: c.valor as number, vencimento: c.vencimento }))
        : []
      const leitura: Leitura = { nao_eh_conta: !!r.naoEhConta, contas }
      await supabase.from('contabilidade_documentos').update({ leitura, lido_em: new Date().toISOString() }).eq('id', d.id)
      lidos++
    } catch (e: any) {
      console.error('[contabilidade] leitura', d.id, e?.message)
    }
  }
  return lidos
}

export async function conciliarDocumentos(supabase: SupabaseClient): Promise<void> {
  const { data: docs } = await supabase
    .from('contabilidade_documentos')
    .select('id, titulo, categoria, situacao, anexo_path, despesa_id, leitura, motivo, enviado_em')
    .eq('tipo', 'pagamento')
    .in('situacao', ['novo', 'lancado'])
  if (!docs?.length) return

  // Despesas vivas que podem casar: as que usam um PDF do Zen + as que vencem perto das contas lidas.
  const paths = docs.map((d: any) => d.anexo_path).filter((p: string | null) => p && p.startsWith('zen/'))
  const vencs = docs.flatMap((d: any) => [
    ...((d.leitura?.contas || []) as ContaLida[]).map((c) => c.vencimento),
    d.enviado_em ? String(d.enviado_em).slice(0, 10) : null,
  ]).filter(Boolean) as string[]
  const ids = docs.map((d: any) => d.despesa_id).filter(Boolean)
  const [porAnexo, porId, perto] = await Promise.all([
    paths.length
      ? supabase.from('despesas').select('id, anexo_url').in('anexo_url', paths).is('excluido_em', null)
      : Promise.resolve({ data: [] as any[] }),
    ids.length ? supabase.from('despesas').select('id, excluido_em').in('id', ids) : Promise.resolve({ data: [] as any[] }),
    vencs.length
      ? supabase
          .from('despesas')
          .select('id, descricao, valor, vencimento')
          .is('excluido_em', null)
          .gte('vencimento', new Date((Math.min(...vencs.map(dia)) - JANELA_DIAS) * 86400000).toISOString().slice(0, 10))
          .lte('vencimento', new Date((Math.max(...vencs.map(dia)) + 45) * 86400000).toISOString().slice(0, 10))
      : Promise.resolve({ data: [] as any[] }),
  ])
  const anexoVivo = new Map<string, string>()
  for (const d of porAnexo.data || []) anexoVivo.set(d.anexo_url, d.id)
  const excluida = new Set((porId.data || []).filter((d: any) => d.excluido_em).map((d: any) => d.id))
  // Despesa já ligada a um documento lançado não serve para outro.
  const usadas = new Set(docs.filter((d: any) => d.situacao === 'lancado' && d.despesa_id).map((d: any) => d.despesa_id))

  const agora = new Date().toISOString()
  for (const d of docs as any[]) {
    const viaAnexo = d.anexo_path ? anexoVivo.get(d.anexo_path) : undefined

    if (d.situacao === 'lancado') {
      // Excluíram a despesa (e nenhuma outra usa o PDF): volta para conferir.
      if (!viaAnexo && (!d.despesa_id || excluida.has(d.despesa_id))) {
        await supabase.from('contabilidade_documentos')
          .update({ situacao: 'novo', despesa_id: null, tratado_por: null, tratado_em: null, motivo: null })
          .eq('id', d.id).eq('situacao', 'lancado')
      }
      continue
    }

    if (viaAnexo) {
      await supabase.from('contabilidade_documentos')
        .update({ situacao: 'lancado', despesa_id: viaAnexo, tratado_em: agora, motivo: null })
        .eq('id', d.id).eq('situacao', 'novo')
      usadas.add(viaAnexo)
      continue
    }

    const leitura = d.leitura as Leitura | null
    if (!leitura) continue
    // Reaberto à mão (botão 'Voltar para conferir'): não ignora de novo sozinho.
    if (leitura.nao_eh_conta && !String(d.motivo || '').startsWith('Reaberto')) {
      await supabase.from('contabilidade_documentos')
        .update({ situacao: 'ignorado', tratado_em: agora, motivo: 'A leitura diz que não é conta a pagar (ex.: demonstrativo).' })
        .eq('id', d.id).eq('situacao', 'novo')
      continue
    }
    if (!leitura.contas.length) continue

    const achadas: any[] = []
    for (const c of leitura.contas) {
      const cand = (perto.data || []).find(
        (x: any) =>
          !usadas.has(x.id) &&
          !achadas.some((a) => a.id === x.id) &&
          Math.abs(Number(x.valor) - c.valor) < 0.015 &&
          x.vencimento &&
          (c.vencimento
            ? Math.abs(dia(x.vencimento) - dia(c.vencimento)) <= JANELA_DIAS
            : // guia sem vencimento lido: vale o que vence até 45 dias depois do envio
              dia(x.vencimento) - dia(String(d.enviado_em).slice(0, 10)) >= -JANELA_DIAS &&
              dia(x.vencimento) - dia(String(d.enviado_em).slice(0, 10)) <= 45)
      )
      if (!cand) break
      achadas.push(cand)
    }
    if (achadas.length === leitura.contas.length) {
      achadas.forEach((a) => usadas.add(a.id))
      await supabase.from('contabilidade_documentos')
        .update({
          situacao: 'lancado',
          despesa_id: achadas[0].id,
          tratado_em: agora,
          motivo: 'Já estava no Contas a Pagar: ' + achadas.map((a) => `${a.descricao} (vence ${br(a.vencimento)})`).join('; '),
        })
        .eq('id', d.id).eq('situacao', 'novo')
    }
  }
}

// Pendências para o card de Tarefas: documentos de pagamento ainda "a conferir"
// que vencem de 15 dias atrás em diante (ou sem data). Os mais antigos seguem só na tela.
export async function pendenciasContabilidade(supabase: SupabaseClient) {
  const { data } = await supabase
    .from('contabilidade_documentos')
    .select('id, titulo, vencimento, leitura')
    .eq('tipo', 'pagamento')
    .eq('situacao', 'novo')
    .order('vencimento', { ascending: true, nullsFirst: false })
  const corte = new Date(Date.now() - 15 * 86400000).toISOString().slice(0, 10)
  return (data || []).filter((d: any) => {
    const v = (d.leitura?.contas || [])[0]?.vencimento || d.vencimento
    return !v || v >= corte
  }).map((d: any) => {
    const contas = ((d.leitura?.contas || []) as ContaLida[])
    const venc = contas[0]?.vencimento || d.vencimento
    const total = contas.reduce((s, c) => s + c.valor, 0)
    const partes = [
      venc ? `vence ${br(venc)}` : null,
      total ? total.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : null,
      !d.leitura ? 'ainda não lido' : null,
    ].filter(Boolean)
    return {
      chave: `contabilidade:${d.id}`,
      grupo: 'contabilidade' as const,
      urgente: true,
      link: '/admin/financeiro/contabilidade',
      titulo: `Lançar: ${String(d.titulo).trim()}`,
      detalhe: partes.length ? partes.join(' · ') : null,
    }
  })
}
