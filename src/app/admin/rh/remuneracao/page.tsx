'use client'
// RH › Remuneração (etapa 3 da reformulação do RH, 03/12/2026).
// Só LEITURA: mostra o valor atual de cada pessoa e o histórico de mudanças
// (gravado por gatilho no banco desde 03/12/2026 — mudanças anteriores não
// existem). Para alterar um valor, continua valendo a tela de cadastro.
// Só Ricardo e Ju: a RLS do histórico só responde aos dois.
import { Fragment, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/hooks/useAuth'
import { createClient } from '@/lib/supabase'
import { podeVerRH } from '@/lib/rh'
import { carregarPessoas, fmtData, TIPO_LABEL, TIPO_COR, type Pessoa, type Tipo } from '@/lib/rh-pessoas'
import { Wallet, ChevronDown, ChevronUp, ExternalLink } from 'lucide-react'

const supabase = createClient()

type Hist = {
  id: string
  base: string
  pessoa_id: string
  campo: string
  detalhe: string | null
  valor_anterior: number | null
  valor_novo: number | null
  alterado_em: string
}
type ValorAula = { coach_id: string; unidade_id: string; tipo_aula: string; valor_por_aula: number }

const CAMPO_LABEL: Record<string, string> = {
  salario_fixo: 'Salário fixo',
  valor_hora: 'Valor por hora',
  valor_por_aula: 'Valor por aula',
  salario: 'Salário',
  vale_transporte: 'Vale-transporte',
  vale_alimentacao: 'Vale-alimentação',
}

function brl(v: number | null | undefined): string {
  if (v === null || v === undefined) return '—'
  return Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

export default function RhRemuneracaoPage() {
  const router = useRouter()
  const { user, loading: authLoading } = useAuth()
  const liberado = podeVerRH(user?.id)

  const [pessoas, setPessoas] = useState<Pessoa[]>([])
  const [valores, setValores] = useState<Record<string, Record<string, number>>>({})
  const [aulas, setAulas] = useState<ValorAula[]>([])
  const [unidades, setUnidades] = useState<Record<string, string>>({})
  const [hist, setHist] = useState<Hist[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)

  const [fTipo, setFTipo] = useState<'todos' | Tipo>('todos')
  const [fStatus, setFStatus] = useState<'ativos' | 'inativos' | 'todos'>('ativos')
  const [aberta, setAberta] = useState<string | null>(null)

  async function carregar() {
    setCarregando(true)
    setErro(null)
    const [r, co, fu, cv, un, hi] = await Promise.all([
      carregarPessoas(supabase),
      supabase.from('coaches').select('id, salario_fixo, valor_hora'),
      supabase.from('funcionarios').select('id, salario, vale_transporte, vale_alimentacao'),
      supabase.from('coach_valores').select('coach_id, unidade_id, tipo_aula, valor_por_aula'),
      supabase.from('unidades').select('id, nome'),
      supabase.from('rh_remuneracao_historico')
        .select('id, base, pessoa_id, campo, detalhe, valor_anterior, valor_novo, alterado_em')
        .order('alterado_em', { ascending: false }).limit(1000),
    ])
    if (r.erro || co.error || fu.error || cv.error || un.error || hi.error) {
      setErro('Não foi possível carregar.')
      setCarregando(false)
      return
    }
    const v: Record<string, Record<string, number>> = {}
    for (const c of co.data || []) v[`coaches:${c.id}`] = { salario_fixo: Number(c.salario_fixo || 0), valor_hora: Number(c.valor_hora || 0) }
    for (const f of fu.data || []) v[`funcionarios:${f.id}`] = {
      salario: Number(f.salario || 0), vale_transporte: Number(f.vale_transporte || 0), vale_alimentacao: Number(f.vale_alimentacao || 0),
    }
    const u: Record<string, string> = {}
    for (const x of un.data || []) u[x.id] = x.nome
    setPessoas(r.pessoas)
    setValores(v)
    setAulas((cv.data || []) as ValorAula[])
    setUnidades(u)
    setHist((hi.data || []) as Hist[])
    setCarregando(false)
  }

  useEffect(() => {
    if (authLoading) return
    if (!liberado) {
      router.replace('/admin/dashboard')
      return
    }
    carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, liberado])

  const filtradas = useMemo(() => {
    return pessoas.filter((p) => {
      if (fStatus === 'ativos' && !p.ativo) return false
      if (fStatus === 'inativos' && p.ativo) return false
      if (fTipo !== 'todos' && p.tipo !== fTipo) return false
      return true
    })
  }, [pessoas, fTipo, fStatus])

  if (authLoading || !liberado) return null

  const selectCls =
    'rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-[#ff2d9b]'
  const k = (p: Pessoa) => `${p.base}:${p.id}`

  return (
    <div className="min-h-screen bg-[#f3f4f6] px-0 py-6 sm:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#ff2d9b]/10 text-[#ff2d9b]">
            <Wallet size={20} />
          </div>
          <div>
            <h1 className="text-xl font-bold text-gray-900">Remuneração</h1>
            <p className="text-sm text-gray-500">Valor atual de cada pessoa e o histórico de mudanças desde 03/12/2026</p>
          </div>
        </div>

        {erro && <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{erro}</div>}

        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-gray-200 bg-white p-4">
          <select value={fTipo} onChange={(e) => setFTipo(e.target.value as any)} className={selectCls}>
            <option value="todos">Todos os tipos</option>
            <option value="professor">Professores</option>
            <option value="estagiario">Estagiários</option>
            <option value="funcionario">Funcionários</option>
          </select>
          <select value={fStatus} onChange={(e) => setFStatus(e.target.value as any)} className={selectCls}>
            <option value="ativos">Ativos</option>
            <option value="inativos">Inativos</option>
            <option value="todos">Todos</option>
          </select>
          <span className="ml-auto text-sm text-gray-500">
            {filtradas.length} {filtradas.length === 1 ? 'pessoa' : 'pessoas'}
          </span>
        </div>

        <div className="rounded-2xl border border-gray-200 bg-white">
          {carregando ? (
            <div className="p-8 text-center text-sm text-gray-500">Carregando…</div>
          ) : filtradas.length === 0 ? (
            <div className="p-8 text-center text-sm text-gray-500">Ninguém encontrado com esses filtros.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-gray-100 text-xs uppercase tracking-wide text-gray-400">
                    <th className="px-4 py-3 font-medium">Nome</th>
                    <th className="px-4 py-3 font-medium">Tipo</th>
                    <th className="px-4 py-3 text-right font-medium">Fixo / salário</th>
                    <th className="px-4 py-3 text-right font-medium">Valor por hora</th>
                    <th className="px-4 py-3 text-right font-medium">VT</th>
                    <th className="px-4 py-3 text-right font-medium">VA</th>
                    <th className="px-4 py-3 text-right font-medium">Detalhes</th>
                  </tr>
                </thead>
                <tbody>
                  {filtradas.map((p) => {
                    const v = valores[k(p)] || {}
                    const coach = p.base === 'coaches'
                    const exp = aberta === p.chave
                    const h = hist.filter((x) => x.base === p.base && x.pessoa_id === p.id)
                    const va = coach ? aulas.filter((a) => a.coach_id === p.id) : []
                    return (
                      <Fragment key={p.chave}>
                        <tr className={`border-b border-gray-50 ${p.ativo ? '' : 'opacity-50'}`}>
                          <td className="px-4 py-3">
                            <div className="font-medium text-gray-900">{p.nome}</div>
                            <div className="text-xs text-gray-500">
                              {p.funcao} · {p.unidades.length ? p.unidades.join(', ') : '—'}
                              {!p.ativo && <span className="ml-2 text-[10px] font-semibold text-gray-400">INATIVO</span>}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <span className={`rounded-full px-2 py-1 text-xs font-semibold ${TIPO_COR[p.tipo]}`}>
                              {TIPO_LABEL[p.tipo]}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right text-gray-900">{brl(coach ? v.salario_fixo : v.salario)}</td>
                          <td className="px-4 py-3 text-right text-gray-700">{coach ? brl(v.valor_hora) : '—'}</td>
                          <td className="px-4 py-3 text-right text-gray-700">{coach ? '—' : brl(v.vale_transporte)}</td>
                          <td className="px-4 py-3 text-right text-gray-700">{coach ? '—' : brl(v.vale_alimentacao)}</td>
                          <td className="px-4 py-3 text-right">
                            <button onClick={() => setAberta(exp ? null : p.chave)}
                              className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:border-gray-300">
                              {coach ? 'Aulas e histórico' : 'Histórico'} ({h.length}) {exp ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                            </button>
                          </td>
                        </tr>
                        {exp && (
                          <tr className="border-b border-gray-100 bg-gray-50">
                            <td colSpan={7} className="px-4 py-4">
                              {coach && (
                                <div className="mb-4">
                                  <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">Valor por aula</div>
                                  {va.length === 0 ? (
                                    <div className="text-sm text-gray-500">Nenhum valor por aula cadastrado.</div>
                                  ) : (
                                    <div className="flex flex-wrap gap-2">
                                      {va.map((a, i) => (
                                        <span key={i} className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs text-gray-700">
                                          {unidades[a.unidade_id] || '—'} · {a.tipo_aula}: <strong>{brl(a.valor_por_aula)}</strong>
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              )}
                              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">Histórico de mudanças</div>
                              {h.length === 0 ? (
                                <div className="text-sm text-gray-500">Nenhuma mudança registrada desde 03/12/2026.</div>
                              ) : (
                                <div className="space-y-1.5">
                                  {h.map((x) => (
                                    <div key={x.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs text-gray-700">
                                      <span className="text-gray-400">{fmtData(x.alterado_em)}</span>
                                      <span className="font-semibold">{CAMPO_LABEL[x.campo] || x.campo}</span>
                                      {x.detalhe && <span className="text-gray-500">({x.detalhe})</span>}
                                      <span>{brl(x.valor_anterior)} → <strong>{brl(x.valor_novo)}</strong></span>
                                    </div>
                                  ))}
                                </div>
                              )}
                              <Link
                                href={coach ? '/admin/coaches' : '/admin/financeiro/funcionarios'}
                                className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#ff2d9b] hover:underline"
                              >
                                Alterar valores na tela de cadastro <ExternalLink size={12} />
                              </Link>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
