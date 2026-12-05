'use client'
import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { PageHeader, Spinner } from '@/components/ui'
import { PLANOS_PARCEIRO, NOME_APP_PARCEIRO, type AppParceiro } from '@/lib/plano-parceiro'

// Plano que cada cliente declarou ter no Wellhub / TotalPass (os apps não repassam).
// Fonte: cliente_plano_parceiro — vale a resposta mais recente por cliente + app.

const supabase = createClient()
const APPS: AppParceiro[] = ['wellhub', 'totalpass']
const ORIGEM_LABEL: Record<string, string> = {
  reserva_club: 'Reserva Club',
  reserva_ct: 'Reserva Coach CT',
  ativacao: 'Ativação do plano',
}
const PAGINA = 1000 // teto do PostgREST: busca em páginas pra não truncar sem avisar

export default function PlanosAppsPage() {
  const [linhas, setLinhas] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState('')
  const [filtroApp, setFiltroApp] = useState<'' | AppParceiro>('')
  const [filtroPlano, setFiltroPlano] = useState('')
  const [busca, setBusca] = useState('')

  useEffect(() => {
    async function load() {
      const todas: any[] = []
      for (let de = 0; ; de += PAGINA) {
        const { data, error } = await supabase
          .from('cliente_plano_parceiro')
          .select('cliente_id, app, plano, origem, created_at, clientes(nome), unidades(nome)')
          .order('created_at', { ascending: false })
          .range(de, de + PAGINA - 1)
        if (error) { setErro(error.message); break }
        todas.push(...(data || []))
        if (!data || data.length < PAGINA) break
      }
      // Já vem da mais nova pra mais antiga: a primeira de cada cliente+app é a atual
      const vistos = new Set<string>()
      const atuais = todas.filter((r) => {
        const k = `${r.cliente_id}|${r.app}`
        if (vistos.has(k)) return false
        vistos.add(k)
        return true
      })
      setLinhas(atuais)
      setLoading(false)
    }
    load()
  }, [])

  const filtradas = useMemo(() => {
    const q = busca.trim().toLowerCase()
    return linhas.filter((r) =>
      (!filtroApp || r.app === filtroApp) &&
      (!filtroPlano || r.plano === filtroPlano) &&
      (!q || String(r.clientes?.nome || '').toLowerCase().includes(q)),
    )
  }, [linhas, filtroApp, filtroPlano, busca])

  if (loading) return <Spinner />

  return (
    <div>
      <PageHeader title="Planos dos apps" subtitle="Plano que cada cliente informou ter no Wellhub / TotalPass" />

      {erro && <div className="card mb-4 text-sm text-red-600">Erro ao carregar: {erro}</div>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
        {APPS.map((app) => {
          const doApp = linhas.filter((r) => r.app === app)
          return (
            <div key={app} className="card">
              <div className="flex items-baseline justify-between mb-3">
                <div className="font-semibold text-gray-900">{NOME_APP_PARCEIRO[app]}</div>
                <div className="text-sm text-gray-500">{doApp.length} {doApp.length === 1 ? 'cliente' : 'clientes'}</div>
              </div>
              <div className="space-y-2">
                {PLANOS_PARCEIRO[app].map((plano) => {
                  const n = doApp.filter((r) => r.plano === plano).length
                  const pct = doApp.length ? Math.round((n / doApp.length) * 100) : 0
                  const ativo = filtroApp === app && filtroPlano === plano
                  return (
                    <button key={plano} type="button"
                      onClick={() => { if (ativo) { setFiltroApp(''); setFiltroPlano('') } else { setFiltroApp(app); setFiltroPlano(plano) } }}
                      className={`w-full text-left rounded-lg px-2 py-1 ${ativo ? 'bg-gray-100' : 'hover:bg-gray-50'}`}>
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-medium text-gray-800">{plano}</span>
                        <span className="text-gray-600"><span className="font-semibold text-gray-900">{n}</span> · {pct}%</span>
                      </div>
                      <div className="h-1.5 bg-gray-100 rounded mt-1">
                        <div className="h-1.5 rounded bg-primary-600" style={{ width: `${pct}%` }} />
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>

      <div className="card">
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar cliente"
            className="border border-gray-200 rounded-lg px-3 py-2 text-sm" />
          <select value={filtroApp} onChange={(e) => { setFiltroApp(e.target.value as any); setFiltroPlano('') }}
            className="border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white">
            <option value="">Todos os apps</option>
            {APPS.map((a) => <option key={a} value={a}>{NOME_APP_PARCEIRO[a]}</option>)}
          </select>
          <select value={filtroPlano} onChange={(e) => setFiltroPlano(e.target.value)}
            className="border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white">
            <option value="">Todos os planos</option>
            {(filtroApp ? PLANOS_PARCEIRO[filtroApp] : [...PLANOS_PARCEIRO.wellhub, ...PLANOS_PARCEIRO.totalpass])
              .map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <div className="text-sm text-gray-500 ml-auto">{filtradas.length} de {linhas.length}</div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-gray-400 uppercase tracking-wide border-b border-gray-100">
                <th className="text-left pb-3 pr-3">Cliente</th>
                <th className="text-left pb-3 pr-3">App</th>
                <th className="text-left pb-3 pr-3">Plano</th>
                <th className="text-left pb-3 pr-3">Unidade</th>
                <th className="text-left pb-3 pr-3">Informado em</th>
                <th className="text-left pb-3">Onde</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {filtradas.map((r) => (
                <tr key={`${r.cliente_id}|${r.app}`}>
                  <td className="py-2.5 pr-3 font-medium text-gray-900">{r.clientes?.nome || '—'}</td>
                  <td className="py-2.5 pr-3 text-gray-600">{NOME_APP_PARCEIRO[r.app as AppParceiro] || r.app}</td>
                  <td className="py-2.5 pr-3 font-semibold text-primary-700">{r.plano}</td>
                  <td className="py-2.5 pr-3 text-gray-600">{r.unidades?.nome || '—'}</td>
                  <td className="py-2.5 pr-3 text-xs text-gray-500 whitespace-nowrap">
                    {new Date(r.created_at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  </td>
                  <td className="py-2.5 text-xs text-gray-500">{ORIGEM_LABEL[r.origem] || r.origem}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtradas.length === 0 && (
            <div className="text-center py-8 text-gray-400 text-sm">Nenhuma resposta encontrada.</div>
          )}
        </div>
      </div>
    </div>
  )
}
