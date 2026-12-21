// Leitura do DDA do BTG (21/12/2026). Pedido do Ricardo: ler os boletos que chegam por DDA
// e ligar cada um à despesa do Contas a Pagar.
//   • Lê todos os boletos do DDA (visíveis e ocultos) e grava/atualiza em btg_dda.
//   • Liga boleto ↔ despesa quando bate: mesmo valor, vencimento até 7 dias de diferença e,
//     de preferência, o CNPJ do emissor igual ao do fornecedor. Ambíguo fica sem ligar.
//     Ligação feita à mão (vinculo = 'manual', inclusive "desligado") não é mexida.
//   • A API não lista boleto pago. Boleto que some da lista antes de expirar = pago; aí a
//     despesa ligada recebe baixa (pago = true), como no Pix confirmado.
import { SupabaseClient } from '@supabase/supabase-js'
import { ambienteBTG, chamarBTG, empresaBTG } from '@/lib/btg'
import { hojeSP } from '@/lib/btg-pagamentos'

type Debito = {
  id: string
  amount: number
  dueDate?: string
  expirationDate?: string
  digitableLine?: string
  status?: string
  hidden?: boolean
  payee?: { taxId?: string; socialName?: string; fantasyName?: string }
}

export type ResultadoDDA = { lidos: number; novos: number; ligados: number; pagos: number; baixas: number; erros: string[] }

const so = (s: unknown) => String(s ?? '').replace(/\D/g, '')
const dataOk = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) && !s.startsWith('0001') ? s.slice(0, 10) : null)
const dias = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000

async function lerTodos(supabase: SupabaseClient, oculto: boolean): Promise<Debito[]> {
  const out: Debito[] = []
  for (let pagina = 1; pagina <= 30; pagina++) {
    const q = `pageSize=100&pageNumber=${pagina}${oculto ? '&hidden=true' : ''}`
    const r = await chamarBTG(supabase, 'GET', `/${empresaBTG()}/banking/direct-debit/debits?${q}`)
    if (r.status !== 200) {
      const c = r.corpo as any
      const det = c?.data?.errors?.map((e: any) => e.detail || e.code).join('; ') || c?.errors?.map((e: any) => e.detail || e.code).join('; ')
      throw new Error(`DDA HTTP ${r.status}${det ? `: ${det}` : ''}`)
    }
    const c = r.corpo as any
    const lista: Debito[] = Array.isArray(c?.data) ? c.data : Array.isArray(c) ? c : []
    out.push(...lista.filter((d) => d && d.id))
    if (lista.length < 100) break
  }
  return out
}

export async function sincronizarDDA(supabase: SupabaseClient): Promise<ResultadoDDA> {
  const res: ResultadoDDA = { lidos: 0, novos: 0, ligados: 0, pagos: 0, baixas: 0, erros: [] }
  const amb = ambienteBTG()
  const hoje = hojeSP()

  // Só segue se as duas leituras deram certo (senão "sumiu" seria falso).
  const visiveis = await lerTodos(supabase, false)
  const ocultos = await lerTodos(supabase, true)
  const porId = new Map<string, Debito & { oculto: boolean }>()
  for (const d of visiveis) porId.set(d.id, { ...d, oculto: false })
  for (const d of ocultos) porId.set(d.id, { ...d, oculto: true })
  res.lidos = porId.size

  const { data: atuais, error } = await supabase.from('btg_dda')
    .select('id, situacao, despesa_id, expiracao').eq('ambiente', amb)
  if (error) throw new Error(error.message)
  const existentes = new Map((atuais || []).map((a: any) => [a.id as string, a]))
  const agora = new Date().toISOString()

  const linhas = Array.from(porId.values()).map((d) => ({
    id: d.id, ambiente: amb,
    valor: Math.round(Number(d.amount || 0) * 100) / 100,
    vencimento: dataOk(d.dueDate), expiracao: dataOk(d.expirationDate),
    linha_digitavel: so(d.digitableLine) || null,
    emissor_doc: so(d.payee?.taxId) || null,
    emissor_nome: (d.payee?.fantasyName || d.payee?.socialName || '').trim().slice(0, 200) || null,
    status_btg: d.status || null, oculto: d.oculto,
    situacao: 'aberto', visto_em: agora, saiu_em: null,
  }))
  res.novos = linhas.filter((l) => !existentes.has(l.id)).length
  if (linhas.length) {
    const up = await supabase.from('btg_dda').upsert(linhas, { onConflict: 'ambiente,id' })
    if (up.error) throw new Error(up.error.message)
  }

  // Sumiu da lista: pago (ainda dentro da validade) ou expirado.
  for (const a of atuais || []) {
    if (a.situacao !== 'aberto' || porId.has(a.id)) continue
    const situacao = a.expiracao && a.expiracao < hoje ? 'expirado' : 'pago'
    const u = await supabase.from('btg_dda').update({ situacao, saiu_em: agora }).eq('ambiente', amb).eq('id', a.id)
    if (u.error) { res.erros.push(u.error.message); continue }
    if (situacao === 'pago') {
      res.pagos++
      if (a.despesa_id) {
        const b = await supabase.from('despesas').update({ pago: true, pago_em: hoje })
          .eq('id', a.despesa_id).eq('pago', false).select('id')
        if (b.error) res.erros.push(b.error.message)
        else res.baixas += (b.data || []).length
      }
    }
  }

  res.ligados = await ligarDespesas(supabase, amb)
  return res
}

/** Liga boletos ainda sem despesa. Devolve quantos ligou. */
async function ligarDespesas(supabase: SupabaseClient, amb: string): Promise<number> {
  const { data: soltos } = await supabase.from('btg_dda')
    .select('id, valor, vencimento, linha_digitavel, emissor_doc')
    .eq('ambiente', amb).is('despesa_id', null).is('vinculo', null).not('vencimento', 'is', null)
  if (!soltos?.length) return 0

  const { data: usados } = await supabase.from('btg_dda').select('despesa_id').eq('ambiente', amb).not('despesa_id', 'is', null)
  const jaLigada = new Set((usados || []).map((u: any) => u.despesa_id))

  const valores = Array.from(new Set(soltos.map((s: any) => Number(s.valor))))
  const { data: desp } = await supabase.from('despesas')
    .select('id, valor, vencimento, pago, fornecedor_id, observacao')
    .is('excluido_em', null).in('valor', valores).not('vencimento', 'is', null).limit(1000)
  const fornIds = Array.from(new Set((desp || []).map((d: any) => d.fornecedor_id).filter(Boolean)))
  const { data: forn } = fornIds.length
    ? await supabase.from('fornecedores').select('id, documento').in('id', fornIds)
    : { data: [] as any[] }
  const docDe = new Map((forn || []).map((f: any) => [f.id, so(f.documento)]))

  let ligados = 0
  for (const s of soltos as any[]) {
    const cands = (desp || []).filter((d: any) =>
      !jaLigada.has(d.id) && Math.abs(Number(d.valor) - Number(s.valor)) < 0.005 && dias(d.vencimento, s.vencimento) <= 7)
    if (!cands.length) continue
    const pelaLinha = s.linha_digitavel ? cands.filter((d: any) => so(d.observacao).includes(s.linha_digitavel)) : []
    const peloDoc = s.emissor_doc ? cands.filter((d: any) => docDe.get(d.fornecedor_id) === s.emissor_doc) : []
    const mesmoDia = cands.filter((d: any) => d.vencimento === s.vencimento)
    const escolha = pelaLinha.length === 1 ? pelaLinha[0]
      : peloDoc.length === 1 ? peloDoc[0]
      : peloDoc.length === 0 && cands.length === 1 && mesmoDia.length === 1 ? cands[0]
      : null
    if (!escolha) continue
    const u = await supabase.from('btg_dda').update({ despesa_id: escolha.id, vinculo: 'auto' })
      .eq('ambiente', amb).eq('id', s.id).is('despesa_id', null)
    if (!u.error) { jaLigada.add(escolha.id); ligados++ }
  }
  return ligados
}
