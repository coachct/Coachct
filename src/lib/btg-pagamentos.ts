// "Pagamentos do dia": monta a lista de despesas a pagar com o Pix de cada
// beneficiário e envia o lote ao BTG. Só servidor.
//
// Regras:
// - Nada aqui marca despesa como paga. O BTG recebe o lote e os pagamentos
//   ficam aguardando aprovação no app/internet banking do BTG.
// - Só entra no lote: despesa em aberto, com beneficiário ligado (coach,
//   funcionário ou fornecedor), Pix ativo cadastrado e forma de pagamento que
//   não seja débito automático ou cartão.
// - Boleto (22/12/2026): basta a linha digitável na observação da despesa. Antes de
//   enviar, o boleto é consultado no BTG e o valor tem de bater com a despesa.
//   Vai em chamada separada do Pix, para uma recusa não derrubar o outro.
// - Uma despesa não pode ter dois envios "vivos" (índice único no banco).
import { randomUUID } from 'crypto'
import { SupabaseClient } from '@supabase/supabase-js'
import { ambienteBTG, chamarBTG, empresaBTG } from '@/lib/btg'
import { conferirBoleto, linhaDaObservacao, type ConferenciaBoleto } from '@/lib/btg-boleto'

export type LinhaPagamento = {
  id: string
  descricao: string
  valor: number
  vencimento: string
  origem: string | null
  forma: string | null
  beneficiario: { tipo: 'coach' | 'funcionario' | 'fornecedor'; nome: string } | null
  pix: { chave: string; tipo: string | null } | null
  /** Linha digitável (47 números) quando a forma é boleto. */
  boleto: string | null
  envio: { status: string; enviadoEm: string; erro: string | null } | null
  elegivel: boolean
  motivo: string | null
  /** Dá para escolher/trocar o beneficiário na tela (fora fechamento, folha e já enviados). */
  editavel: boolean
  // Só servidor (não vai para a tela):
  _titularNome?: string
  _documento?: string | null
}

const FORMAS_FORA = ['débito automático', 'debito automatico', 'cartão', 'cartao']
const VIVOS = ['enviado', 'aprovado', 'confirmado']

const so = (s: string | null | undefined) => (s || '').replace(/\D/g, '')

/** Texto livre aceito pelo BTG: sem acentos nem símbolos, até 50 caracteres. */
function textoBTG(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 .,\-/()]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 50).trim()
}

/** Chave no formato que o Pix espera. */
export function normalizarChave(chave: string, tipo: string | null): string {
  const c = chave.trim()
  if (tipo === 'email') return c.toLowerCase()
  if (tipo === 'cpf' || tipo === 'cnpj') return so(c)
  if (tipo === 'telefone') {
    const d = so(c)
    if (d.length === 10 || d.length === 11) return `+55${d}`
    return `+${d}`
  }
  return c.toLowerCase()
}

export function hojeSP(): string {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' })
}

/** Despesas em aberto do dia (e, se pedido, as atrasadas), já com Pix e status de envio. */
export async function listarPagamentos(
  supabase: SupabaseClient,
  data: string,
  opcoes: { atrasadas?: boolean; ids?: string[] } = {},
): Promise<LinhaPagamento[]> {
  let q = supabase
    .from('despesas')
    .select('id, descricao, valor, vencimento, origem, forma_pagamento, observacao, fornecedor_id, funcionario_id, coach_pagamento_id, beneficiario_coach_id')
    .is('excluido_em', null)
    .eq('pago', false)
    .order('vencimento')
    .order('valor', { ascending: false })
    .limit(500)
  if (opcoes.ids) q = q.in('id', opcoes.ids)
  else if (opcoes.atrasadas) q = q.lte('vencimento', data)
  else q = q.eq('vencimento', data)
  const { data: desp, error } = await q
  if (error) throw new Error('Não consegui ler as despesas.')
  const lista = desp || []
  if (!lista.length) return []

  const uniq = (xs: (string | null)[]) => Array.from(new Set(xs.filter(Boolean))) as string[]
  const cpIds = uniq(lista.map((d) => d.coach_pagamento_id))
  const { data: cps } = cpIds.length
    ? await supabase.from('coach_pagamentos').select('id, coach_id').in('id', cpIds)
    : { data: [] as { id: string; coach_id: string }[] }
  const coachDe = new Map((cps || []).map((c) => [c.id, c.coach_id as string]))

  const coachIds = uniq([...Array.from(coachDe.values()), ...lista.map((d) => d.beneficiario_coach_id)])
  const funcIds = uniq(lista.map((d) => d.funcionario_id))
  const fornIds = uniq(lista.map((d) => d.fornecedor_id))

  const [coaches, funcs, forns, dados, envios] = await Promise.all([
    coachIds.length ? supabase.from('coaches').select('id, nome, cpf').in('id', coachIds) : { data: [] },
    funcIds.length ? supabase.from('funcionarios').select('id, nome').in('id', funcIds) : { data: [] },
    fornIds.length ? supabase.from('fornecedores').select('id, nome, documento').in('id', fornIds) : { data: [] },
    supabase
      .from('dados_bancarios')
      .select('coach_id, funcionario_id, fornecedor_id, pix_chave, pix_tipo, titular_nome, titular_documento')
      .eq('ativo', true),
    supabase
      .from('btg_pagamentos')
      .select('despesa_id, status, enviado_em, erro')
      .eq('ambiente', ambienteBTG())
      .in('despesa_id', lista.map((d) => d.id))
      .order('enviado_em', { ascending: false }),
  ])

  type Pessoa = { id: string; nome: string; cpf?: string | null; documento?: string | null }
  const mapa = (xs: unknown) => new Map(((xs as Pessoa[]) || []).map((p) => [p.id, p]))
  const mCoach = mapa(coaches.data)
  const mFunc = mapa(funcs.data)
  const mForn = mapa(forns.data)

  type Dado = {
    coach_id: string | null
    funcionario_id: string | null
    fornecedor_id: string | null
    pix_chave: string | null
    pix_tipo: string | null
    titular_nome: string | null
    titular_documento: string | null
  }
  const dadosL = (dados.data as Dado[]) || []
  const dadoCoach = new Map(dadosL.filter((x) => x.coach_id).map((x) => [x.coach_id!, x]))
  const dadoFunc = new Map(dadosL.filter((x) => x.funcionario_id).map((x) => [x.funcionario_id!, x]))
  const dadoForn = new Map(dadosL.filter((x) => x.fornecedor_id).map((x) => [x.fornecedor_id!, x]))

  // Último envio de cada despesa (lista já vem do mais novo para o mais velho).
  const ultimoEnvio = new Map<string, { status: string; enviado_em: string; erro: string | null }>()
  for (const e of (envios.data as { despesa_id: string; status: string; enviado_em: string; erro: string | null }[]) || []) {
    if (!ultimoEnvio.has(e.despesa_id)) ultimoEnvio.set(e.despesa_id, e)
  }

  return lista.map((d) => {
    let beneficiario: LinhaPagamento['beneficiario'] = null
    let dado: Dado | undefined
    let documento: string | null = null
    // Fechamento do coach; ou, em despesa avulsa, o coach escolhido na tela (22/12/2026).
    const coachId = d.coach_pagamento_id ? coachDe.get(d.coach_pagamento_id) : d.beneficiario_coach_id
    if (coachId && mCoach.get(coachId)) {
      const p = mCoach.get(coachId)!
      beneficiario = { tipo: 'coach', nome: p.nome }
      dado = dadoCoach.get(coachId)
      documento = p.cpf ?? null
    } else if (d.funcionario_id && mFunc.get(d.funcionario_id)) {
      beneficiario = { tipo: 'funcionario', nome: mFunc.get(d.funcionario_id)!.nome }
      dado = dadoFunc.get(d.funcionario_id)
    } else if (d.fornecedor_id && mForn.get(d.fornecedor_id)) {
      const p = mForn.get(d.fornecedor_id)!
      beneficiario = { tipo: 'fornecedor', nome: p.nome }
      dado = dadoForn.get(d.fornecedor_id)
      documento = p.documento ?? null
    }

    const env = ultimoEnvio.get(d.id)
    const envio = env ? { status: env.status, enviadoEm: env.enviado_em, erro: env.erro } : null
    const pix = dado?.pix_chave ? { chave: dado.pix_chave, tipo: dado.pix_tipo } : null
    const forma = (d.forma_pagamento || '').trim().toLowerCase()
    const ehBoleto = forma === 'boleto'
    const bol = ehBoleto ? linhaDaObservacao(d.observacao) : { linha: null, motivo: null }
    const valor = Number(d.valor) || 0
    // O BTG exige o CPF/CNPJ de quem recebe (creditParty.taxId) e recusa o lote inteiro
    // se faltar em um item (21/12/2026). Chave Pix CPF/CNPJ já é o próprio documento.
    const tipoChave = (dado?.pix_tipo || '').toLowerCase()
    const docChave = tipoChave === 'cpf' || tipoChave === 'cnpj' ? so(dado?.pix_chave) : ''
    const docFinal = so(dado?.titular_documento) || so(documento) || docChave || null

    let motivo: string | null = null
    if (envio && VIVOS.includes(envio.status)) motivo = 'Já enviado ao BTG'
    else if (FORMAS_FORA.includes(forma)) motivo = `${d.forma_pagamento}: fora do lote`
    else if (ehBoleto) motivo = bol.motivo || (valor <= 0 ? 'Valor zerado' : null)
    else if (!beneficiario) motivo = 'Sem beneficiário ligado'
    else if (!pix) motivo = 'Sem Pix cadastrado'
    else if (valor <= 0) motivo = 'Valor zerado'
    else if (!docFinal) motivo = 'Falta o CPF/CNPJ do titular em Dados bancários'

    return {
      id: d.id,
      descricao: d.descricao,
      valor,
      vencimento: d.vencimento,
      origem: d.origem,
      forma: d.forma_pagamento,
      beneficiario,
      pix,
      boleto: bol.linha,
      envio,
      elegivel: !motivo,
      motivo,
      editavel: !d.coach_pagamento_id && d.origem !== 'folha' && !(envio && VIVOS.includes(envio.status)),
      _titularNome: dado?.titular_nome || beneficiario?.nome,
      _documento: docFinal,
    }
  })
}

function contaDebito(): { branchCode: string; number: string } {
  if (ambienteBTG() === 'sandbox') return { branchCode: '50', number: '000000050' }
  const agencia = so(process.env.BTG_CONTA_AGENCIA)
  const conta = so(process.env.BTG_CONTA_NUMERO)
  if (!agencia || !conta || !empresaBTG()) {
    throw new Error('Faltam BTG_COMPANY_ID, BTG_CONTA_AGENCIA ou BTG_CONTA_NUMERO na Vercel.')
  }
  return { branchCode: agencia, number: conta }
}

/** Consulta no BTG os boletos pedidos (só leitura), para mostrar antes de confirmar o envio. */
export async function conferirBoletos(
  supabase: SupabaseClient,
  linhas: LinhaPagamento[],
): Promise<Map<string, ConferenciaBoleto>> {
  const hoje = hojeSP()
  const res = new Map<string, ConferenciaBoleto>()
  const boletos = linhas.filter((l) => l.elegivel && l.boleto)
  for (let i = 0; i < boletos.length; i += 5) {
    await Promise.all(boletos.slice(i, i + 5).map(async (l) => {
      // Só compara CNPJ quando quem recebe é um fornecedor cadastrado.
      const doc = l.beneficiario?.tipo === 'fornecedor' ? l._documento ?? null : null
      res.set(l.id, await conferirBoleto(supabase, l.boleto!, l.valor, hoje, doc))
    }))
  }
  return res
}

export type ResultadoEnvio = { enviados: number; recusados: number; ignorados: number; erros: string[] }

/** Envia ao BTG as despesas pedidas que ainda forem elegíveis (confere tudo de novo no servidor). */
export async function enviarLote(
  supabase: SupabaseClient,
  despesaIds: string[],
  userId: string,
): Promise<ResultadoEnvio> {
  const debito = contaDebito()
  const hoje = hojeSP()
  const linhas = await listarPagamentos(supabase, hoje, { ids: despesaIds })
  const elegiveis = linhas.filter((l) => l.elegivel)
  const res: ResultadoEnvio = { enviados: 0, recusados: 0, ignorados: despesaIds.length - elegiveis.length, erros: [] }

  // Boleto que não passa na consulta nem chega a ser enviado.
  const conf = await conferirBoletos(supabase, elegiveis)
  const boletos: LinhaPagamento[] = []
  for (const l of elegiveis.filter((x) => x.boleto)) {
    const erro = conf.get(l.id)?.erro
    if (erro) {
      res.recusados++
      res.erros.push(`${l.descricao}: ${erro}`)
    } else boletos.push(l)
  }
  const pixs = elegiveis.filter((l) => !l.boleto)
  const blocos: LinhaPagamento[][] = []
  for (const grupo of [pixs, boletos]) {
    for (let i = 0; i < grupo.length; i += 20) blocos.push(grupo.slice(i, i + 20))
  }

  for (const bloco of blocos) {

    // 1) Reserva no banco ANTES de mandar: o índice único impede envio duplicado.
    const registros = bloco.map((l) => ({
      ambiente: ambienteBTG(),
      despesa_id: l.id,
      external_id: randomUUID(),
      valor: l.valor,
      beneficiario_nome: (l.boleto && conf.get(l.id)?.recebedor) || l._titularNome || l.beneficiario?.nome || l.descricao,
      tipo: l.boleto ? 'boleto' : 'pix',
      pix_chave: l.boleto ? null : normalizarChave(l.pix!.chave, l.pix!.tipo),
      linha_digitavel: l.boleto,
      data_pagamento: hoje,
      enviado_por: userId,
    }))
    const reservados: typeof registros = []
    for (const r of registros) {
      const { error } = await supabase.from('btg_pagamentos').insert(r)
      if (error) {
        res.ignorados++
        continue
      }
      reservados.push(r)
    }
    if (!reservados.length) continue

    const doc = new Map(bloco.map((l) => [l.id, l._documento]))
    const desc = new Map(bloco.map((l) => [l.id, l.descricao]))
    const items = reservados.map((r) => {
      const taxId = doc.get(r.despesa_id)
      return {
        tags: { externalId: r.external_id },
        ...(r.linha_digitavel
          ? { type: 'BANKSLIP', detail: { digitableLine: r.linha_digitavel } }
          : {
              type: 'PIX_KEY',
              detail: {
                creditParty: { name: r.beneficiario_nome, ...(taxId ? { taxId } : {}) },
                key: { value: r.pix_chave },
              },
            }),
        description: 'Just Club & CT',
        // Produção recusa "invalid-json-schema-field" com travessão/acentos/R$ (17/12/2026):
        // só letras sem acento, números e pontuação simples, até 50 caracteres.
        internalDescription: textoBTG(desc.get(r.despesa_id) || '') || 'Pagamento',
        amount: Number(r.valor.toFixed(2)),
        debitParty: debito,
        paymentDate: hoje,
      }
    })

    // 2) Manda o bloco.
    let status = 0
    let corpo: unknown = null
    let falhaRede: string | null = null
    try {
      const r = await chamarBTG(supabase, 'POST', `/${empresaBTG()}/banking/payments`, { items }, {
        'api-version': '2026-05-18',
        'x-idempotency-key': reservados[0].external_id,
      })
      status = r.status
      corpo = r.corpo
    } catch (e) {
      falhaRede = e instanceof Error ? e.message : 'erro'
    }

    // 3) Grava o resultado de cada item.
    // Produção (17/12/2026) responde { data: [ { tags.externalId, batchId, paymentId, statusCode, ... } ] }
    // e, no erro, { data: { errors: [ { detail } ] } }. O sandbox respondia { batchId, items }.
    const bruto = (corpo || {}) as Record<string, any>
    const c = (bruto.data && typeof bruto.data === 'object' ? bruto.data : bruto) as Record<string, any>
    const lista: Record<string, unknown>[] | null = Array.isArray(c) ? c : Array.isArray(c.items) ? c.items : null
    const detalheErro = Array.isArray(c.errors) ? c.errors.map((e: any) => e?.detail).filter(Boolean).join(' · ') : ''
    for (let k = 0; k < reservados.length; k++) {
      const r = reservados[k]
      const porId = lista?.find((x: any) => x?.tags?.externalId === r.external_id)
      const itensResp = lista ? { [k]: porId || lista[k] } as Record<number, Record<string, unknown>> : null
      let novoStatus = 'enviado'
      let erro: string | null = null
      if (falhaRede) {
        // Não sabemos se o BTG recebeu: fica travado como enviado, para conferir no BTG.
        erro = `Sem resposta do BTG (conferir no app antes de reenviar): ${falhaRede}`.slice(0, 500)
      } else if (status >= 400) {
        novoStatus = 'recusado'
        erro = String(detalheErro || c.error || c.message || `HTTP ${status}`).slice(0, 500)
      } else if (itensResp && itensResp[k]) {
        const it = itensResp[k]
        const st = Number(it.statusCode || 0)
        if (st >= 400 || it.error) {
          novoStatus = 'recusado'
          const dets = Array.isArray(it.errors) ? it.errors.map((e: any) => e?.detail || e?.code).filter(Boolean).join(' · ') : ''
          erro = String(dets || it.error || it.message || `HTTP ${st}`).slice(0, 500)
        }
      }
      const pid = itensResp?.[k] && (itensResp[k].paymentId || itensResp[k].id)
      await supabase
        .from('btg_pagamentos')
        .update({
          status: novoStatus,
          erro,
          http_status: status || null,
          batch_id: String(itensResp?.[k]?.batchId ?? (Array.isArray(c) ? '' : c.batchId ?? '')) || null,
          payment_id: pid ? String(pid) : null,
          resposta: corpo as object,
          atualizado_em: new Date().toISOString(),
        })
        .eq('external_id', r.external_id)
      if (novoStatus === 'recusado') {
        res.recusados++
        if (erro && !res.erros.includes(erro)) res.erros.push(erro)
      } else res.enviados++
    }
  }
  return res
}

// ---------------------------------------------------------------------------
// Baixa automática (17/12/2026). Status do BTG (ficha técnica Banking - Payments):
// CREATED, SCHEDULED, ADJOURNED, PROCESSED = ainda andando; CONFIRMED = débito feito
// (ainda pode ser estornado); FAILED, CANCELED, REVERTED = fechado, não volta.
// Só o CONFIRMED marca a despesa como paga. REVERTED desfaz a baixa que nós demos.
const FECHA: Record<string, 'falhou' | 'cancelado'> = { FAILED: 'falhou', CANCELED: 'cancelado', REVERTED: 'falhou' }

export type ResultadoStatus = { consultados: number; pagos: number; fechados: number; erros: string[] }

export async function atualizarStatusPagamentos(supabase: SupabaseClient): Promise<ResultadoStatus> {
  const res: ResultadoStatus = { consultados: 0, pagos: 0, fechados: 0, erros: [] }
  const desde = new Date(Date.now() - 15 * 86400000).toISOString()
  // Vivos, mais os confirmados recentes (para pegar estorno).
  const { data, error } = await supabase
    .from('btg_pagamentos')
    .select('id, despesa_id, status, payment_id, btg_status, data_pagamento')
    .eq('ambiente', ambienteBTG())
    .not('payment_id', 'is', null)
    .or(`status.in.(enviado,aprovado),and(status.eq.confirmado,enviado_em.gte.${desde})`)
    .limit(200)
  if (error) throw new Error(error.message)

  for (const p of (data || []) as { id: string; despesa_id: string; status: string; payment_id: string; btg_status: string | null; data_pagamento: string | null }[]) {
    let st = ''
    try {
      const r = await chamarBTG(supabase, 'GET', `/${empresaBTG()}/banking/payments/${p.payment_id}`)
      if (r.status >= 400) throw new Error(`HTTP ${r.status}`)
      const b = (r.corpo || {}) as Record<string, any>
      const o = Array.isArray(b.data) ? b.data[0] : b.data && typeof b.data === 'object' ? b.data : b
      st = String(o?.status || '').toUpperCase()
    } catch (e) {
      res.erros.push(`${p.payment_id}: ${e instanceof Error ? e.message : 'erro'}`)
      continue
    }
    res.consultados++
    if (!st) continue

    let novo = p.status
    if (st === 'CONFIRMED') novo = 'confirmado'
    else if (FECHA[st]) novo = FECHA[st]
    const agora = new Date().toISOString()
    await supabase.from('btg_pagamentos')
      .update({ btg_status: st, consultado_em: agora, ...(novo !== p.status ? { status: novo, atualizado_em: agora } : {}) })
      .eq('id', p.id)

    if (novo === 'confirmado' && p.status !== 'confirmado') {
      const { data: d } = await supabase.from('despesas')
        .update({ pago: true, pago_em: hojeSP() })
        .eq('id', p.despesa_id).eq('pago', false).select('id')
      if (d?.length) res.pagos++
    } else if (st === 'REVERTED' && p.status === 'confirmado') {
      // Estornado depois de confirmado: a despesa volta a ficar em aberto.
      await supabase.from('despesas').update({ pago: false, pago_em: null }).eq('id', p.despesa_id)
      res.fechados++
    } else if (FECHA[st] && p.status !== novo) res.fechados++
  }
  return res
}
