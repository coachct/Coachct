'use client'
// Boletos que chegaram no DDA do BTG (21/12/2026), com a despesa do Contas a Pagar ligada.
// Mostra os abertos (sem os que você ocultou no BTG) e os pagos nos últimos 15 dias.
// A leitura roda sozinha de hora em hora; o botão só adianta. Só Ricardo e Ju.
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Loader2, Receipt } from 'lucide-react'
import { createClient } from '@/lib/supabase'

type Boleto = {
  id: string
  valor: number
  vencimento: string | null
  emissor_nome: string | null
  status_btg: string | null
  oculto: boolean
  situacao: 'aberto' | 'pago' | 'expirado'
  saiu_em: string | null
  despesas: { descricao: string; pago: boolean } | null
}

const supabase = createClient()
const brl = (n: number) => Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dataBR = (s: string | null) => (s ? s.split('-').reverse().join('/') : '—')
const STATUS: Record<string, string> = {
  CREATED: 'A vencer', OVERDUE: 'Vencido', SCHEDULED: 'Agendado', PAYMENT_PENDING_APPROVAL: 'Aguardando aprovação',
  PAYMENT_PROCESSING: 'Processando', PAYMENT_ADJOURNED: 'Adiado',
}

export default function BoletosDDA() {
  const [lista, setLista] = useState<Boleto[]>([])
  const [ocultos, setOcultos] = useState(0)
  const [lendo, setLendo] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    const desde = new Date(Date.now() - 15 * 86400000).toISOString()
    const { data } = await supabase.from('btg_dda')
      .select('id, valor, vencimento, emissor_nome, status_btg, oculto, situacao, saiu_em, despesas(descricao, pago)')
      .eq('ambiente', 'producao')
      .or(`situacao.eq.aberto,and(situacao.eq.pago,saiu_em.gte.${desde})`)
      .order('vencimento')
    const todos = (data || []) as unknown as Boleto[]
    setOcultos(todos.filter((b) => b.oculto && b.situacao === 'aberto').length)
    setLista(todos.filter((b) => !b.oculto || b.situacao === 'pago'))
  }, [])

  useEffect(() => { void carregar() }, [carregar])

  async function lerAgora() {
    setLendo(true); setMsg(null)
    try {
      const { data: s } = await supabase.auth.getSession()
      const r = await fetch('/api/btg/dda', { method: 'POST', headers: { Authorization: `Bearer ${s.session?.access_token || ''}` } })
      const j = await r.json()
      if (!r.ok || j.ok === false) throw new Error(j.erro || j.error || 'Falha ao ler o DDA.')
      setMsg(j.pulado ? `Não li: ${j.pulado}.`
        : `${j.lidos} boleto(s) no DDA · ${j.novos} novo(s) · ${j.ligados} ligado(s) a despesa · ${j.pagos} pago(s) · ${j.baixas} baixa(s) dada(s).`)
      await carregar()
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Falha ao ler o DDA.')
    } finally {
      setLendo(false)
    }
  }

  const semDespesa = lista.filter((b) => b.situacao === 'aberto' && !b.despesas).length

  return (
    <div className="mt-8 rounded-2xl border border-gray-200 bg-white">
      <div className="flex flex-wrap items-center gap-3 border-b border-gray-100 p-4">
        <Receipt size={18} className="text-[#ff2d9b]" />
        <div className="flex-1 min-w-0">
          <h2 className="text-sm font-semibold text-gray-900">Boletos no DDA do BTG</h2>
          <p className="text-xs text-gray-500">
            Lidos de hora em hora. Quando um boleto ligado a uma despesa é pago, a despesa recebe baixa sozinha.
            {semDespesa > 0 && <span className="font-semibold text-red-600"> {semDespesa} sem despesa lançada.</span>}
          </p>
        </div>
        <button
          onClick={lerAgora} disabled={lendo}
          className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        >
          {lendo && <Loader2 size={14} className="animate-spin" />}
          Ler DDA agora
        </button>
      </div>
      {msg && <div className="border-b border-gray-100 px-4 py-2 text-sm text-gray-700">{msg}</div>}
      {lista.length === 0 ? (
        <div className="p-6 text-sm text-gray-400">Nenhum boleto em aberto no DDA.</div>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-gray-400">
              <th className="px-4 py-2 font-medium">Vencimento</th>
              <th className="px-4 py-2 font-medium">Emissor</th>
              <th className="px-4 py-2 text-right font-medium">Valor</th>
              <th className="px-4 py-2 font-medium">Situação</th>
              <th className="px-4 py-2 font-medium">Despesa no sistema</th>
            </tr>
          </thead>
          <tbody>
            {lista.map((b) => (
              <tr key={b.id} className="border-t border-gray-100">
                <td className="px-4 py-2 text-gray-700">{dataBR(b.vencimento)}</td>
                <td className="px-4 py-2 text-gray-900">{b.emissor_nome || '—'}</td>
                <td className="px-4 py-2 text-right font-medium text-gray-900">{brl(b.valor)}</td>
                <td className="px-4 py-2">
                  {b.situacao === 'pago'
                    ? <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs text-green-700">Pago</span>
                    : <span className={`rounded-full px-2 py-0.5 text-xs ${b.status_btg === 'OVERDUE' ? 'bg-red-100 text-red-700' : 'bg-gray-100 text-gray-600'}`}>
                        {STATUS[b.status_btg || ''] || b.status_btg || '—'}
                      </span>}
                </td>
                <td className="px-4 py-2">
                  {b.despesas
                    ? <span className="text-gray-700">{b.despesas.descricao}{b.despesas.pago && <span className="text-xs text-green-600"> · paga</span>}</span>
                    : <Link href="/admin/financeiro/contas-a-pagar" className="text-xs font-semibold text-red-600 hover:underline">Sem despesa · lançar</Link>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {ocultos > 0 && (
        <div className="border-t border-gray-100 px-4 py-2 text-xs text-gray-400">
          {ocultos} boleto(s) que você ocultou no BTG não aparecem aqui.
        </div>
      )}
    </div>
  )
}
