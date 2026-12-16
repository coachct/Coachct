'use client'
// RH › Pendências — tudo que o sistema detecta sozinho (etapa 4 do RH, 03/12/2026).
// Só leitura: cada linha leva para a tela onde se resolve. As urgentes também
// aparecem no card de tarefas do dashboard.
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/hooks/useAuth'
import { createClient } from '@/lib/supabase'
import { podeVerRH } from '@/lib/rh'
import { GRUPO_LABEL, type GrupoPendencia, type Pendencia } from '@/lib/rh-pendencias'
import { ClipboardList, ChevronRight } from 'lucide-react'

const supabase = createClient()
const ORDEM: GrupoPendencia[] = ['fechamento', 'folha', 'estagio', 'documentos', 'rotina']

export default function RhPendenciasPage() {
  const router = useRouter()
  const { user, loading: authLoading } = useAuth()
  const liberado = podeVerRH(user?.id)
  const [itens, setItens] = useState<Pendencia[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)

  useEffect(() => {
    if (authLoading) return
    if (!liberado) { router.replace('/admin/dashboard'); return }
    ;(async () => {
      try {
        const { data } = await supabase.auth.getSession()
        const r = await fetch('/api/rh/pendencias', { cache: 'no-store', headers: { Authorization: `Bearer ${data.session?.access_token || ''}` } })
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'erro')
        setItens(j.itens || [])
      } catch {
        setErro('Não foi possível carregar as pendências.')
      }
      setCarregando(false)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, liberado])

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
                <Link key={i.chave} href={i.link} className="flex items-center gap-3 px-4 py-3 border-b border-gray-50 last:border-0 hover:bg-gray-50">
                  <span className={`w-2 h-2 rounded-full flex-shrink-0 ${i.urgente ? 'bg-red-500' : 'bg-gray-300'}`} />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-gray-900">{i.titulo}</div>
                    {i.detalhe && <div className="text-xs text-gray-500 mt-0.5">{i.detalhe}</div>}
                  </div>
                  {i.urgente && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-600">URGENTE</span>}
                  <ChevronRight size={16} className="text-gray-300 flex-shrink-0" />
                </Link>
              ))}
            </div>
          )
        })}
      </div>
    </div>
  )
}
