// Emissão e cancelamento de UMA nota. Usado pela tela (rotas /api/admin/nfeio/*)
// e pela rotina automática (/api/nfeio/automatico) — a trava mora aqui, num lugar só.
//
// Venda do Pagar.me (site, multa, taxa): antes de emitir, confere no próprio
// Pagar.me se o pedido continua pago. Estornada não ganha nota; sem resposta, não emite.

import { SupabaseClient } from '@supabase/supabase-js'
import { cpfValido, nfeioCancelar, nfeioEmitir, statusDoFlow } from './nfeio'
import { sincronizarNota } from './nfeio-notas'

const PAGARME_API_URL = 'https://api.pagar.me/core/v5'

// Antes disso a nota do Pagar.me saía pelo app NFe.io do Hub
export const PAGARME_NOTA_DESDE = '2026-11-01T00:00:00-03:00'

export const CANCELAMENTO_RECUSADO = 'Cancelamento recusado'

export type ResultadoNota = { venda_id: string; ok: boolean; status?: string; motivo?: string }

export async function pagarmeGet(caminho: string): Promise<any> {
  const resp = await fetch(`${PAGARME_API_URL}${caminho}`, {
    headers: {
      Authorization: `Basic ${Buffer.from(`${process.env.PAGARME_API_KEY}:`).toString('base64')}`,
      Accept: 'application/json',
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  })
  if (!resp.ok) throw new Error(`Pagar.me HTTP ${resp.status}`)
  return resp.json()
}

/** null = pode emitir; texto = motivo pra não emitir. */
async function motivoPedidoNaoPago(orderId: string): Promise<string | null> {
  try {
    const order = await pagarmeGet(`/orders/${orderId}`)
    const charges: any[] = order?.charges || []
    if (charges.some(c => c?.status === 'paid')) return null
    const st = charges[0]?.status || order?.status || 'desconhecido'
    return ['canceled', 'refunded', 'chargedback'].includes(st)
      ? 'Estornada no Pagar.me'
      : `Pedido não está pago no Pagar.me (${st})`
  } catch (e: any) {
    return `Não foi possível conferir o pagamento: ${e?.message || 'falha no Pagar.me'}`
  }
}

export async function emitirVenda(
  supabase: SupabaseClient,
  vendaId: string,
  companyId: string,
  ambiente: 'teste' | 'producao',
  userId: string | null,
  opcoes: { simular?: boolean } = {}
): Promise<ResultadoNota> {
  const nao = (motivo: string): ResultadoNota => ({ venda_id: vendaId, ok: false, motivo })

  const { data: venda } = await supabase
    .from('vendas')
    .select('id, cliente_id, unidade_id, valor_total, forma_pagamento, observacao, vendido_em, excluido_em')
    .eq('id', vendaId).maybeSingle()
  if (!venda || venda.excluido_em) return nao('Venda não encontrada')

  const valor = Number(venda.valor_total) || 0
  if (valor <= 0 || venda.forma_pagamento === 'cortesia') return nao('Venda sem valor (cortesia)')

  // Origem. Erro de leitura aqui não pode virar "balcão": pularia a checagem do estorno.
  const { data: online, error: errOnline } = await supabase
    .from('pagamentos_pendentes').select('pagarme_order_id').eq('venda_id', vendaId).limit(1)
  if (errOnline) return nao(`Falha ao ler a origem da venda: ${errOnline.message}`)
  const orderObs = (venda.observacao || '').match(/order_id (or_\w+)/)?.[1] || null
  const ehPagarme = !!online?.length || !!orderObs
  const orderId = online?.[0]?.pagarme_order_id || orderObs

  if (ehPagarme) {
    if (new Date(venda.vendido_em) < new Date(PAGARME_NOTA_DESDE))
      return nao('Venda do Pagar.me anterior a 01/11/2026 (emitida pela integração antiga)')
    if (!orderId) return nao('Venda do Pagar.me sem número do pedido')
  }

  const { data: cliente } = await supabase
    .from('clientes').select('nome, cpf, email').eq('id', venda.cliente_id).maybeSingle()
  const email = (cliente?.email || '').trim()
  if (!cliente || !cpfValido(cliente.cpf || '') || !/^\S+@\S+\.\S+$/.test(email))
    return nao('Corrigir cadastro (CPF ou e-mail)')

  const { data: existente, error: errExistente } = await supabase
    .from('notas_fiscais').select('id, status')
    .eq('venda_id', vendaId).eq('ambiente', ambiente).neq('status', 'cancelada')
    .maybeSingle()
  if (errExistente) return nao(`Falha ao consultar a nota: ${errExistente.message}`)
  if (existente && existente.status !== 'erro') return nao('Venda já tem nota')

  if (ehPagarme) {
    const motivo = await motivoPedidoNaoPago(orderId!)
    if (motivo) return nao(motivo)
  }

  if (opcoes.simular) return { venda_id: vendaId, ok: true, status: 'simulada' }

  // Reserva a nota (status 'enviando') antes de chamar a API
  const pagarmeOrderId = ehPagarme ? orderId : null
  let notaId: string
  if (existente) {
    const { data: reaberta } = await supabase
      .from('notas_fiscais')
      .update({ status: 'enviando', mensagem_erro: null, nfeio_invoice_id: null, numero_nota: null,
                emitida_por: userId, company_id_nfeio: companyId, valor, pagarme_order_id: pagarmeOrderId })
      .eq('id', existente.id).eq('status', 'erro')
      .select('id').maybeSingle()
    if (!reaberta) return nao('Venda já tem nota')
    notaId = reaberta.id
  } else {
    const { data: nova, error: errIns } = await supabase
      .from('notas_fiscais')
      .insert({ venda_id: vendaId, unidade_id: venda.unidade_id, ambiente, company_id_nfeio: companyId,
                status: 'enviando', valor, emitida_por: userId, pagarme_order_id: pagarmeOrderId })
      .select('id').single()
    if (errIns || !nova)
      return nao(errIns?.code === '23505' ? 'Venda já tem nota' : (errIns?.message || 'Falha ao registrar a nota'))
    notaId = nova.id
  }

  try {
    const { invoiceId, dados } = await nfeioEmitir(
      companyId,
      { nome: cliente.nome, cpf: cliente.cpf, email },
      valor,
      `${notaId}.${Date.now()}`
    )
    const status = statusDoFlow(dados?.flowStatus, 'enviando') || 'enviando'
    await supabase.from('notas_fiscais').update({
      nfeio_invoice_id: invoiceId,
      status,
      numero_nota: dados?.number ? String(dados.number) : null,
      mensagem_erro: status === 'erro' ? (dados?.flowMessage || 'Emissão recusada') : null,
    }).eq('id', notaId)
    return { venda_id: vendaId, ok: status !== 'erro', status }
  } catch (e: any) {
    const msg = e?.message || 'Falha ao chamar a NFE.io'
    await supabase.from('notas_fiscais').update({ status: 'erro', mensagem_erro: msg }).eq('id', notaId)
    return { venda_id: vendaId, ok: false, status: 'erro', motivo: msg }
  }
}

/** Pede o cancelamento de uma nota EMITIDA. Recusado, ela volta pra 'emitida' com o motivo. */
export async function cancelarNota(
  supabase: SupabaseClient, notaId: string, userId: string | null
): Promise<{ http: number; status?: string; erro?: string }> {
  // Trava a linha: só sai de 'emitida' uma vez
  const { data: nota } = await supabase
    .from('notas_fiscais')
    .update({ status: 'cancelando', cancelada_por: userId, mensagem_erro: null })
    .eq('id', notaId).eq('status', 'emitida')
    .select('id, status, company_id_nfeio, nfeio_invoice_id')
    .maybeSingle()
  if (!nota) return { http: 409, erro: 'Só dá pra cancelar nota emitida' }
  if (!nota.nfeio_invoice_id) {
    await supabase.from('notas_fiscais')
      .update({ status: 'emitida', mensagem_erro: `${CANCELAMENTO_RECUSADO}: nota sem id da NFE.io` }).eq('id', nota.id)
    return { http: 409, erro: 'Nota sem id da NFE.io' }
  }

  try {
    await nfeioCancelar(nota.company_id_nfeio, nota.nfeio_invoice_id)
  } catch (e: any) {
    const msg = e?.message || 'Falha ao cancelar na NFE.io'
    await supabase.from('notas_fiscais')
      .update({ status: 'emitida', cancelada_por: null, mensagem_erro: `${CANCELAMENTO_RECUSADO}: ${msg}` })
      .eq('id', nota.id)
    return { http: 502, erro: msg }
  }
  const r = await sincronizarNota(supabase, nota)
  return { http: 200, status: r.status }
}
