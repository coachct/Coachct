'use client'
// RH › Pessoas — lista única da equipe (etapa 1 da reformulação do RH, 03/12/2026).
// Só LÊ as duas bases que já existem: `coaches` (professor e estagiário de aula)
// e `funcionarios` (recepção, limpeza, estagiário de recepção...). Não funde nada:
// pagamento, grade e escala continuam dependendo de `coaches` como sempre.
// A única escrita daqui é o `tipo` do funcionário (funcionário x estagiário).
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/hooks/useAuth'
import { createClient } from '@/lib/supabase'
import { podeVerRH } from '@/lib/rh'
import { Users, ExternalLink } from 'lucide-react'

const supabase = createClient()

type Tipo = 'professor' | 'estagiario' | 'funcionario'
type Casa = 'ct' | 'club' | 'geral'

type Pessoa = {
  chave: string
  base: 'coaches' | 'funcionarios'
  id: string
  nome: string
  tipo: Tipo
  funcao: string
  casas: Casa[]
  unidades: string[]
  inicio: string | null
  saida: string | null
  ativo: boolean
}

const TIPO_LABEL: Record<Tipo, string> = {
  professor: 'Professor',
  estagiario: 'Estagiário',
  funcionario: 'Funcionário',
}
const TIPO_PLURAL: Record<Tipo, string> = {
  professor: 'Professores',
  estagiario: 'Estagiários',
  funcionario: 'Funcionários',
}
const TIPO_COR:Record<Tipo, string> = {
  professor: 'bg-blue-100 text-blue-700',
  estagiario: 'bg-amber-100 text-amber-700',
  funcionario: 'bg-gray-100 text-gray-700',
}
const CASA_LABEL: Record<Casa, string> = { ct: 'CT', club: 'Club', geral: 'Geral' }

function fmtData(d: string | null): string {
  if (!d) return '—'
  const [y, m, dd] = d.slice(0, 10).split('-')
  return `${dd}/${m}/${y}`
}

function casaDaUnidade(tipo: string | null | undefined): Casa {
  return tipo === 'ct' ? 'ct' : 'club'
}

export default function RhPessoasPage() {
  const router = useRouter()
  const { user, loading: authLoading } = useAuth()
  const liberado = podeVerRH(user?.id)

  const [pessoas, setPessoas] = useState<Pessoa[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)

  const [fTipo, setFTipo] = useState<'todos' | Tipo>('todos')
  const [fCasa, setFCasa] = useState<'todas' | Casa>('todas')
  const [fStatus, setFStatus] = useState<'ativos' | 'inativos' | 'todos'>('ativos')
  const [busca, setBusca] = useState('')

  async function carregar() {
    setCarregando(true)
    setErro(null)
    const [rUn, rCo, rCu, rFu] = await Promise.all([
      supabase.from('unidades').select('id, nome, tipo'),
      supabase.from('coaches').select('id, nome, cargo, ativo, data_inicio, data_saida').order('nome'),
      supabase.from('coach_unidades').select('coach_id, unidade_id, ativo'),
      supabase.from('funcionarios').select('id, nome, cargo, tipo, unidade_id, data_admissao, ativo').order('nome'),
    ])
    if (rUn.error || rCo.error || rCu.error || rFu.error) {
      setErro('Não foi possível carregar a equipe.')
      setCarregando(false)
      return
    }
    const unidades = new Map<string, { nome: string; tipo: string }>()
    for (const u of rUn.data || []) unidades.set(u.id, { nome: u.nome, tipo: u.tipo })

    const vinculos = new Map<string, string[]>()
    for (const v of rCu.data || []) {
      if (v.ativo === false) continue
      vinculos.set(v.coach_id, [...(vinculos.get(v.coach_id) || []), v.unidade_id])
    }

    const lista: Pessoa[] = []
    for (const c of rCo.data || []) {
      const us = (vinculos.get(c.id) || []).map((id) => unidades.get(id)).filter(Boolean) as { nome: string; tipo: string }[]
      lista.push({
        chave: `c-${c.id}`,
        base: 'coaches',
        id: c.id,
        nome: c.nome,
        tipo: c.cargo === 'professor' ? 'professor' : 'estagiario',
        funcao: 'Coach',
        casas: Array.from(new Set(us.map((u) => casaDaUnidade(u.tipo)))),
        unidades: us.map((u) => u.nome),
        inicio: c.data_inicio,
        saida: c.data_saida,
        ativo: !!c.ativo,
      })
    }
    for (const f of rFu.data || []) {
      const u = f.unidade_id ? unidades.get(f.unidade_id) : null
      lista.push({
        chave: `f-${f.id}`,
        base: 'funcionarios',
        id: f.id,
        nome: f.nome,
        tipo: f.tipo === 'estagiario' ? 'estagiario' : 'funcionario',
        funcao: f.cargo || '—',
        casas: [u ? casaDaUnidade(u.tipo) : 'geral'],
        unidades: [u ? u.nome : 'Geral'],
        inicio: f.data_admissao,
        saida: null,
        ativo: !!f.ativo,
      })
    }
    lista.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
    setPessoas(lista)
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

  async function mudarTipoFuncionario(p: Pessoa, novo: 'funcionario' | 'estagiario') {
    const { error } = await supabase.from('funcionarios').update({ tipo: novo }).eq('id', p.id)
    if (error) {
      setErro('Não foi possível salvar o tipo.')
      return
    }
    setPessoas((ps) => ps.map((x) => (x.chave === p.chave ? { ...x, tipo: novo } : x)))
  }

  const filtradas = useMemo(() => {
    const q = busca.trim().toLowerCase()
    return pessoas.filter((p) => {
      if (fStatus === 'ativos' && !p.ativo) return false
      if (fStatus === 'inativos' && p.ativo) return false
      if (fTipo !== 'todos' && p.tipo !== fTipo) return false
      if (fCasa !== 'todas' && !p.casas.includes(fCasa)) return false
      if (q && !p.nome.toLowerCase().includes(q)) return false
      return true
    })
  }, [pessoas, fTipo, fCasa, fStatus, busca])

  // Contagem dos ativos por tipo (não muda com os filtros).
  const contagem = useMemo(() => {
    const c: Record<Tipo, number> = { professor: 0, estagiario: 0, funcionario: 0 }
    for (const p of pessoas) if (p.ativo) c[p.tipo]++
    return c
  }, [pessoas])

  if (authLoading || !liberado) return null

  const selectCls =
    'rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-[#ff2d9b]'

  return (
    <div className="min-h-screen bg-[#f3f4f6] px-0 py-6 sm:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#ff2d9b]/10 text-[#ff2d9b]">
            <Users size={20} />
          </div>
          <div>
            <h1 className="text-xl font-bold text-gray-900">Pessoas</h1>
            <p className="text-sm text-gray-500">Toda a equipe em uma lista: professores, estagiários e funcionários</p>
          </div>
        </div>

        {erro && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{erro}</div>
        )}

        <div className="mb-4 grid grid-cols-3 gap-3">
          {(['professor', 'estagiario', 'funcionario'] as Tipo[]).map((t) => (
            <button
              key={t}
              onClick={() => setFTipo(fTipo === t ? 'todos' : t)}
              className={`rounded-2xl border bg-white p-4 text-left transition ${
                fTipo === t ? 'border-[#ff2d9b]' : 'border-gray-200 hover:border-gray-300'
              }`}
            >
              <div className="text-2xl font-bold text-gray-900">{contagem[t]}</div>
              <div className="text-xs text-gray-500">{TIPO_PLURAL[t]} ativos</div>
            </button>
          ))}
        </div>

        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-gray-200 bg-white p-4">
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por nome"
            className={`${selectCls} w-56`}
          />
          <select value={fTipo} onChange={(e) => setFTipo(e.target.value as any)} className={selectCls}>
            <option value="todos">Todos os tipos</option>
            <option value="professor">Professores</option>
            <option value="estagiario">Estagiários</option>
            <option value="funcionario">Funcionários</option>
          </select>
          <select value={fCasa} onChange={(e) => setFCasa(e.target.value as any)} className={selectCls}>
            <option value="todas">CT e Club</option>
            <option value="ct">CT</option>
            <option value="club">Club</option>
            <option value="geral">Geral</option>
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
                    <th className="px-4 py-3 font-medium">Função</th>
                    <th className="px-4 py-3 font-medium">Casa</th>
                    <th className="px-4 py-3 font-medium">Unidade</th>
                    <th className="px-4 py-3 font-medium">Início</th>
                    <th className="px-4 py-3 font-medium text-right">Cadastro</th>
                  </tr>
                </thead>
                <tbody>
                  {filtradas.map((p) => (
                    <tr key={p.chave} className={`border-b border-gray-50 ${p.ativo ? '' : 'opacity-50'}`}>
                      <td className="px-4 py-3">
                        <div className="font-medium text-gray-900">{p.nome}</div>
                        {!p.ativo && <div className="text-[10px] font-semibold text-gray-400">INATIVO</div>}
                        {p.ativo && p.saida && (
                          <div className="text-[10px] font-semibold text-red-500">SAÍDA EM {fmtData(p.saida)}</div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {p.base === 'funcionarios' ? (
                          <select
                            value={p.tipo}
                            onChange={(e) => mudarTipoFuncionario(p, e.target.value as 'funcionario' | 'estagiario')}
                            className={`rounded-full border-0 px-2 py-1 text-xs font-semibold outline-none ${TIPO_COR[p.tipo]}`}
                          >
                            <option value="funcionario">Funcionário</option>
                            <option value="estagiario">Estagiário</option>
                          </select>
                        ) : (
                          <span className={`rounded-full px-2 py-1 text-xs font-semibold ${TIPO_COR[p.tipo]}`}>
                            {TIPO_LABEL[p.tipo]}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-gray-700">{p.funcao}</td>
                      <td className="px-4 py-3 text-gray-700">
                        {p.casas.length ? p.casas.map((c) => CASA_LABEL[c]).join(' + ') : '—'}
                      </td>
                      <td className="px-4 py-3 text-gray-600">{p.unidades.length ? p.unidades.join(', ') : '—'}</td>
                      <td className="px-4 py-3 text-gray-600">{fmtData(p.inicio)}</td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          href={p.base === 'coaches' ? '/admin/coaches' : '/admin/financeiro/funcionarios'}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#ff2d9b] hover:underline"
                        >
                          Abrir <ExternalLink size={12} />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
