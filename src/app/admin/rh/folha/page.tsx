'use client'
// RH › Folha da contabilidade (03/12/2026).
// O Ricardo sobe o PDF da folha (Relação de Cálculo) que a contabilidade manda.
// O sistema lê cada pessoa e mostra, lado a lado com o cadastro e o Contas a Pagar:
//  1. salário lançado x líquido da folha  → decisão do Ricardo: vale o LÍQUIDO
//  2. diferenças de cadastro (salário, admissão, saída) → botão Aplicar, um a um
//  3. quem está no cadastro e não na folha, e o contrário
//  4. guias que a folha gera (só informativo)
// Nada muda sozinho ao subir o arquivo. Só Ricardo e Ju.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/hooks/useAuth'
import { createClient } from '@/lib/supabase'
import { podeVerRH } from '@/lib/rh'
import { fmtData } from '@/lib/rh-pessoas'
import { FileSpreadsheet, Upload, Loader2, CheckCircle2, AlertTriangle } from 'lucide-react'

const supabase = createClient()

type Folha = {
  id: string
  competencia: string
  arquivo_nome: string
  total_liquido: number | null
  total_funcionarios: number | null
  conferido: boolean
  guias: { fgts_guia_mensal?: number | null; inss?: number | null; sindical?: number | null }
  criado_em: string
}
type Linha = {
  id: string
  codigo: string
  nome: string
  cargo: string | null
  filial: string | null
  admissao: string | null
  demissao: string | null
  situacao: string | null
  salario_base: number
  liquido: number
  liquido_rescisao: number | null
  pro_labore: boolean
  funcionario_id: string | null
}
type Func = {
  id: string
  nome: string
  tipo: string
  cargo: string | null
  salario: number
  data_admissao: string | null
  data_desligamento: string | null
  ativo: boolean
}
type Despesa = { id: string; funcionario_id: string; valor: number; pago: boolean; observacao: string | null }

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']

function brl(v: number | null | undefined): string {
  if (v === null || v === undefined) return '—'
  return Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}
function nomeComp(c: string): string {
  const [a, m] = c.split('-')
  return `${MESES[Number(m) - 1]} de ${a}`
}
function igual(a: number, b: number): boolean {
  return Math.abs(Number(a) - Number(b)) < 0.005
}
function hojeStr(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export default function RhFolhaPage() {
  const router = useRouter()
  const { user, loading: authLoading } = useAuth()
  const liberado = podeVerRH(user?.id)
  const inputRef = useRef<HTMLInputElement>(null)

  const [folhas, setFolhas] = useState<Folha[]>([])
  const [sel, setSel] = useState<string | null>(null)
  const [linhas, setLinhas] = useState<Linha[]>([])
  const [funcs, setFuncs] = useState<Func[]>([])
  const [despesas, setDespesas] = useState<Despesa[]>([])
  const [carregando, setCarregando] = useState(true)
  const [enviando, setEnviando] = useState(false)
  const [aplicando, setAplicando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  const folha = folhas.find((f) => f.id === sel) || null

  async function carregarFolhas(selecionar?: string) {
    const { data, error } = await supabase
      .from('rh_folhas')
      .select('id, competencia, arquivo_nome, total_liquido, total_funcionarios, conferido, guias, criado_em')
      .order('competencia', { ascending: false })
    if (error) { setErro('Não foi possível carregar as folhas.'); return }
    const lista = (data || []) as Folha[]
    setFolhas(lista)
    const alvo = selecionar ? lista.find((f) => f.competencia === selecionar)?.id : null
    setSel((atual) => alvo || atual || lista[0]?.id || null)
  }

  async function carregarDetalhe(f: Folha) {
    const [l, fu, cat] = await Promise.all([
      supabase.from('rh_folha_linhas')
        .select('id, codigo, nome, cargo, filial, admissao, demissao, situacao, salario_base, liquido, liquido_rescisao, pro_labore, funcionario_id')
        .eq('folha_id', f.id).order('nome'),
      supabase.from('funcionarios').select('id, nome, tipo, cargo, salario, data_admissao, data_desligamento, ativo').order('nome'),
      supabase.from('categorias_despesa').select('id, nome').eq('nome', 'Salário'),
    ])
    if (l.error || fu.error || cat.error) { setErro('Não foi possível carregar a folha.'); return }
    setLinhas((l.data || []) as Linha[])
    setFuncs((fu.data || []) as Func[])
    const catIds = (cat.data || []).map((c: any) => c.id)
    if (catIds.length === 0) { setDespesas([]); return }
    const d = await supabase.from('despesas')
      .select('id, funcionario_id, valor, pago, observacao')
      .eq('origem', 'folha').eq('competencia', f.competencia).is('excluido_em', null).in('categoria_id', catIds)
    if (d.error) { setErro('Não foi possível carregar os lançamentos.'); return }
    setDespesas((d.data || []) as Despesa[])
  }

  useEffect(() => {
    if (authLoading) return
    if (!liberado) { router.replace('/admin/dashboard'); return }
    carregarFolhas().then(() => setCarregando(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, liberado])

  useEffect(() => {
    if (folha) carregarDetalhe(folha)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel])

  function mostrarAviso(t: string) { setAviso(t); setTimeout(() => setAviso(null), 4000) }

  async function enviar(file: File | null, forcar = false) {
    if (!file) return
    setErro(null)
    setEnviando(true)
    try {
      const { data } = await supabase.auth.getSession()
      const fd = new FormData()
      fd.append('file', file)
      if (forcar) fd.append('forcar', '1')
      const r = await fetch('/api/rh/folha', {
        method: 'POST', headers: { Authorization: `Bearer ${data.session?.access_token || ''}` }, body: fd,
      })
      const j = await r.json().catch(() => ({}))
      if (r.status === 409 && j.pode_forcar) {
        setEnviando(false)
        if (window.confirm(`${j.error}\n\nSubstituir mesmo assim?`)) return enviar(file, true)
        return
      }
      if (!r.ok) throw new Error(j.error || 'Não foi possível enviar a folha.')
      await carregarFolhas(j.competencia)
      const atual = folhas.find((f) => f.competencia === j.competencia)
      if (atual && atual.id === sel) await carregarDetalhe(atual)
      mostrarAviso(`Folha de ${nomeComp(j.competencia)} lida: ${j.pessoas} pessoas.`)
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível enviar a folha.')
    }
    setEnviando(false)
  }

  const funcPorId = useMemo(() => new Map(funcs.map((f) => [f.id, f])), [funcs])
  const despPorFunc = useMemo(() => {
    const m = new Map<string, Despesa[]>()
    for (const d of despesas) m.set(d.funcionario_id, [...(m.get(d.funcionario_id) || []), d])
    return m
  }, [despesas])

  const casadas = linhas.filter((l) => l.funcionario_id && funcPorId.has(l.funcionario_id))
  const semCadastro = linhas.filter((l) => !l.funcionario_id || !funcPorId.has(l.funcionario_id))
  const idsNaFolha = new Set(casadas.map((l) => l.funcionario_id))
  const foraDaFolha = funcs.filter((f) => f.ativo && !idsNaFolha.has(f.id))

  // 1. Salário lançado x líquido
  const salarios = casadas.map((l) => {
    const ds = despPorFunc.get(l.funcionario_id as string) || []
    const lancado = ds.reduce((s, d) => s + Number(d.valor), 0)
    const pago = ds.length > 0 && ds.every((d) => d.pago)
    return { l, ds, lancado, pago }
  })
  const ajustaveis = salarios.filter((s) => s.ds.length === 1 && !s.pago && !igual(s.lancado, s.l.liquido) && s.l.liquido > 0)
  const totLancado = salarios.reduce((s, x) => s + x.lancado, 0)
  const totLiquido = salarios.filter((x) => x.ds.length > 0).reduce((s, x) => s + Number(x.l.liquido), 0)

  async function usarLiquido() {
    if (ajustaveis.length === 0 || !folha) return
    if (!window.confirm(`Trocar o valor de ${ajustaveis.length} lançamento(s) de salário pelo líquido da folha?`)) return
    setAplicando(true)
    setErro(null)
    let falhas = 0
    for (const s of ajustaveis) {
      const d = s.ds[0]
      const nota = `Líquido da folha da contabilidade (antes: ${brl(d.valor)})`
      const { error } = await supabase.from('despesas')
        .update({ valor: s.l.liquido, observacao: d.observacao ? `${d.observacao} · ${nota}` : nota })
        .eq('id', d.id).eq('pago', false)
      if (error) falhas++
    }
    await carregarDetalhe(folha)
    setAplicando(false)
    if (falhas) setErro(`${falhas} lançamento(s) não puderam ser atualizados.`)
    else mostrarAviso('Lançamentos atualizados com o líquido da folha.')
  }

  // 2. Diferenças de cadastro
  type Dif = { chave: string; l: Linha; f: Func; campo: 'salario' | 'data_admissao' | 'data_desligamento'; rotulo: string; cadastro: string; naFolha: string; valor: any }
  const difs: Dif[] = []
  for (const l of casadas) {
    const f = funcPorId.get(l.funcionario_id as string) as Func
    if (!l.pro_labore && !igual(f.salario, l.salario_base)) {
      difs.push({ chave: `${l.id}-s`, l, f, campo: 'salario', rotulo: 'Salário', cadastro: brl(f.salario), naFolha: brl(l.salario_base), valor: l.salario_base })
    }
    if (l.admissao && f.data_admissao !== l.admissao) {
      difs.push({ chave: `${l.id}-a`, l, f, campo: 'data_admissao', rotulo: 'Admissão', cadastro: fmtData(f.data_admissao), naFolha: fmtData(l.admissao), valor: l.admissao })
    }
    if (l.demissao && f.data_desligamento !== l.demissao) {
      difs.push({ chave: `${l.id}-d`, l, f, campo: 'data_desligamento', rotulo: 'Saída', cadastro: fmtData(f.data_desligamento), naFolha: fmtData(l.demissao), valor: l.demissao })
    }
  }

  async function aplicarDif(d: Dif) {
    if (!folha) return
    setErro(null)
    const dados: Record<string, any> = { [d.campo]: d.valor }
    if (d.campo === 'data_desligamento' && d.valor <= hojeStr()) dados.ativo = false
    const { error } = await supabase.from('funcionarios').update(dados).eq('id', d.f.id)
    if (error) { setErro('Não foi possível atualizar o cadastro.'); return }
    await carregarDetalhe(folha)
    mostrarAviso(`${d.rotulo} de ${d.f.nome} atualizado no cadastro.`)
  }

  if (authLoading || !liberado) return null

  const card = 'mb-4 rounded-2xl border border-gray-200 bg-white'
  const th = 'px-4 py-3 font-medium'
  const cabecalho = 'border-b border-gray-100 text-xs uppercase tracking-wide text-gray-400'

  return (
    <div className="min-h-screen bg-[#f3f4f6] px-0 py-6 sm:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#ff2d9b]/10 text-[#ff2d9b]">
              <FileSpreadsheet size={20} />
            </div>
            <div>
              <h1 className="text-xl font-bold text-gray-900">Folha da contabilidade</h1>
              <p className="text-sm text-gray-500">Suba o PDF da folha unificada do mês para conferir com o cadastro e o Contas a Pagar</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {folhas.length > 0 && (
              <select value={sel || ''} onChange={(e) => setSel(e.target.value)}
                className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-[#ff2d9b]">
                {folhas.map((f) => <option key={f.id} value={f.id}>{nomeComp(f.competencia)}</option>)}
              </select>
            )}
            <button onClick={() => inputRef.current?.click()} disabled={enviando}
              className="inline-flex items-center gap-2 rounded-xl bg-[#ff2d9b] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#e0277f] disabled:opacity-60">
              {enviando ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
              {enviando ? 'Lendo…' : 'Enviar folha (PDF)'}
            </button>
            <input ref={inputRef} type="file" accept="application/pdf" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0] || null; e.target.value = ''; enviar(f) }} />
          </div>
        </div>

        {erro && <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{erro}</div>}
        {aviso && <div className="mb-4 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{aviso}</div>}

        {carregando ? (
          <div className={`${card} p-8 text-center text-sm text-gray-500`}>Carregando…</div>
        ) : !folha ? (
          <div className={`${card} p-8 text-center text-sm text-gray-500`}>Nenhuma folha enviada ainda.</div>
        ) : (
          <>
            <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
              <div className="rounded-2xl border border-gray-200 bg-white p-4">
                <div className="text-xs text-gray-500">Competência</div>
                <div className="text-lg font-bold text-gray-900">{nomeComp(folha.competencia)}</div>
              </div>
              <div className="rounded-2xl border border-gray-200 bg-white p-4">
                <div className="text-xs text-gray-500">Pessoas na folha</div>
                <div className="text-lg font-bold text-gray-900">{folha.total_funcionarios ?? linhas.length}</div>
              </div>
              <div className="rounded-2xl border border-gray-200 bg-white p-4">
                <div className="text-xs text-gray-500">Líquido total</div>
                <div className="text-lg font-bold text-gray-900">{brl(folha.total_liquido)}</div>
              </div>
              <div className={`rounded-2xl border p-4 ${folha.conferido ? 'border-green-200 bg-green-50' : 'border-amber-200 bg-amber-50'}`}>
                <div className="text-xs text-gray-500">Leitura do arquivo</div>
                <div className={`flex items-center gap-1 text-sm font-bold ${folha.conferido ? 'text-green-700' : 'text-amber-700'}`}>
                  {folha.conferido ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                  {folha.conferido ? 'Soma bate com o total' : 'Soma NÃO bate: confira'}
                </div>
              </div>
            </div>

            {/* 1. Salários */}
            <div className={card}>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 p-4">
                <div>
                  <h2 className="text-base font-bold text-gray-900">Salário em Contas a Pagar × líquido da folha</h2>
                  <p className="text-xs text-gray-500">Lançado: {brl(totLancado)} · Líquido da folha: {brl(totLiquido)}</p>
                </div>
                <button onClick={usarLiquido} disabled={aplicando || ajustaveis.length === 0}
                  className="rounded-xl bg-[#ff2d9b] px-4 py-2 text-sm font-semibold text-white hover:bg-[#e0277f] disabled:opacity-40">
                  {aplicando ? 'Atualizando…' : ajustaveis.length ? `Usar o líquido em ${ajustaveis.length} lançamento(s)` : 'Nada a ajustar'}
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className={cabecalho}>
                      <th className={th}>Pessoa</th>
                      <th className={`${th} text-right`}>Lançado</th>
                      <th className={`${th} text-right`}>Líquido da folha</th>
                      <th className={`${th} text-right`}>Diferença</th>
                      <th className={th}>Situação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {salarios.map(({ l, ds, lancado, pago }) => (
                      <tr key={l.id} className="border-b border-gray-50">
                        <td className="px-4 py-3">
                          <div className="font-medium text-gray-900">{l.nome}</div>
                          <div className="text-xs text-gray-500">{l.cargo} · {l.situacao}</div>
                        </td>
                        <td className="px-4 py-3 text-right text-gray-700">{ds.length ? brl(lancado) : '—'}</td>
                        <td className="px-4 py-3 text-right font-semibold text-gray-900">{brl(l.liquido)}</td>
                        <td className="px-4 py-3 text-right text-gray-700">{ds.length ? brl(lancado - l.liquido) : '—'}</td>
                        <td className="px-4 py-3 text-xs">
                          {l.liquido_rescisao ? (
                            <span className="font-semibold text-amber-700">Rescisão na folha: {brl(l.liquido_rescisao)} (sem lançamento automático)</span>
                          ) : ds.length === 0 ? (
                            <span className="text-gray-500">Sem lançamento de salário neste mês</span>
                          ) : ds.length > 1 ? (
                            <span className="text-amber-700">Mais de um lançamento: ajuste à mão</span>
                          ) : pago ? (
                            <span className="text-gray-500">Já pago: não altero</span>
                          ) : igual(lancado, l.liquido) ? (
                            <span className="font-semibold text-green-700">Igual ao líquido</span>
                          ) : (
                            <span className="font-semibold text-[#ff2d9b]">A ajustar</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 2. Cadastro */}
            <div className={card}>
              <div className="border-b border-gray-100 p-4">
                <h2 className="text-base font-bold text-gray-900">Diferenças de cadastro</h2>
                <p className="text-xs text-gray-500">O que a folha traz diferente do cadastro de funcionários. Cada uma é aplicada só se você clicar.</p>
              </div>
              {difs.length === 0 ? (
                <div className="p-6 text-sm text-gray-500">Nenhuma diferença.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className={cabecalho}>
                        <th className={th}>Pessoa</th>
                        <th className={th}>Campo</th>
                        <th className={th}>No cadastro</th>
                        <th className={th}>Na folha</th>
                        <th className={`${th} text-right`}>Ação</th>
                      </tr>
                    </thead>
                    <tbody>
                      {difs.map((d) => (
                        <tr key={d.chave} className="border-b border-gray-50">
                          <td className="px-4 py-3 font-medium text-gray-900">{d.f.nome}</td>
                          <td className="px-4 py-3 text-gray-700">{d.rotulo}</td>
                          <td className="px-4 py-3 text-gray-600">{d.cadastro}</td>
                          <td className="px-4 py-3 font-semibold text-gray-900">{d.naFolha}</td>
                          <td className="px-4 py-3 text-right">
                            <button onClick={() => aplicarDif(d)}
                              className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:border-[#ff2d9b] hover:text-[#ff2d9b]">
                              Usar o da folha
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* 3. Quem está num lugar e não no outro */}
            <div className="grid gap-4 md:grid-cols-2">
              <div className={card}>
                <div className="border-b border-gray-100 p-4">
                  <h2 className="text-base font-bold text-gray-900">Ativos no cadastro, fora da folha</h2>
                </div>
                {foraDaFolha.length === 0 ? (
                  <div className="p-6 text-sm text-gray-500">Ninguém.</div>
                ) : (
                  <div className="divide-y divide-gray-50">
                    {foraDaFolha.map((f) => (
                      <div key={f.id} className="flex items-center justify-between px-4 py-3 text-sm">
                        <div>
                          <div className="font-medium text-gray-900">{f.nome}</div>
                          <div className="text-xs text-gray-500">{f.cargo || '—'} · {brl(f.salario)}</div>
                        </div>
                        <span className={`text-xs font-semibold ${f.tipo === 'estagiario' ? 'text-gray-400' : 'text-amber-700'}`}>
                          {f.tipo === 'estagiario' ? 'Estagiário (esperado)' : 'Conferir'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className={card}>
                <div className="border-b border-gray-100 p-4">
                  <h2 className="text-base font-bold text-gray-900">Na folha, sem cadastro</h2>
                </div>
                {semCadastro.length === 0 ? (
                  <div className="p-6 text-sm text-gray-500">Ninguém.</div>
                ) : (
                  <div className="divide-y divide-gray-50">
                    {semCadastro.map((l) => (
                      <div key={l.id} className="flex items-center justify-between px-4 py-3 text-sm">
                        <div>
                          <div className="font-medium text-gray-900">{l.nome}</div>
                          <div className="text-xs text-gray-500">{l.cargo} · líquido {brl(l.liquido)}</div>
                        </div>
                        <span className="text-xs font-semibold text-gray-400">{l.pro_labore ? 'Pró-labore' : 'Conferir'}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* 4. Guias */}
            <div className={card}>
              <div className="border-b border-gray-100 p-4">
                <h2 className="text-base font-bold text-gray-900">Guias que a folha gera</h2>
                <p className="text-xs text-gray-500">Só informativo: confira com a guia que a contabilidade enviar. Nada é lançado daqui.</p>
              </div>
              <div className="grid grid-cols-3 gap-3 p-4 text-sm">
                <div><div className="text-xs text-gray-500">FGTS (guia mensal)</div><div className="font-semibold text-gray-900">{brl(folha.guias?.fgts_guia_mensal)}</div></div>
                <div><div className="text-xs text-gray-500">INSS (DCTFWeb)</div><div className="font-semibold text-gray-900">{brl(folha.guias?.inss)}</div></div>
                <div><div className="text-xs text-gray-500">Sindicato</div><div className="font-semibold text-gray-900">{brl(folha.guias?.sindical)}</div></div>
              </div>
            </div>

            <p className="text-xs text-gray-400">Arquivo: {folha.arquivo_nome} · enviado em {fmtData(folha.criado_em)}</p>
          </>
        )}
      </div>
    </div>
  )
}
