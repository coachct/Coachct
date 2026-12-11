// src/app/api/nfeio/automatico/route.ts
//
// Rotina de notas das vendas do Pagar.me (site, multas e taxas), a cada 10 min.
// Roda DEPOIS da venda gravada: nada aqui encosta em cobrança, crédito ou reserva.
//   1. atualiza as notas em andamento;
//   2. emite as vendas novas sem nota (fila: RPC nfeio_auto_fila);
//   3. cancela a nota de cobrança totalmente estornada no Pagar.me.
//
// Liga/desliga: botão na tela Notas Fiscais (nfeio_auto_config). Desligada, o cron
// só faz o passo 1.
// Chamadas: cron (Bearer CRON_SECRET) ou admin logado — admin é SEMPRE simulação.

import { NextRequest, NextResponse } from 'next/server'
import { exigirAdmin, supabaseAdmin } from '@/lib/api-admin'
import { nfeioAmbiente, nfeioAtivo, nfeioCompanyId } from '@/lib/nfeio'
import { sincronizarNota } from '@/lib/nfeio-notas'
import { CANCELAMENTO_RECUSADO, cancelarNota, emitirVenda, pagarmeGet } from '@/lib/nfeio-emissao'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

const CRON_SECRET = process.env.CRON_SECRET
const TEMPO_MAX_MS = 80_000   // para de pegar venda nova; sobra vai na próxima rodada
const DIAS_ESTORNO = 120

async function handler(req: NextRequest) {
  const inicio = Date.now()
  const supabase = supabaseAdmin()

  const ehCron = !!CRON_SECRET && req.headers.get('authorization') === `Bearer ${CRON_SECRET}`
  if (!ehCron) {
    const { erro } = await exigirAdmin(req, supabase)
    if (erro) return erro
  }
  const simular = !ehCron

  const { data: cfg, error: errCfg } = await supabase
    .from('nfeio_auto_config').select('ativo, incluir_pix').eq('id', true).maybeSingle()
  if (errCfg) return NextResponse.json({ error: errCfg.message }, { status: 500 })

  const ambiente = nfeioAmbiente()
  const resumo = {
    simulacao: simular, ativo: cfg?.ativo === true,
    fila: 0, emitidas: 0, valor: 0, puladas: 0, erros: 0,
    estornos_vistos: 0, canceladas: 0, cancelamentos_recusados: 0,
    avisos: [] as string[],
  }
  const detalhes: any[] = []

  // 1. Notas em andamento
  if (!simular) {
    const { data: andamento } = await supabase
      .from('notas_fiscais').select('id, status, company_id_nfeio, nfeio_invoice_id')
      .in('status', ['enviando', 'cancelando']).not('nfeio_invoice_id', 'is', null)
      .order('updated_at', { ascending: true }).limit(25)
    for (const n of andamento || []) await sincronizarNota(supabase, n)
    if (cfg?.ativo !== true || !nfeioAtivo())
      return NextResponse.json({ ...resumo, desligada: true })
  }

  // 2. Vendas novas
  const { data: fila, error: errFila } = await supabase.rpc('nfeio_auto_fila', { p_limite: 100 })
  if (errFila) resumo.avisos.push(`Fila: ${errFila.message}`)
  resumo.fila = fila?.length || 0
  try {
    const companyId = resumo.fila ? await nfeioCompanyId() : ''
    for (const v of (fila || []) as any[]) {
      if (Date.now() - inicio > TEMPO_MAX_MS) { resumo.avisos.push('Tempo esgotado: o resto fica pra próxima rodada'); break }
      const r = await emitirVenda(supabase, v.venda_id, companyId, ambiente, null, { simular })
      if (r.ok) { resumo.emitidas++; resumo.valor += Number(v.valor) }
      else if (r.status === 'erro') resumo.erros++
      else resumo.puladas++
      detalhes.push({ cliente: v.cliente_nome, valor: Number(v.valor), forma: v.forma_pagamento, ok: r.ok, motivo: r.motivo || null })
    }
  } catch (e: any) {
    resumo.avisos.push(`Emissão: ${e?.message || 'falha'}`)
  }

  // 3. Estornos
  try {
    const desde = new Date(Date.now() - DIAS_ESTORNO * 86400_000).toISOString()
    const pedidos = new Set<string>()
    let semPedido = 0
    for (let pagina = 1; pagina <= 10; pagina++) {
      const j = await pagarmeGet(`/charges?status=canceled&created_since=${encodeURIComponent(desde)}&page=${pagina}&size=30`)
      const lista: any[] = j?.data || []
      for (const c of lista) {
        resumo.estornos_vistos++
        const id = c?.order?.id || c?.order_id
        if (id) pedidos.add(id); else semPedido++
      }
      if (lista.length < 30) break
      if (pagina === 10) resumo.avisos.push('Estornos: lista maior que o limite lido')
    }
    if (semPedido) resumo.avisos.push(`Estornos: ${semPedido} cobrança(s) sem número do pedido`)

    if (pedidos.size) {
      const { data: notas, error } = await supabase
        .from('notas_fiscais').select('id, mensagem_erro')
        .in('pagarme_order_id', [...pedidos]).eq('status', 'emitida').eq('ambiente', ambiente)
      if (error) throw new Error(error.message)
      for (const n of notas || []) {
        // Recusado uma vez não fica insistindo: aparece na tela pra resolver à mão
        if ((n.mensagem_erro || '').startsWith(CANCELAMENTO_RECUSADO)) continue
        if (simular) { resumo.canceladas++; continue }
        const r = await cancelarNota(supabase, n.id, null)
        if (r.erro) resumo.cancelamentos_recusados++; else resumo.canceladas++
      }
    }
  } catch (e: any) {
    resumo.avisos.push(`Estornos: ${e?.message || 'falha'}`)
  }

  resumo.valor = Math.round(resumo.valor * 100) / 100
  if (!simular)
    await supabase.from('nfeio_auto_config')
      .update({ ultima_execucao: new Date().toISOString(), ultimo_resumo: resumo }).eq('id', true)
  return NextResponse.json({ ...resumo, detalhes })
}

export const GET = handler
export const POST = handler
