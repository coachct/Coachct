'use client'

// Pagamentos do dia: despesas em aberto do dia com o Pix de cada beneficiário ou o boleto.
// Envia o lote ao BTG; os pagamentos ficam aguardando aprovação no app do BTG.
// Nada aqui marca a despesa como paga. Só Ricardo e Ju.
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Loader2, Send } from 'lucide-react'
import { createClient } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { podeVerRH } from '@/lib/rh'
import BoletosDDA from '@/components/BoletosDDA'
import EscolherBeneficiario from '@/components/EscolherBeneficiario'

type Linha = {
  id: string
  descricao: string
  valor: number
  vencimento: string
  origem: string | null
  forma: string | null
  beneficiario: { tipo: 'coach' | 'funcionario' | 'fornecedor'; nome: string } | null
  pix: { chave: string; tipo: string | null } | null
  boleto: string | null
  envio: { status: string; enviadoEm: string; erro: string | null } | null
  elegivel: boolean
  motivo: string | null
  editavel: boolean
}

type Conferencia = { erro: string | null; aviso: string | null; recebedor: string | null; valorBTG: number | null }

type Resposta = { data: string; hoje: string; ambiente: string; btgConectado: boolean; linhas: Linha[] }

const INPUT =
  'rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-[#ff2d9b] focus:ring-2 focus:ring-[#ff2d9b]/20'

const TIPO: Record<string, string> = { coach: 'Coach', funcionario: 'Funcionário', fornecedor: 'Fornecedor' }

const STATUS: Record<string, { l: string; c: string }> = {
  enviado: { l: 'Enviado · aguardando aprovação no BTG', c: 'bg-blue-100 text-blue-700' },
  aprovado: { l: 'Aprovado no BTG', c: 'bg-blue-100 text-blue-700' },
  confirmado: { l: 'Pago pelo BTG', c: 'bg-green-100 text-green-700' },
  recusado: { l: 'Recusado pelo BTG', c: 'bg-red-100 text-red-700' },
  falhou: { l: 'Falhou no BTG', c: 'bg-red-100 text-red-700' },
  cancelado: { l: 'Cancelado', c: 'bg-gray-100 text-gray-600' },
}

const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dataBR = (s: string) => s.split('-').reverse().join('/')

function mascararChave(c: string) {
  if (c.includes('@')) {
    const [u, d] = c.split('@')
    return `${u.slice(0, 2)}***@${d}`
  }
  if (c.length <= 6) return c
  return `${c.slice(0, 3)}***${c.slice(-3)}`
}

export default function PagamentosDoDiaPage() {
  const supabase = createClient()
  const { user, loading: carregandoAuth } = useAuth()
  const autorizado = podeVerRH(user?.id)

  const [data, setData] = useState('')
  const [atrasadas, setAtrasadas] = useState(false)
  const [res, setRes] = useState<Resposta | null>(null)
  const [carregando, setCarregando] = useState(false)
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [confirmando, setConfirmando] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [conferindo, setConferindo] = useState(false)
  const [conf, setConf] = useState<Record<string, Conferencia>>({})
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null)
  const [consultando, setConsultando] = useState(false)
  const [escolhendo, setEscolhendo] = useState<Linha | null>(null)

  const auth = useCallback(async () => {
    const { data: s } = await supabase.auth.getSession()
    return { Authorization: `Bearer ${s.session?.access_token || ''}` }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const carregar = useCallback(async () => {
    setCarregando(true)
    try {
      const p = new URLSearchParams()
      if (data) p.set('data', data)
      if (atrasadas) p.set('atrasadas', '1')
      const r = await fetch(`/api/btg/pagamentos-do-dia?${p}`, { headers: await auth(), cache: 'no-store' })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'Falha ao carregar.')
      setRes(j)
      if (!data) setData(j.data)
      setSel(new Set((j.linhas as Linha[]).filter((l) => l.elegivel).map((l) => l.id)))
    } catch (e) {
      setMsg({ ok: false, texto: e instanceof Error ? e.message : 'Falha ao carregar.' })
    } finally {
      setCarregando(false)
    }
  }, [data, atrasadas, auth])

  useEffect(() => {
    if (autorizado) void carregar()
  }, [autorizado, carregar])

  const linhas = res?.linhas || []
  const selecionadas = useMemo(() => linhas.filter((l) => l.elegivel && sel.has(l.id)), [linhas, sel])
  const totalSel = selecionadas.reduce((s, l) => s + l.valor, 0)
  const totalDia = linhas.reduce((s, l) => s + l.valor, 0)
  const elegiveis = linhas.filter((l) => l.elegivel)

  function alternar(id: string) {
    setSel((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  }

  const boletosSel = selecionadas.filter((l) => l.boleto)
  const aEnviar = selecionadas.filter((l) => !l.boleto || (conf[l.id] && !conf[l.id].erro))
  const totalEnviar = aEnviar.reduce((s, l) => s + l.valor, 0)

  // Boletos são consultados no BTG (só leitura) antes de confirmar.
  async function abrirConfirmacao() {
    setMsg(null)
    setConf({})
    setConfirmando(true)
    if (!boletosSel.length) return
    setConferindo(true)
    try {
      const r = await fetch('/api/btg/pagamentos-do-dia', {
        method: 'POST',
        headers: { ...(await auth()), 'Content-Type': 'application/json' },
        body: JSON.stringify({ acao: 'conferir', despesaIds: boletosSel.map((l) => l.id) }),
      })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'Falha ao conferir os boletos.')
      setConf(j.boletos || {})
    } catch (e) {
      setConfirmando(false)
      setMsg({ ok: false, texto: e instanceof Error ? e.message : 'Falha ao conferir os boletos.' })
    } finally {
      setConferindo(false)
    }
  }

  async function enviar() {
    setEnviando(true)
    setMsg(null)
    try {
      const r = await fetch('/api/btg/pagamentos-do-dia', {
        method: 'POST',
        headers: { ...(await auth()), 'Content-Type': 'application/json' },
        body: JSON.stringify({ despesaIds: aEnviar.map((l) => l.id) }),
      })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'Falha ao enviar.')
      const partes = [`${j.enviados} enviado(s) ao BTG`]
      if (j.recusados) partes.push(`${j.recusados} recusado(s)${j.erros?.length ? `: ${j.erros.join('; ')}` : ''}`)
      if (j.ignorados) partes.push(`${j.ignorados} ignorado(s)`)
      setMsg({
        ok: !j.recusados,
        texto: `${partes.join(' · ')}. ${j.enviados ? 'Agora é aprovar no app do BTG.' : ''}`,
      })
      setConfirmando(false)
      await carregar()
    } catch (e) {
      setMsg({ ok: false, texto: e instanceof Error ? e.message : 'Falha ao enviar.' })
    } finally {
      setEnviando(false)
    }
  }

  // A rotina roda sozinha a cada 10 min; o botão só adianta.
  async function consultarBTG() {
    setConsultando(true)
    setMsg(null)
    try {
      const r = await fetch('/api/btg/status-pagamentos', { method: 'POST', headers: await auth() })
      const j = await r.json()
      if (!r.ok || j.ok === false) throw new Error(j.erro || j.error || 'Falha ao consultar o BTG.')
      if (j.pulado) setMsg({ ok: false, texto: `Não consultei: ${j.pulado}.` })
      else {
        const partes = [`${j.consultados} consultado(s)`, `${j.pagos} baixado(s) como pago`]
        if (j.fechados) partes.push(`${j.fechados} com falha, cancelado ou estornado`)
        if (j.erros?.length) partes.push(`${j.erros.length} sem resposta`)
        setMsg({ ok: !j.erros?.length, texto: partes.join(' · ') + '.' })
      }
      await carregar()
    } catch (e) {
      setMsg({ ok: false, texto: e instanceof Error ? e.message : 'Falha ao consultar o BTG.' })
    } finally {
      setConsultando(false)
    }
  }

  if (carregandoAuth) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-gray-500">
        <Loader2 size={18} className="animate-spin" />
        Carregando…
      </div>
    )
  }
  if (!autorizado) return <div className="p-6 text-sm text-gray-500">Sem permissão para acessar esta página.</div>

  return (
    <div className="min-h-screen bg-[#f3f4f6] px-0 py-6 sm:px-8">
      <div className="mx-auto max-w-5xl px-4 sm:px-0">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#ff2d9b]/10 text-[#ff2d9b]">
            <Send size={20} />
          </div>
          <div>
            <h1 className="text-xl font-bold text-gray-900">
              Pagamentos do dia
              {res?.ambiente === 'sandbox' && (
                <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 align-middle text-xs font-medium text-amber-700">
                  BTG em teste
                </span>
              )}
            </h1>
            <p className="text-sm text-gray-500">
              O que vence no dia, com o Pix de cada um ou o boleto. O lote vai para o BTG e só sai depois de aprovado no app do BTG. Quando o BTG confirma, a despesa é baixada como paga sozinha.
            </p>
          </div>
        </div>

        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-gray-200 bg-white p-3">
          <input type="date" value={data} onChange={(e) => setData(e.target.value)} className={INPUT} />
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={atrasadas} onChange={(e) => setAtrasadas(e.target.checked)} />
            Incluir atrasadas
          </label>
          <span className="ml-auto text-sm text-gray-600">
            {linhas.length} despesa(s) · {brl(totalDia)}
          </span>
          <button
            onClick={consultarBTG}
            disabled={consultando || !res?.btgConectado}
            title="Consulta no BTG os pagamentos enviados e dá baixa nos que foram pagos. Também roda sozinho a cada 10 minutos."
            className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            {consultando && <Loader2 size={14} className="animate-spin" />}
            Atualizar status do BTG
          </button>
        </div>

        {res && !res.btgConectado && (
          <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            BTG não conectado.{' '}
            <Link href="/admin/financeiro/dados-bancarios" className="font-semibold underline">
              Conectar em Dados bancários
            </Link>
          </div>
        )}
        {msg && (
          <div
            className={`mb-4 rounded-xl border px-4 py-3 text-sm ${
              msg.ok ? 'border-green-200 bg-green-50 text-green-700' : 'border-red-200 bg-red-50 text-red-700'
            }`}
          >
            {msg.texto}
          </div>
        )}

        <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
          {carregando ? (
            <div className="flex items-center justify-center gap-2 py-12 text-gray-500">
              <Loader2 size={18} className="animate-spin" /> Carregando…
            </div>
          ) : linhas.length === 0 ? (
            <div className="py-12 text-center text-sm text-gray-500">Nada em aberto para esse dia.</div>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="w-10 px-4 py-2">
                    <input
                      type="checkbox"
                      checked={elegiveis.length > 0 && elegiveis.every((l) => sel.has(l.id))}
                      onChange={(e) => setSel(new Set(e.target.checked ? elegiveis.map((l) => l.id) : []))}
                    />
                  </th>
                  <th className="px-2 py-2">Beneficiário</th>
                  <th className="px-2 py-2">Despesa</th>
                  <th className="px-2 py-2">Pix / boleto</th>
                  <th className="px-2 py-2 text-right">Valor</th>
                  <th className="px-4 py-2">Situação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {linhas.map((l) => {
                  const st = l.envio ? STATUS[l.envio.status] : null
                  return (
                    <tr key={l.id} className={l.elegivel ? '' : 'bg-gray-50/60 text-gray-500'}>
                      <td className="px-4 py-2">
                        <input
                          type="checkbox"
                          disabled={!l.elegivel}
                          checked={l.elegivel && sel.has(l.id)}
                          onChange={() => alternar(l.id)}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <span className="block font-medium text-gray-900">{l.beneficiario?.nome || '—'}</span>
                        <span className="text-xs text-gray-500">{l.beneficiario ? TIPO[l.beneficiario.tipo] : ''}</span>
                        {l.editavel && (
                          <button
                            onClick={() => setEscolhendo(l)}
                            className={l.beneficiario
                              ? 'ml-2 text-xs text-gray-400 underline hover:text-gray-700'
                              : 'mt-1 rounded-lg border border-[#ff2d9b] px-2 py-0.5 text-xs font-semibold text-[#ff2d9b] hover:bg-[#ff2d9b]/5'}
                          >
                            {l.beneficiario ? 'trocar' : 'Escolher beneficiário'}
                          </button>
                        )}
                      </td>
                      <td className="px-2 py-2">
                        <span className="block">{l.descricao}</span>
                        <span className="text-xs text-gray-500">
                          vence {dataBR(l.vencimento)}
                          {l.forma ? ` · ${l.forma}` : ''}
                        </span>
                      </td>
                      <td className="px-2 py-2 text-xs">{l.boleto ? `Boleto …${l.boleto.slice(-14)}` : l.pix && l.forma?.toLowerCase() !== 'boleto' ? mascararChave(l.pix.chave) : '—'}</td>
                      <td className="px-2 py-2 text-right font-medium text-gray-900">{brl(l.valor)}</td>
                      <td className="px-4 py-2">
                        {st ? (
                          <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${st.c}`}>{st.l}</span>
                        ) : l.motivo ? (
                          <span className="text-xs text-gray-500">{l.motivo}</span>
                        ) : (
                          <span className="inline-flex rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-medium text-green-700">
                            Pronto
                          </span>
                        )}
                        {l.envio?.erro && <span className="mt-1 block text-xs text-red-600">{l.envio.erro}</span>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
          <span className="text-sm text-gray-600">
            {selecionadas.length} selecionado(s) · <strong>{brl(totalSel)}</strong>
          </span>
          <button
            onClick={abrirConfirmacao}
            disabled={!selecionadas.length || !res?.btgConectado || enviando}
            className="inline-flex items-center gap-2 rounded-xl bg-[#ff2d9b] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#e0277f] disabled:opacity-50"
          >
            <Send size={16} /> Enviar ao BTG
          </button>
        </div>

        <BoletosDDA />
      </div>

      {escolhendo && (
        <EscolherBeneficiario
          despesa={escolhendo}
          auth={auth}
          onFechar={() => setEscolhendo(null)}
          onSalvo={async (r) => {
            setEscolhendo(null)
            await carregar()
            setMsg({
              ok: r.elegivel,
              texto: r.elegivel ? `${r.nome} ligado(a). Pronto para enviar ao BTG.` : `${r.nome} ligado(a), mas ainda não dá para enviar: ${r.motivo}.`,
            })
          }}
        />
      )}

      {confirmando && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-gray-900">Enviar ao BTG?</h2>
            <p className="mt-2 text-sm text-gray-600">
              {conferindo ? 'Conferindo os boletos no BTG…' : <>{aEnviar.length} pagamento(s), total <strong>{brl(totalEnviar)}</strong>, com data de hoje.</>}
              {res?.ambiente === 'sandbox'
                ? ' Ambiente de TESTE: nenhum dinheiro se move.'
                : ' Os pagamentos ficam aguardando aprovação no app do BTG; só saem depois de aprovados lá.'}
            </p>
            {!conferindo && boletosSel.length > 0 && (
              <ul className="mt-4 max-h-60 space-y-2 overflow-y-auto">
                {boletosSel.map((l) => {
                  const c = conf[l.id]
                  return (
                    <li key={l.id} className="rounded-xl border border-gray-200 px-3 py-2 text-xs text-gray-600">
                      <span className="block font-medium text-gray-900">{l.descricao} · {brl(l.valor)}</span>
                      {c?.recebedor && <span className="block">Recebedor no boleto: {c.recebedor}</span>}
                      {c?.aviso && <span className="block text-amber-700">{c.aviso}</span>}
                      {!c || c.erro
                        ? <span className="block text-red-600">Não será enviado. {c?.erro || 'Sem resposta do BTG'}</span>
                        : <span className="block text-green-700">Boleto conferido no BTG</span>}
                    </li>
                  )
                })}
              </ul>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <button
                onClick={() => setConfirmando(false)}
                disabled={enviando}
                className="rounded-xl border border-gray-200 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50"
              >
                Voltar
              </button>
              <button
                onClick={enviar}
                disabled={enviando || conferindo || !aEnviar.length}
                className="inline-flex items-center gap-2 rounded-xl bg-[#ff2d9b] px-4 py-2 text-sm font-semibold text-white hover:bg-[#e0277f] disabled:opacity-60"
              >
                {enviando && <Loader2 size={16} className="animate-spin" />}
                Enviar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
