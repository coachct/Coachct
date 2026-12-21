'use client'
// Card "Tarefas" do dashboard — só Ricardo e Ju (podeVerRH), cada um vê as suas.
// Junta duas coisas:
//   • Urgente: pendências do RH que o sistema detecta (/api/rh/pendencias). Não dá
//     para riscar — somem quando o problema é resolvido na tela de origem.
//   • Tarefas anotadas à mão (tabela rh_tarefas, RLS por dono), com ou sem data.
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useAuth } from '@/hooks/useAuth'
import { createClient } from '@/lib/supabase'
import { podeVerRH } from '@/lib/rh'
import { GRUPO_LABEL, type GrupoPendencia, type Pendencia } from '@/lib/rh-pendencias'
import { ListTodo, Plus, X, ChevronRight } from 'lucide-react'

type Tarefa = { id: string; texto: string; data: string | null }

const supabase = createClient()
// Acima disso, o grupo vira uma linha só com a contagem.
const MAX_POR_GRUPO = 3

function hojeStr(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function dataCurta(s: string): string {
  return new Date(s + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })
}

export default function CardTarefas() {
  const { user, loading: authLoading } = useAuth()
  const liberado = podeVerRH(user?.id)
  const [urgentes, setUrgentes] = useState<Pendencia[]>([])
  const [tarefas, setTarefas] = useState<Tarefa[]>([])
  const [texto, setTexto] = useState('')
  const [data, setData] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  async function carregarTarefas() {
    const { data: rows, error } = await supabase.from('rh_tarefas')
      .select('id, texto, data').is('feita_em', null)
      .order('data', { ascending: true, nullsFirst: false }).order('criado_em')
    if (error) { setErro('Não foi possível carregar as tarefas.'); return }
    setTarefas((rows || []) as Tarefa[])
  }

  useEffect(() => {
    if (authLoading || !liberado) return
    carregarTarefas()
    ;(async () => {
      try {
        const { data: s } = await supabase.auth.getSession()
        const r = await fetch('/api/rh/pendencias', { cache: 'no-store', headers: { Authorization: `Bearer ${s.session?.access_token || ''}` } })
        if (!r.ok) return
        const j = await r.json()
        setUrgentes(((j.itens || []) as Pendencia[]).filter((i) => i.urgente))
      } catch { /* o card continua só com as tarefas à mão */ }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, liberado])

  async function adicionar(e: React.FormEvent) {
    e.preventDefault()
    const t = texto.trim()
    if (!t || salvando) return
    setSalvando(true); setErro(null)
    const { error } = await supabase.from('rh_tarefas').insert({ texto: t.slice(0, 300), data: data || null })
    if (error) setErro('Não foi possível salvar a tarefa.')
    else { setTexto(''); setData(''); await carregarTarefas() }
    setSalvando(false)
  }
  async function concluir(id: string) {
    const { error } = await supabase.from('rh_tarefas').update({ feita_em: new Date().toISOString() }).eq('id', id)
    if (error) { setErro('Não foi possível concluir a tarefa.'); return }
    setTarefas((ts) => ts.filter((t) => t.id !== id))
  }
  async function apagar(id: string) {
    const { error } = await supabase.from('rh_tarefas').delete().eq('id', id)
    if (error) { setErro('Não foi possível apagar a tarefa.'); return }
    setTarefas((ts) => ts.filter((t) => t.id !== id))
  }

  if (authLoading || !liberado) return null

  const hoje = hojeStr()
  const deHoje = tarefas.filter((t) => t.data && t.data <= hoje)
  const proximas = tarefas.filter((t) => t.data && t.data > hoje)
  const semData = tarefas.filter((t) => !t.data)

  const grupos = Array.from(new Set(urgentes.map((u) => u.grupo))) as GrupoPendencia[]

  function linhaTarefa(t: Tarefa) {
    const atrasada = !!t.data && t.data < hoje
    return (
      <div key={t.id} className="group flex items-center gap-3 py-1.5">
        <input type="checkbox" onChange={() => concluir(t.id)} className="w-4 h-4 rounded border-gray-300 accent-[#ff2d9b] cursor-pointer" title="Marcar como feita" />
        <span className="flex-1 min-w-0 text-sm text-gray-800 break-words">{t.texto}</span>
        {t.data && (
          <span className={`text-xs flex-shrink-0 ${atrasada ? 'text-red-600 font-semibold' : 'text-gray-400'}`}>
            {t.data === hoje ? 'hoje' : dataCurta(t.data)}
          </span>
        )}
        <button onClick={() => apagar(t.id)} className="text-gray-300 hover:text-red-500 flex-shrink-0" title="Apagar">
          <X size={14} />
        </button>
      </div>
    )
  }
  function bloco(titulo: string, lista: Tarefa[]) {
    if (lista.length === 0) return null
    return (
      <div>
        <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 mb-1">{titulo}</div>
        {lista.map(linhaTarefa)}
      </div>
    )
  }

  return (
    <div className="card mb-6">
      <div className="flex items-center gap-2 mb-4">
        <div className="w-8 h-8 rounded-lg bg-[#ff2d9b]/10 text-[#ff2d9b] flex items-center justify-center flex-shrink-0">
          <ListTodo size={16} />
        </div>
        <h2 className="text-sm font-semibold text-gray-900">Tarefas</h2>
      </div>

      {urgentes.length > 0 && (
        <div className="mb-4 rounded-xl border border-red-100 bg-red-50 px-3 py-2">
          <div className="flex items-center justify-between mb-1">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-red-600">Urgente</div>
            <Link href="/admin/rh/pendencias" className="text-[11px] font-semibold text-red-600 hover:underline">Ver todas as pendências</Link>
          </div>
          {grupos.map((g) => {
            const lista = urgentes.filter((u) => u.grupo === g)
            if (lista.length > MAX_POR_GRUPO && g !== 'financeiro') {
              return (
                <Link key={g} href={g === 'contabilidade' ? lista[0].link : '/admin/rh/pendencias'} className="flex items-center gap-2 py-1.5 text-sm text-gray-900 hover:underline">
                  <span className="w-1.5 h-1.5 rounded-full bg-red-500 flex-shrink-0" />
                  <span className="flex-1 min-w-0">{GRUPO_LABEL[g]}: {lista.length} pendências</span>
                  <ChevronRight size={14} className="text-red-300 flex-shrink-0" />
                </Link>
              )
            }
            return lista.map((u) => (
              <Link key={u.chave} href={u.link} className="flex items-center gap-2 py-1.5 text-sm text-gray-900 hover:underline">
                <span className="w-1.5 h-1.5 rounded-full bg-red-500 flex-shrink-0" />
                <span className="flex-1 min-w-0">
                  {u.titulo}
                  {u.detalhe && <span className="text-xs text-gray-500"> · {u.detalhe}</span>}
                </span>
                <ChevronRight size={14} className="text-red-300 flex-shrink-0" />
              </Link>
            ))
          })}
        </div>
      )}

      <div className="space-y-3">
        {bloco('Hoje e atrasadas', deHoje)}
        {bloco('Próximas', proximas)}
        {bloco('Sem data', semData)}
        {tarefas.length === 0 && <div className="text-sm text-gray-400">Nenhuma tarefa anotada.</div>}
      </div>

      {erro && <div className="mt-3 text-xs text-red-600">{erro}</div>}

      <form onSubmit={adicionar} className="mt-4 flex flex-wrap items-center gap-2">
        <input
          value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={300}
          placeholder="Nova tarefa"
          className="flex-1 min-w-[180px] rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none focus:border-[#ff2d9b]"
        />
        <input
          type="date" value={data} onChange={(e) => setData(e.target.value)}
          className="rounded-xl border border-gray-200 px-3 py-2 text-sm text-gray-600 outline-none focus:border-[#ff2d9b]"
        />
        <button
          type="submit" disabled={!texto.trim() || salvando}
          className="inline-flex items-center gap-1 rounded-xl bg-[#ff2d9b] px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
        >
          <Plus size={14} /> Adicionar
        </button>
      </form>
    </div>
  )
}
