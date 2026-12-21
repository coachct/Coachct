'use client'
// RH › Pendências — tudo que o sistema detecta sozinho (etapa 4 do RH, 03/12/2026).
// Cada linha leva para a tela onde se resolve. As urgentes também aparecem no card
// de tarefas do dashboard.
// "Ciente" (16/12/2026): em contratos de estágio e documentos, marca que já está
// encaminhado — some daqui e do card, e fica na seção "Ciente" para desfazer.
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/hooks/useAuth'
import { createClient } from '@/lib/supabase'
import { podeVerRH } from '@/lib/rh'
import { GRUPO_LABEL, PODE_CIENTE, type GrupoPendencia, type Pendencia } from '@/lib/rh-pendencias'
import { ClipboardList, ChevronRight, Check, ChevronDown } from 'lucide-react'

const supabase = createClient()
const ORDEM: GrupoPendencia[] = ['financeiro', 'fechamento', 'folha', 'estagio', 'documentos', 'rotina']

const aceitaCiente = (chave: string) => PODE_CIENTE.some((p) => chave.startsWith(p))

export default function RhPendenciasPage() {
  const router = useRouter()
  const { user, loading: authLoading } = useAuth()
  const liberado = podeVerRH(user?.id)
  const [itens, setItens] = useState<Pendencia[]>([])
  const [cientes, setCientes] = useState<Pendencia[]>([])
  const [verCientes, setVerCientes] = useState(false)
  const [salvando, setSalvando] = useState<string | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)

  async function auth() {
    const { data } = await supabase.auth.getSession()
    return { Authorization: `Bearer ${data.session?.access_token || ''}` }
  }

  async function carregar() {
    try {
      const r = await fetch('/api/rh/pendencias', { cache: 'no-store', headers: await auth() })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'erro')
      setItens(j.itens || [])
      setCientes(j.cientes || [])
      setErro(null)
    } catch {
      setErro('Não foi possível carregar as pendências.')
    }
    setCarregando(false)
  }

  useEffect(() => {
    if (authLoading) return
    if (!liberado) { router.replace('/admin/dashboard'); return }
    carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, liberado])

  async function marcar(i: Pendencia, ciente: boolean) {
    setSalvando(i.chave)
    try {
      const r = await fetch('/api/rh/pendencias', {
        method: 'POST', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', ...(await auth()) },
        body: JSON.stringify({ chave: i.chave, titulo: i.titulo, ciente }),
      })
      if (!r.ok) throw new Error()
      await carregar()
    } catch {
      setErro('Não foi possível salvar.')
    }
    setSalvando(null)
  }

  if (authLoading || !liberado) return null

  const urgentes = itens.filter((i) => i.urgente).length

  return (
    <div className="max-w-4xl">
      <div className="flex items-center gap-3 mb-6">
        <div className="w-10 h-10 rounded-xl bg-[#ff2d9b]/10 text-[#ff2d9b] flex items-center justify-center">
          <ClipboardList size={20} />
        </div>
        <div>
          <h1 className="text-xl font-bold text-gray-900">Pendências do RH</h1>
          <p className="text-sm text-gray-500">
            {carregando ? 'Carregando…' : `${itens.length} no total · ${urgentes} urgente(s)`}
          </p>
        </div>
      </div>

      {erro && <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{erro}</div>}

      {!carregando && !erro && itens.length === 0 && (
        <div className="rounded-2xl border border-gray-100 bg-white p-8 text-center text-sm text-gray-500">Nenhuma pendência.</div>
      )}

      <div className="space-y-5">
        {ORDEM.map((g) => {
          const lista = itens.filter((i) => i.grupo === g).sort((a, b) => Number(b.urgente) - Number(a.urgente))
          if (lista.length === 0) return null
          return (
            <div key={g} className="rounded-2xl border border-gray-100 bg-white overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
                <h2 className="text-sm font-semibold text-gray-900">{GRUPO_LABEL[g]}</h2>
                <span className="text-xs text-gray-400">{lista.length}</span>
              </div>
              {lista.map((i) => (
                <div key={i.chave} className="flex items-center gap-2 border-b border-gray-50 last:border-0 hover:bg-gray-50 pr-3">
                  <Link href={i.link} className="flex flex-1 min-w-0 items-center gap-3 px-4 py-3">
                    <span className={`w-2 h-2 rounded-full flex-shrink-0 ${i.urgente ? 'bg-red-500' : 'bg-gray-300'}`} />
                    <div className="flex-1 min-w-0">
                      <div className="text-sm text-gray-900">{i.titulo}</div>
                      {i.detalhe && <div className="text-xs text-gray-500 mt-0.5">{i.detalhe}</div>}
                    </div>
                    {i.urgente && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-600">URGENTE</span>}
                    <ChevronRight size={16} className="text-gray-300 flex-shrink-0" />
                  </Link>
                  {aceitaCiente(i.chave) && (
                    <button
                      onClick={() => marcar(i, true)}
                      disabled={salvando === i.chave}
                      title="Já está encaminhado: some daqui e do dashboard"
                      className="inline-flex flex-shrink-0 items-center gap-1 rounded-lg border border-gray-200 bg-white px-2 py-1 text-xs font-semibold text-gray-600 hover:border-gray-300 disabled:opacity-50"
                    >
                      <Check size={12} /> Ciente
                    </button>
                  )}
                </div>
              ))}
            </div>
          )
        })}

        {cientes.length > 0 && (
          <div className="rounded-2xl border border-gray-100 bg-white overflow-hidden">
            <button onClick={() => setVerCientes((v) => !v)} className="flex w-full items-center justify-between px-4 py-3 text-left">
              <h2 className="text-sm font-semibold text-gray-500">Ciente — sem notificação</h2>
              <span className="flex items-center gap-1 text-xs text-gray-400">
                {cientes.length} <ChevronDown size={14} className={verCientes ? 'rotate-180' : ''} />
              </span>
            </button>
            {verCientes && cientes.map((i) => (
              <div key={i.chave} className="flex items-center gap-3 border-t border-gray-50 px-4 py-3">
                <Check size={14} className="flex-shrink-0 text-gray-300" />
                <div className="flex-1 min-w-0">
                  <div className="text-sm text-gray-500">{i.titulo}</div>
                  {i.detalhe && <div className="text-xs text-gray-400 mt-0.5">{i.detalhe}</div>}
                </div>
                <button
                  onClick={() => marcar(i, false)}
                  disabled={salvando === i.chave}
                  className="flex-shrink-0 text-xs font-semibold text-gray-400 hover:text-[#ff2d9b] disabled:opacity-50"
                >
                  Desfazer
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
