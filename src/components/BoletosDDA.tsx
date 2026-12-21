'use client'
// Boletos que chegaram no DDA do BTG (21/12/2026), com a despesa do Contas a Pagar ligada.
// Mostra os abertos (sem os que você ocultou no BTG) e os pagos nos últimos 15 dias.
// A leitura roda sozinha de hora em hora; o botão só adianta. Só Ricardo e Ju.
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Check, Link2, Loader2, Plus, Receipt, X } from 'lucide-react'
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
  vinculo: 'auto' | 'manual' | null
  ciente_em: string | null
  despesas: { descricao: string; pago: boolean } | null
}
type Desp = { id: string; descricao: string; valor: number; vencimento: string | null; pago: boolean }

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
  const [ligando, setLigando] = useState<Boleto | null>(null)
  const [cands, setCands] = useState<Desp[]>([])
  const [busca, setBusca] = useState('')
  const [salvando, setSalvando] = useState(false)

  const carregar = useCallback(async () => {
    const desde = new Date(Date.now() - 15 * 86400000).toISOString()
    const { data } = await supabase.from('btg_dda')
      .select('id, valor, vencimento, emissor_nome, status_btg, oculto, situacao, saiu_em, vinculo, ciente_em, despesas(descricao, pago)')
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

  async function abrirLigar(b: Boleto) {
    setLigando(b); setBusca(''); setCands([])
    const base = b.vencimento || new Date().toISOString().slice(0, 10)
    const de = new Date(Date.parse(base) - 90 * 86400000).toISOString().slice(0, 10)
    const ate = new Date(Date.parse(base) + 90 * 86400000).toISOString().slice(0, 10)
    const { data } = await supabase.from('despesas').select('id, descricao, valor, vencimento, pago')
      .is('excluido_em', null).gte('vencimento', de).lte('vencimento', ate).limit(1000)
    const v = Number(b.valor)
    const dist = (d: Desp) => Math.abs(Number(d.valor) - v) * 1000 + Math.abs(Date.parse(d.vencimento || base) - Date.parse(base)) / 86400000
    setCands(((data || []) as Desp[]).sort((x, y) => dist(x) - dist(y)))
  }

  async function salvarLigacao(despesaId: string | null) {
    if (!ligando) return
    setSalvando(true); setMsg(null)
    try {
      const { data: s } = await supabase.auth.getSession()
      const r = await fetch('/api/btg/dda/ligar', {
        method: 'POST',
        headers: { Authorization: `Bearer ${s.session?.access_token || ''}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: ligando.id, despesaId }),
      })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'Não consegui salvar.')
      setMsg(despesaId ? `Boleto ligado à despesa.${j.baixa ? ' Como o boleto já foi pago, a despesa recebeu baixa.' : ''}` : 'Boleto desligado. A ligação automática não vai religar este boleto.')
      setLigando(null)
      await carregar()
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Não consegui salvar.')
    } finally {
      setSalvando(false)
    }
  }

  async function marcarCiente(b: Boleto, ciente: boolean) {
    setMsg(null)
    try {
      const { data: s } = await supabase.auth.getSession()
      const r = await fetch('/api/btg/dda/ciente', {
        method: 'POST',
        headers: { Authorization: `Bearer ${s.session?.access_token || ''}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: b.id, ciente }),
      })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'Não consegui salvar.')
      setMsg(ciente ? `Ciente: ${b.emissor_nome || 'boleto'} saiu do alerta do dashboard.` : 'Ciente desfeito: o boleto volta ao alerta.')
      await carregar()
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Não consegui salvar.')
    }
  }

  const termo = busca.trim().toLowerCase()
  const visiveis = cands.filter((d) => !termo || d.descricao.toLowerCase().includes(termo) || String(d.valor).includes(termo.replace(',', '.'))).slice(0, 30)

  const semDespesa = lista.filter((b) => b.situacao === 'aberto' && !b.despesas && !b.ciente_em).length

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
                  <div className="flex items-center gap-2">
                    {b.despesas
                      ? <span className="text-gray-700">{b.despesas.descricao}{b.despesas.pago && <span className="text-xs text-green-600"> · paga</span>}{b.vinculo === 'manual' && <span className="text-xs text-gray-400"> · à mão</span>}</span>
                      : b.ciente_em
                        ? <span className="inline-flex items-center gap-1 text-xs text-gray-500"><Check size={12} /> Ciente
                            <button onClick={() => marcarCiente(b, false)} className="text-gray-400 underline hover:text-gray-700">desfazer</button></span>
                        : <span className="text-xs font-semibold text-red-600">Sem despesa</span>}
                    {!b.despesas && !b.ciente_em && b.situacao === 'aberto' && (
                      <button onClick={() => marcarCiente(b, true)} title="Tirar do alerta sem lançar despesa"
                        className="ml-auto inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2 py-0.5 text-xs text-gray-600 hover:bg-gray-50">
                        <Check size={12} /> Ciente
                      </button>
                    )}
                    <button onClick={() => abrirLigar(b)} title={b.despesas ? 'Trocar ou desligar a despesa' : 'Ligar a uma despesa'}
                      className={`${!b.despesas && !b.ciente_em && b.situacao === 'aberto' ? '' : 'ml-auto '}inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2 py-0.5 text-xs text-gray-600 hover:bg-gray-50`}>
                      <Link2 size={12} /> {b.despesas ? 'Trocar' : 'Ligar ou criar'}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {ligando && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-xl">
            <div className="flex items-start gap-3 border-b border-gray-100 p-5">
              <div className="flex-1">
                <h2 className="text-lg font-bold text-gray-900">Ligar boleto a uma despesa</h2>
                <p className="mt-1 text-sm text-gray-600">
                  {ligando.emissor_nome || 'Emissor'} · vence {dataBR(ligando.vencimento)} · <strong>{brl(ligando.valor)}</strong>
                </p>
              </div>
              <button onClick={() => setLigando(null)} className="text-gray-400 hover:text-gray-700"><X size={18} /></button>
            </div>
            <div className="p-5 pb-2">
              <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por descrição ou valor"
                className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none focus:border-[#ff2d9b]" />
              <p className="mt-2 text-xs text-gray-400">Despesas com vencimento até 90 dias antes ou depois, as de valor mais parecido primeiro.</p>
            </div>
            <div className="flex-1 overflow-y-auto px-5">
              {cands.length === 0 ? <div className="py-6 text-sm text-gray-400">Carregando despesas…</div>
                : visiveis.length === 0 ? <div className="py-6 text-sm text-gray-400">Nenhuma despesa encontrada.</div>
                : visiveis.map((d) => {
                  const igual = Math.abs(Number(d.valor) - Number(ligando.valor)) < 0.005
                  return (
                    <button key={d.id} disabled={salvando} onClick={() => salvarLigacao(d.id)}
                      className="flex w-full items-center gap-3 border-b border-gray-100 py-2 text-left text-sm hover:bg-gray-50 disabled:opacity-50">
                      <span className="w-24 flex-shrink-0 text-gray-500">{dataBR(d.vencimento)}</span>
                      <span className="flex-1 min-w-0 truncate text-gray-900">{d.descricao}{d.pago && <span className="text-xs text-green-600"> · paga</span>}</span>
                      <span className={`flex-shrink-0 font-medium ${igual ? 'text-green-700' : 'text-gray-900'}`}>{brl(d.valor)}</span>
                    </button>
                  )
                })}
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-gray-100 p-5">
              {ligando.despesas
                ? <button disabled={salvando} onClick={() => salvarLigacao(null)} className="text-sm font-semibold text-red-600 hover:underline disabled:opacity-50">Desligar da despesa atual</button>
                : <Link href={`/admin/financeiro/contas-a-pagar?dda=${encodeURIComponent(ligando.id)}`}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#ff2d9b] px-4 py-2 text-sm font-semibold text-white hover:bg-[#e0277f]">
                    <Plus size={14} /> Criar despesa com este boleto
                  </Link>}
              <button onClick={() => setLigando(null)} className="rounded-xl border border-gray-200 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50">Fechar</button>
            </div>
          </div>
        </div>
      )}
      {ocultos > 0 && (
        <div className="border-t border-gray-100 px-4 py-2 text-xs text-gray-400">
          {ocultos} boleto(s) que você ocultou no BTG não aparecem aqui.
        </div>
      )}
    </div>
  )
}
