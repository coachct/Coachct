'use client'

// Documentos que a Contabem manda pelo Questor Zen (puxados pelo cron diário).
// Pagamentos: conferir e lançar um por um (abre a despesa preenchida em Contas a Pagar).
// Comunicados: só leitura.
import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { FileText, Loader2, Receipt, Megaphone, ExternalLink, EyeOff, RotateCcw, CheckCircle2, RefreshCw } from 'lucide-react'

const supabase = createClient()

type Doc = {
  id: string
  empresa: string
  empresa_label: string
  titulo: string
  categoria: string
  tipo: 'pagamento' | 'comunicado'
  enviado_em: string
  vencimento: string | null
  competencia: string | null
  enviado_por: string | null
  anexo_path: string | null
  situacao: 'novo' | 'lancado' | 'ignorado'
  despesa_id: string | null
  tratado_em: string | null
  motivo: string | null
}

function fmtData(d: string | null): string {
  if (!d) return '—'
  const [y, m, dd] = d.slice(0, 10).split('-')
  return `${dd}/${m}/${y}`
}

function fmtDataHora(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

export default function ContabilidadePage() {
  const { loading: authLoading } = useAuth()
  const [docs, setDocs] = useState<Doc[]>([])
  const [ultimaSync, setUltimaSync] = useState<{ rodou_em: string; ok: boolean; erro: string | null } | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [aba, setAba] = useState<'pagamento' | 'comunicado'>('pagamento')
  const [fSituacao, setFSituacao] = useState<'novo' | 'lancado' | 'ignorado'>('novo')
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [buscando, setBuscando] = useState(false)
  const [msgBusca, setMsgBusca] = useState<string | null>(null)

  async function token(): Promise<string> {
    const { data } = await supabase.auth.getSession()
    return data.session?.access_token || ''
  }

  async function carregar() {
    setCarregando(true)
    setErro(null)
    try {
      const r = await fetch('/api/admin/financeiro/contabilidade', { headers: { Authorization: `Bearer ${await token()}` } })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Não foi possível carregar.')
      setDocs(j.documentos || [])
      setUltimaSync(j.ultimaSync || null)
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível carregar.')
    } finally {
      setCarregando(false)
    }
  }

  // Busca no Zen na hora, sem esperar a rotina das 7h (21/12/2026). Pode levar até ~1 min.
  async function buscarAgora() {
    setBuscando(true)
    setMsgBusca(null)
    try {
      const r = await fetch('/api/contabilidade/zen-sync', { method: 'POST', headers: { Authorization: `Bearer ${await token()}` } })
      const j = await r.json().catch(() => ({}))
      if (!r.ok || j.ok === false) throw new Error(j.erro || j.error || 'Não foi possível buscar no Zen.')
      setMsgBusca(j.pulado ? `Não busquei: ${j.pulado}.` : j.novos ? `${j.novos} documento(s) novo(s) do Zen.` : 'Nenhum documento novo no Zen.')
      await carregar()
    } catch (e: any) {
      setMsgBusca(e?.message || 'Não foi possível buscar no Zen.')
    } finally {
      setBuscando(false)
    }
  }

  useEffect(() => {
    if (!authLoading) carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading])

  const contagem = useMemo(() => {
    const c = { novo: 0, lancado: 0, ignorado: 0, comunicado: 0 }
    for (const d of docs) {
      if (d.tipo === 'comunicado') c.comunicado++
      else c[d.situacao]++
    }
    return c
  }, [docs])

  const lista = useMemo(
    () => docs.filter(d => (aba === 'comunicado' ? d.tipo === 'comunicado' : d.tipo === 'pagamento' && d.situacao === fSituacao)),
    [docs, aba, fSituacao]
  )

  async function abrirPdf(d: Doc) {
    if (!d.anexo_path) return
    const r = await fetch(`/api/admin/financeiro/boleto?path=${encodeURIComponent(d.anexo_path)}`, { headers: { Authorization: `Bearer ${await token()}` } })
    const j = await r.json().catch(() => ({}))
    if (r.ok && j.url) window.open(j.url, '_blank', 'noopener')
    else setErro('Não foi possível abrir o arquivo.')
  }

  async function mudarSituacao(d: Doc, acao: 'ignorar' | 'reabrir') {
    setOcupado(d.id)
    try {
      const r = await fetch('/api/admin/financeiro/contabilidade', {
        method: 'POST',
        headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: d.id, acao }),
      })
      if (!r.ok) throw new Error()
      setDocs(prev => prev.map(x => (x.id === d.id ? { ...x, situacao: acao === 'ignorar' ? 'ignorado' : 'novo' } : x)))
    } catch {
      setErro('Não foi possível salvar.')
    } finally {
      setOcupado(null)
    }
  }

  const btn = 'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition disabled:opacity-50'

  return (
    <div className="min-h-screen bg-[#f3f4f6] px-0 py-6 pb-28 sm:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#ff2d9b]/10 text-[#ff2d9b]">
              <FileText size={20} />
            </div>
            <div>
              <h1 className="text-xl font-bold text-gray-900">Documentos da contabilidade</h1>
              <p className="text-sm text-gray-500">O que a Contabem envia pelo Questor Zen, puxado todo dia às 7h</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={buscarAgora}
            disabled={buscando}
            title="Busca agora no Questor Zen os documentos novos da Contabem"
            className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-60"
          >
            {buscando ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
            {buscando ? 'Buscando no Zen…' : 'Buscar agora'}
          </button>
          {ultimaSync && (
            <span
              className={`rounded-full px-3 py-1 text-xs font-medium ${ultimaSync.ok ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}
              title={ultimaSync.erro || ''}
            >
              {ultimaSync.ok ? 'Última busca' : 'Falhou a busca'} · {fmtDataHora(ultimaSync.rodou_em)}
            </span>
          )}
          </div>
        </div>
        {msgBusca && <div className="mb-4 rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm text-gray-700">{msgBusca}</div>}

        <div className="mb-4 flex flex-wrap items-center gap-2">
          <button
            onClick={() => setAba('pagamento')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold ${aba === 'pagamento' ? 'bg-[#ff2d9b] text-white' : 'bg-white text-gray-700'}`}
          >
            <Receipt size={16} /> Pagamentos {contagem.novo > 0 && <span className="rounded-full bg-white/25 px-2 text-xs">{contagem.novo}</span>}
          </button>
          <button
            onClick={() => setAba('comunicado')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold ${aba === 'comunicado' ? 'bg-[#ff2d9b] text-white' : 'bg-white text-gray-700'}`}
          >
            <Megaphone size={16} /> Comunicados
          </button>

          {aba === 'pagamento' && (
            <div className="ml-auto flex gap-1 rounded-xl bg-white p-1">
              {([
                ['novo', `A conferir (${contagem.novo})`],
                ['lancado', `Lançados (${contagem.lancado})`],
                ['ignorado', `Ignorados (${contagem.ignorado})`],
              ] as const).map(([k, label]) => (
                <button
                  key={k}
                  onClick={() => setFSituacao(k)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${fSituacao === k ? 'bg-gray-900 text-white' : 'text-gray-600'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        {erro && <div className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{erro}</div>}

        <div className="overflow-hidden rounded-2xl bg-white shadow-sm">
          {carregando ? (
            <div className="flex items-center justify-center gap-2 p-10 text-sm text-gray-500">
              <Loader2 size={18} className="animate-spin" /> Carregando…
            </div>
          ) : lista.length === 0 ? (
            <div className="p-10 text-center text-sm text-gray-500">
              {aba === 'pagamento' && fSituacao === 'novo' ? 'Nada para conferir.' : 'Nenhum documento.'}
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
                <tr>
                  <th className="px-4 py-3">Enviado</th>
                  <th className="px-4 py-3">Documento</th>
                  {aba === 'pagamento' && <th className="px-4 py-3">Competência</th>}
                  {aba === 'pagamento' && <th className="px-4 py-3">Vencimento</th>}
                  <th className="px-4 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {lista.map(d => (
                  <tr key={d.id} className="align-top">
                    <td className="whitespace-nowrap px-4 py-3 text-gray-600">{fmtData(d.enviado_em)}</td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-gray-900">{d.titulo}</div>
                      <div className="text-xs text-gray-500">
                        {d.categoria} · {d.empresa_label}
                        {d.enviado_por ? ` · por ${d.enviado_por}` : ''}
                      </div>
                      {d.motivo && d.situacao !== 'novo' && <div className="mt-1 text-xs text-sky-700">{d.motivo}</div>}
                    </td>
                    {aba === 'pagamento' && <td className="whitespace-nowrap px-4 py-3 text-gray-600">{d.competencia || '—'}</td>}
                    {aba === 'pagamento' && <td className="whitespace-nowrap px-4 py-3 text-gray-600">{fmtData(d.vencimento)}</td>}
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {d.anexo_path ? (
                          <button onClick={() => abrirPdf(d)} className={`${btn} border border-gray-200 text-gray-700 hover:bg-gray-50`}>
                            <ExternalLink size={14} /> PDF
                          </button>
                        ) : (
                          <span className="px-2 py-1.5 text-xs text-gray-400">sem arquivo</span>
                        )}
                        {d.tipo === 'pagamento' && d.situacao === 'novo' && (
                          <>
                            {d.anexo_path && (
                              <a
                                href={`/admin/financeiro/contas-a-pagar?zen=${d.id}`}
                                className={`${btn} bg-[#ff2d9b] text-white hover:bg-[#e0277f]`}
                              >
                                <Receipt size={14} /> Lançar
                              </a>
                            )}
                            <button
                              onClick={() => mudarSituacao(d, 'ignorar')}
                              disabled={ocupado === d.id}
                              className={`${btn} border border-gray-200 text-gray-600 hover:bg-gray-50`}
                            >
                              <EyeOff size={14} /> Ignorar
                            </button>
                          </>
                        )}
                        {d.situacao === 'ignorado' && (
                          <button
                            onClick={() => mudarSituacao(d, 'reabrir')}
                            disabled={ocupado === d.id}
                            className={`${btn} border border-gray-200 text-gray-600 hover:bg-gray-50`}
                          >
                            <RotateCcw size={14} /> Voltar para conferir
                          </button>
                        )}
                        {d.situacao === 'lancado' && (
                          <>
                            <span className={`${btn} bg-green-50 text-green-700`}>
                              <CheckCircle2 size={14} /> Lançado{' '}
                              {d.tratado_em ? `em ${new Date(d.tratado_em).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}` : ''}
                            </span>
                            {d.anexo_path && (
                              <a
                                href={`/admin/financeiro/contas-a-pagar?zen=${d.id}&extra=1`}
                                className={`${btn} border border-gray-200 text-gray-700 hover:bg-gray-50`}
                                title="O documento tem mais de uma conta (ex.: rescisão)"
                              >
                                <Receipt size={14} /> Lançar outra conta
                              </a>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  )
}
