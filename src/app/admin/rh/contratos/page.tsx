'use client'
// RH › Contratos e saídas (etapa 3 da reformulação do RH, 03/12/2026).
// - Vigência do contrato de estágio (início e fim), editável aqui.
// - Saída do funcionário: só a data. A rescisão CLT é da contabilidade.
// - Saída de coach: a data também é registrada aqui (via /api/rh/pessoas); o cálculo
//   da rescisão abre aqui mesmo (RescisaoCoachModal — mesma conta da tela Coaches).
// Só Ricardo e Ju.
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/hooks/useAuth'
import { createClient } from '@/lib/supabase'
import { podeVerRH } from '@/lib/rh'
import { carregarPessoas, fmtData, TIPO_LABEL, TIPO_COR, type Pessoa, type Tipo } from '@/lib/rh-pessoas'
import { FileSignature, Save, DoorOpen, DollarSign } from 'lucide-react'
import RescisaoCoachModal from '@/components/rh/RescisaoCoachModal'

const supabase = createClient()

type Vigencia = { inicio: string; fim: string }

function hojeStr(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function diasAte(data: string): number {
  return Math.round((new Date(data + 'T00:00:00').getTime() - new Date(hojeStr() + 'T00:00:00').getTime()) / 86400000)
}

export default function RhContratosPage() {
  const router = useRouter()
  const { user, loading: authLoading } = useAuth()
  const liberado = podeVerRH(user?.id)

  const [pessoas, setPessoas] = useState<Pessoa[]>([])
  const [vig, setVig] = useState<Record<string, Vigencia>>({})
  const [salvo, setSalvo] = useState<Record<string, Vigencia>>({})
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  const [fTipo, setFTipo] = useState<'todos' | Tipo>('estagiario')
  const [fStatus, setFStatus] = useState<'ativos' | 'inativos' | 'todos'>('ativos')

  const [saindo, setSaindo] = useState<Pessoa | null>(null)
  const [sData, setSData] = useState(hojeStr())
  const [sSalvando, setSSalvando] = useState(false)
  const [rescisaoDe, setRescisaoDe] = useState<string | null>(null)

  async function carregar() {
    setCarregando(true)
    setErro(null)
    const r = await carregarPessoas(supabase)
    const e = await supabase.from('rh_estagio').select('base, pessoa_id, inicio, fim')
    if (r.erro || e.error) {
      setErro('Não foi possível carregar.')
      setCarregando(false)
      return
    }
    const m: Record<string, Vigencia> = {}
    for (const l of e.data || []) m[`${l.base}:${l.pessoa_id}`] = { inicio: l.inicio || '', fim: l.fim || '' }
    setPessoas(r.pessoas)
    setVig(m)
    setSalvo(m)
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

  const k = (p: Pessoa) => `${p.base}:${p.id}`

  function mostrarAviso(t: string) {
    setAviso(t)
    setTimeout(() => setAviso(null), 3500)
  }

  async function salvarVigencia(p: Pessoa) {
    setErro(null)
    const v = vig[k(p)] || { inicio: '', fim: '' }
    if (v.inicio && v.fim && v.fim < v.inicio) {
      setErro('O fim do contrato não pode ser antes do início.')
      return
    }
    const { error } = await supabase.from('rh_estagio').upsert({
      base: p.base, pessoa_id: p.id, inicio: v.inicio || null, fim: v.fim || null,
      atualizado_em: new Date().toISOString(),
    })
    if (error) {
      setErro('Não foi possível salvar a vigência.')
      return
    }
    setSalvo((s) => ({ ...s, [k(p)]: v }))
    mostrarAviso(`Vigência de ${p.nome} salva.`)
  }

  async function registrarSaida() {
    if (!saindo || !sData) return
    setSSalvando(true)
    setErro(null)
    // Data já passada (ou hoje): o cadastro é desativado junto. Data futura:
    // fica ativo até lá.
    let error: any = null
    if (saindo.base === 'coaches') {
      error = await saidaCoach(saindo.id, sData)
    } else {
      const dados: Record<string, any> = { data_desligamento: sData }
      if (sData <= hojeStr()) dados.ativo = false
      error = (await supabase.from('funcionarios').update(dados).eq('id', saindo.id)).error
    }
    setSSalvando(false)
    if (error) {
      setErro('Não foi possível registrar a saída.')
      return
    }
    setSaindo(null)
    mostrarAviso('Saída registrada.')
    carregar()
  }

  // Coach: mesma coluna da tela Coaches (data_saida). Data já vencida bloqueia o
  // acesso na hora, como lá; data futura fica para o cron diário.
  async function saidaCoach(coachId: string, data: string | null): Promise<any> {
    try {
      const { data: s } = await supabase.auth.getSession()
      const r = await fetch('/api/rh/pessoas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.session?.access_token || ''}` },
        body: JSON.stringify({ acao: 'saida_coach', coach_id: coachId, data }),
      })
      if (!r.ok) return true
      if (data && data < hojeStr()) {
        await fetch('/api/coaches/encerrar-vencidos', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ coach_id: coachId }),
        }).catch(() => {})
      }
      return null
    } catch {
      return true
    }
  }

  async function desfazerSaida(p: Pessoa) {
    if (!window.confirm(`Remover a data de saída de ${p.nome}?`)) return
    const error = p.base === 'coaches'
      ? await saidaCoach(p.id, null)
      : (await supabase.from('funcionarios').update({ data_desligamento: null }).eq('id', p.id)).error
    if (error) {
      setErro('Não foi possível remover a saída.')
      return
    }
    carregar()
  }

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
  const dataCls =
    'rounded-lg border border-gray-200 bg-white px-2 py-1 text-xs text-gray-900 outline-none focus:border-[#ff2d9b]'

  function seloVigencia(p: Pessoa) {
    const fim = salvo[k(p)]?.fim
    if (!p.ativo) return null
    if (!fim) return <span className="text-[10px] font-semibold text-gray-400">SEM DATA DE FIM</span>
    const d = diasAte(fim)
    if (d < 0) return <span className="text-[10px] font-semibold text-red-600">VENCIDO HÁ {-d} DIA{d === -1 ? '' : 'S'}</span>
    if (d <= 30) return <span className="text-[10px] font-semibold text-amber-600">VENCE EM {d} DIA{d === 1 ? '' : 'S'}</span>
    return null
  }

  return (
    <div className="min-h-screen bg-[#f3f4f6] px-0 py-6 sm:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#ff2d9b]/10 text-[#ff2d9b]">
            <FileSignature size={20} />
          </div>
          <div>
            <h1 className="text-xl font-bold text-gray-900">Contratos e saídas</h1>
            <p className="text-sm text-gray-500">Vigência do contrato de estágio e data de saída da equipe</p>
          </div>
        </div>

        {erro && <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{erro}</div>}
        {aviso && <div className="mb-4 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{aviso}</div>}

        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-gray-200 bg-white p-4">
          <select value={fTipo} onChange={(e) => setFTipo(e.target.value as any)} className={selectCls}>
            <option value="estagiario">Estagiários</option>
            <option value="professor">Professores</option>
            <option value="funcionario">Funcionários</option>
            <option value="todos">Todos os tipos</option>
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
                    <th className="px-4 py-3 font-medium">Entrada</th>
                    <th className="px-4 py-3 font-medium">Contrato de estágio</th>
                    <th className="px-4 py-3 font-medium">Saída</th>
                  </tr>
                </thead>
                <tbody>
                  {filtradas.map((p) => {
                    const v = vig[k(p)] || { inicio: '', fim: '' }
                    const s = salvo[k(p)] || { inicio: '', fim: '' }
                    const mudou = v.inicio !== s.inicio || v.fim !== s.fim
                    return (
                      <tr key={p.chave} className={`border-b border-gray-50 ${p.ativo ? '' : 'opacity-50'}`}>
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
                        <td className="px-4 py-3 text-gray-600">{fmtData(p.inicio)}</td>
                        <td className="px-4 py-3">
                          {p.tipo === 'estagiario' ? (
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <input type="date" value={v.inicio} className={dataCls}
                                  onChange={(e) => setVig((m) => ({ ...m, [k(p)]: { ...v, inicio: e.target.value } }))} />
                                <span className="text-xs text-gray-400">até</span>
                                <input type="date" value={v.fim} className={dataCls}
                                  onChange={(e) => setVig((m) => ({ ...m, [k(p)]: { ...v, fim: e.target.value } }))} />
                                {mudou && (
                                  <button onClick={() => salvarVigencia(p)}
                                    className="inline-flex items-center gap-1 rounded-lg bg-[#ff2d9b] px-2 py-1 text-xs font-semibold text-white hover:bg-[#e0277f]">
                                    <Save size={12} /> Salvar
                                  </button>
                                )}
                              </div>
                              <div className="mt-1">{seloVigencia(p)}</div>
                            </div>
                          ) : (
                            <span className="text-gray-300">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {p.saida ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-gray-600">{fmtData(p.saida)}</span>
                              <button onClick={() => desfazerSaida(p)} className="text-xs font-semibold text-gray-400 hover:text-red-600">
                                Remover
                              </button>
                              {p.base === 'coaches' && (
                                <button onClick={() => setRescisaoDe(p.id)} className="inline-flex items-center gap-1 text-xs font-semibold text-[#ff2d9b] hover:underline">
                                  <DollarSign size={12} /> Rescisão
                                </button>
                              )}
                            </div>
                          ) : (
                            <button onClick={() => { setSData(hojeStr()); setSaindo(p) }}
                              className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:border-gray-300">
                              <DoorOpen size={14} /> Registrar saída
                            </button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {rescisaoDe && <RescisaoCoachModal coachId={rescisaoDe} onFechar={() => setRescisaoDe(null)} />}

      {saindo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6">
            <h2 className="text-base font-bold text-gray-900">Registrar saída</h2>
            <p className="mt-1 text-sm text-gray-500">{saindo.nome}</p>
            <label className="mb-1 mt-4 block text-xs font-medium text-gray-500">Data de saída</label>
            <input type="date" value={sData} onChange={(e) => setSData(e.target.value)} className={`${selectCls} w-full`} />
            <p className="mt-3 text-xs text-gray-500">
              {saindo.base === 'coaches' ? (
                <>A grade dele para no dia seguinte à data e o acesso é bloqueado junto. Depois de registrar, o botão Rescisão calcula o que pagar até a saída.</>
              ) : (
                <>
                  {sData && sData <= hojeStr()
                    ? 'O cadastro é desativado agora e sai da próxima folha.'
                    : 'Data futura: o cadastro continua ativo até lá.'}
                  {' '}A rescisão é calculada pela contabilidade.
                </>
              )}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button onClick={() => setSaindo(null)} disabled={sSalvando} className="rounded-xl border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700">
                Cancelar
              </button>
              <button onClick={registrarSaida} disabled={!sData || sSalvando}
                className="rounded-xl bg-[#ff2d9b] px-4 py-2 text-sm font-semibold text-white hover:bg-[#e0277f] disabled:opacity-50">
                {sSalvando ? 'Salvando…' : 'Registrar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
