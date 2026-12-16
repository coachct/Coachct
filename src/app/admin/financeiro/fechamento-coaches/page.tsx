'use client'

// Fechamento dos coaches: o sistema monta sozinho (Club dia 16, CT dia 1º) e aqui
// o Ricardo/Ju confere e valida. Validar = lança no Contas a Pagar (uma despesa por
// coach). O envio ao banco é na tela Pagamentos do dia. Só Ricardo e Ju.
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { CheckCircle, ChevronDown, ChevronRight, ClipboardCheck, Loader2, RefreshCw } from 'lucide-react'
import { createClient } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { podeVerRH } from '@/lib/rh'

type Unid = { unidade_id: string; unidade_nome: string; aulas: number; bonus: number; horas: number; valor_horas: number; sem_valor: number }
type Item = {
  id: string
  coach_nome: string
  unidades: Unid[]
  aulas: number
  horas: number
  bonus: number
  valor_horas: number
  fixo: number
  valor_total: number
  alerta: string | null
  status: 'pendente' | 'validado' | 'excluido'
  pago: boolean
}
type Fechamento = {
  id: string
  tipo: 'club' | 'ct'
  periodo_inicio: string
  periodo_fim: string
  vencimento: string
  status: 'rascunho' | 'validado'
  gerado_em: string
  itens: Item[]
}

const brl = (n: number) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dataBR = (s: string) => s.split('-').reverse().join('/')
const TIPO = { club: 'Club (ciclo 16→15)', ct: 'Coach CT (mês cheio)' }

export default function FechamentoCoachesPage() {
  const supabase = createClient()
  const { user, loading: carregandoAuth } = useAuth()
  const autorizado = podeVerRH(user?.id)

  const [fechs, setFechs] = useState<Fechamento[]>([])
  const [carregando, setCarregando] = useState(false)
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [aberto, setAberto] = useState<Set<string>>(new Set())
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [confirmar, setConfirmar] = useState<Fechamento | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null)

  const auth = useCallback(async () => {
    const { data: s } = await supabase.auth.getSession()
    return { Authorization: `Bearer ${s.session?.access_token || ''}` }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const carregar = useCallback(async () => {
    setCarregando(true)
    try {
      const r = await fetch('/api/rh/fechamento-coaches', { headers: await auth(), cache: 'no-store' })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'Falha ao carregar.')
      setFechs(j.fechamentos)
      setSel(new Set((j.fechamentos as Fechamento[]).flatMap(f => f.itens.filter(i => i.status === 'pendente').map(i => i.id))))
    } catch (e) {
      setMsg({ ok: false, texto: e instanceof Error ? e.message : 'Falha ao carregar.' })
    } finally {
      setCarregando(false)
    }
  }, [auth])

  useEffect(() => { if (autorizado) void carregar() }, [autorizado, carregar])

  async function post(body: any) {
    const r = await fetch('/api/rh/fechamento-coaches', {
      method: 'POST',
      headers: { ...(await auth()), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const j = await r.json()
    if (!r.ok) throw new Error(j.error || 'Falha.')
    return j
  }

  async function validar(f: Fechamento) {
    const ids = f.itens.filter(i => i.status === 'pendente' && sel.has(i.id)).map(i => i.id)
    setOcupado(f.id); setMsg(null)
    try {
      const j = await post({ acao: 'validar', itemIds: ids })
      setMsg({
        ok: !j.falhas.length,
        texto: `${j.ok.length} coach(es) lançados no Contas a Pagar com vencimento ${dataBR(f.vencimento)}.${j.falhas.length ? ` Falhou: ${j.falhas.join(' · ')}` : ''}`,
      })
      setConfirmar(null)
      await carregar()
    } catch (e) {
      setMsg({ ok: false, texto: e instanceof Error ? e.message : 'Falha ao validar.' })
    } finally {
      setOcupado(null)
    }
  }

  async function acaoItem(acao: 'excluir' | 'incluir', itemId: string) {
    setOcupado(itemId)
    try { await post({ acao, itemId }); await carregar() }
    catch (e) { setMsg({ ok: false, texto: e instanceof Error ? e.message : 'Falha.' }) }
    finally { setOcupado(null) }
  }

  async function recalcular(f: Fechamento) {
    setOcupado(f.id); setMsg(null)
    try {
      await post({ acao: 'recalcular', fechamentoId: f.id })
      setMsg({ ok: true, texto: 'Rascunho recalculado com os dados de agora.' })
      await carregar()
    } catch (e) {
      setMsg({ ok: false, texto: e instanceof Error ? e.message : 'Falha ao recalcular.' })
    } finally {
      setOcupado(null)
    }
  }

  function alternar(set: Set<string>, id: string) {
    const n = new Set(set)
    if (n.has(id)) n.delete(id); else n.add(id)
    return n
  }

  const selDe = useMemo(() => (f: Fechamento) => f.itens.filter(i => i.status === 'pendente' && sel.has(i.id)), [sel])

  if (carregandoAuth) {
    return <div className="flex items-center justify-center gap-2 py-16 text-gray-500"><Loader2 size={18} className="animate-spin" /> Carregando…</div>
  }
  if (!autorizado) return <div className="p-6 text-sm text-gray-500">Sem permissão para acessar esta página.</div>

  return (
    <div className="min-h-screen bg-[#f3f4f6] px-0 py-6 sm:px-8">
      <div className="mx-auto max-w-5xl px-4 sm:px-0">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#ff2d9b]/10 text-[#ff2d9b]">
            <ClipboardCheck size={20} />
          </div>
          <div>
            <h1 className="text-xl font-bold text-gray-900">Fechamento dos coaches</h1>
            <p className="text-sm text-gray-500">
              Montado sozinho: Club todo dia 16 (vence dia 21) e Coach CT todo dia 1º (vence dia 5). Confira e valide; só então entra no Contas a Pagar.
              O envio ao banco é em <Link href="/admin/financeiro/pagamentos-do-dia" className="underline">Pagamentos do dia</Link>.
            </p>
          </div>
        </div>

        {msg && (
          <div className={`mb-4 rounded-xl border px-4 py-3 text-sm ${msg.ok ? 'border-green-200 bg-green-50 text-green-700' : 'border-red-200 bg-red-50 text-red-700'}`}>
            {msg.texto}
          </div>
        )}

        {carregando && !fechs.length ? (
          <div className="flex items-center justify-center gap-2 py-12 text-gray-500"><Loader2 size={18} className="animate-spin" /> Carregando…</div>
        ) : !fechs.length ? (
          <div className="rounded-2xl border border-gray-200 bg-white py-12 text-center text-sm text-gray-500">Nenhum fechamento gerado ainda.</div>
        ) : fechs.map(f => {
          const pend = f.itens.filter(i => i.status === 'pendente')
          const marcados = selDe(f)
          const totalMarcado = marcados.reduce((s, i) => s + Number(i.valor_total), 0)
          const totalValidado = f.itens.filter(i => i.status === 'validado').reduce((s, i) => s + Number(i.valor_total), 0)
          return (
            <div key={f.id} className="mb-6 overflow-hidden rounded-2xl border border-gray-200 bg-white">
              <div className="flex flex-wrap items-center gap-3 border-b border-gray-100 px-4 py-3">
                <div>
                  <div className="font-semibold text-gray-900">
                    {TIPO[f.tipo]} · {dataBR(f.periodo_inicio)} a {dataBR(f.periodo_fim)}
                  </div>
                  <div className="text-xs text-gray-500">
                    Vencimento {dataBR(f.vencimento)} · gerado em {new Date(f.gerado_em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}
                  </div>
                </div>
                <span className={`ml-auto inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${f.status === 'validado' ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'}`}>
                  {f.status === 'validado' ? 'Validado' : `Aguardando validação · ${pend.length} coach(es)`}
                </span>
                {f.status === 'rascunho' && !f.itens.some(i => i.status === 'validado') && (
                  <button onClick={() => recalcular(f)} disabled={!!ocupado}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                    <RefreshCw size={13} className={ocupado === f.id ? 'animate-spin' : ''} /> Recalcular
                  </button>
                )}
              </div>

              {!f.itens.length ? (
                <div className="py-8 text-center text-sm text-gray-500">Nenhum coach a pagar neste período (ou tudo já foi lançado à mão).</div>
              ) : (
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
                    <tr>
                      <th className="w-10 px-4 py-2">
                        <input type="checkbox" disabled={!pend.length}
                          checked={pend.length > 0 && pend.every(i => sel.has(i.id))}
                          onChange={e => setSel(s => {
                            const n = new Set(s)
                            for (const i of pend) e.target.checked ? n.add(i.id) : n.delete(i.id)
                            return n
                          })} />
                      </th>
                      <th className="px-2 py-2">Coach</th>
                      <th className="px-2 py-2 text-right">Aulas</th>
                      <th className="px-2 py-2 text-right">Aulas R$</th>
                      <th className="px-2 py-2 text-right">{f.tipo === 'ct' ? 'Horas / fixo' : ''}</th>
                      <th className="px-2 py-2 text-right">Total</th>
                      <th className="px-4 py-2">Situação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {f.itens.map(i => {
                      const exp = aberto.has(i.id)
                      return (
                        <Fragment key={i.id}>
                          <tr className={i.status === 'excluido' ? 'bg-gray-50/60 text-gray-400' : ''}>
                            <td className="px-4 py-2">
                              <input type="checkbox" disabled={i.status !== 'pendente'}
                                checked={i.status === 'validado' || (i.status === 'pendente' && sel.has(i.id))}
                                onChange={() => setSel(s => alternar(s, i.id))} />
                            </td>
                            <td className="px-2 py-2">
                              <button onClick={() => setAberto(s => alternar(s, i.id))} className="inline-flex items-center gap-1 text-left font-medium text-gray-900">
                                {exp ? <ChevronDown size={14} /> : <ChevronRight size={14} />}{i.coach_nome}
                              </button>
                              {i.alerta && <span className="block pl-5 text-xs text-orange-600">⚠️ {i.alerta}</span>}
                            </td>
                            <td className="px-2 py-2 text-right">{i.aulas}</td>
                            <td className="px-2 py-2 text-right">{brl(i.bonus)}</td>
                            <td className="px-2 py-2 text-right text-xs text-gray-600">
                              {i.horas > 0 && <span className="block">{i.horas} h · {brl(i.valor_horas)}</span>}
                              {i.fixo > 0 && <span className="block">fixo {brl(i.fixo)}</span>}
                            </td>
                            <td className="px-2 py-2 text-right font-semibold text-gray-900">{brl(i.valor_total)}</td>
                            <td className="px-4 py-2 text-xs">
                              {i.status === 'validado' ? (
                                <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium ${i.pago ? 'bg-green-100 text-green-700' : 'bg-blue-100 text-blue-700'}`}>
                                  <CheckCircle size={12} /> {i.pago ? 'Pago' : 'No Contas a Pagar'}
                                </span>
                              ) : i.status === 'excluido' ? (
                                <button onClick={() => acaoItem('incluir', i.id)} disabled={!!ocupado} className="text-gray-500 underline">Fora · incluir de volta</button>
                              ) : (
                                <button onClick={() => acaoItem('excluir', i.id)} disabled={!!ocupado} className="text-gray-500 underline">Tirar deste fechamento</button>
                              )}
                            </td>
                          </tr>
                          {exp && (
                            <tr className="bg-gray-50/60">
                              <td />
                              <td colSpan={6} className="px-2 pb-3 pt-1 text-xs text-gray-600">
                                {i.unidades.map(u => (
                                  <div key={u.unidade_id}>
                                    {u.unidade_nome}: {u.aulas} aula(s) · {brl(u.bonus)}
                                    {u.horas > 0 && ` · ${u.horas} h · ${brl(u.valor_horas)}`}
                                    {u.sem_valor > 0 && <span className="text-orange-600"> · {u.sem_valor} sem valor configurado</span>}
                                  </div>
                                ))}
                                <Link href="/admin/relatorios/pagamentos-coaches" className="mt-1 inline-block underline">Ver aula por aula em Pagamento de Coaches</Link>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      )
                    })}
                  </tbody>
                </table>
              )}

              <div className="flex flex-wrap items-center justify-end gap-3 border-t border-gray-100 px-4 py-3">
                {totalValidado > 0 && <span className="text-sm text-gray-500">Já validado: {brl(totalValidado)}</span>}
                {pend.length > 0 && (
                  <>
                    <span className="text-sm text-gray-600">{marcados.length} marcado(s) · <strong>{brl(totalMarcado)}</strong></span>
                    <button onClick={() => setConfirmar(f)} disabled={!marcados.length || !!ocupado}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#ff2d9b] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#e0277f] disabled:opacity-50">
                      <CheckCircle size={16} /> Validar
                    </button>
                  </>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {confirmar && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-gray-900">Validar fechamento?</h2>
            <p className="mt-2 text-sm text-gray-600">
              {selDe(confirmar).length} coach(es), total <strong>{brl(selDe(confirmar).reduce((s, i) => s + Number(i.valor_total), 0))}</strong>.
              Entra no Contas a Pagar com vencimento <strong>{dataBR(confirmar.vencimento)}</strong>, uma despesa por coach. Nenhum dinheiro sai agora.
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <button onClick={() => setConfirmar(null)} disabled={!!ocupado} className="rounded-xl border border-gray-200 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50">Voltar</button>
              <button onClick={() => validar(confirmar)} disabled={!!ocupado}
                className="inline-flex items-center gap-2 rounded-xl bg-[#ff2d9b] px-4 py-2 text-sm font-semibold text-white hover:bg-[#e0277f] disabled:opacity-60">
                {ocupado && <Loader2 size={16} className="animate-spin" />} Validar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
