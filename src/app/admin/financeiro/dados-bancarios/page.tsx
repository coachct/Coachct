'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Landmark, Loader2, Search, X } from 'lucide-react'
import { createClient } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { podeVerRH } from '@/lib/rh'

type Aba = 'coach' | 'funcionario' | 'fornecedor'

type Pessoa = {
  id: string
  nome: string
  documento: string | null
}

type DadoBancario = {
  id: string
  coach_id: string | null
  funcionario_id: string | null
  fornecedor_id: string | null
  pix_chave: string | null
  pix_tipo: string | null
  banco_codigo: string | null
  banco_nome: string | null
  agencia: string | null
  agencia_dv: string | null
  conta: string | null
  conta_dv: string | null
  conta_tipo: string | null
  titular_nome: string | null
  titular_documento: string | null
  observacao: string | null
}

const ABAS: { id: Aba; label: string }[] = [
  { id: 'coach', label: 'Coaches' },
  { id: 'funcionario', label: 'Funcionários' },
  { id: 'fornecedor', label: 'Fornecedores' },
]

const TIPOS_PIX = [
  { v: 'cpf', l: 'CPF' },
  { v: 'cnpj', l: 'CNPJ' },
  { v: 'email', l: 'E-mail' },
  { v: 'telefone', l: 'Telefone' },
  { v: 'aleatoria', l: 'Aleatória' },
]

const TIPOS_CONTA = [
  { v: 'corrente', l: 'Corrente' },
  { v: 'poupanca', l: 'Poupança' },
  { v: 'pagamento', l: 'Pagamento' },
]

// Mesmo estilo de campo das outras telas do Financeiro (ex.: Fornecedores).
const INPUT =
  'w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-base text-gray-900 outline-none placeholder:text-gray-400 focus:border-[#ff2d9b] focus:ring-2 focus:ring-[#ff2d9b]/20 md:text-sm'

const colunaDe = (aba: Aba) =>
  aba === 'coach' ? 'coach_id' : aba === 'funcionario' ? 'funcionario_id' : 'fornecedor_id'

const vazio = (v: string | null | undefined) => !v || v.trim() === ''

function inferirTipoPix(chave: string): string {
  const limpo = chave.trim()
  if (limpo.includes('@')) return 'email'
  const digitos = limpo.replace(/\D/g, '')
  if (limpo.length >= 32 && limpo.includes('-')) return 'aleatoria'
  if (digitos.length === 11 && !limpo.startsWith('+')) return 'cpf'
  if (digitos.length === 14) return 'cnpj'
  if (digitos.length >= 12 || limpo.startsWith('+')) return 'telefone'
  return 'aleatoria'
}

export default function DadosBancariosPage() {
  const supabase = createClient()
  const { user, perfil, loading: carregandoAuth } = useAuth()

  const [aba, setAba] = useState<Aba>('coach')
  const [pessoas, setPessoas] = useState<Pessoa[]>([])
  const [dados, setDados] = useState<Record<string, DadoBancario>>({})
  const [carregando, setCarregando] = useState(true)
  const [soPendentes, setSoPendentes] = useState(true)
  const [busca, setBusca] = useState('')
  const [editando, setEditando] = useState<Pessoa | null>(null)
  const [form, setForm] = useState<Partial<DadoBancario>>({})
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  // Só Ricardo e Ju (decisão de 10/12/2026) — mesma regra da RLS (eh_rh()).
  const autorizado = podeVerRH(user?.id)

  // Conexão com o BTG (login BTG Id). Status vem do servidor, sem token nenhum.
  type StatusBTG = {
    ambiente: string
    configurado: boolean
    conectado: boolean
    renovadoEm: string | null
    expiraEm: string | null
    ultimoErro: string | null
  }
  const [btg, setBtg] = useState<StatusBTG | null>(null)
  const [btgMsg, setBtgMsg] = useState<{ ok: boolean; texto: string } | null>(null)
  const [conectando, setConectando] = useState(false)

  async function cabecalhoAuth() {
    const { data } = await supabase.auth.getSession()
    return { Authorization: `Bearer ${data.session?.access_token || ''}` }
  }

  const carregarBtg = useCallback(async () => {
    try {
      const r = await fetch('/api/btg/status', { headers: await cabecalhoAuth() })
      if (r.ok) setBtg(await r.json())
    } catch {
      // status é só informativo
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase])

  useEffect(() => {
    if (!autorizado) return
    void carregarBtg()
    const p = new URLSearchParams(window.location.search)
    const r = p.get('btg')
    if (r === 'ok') setBtgMsg({ ok: true, texto: 'BTG conectado.' })
    if (r === 'erro') setBtgMsg({ ok: false, texto: `Não deu para conectar o BTG (${p.get('motivo') || 'erro'}).` })
    if (r) window.history.replaceState(null, '', window.location.pathname)
  }, [autorizado, carregarBtg])

  async function conectarBtg() {
    setConectando(true)
    setBtgMsg(null)
    try {
      const r = await fetch('/api/btg/conectar', { method: 'POST', headers: await cabecalhoAuth() })
      const j = await r.json()
      if (!r.ok || !j.url) throw new Error(j.error || 'Falha ao iniciar o login.')
      window.location.href = j.url
    } catch (e) {
      setBtgMsg({ ok: false, texto: e instanceof Error ? e.message : 'Falha ao iniciar o login.' })
      setConectando(false)
    }
  }

  const carregar = useCallback(async () => {
    setCarregando(true)
    setErro(null)
    try {
      let lista: Pessoa[] = []

      if (aba === 'coach') {
        const { data, error } = await supabase
          .from('coaches')
          .select('id, nome, cpf')
          .eq('ativo', true)
          .order('nome')
        if (error) throw error
        lista = (data ?? []).map((c) => ({ id: c.id, nome: c.nome, documento: c.cpf }))
      } else if (aba === 'funcionario') {
        const { data, error } = await supabase
          .from('funcionarios')
          .select('id, nome, cargo')
          .eq('ativo', true)
          .order('nome')
        if (error) throw error
        lista = (data ?? []).map((f) => ({ id: f.id, nome: f.nome, documento: f.cargo }))
      } else {
        const { data, error } = await supabase
          .from('fornecedores')
          .select('id, nome, documento')
          .eq('ativo', true)
          .order('nome')
        if (error) throw error
        lista = (data ?? []).map((f) => ({ id: f.id, nome: f.nome, documento: f.documento }))
      }

      const coluna = colunaDe(aba)
      const { data: bancarios, error: erroBancarios } = await supabase
        .from('dados_bancarios')
        .select('*')
        .eq('ativo', true)
        .not(coluna, 'is', null)
      if (erroBancarios) throw erroBancarios

      const mapa: Record<string, DadoBancario> = {}
      for (const d of (bancarios ?? []) as DadoBancario[]) {
        const chave = (d as unknown as Record<string, string | null>)[coluna]
        if (chave) mapa[chave] = d
      }

      setPessoas(lista)
      setDados(mapa)
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao carregar os dados.')
    } finally {
      setCarregando(false)
    }
  }, [aba, supabase])

  useEffect(() => {
    if (autorizado) void carregar()
  }, [autorizado, carregar])

  const temPix = (d?: DadoBancario) => !!d && !vazio(d.pix_chave) && !vazio(d.pix_tipo)
  const temConta = (d?: DadoBancario) =>
    !!d && !vazio(d.banco_codigo) && !vazio(d.agencia) && !vazio(d.conta) && !vazio(d.conta_tipo)

  const statusDe = (id: string) => {
    const d = dados[id]
    const pix = temPix(d)
    const conta = temConta(d)
    if (pix && conta) return { texto: 'Pix + Conta', ok: true }
    if (pix) return { texto: 'Pix', ok: true }
    if (conta) return { texto: 'Conta', ok: true }
    return { texto: 'Pendente', ok: false }
  }

  const visiveis = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    return pessoas.filter((p) => {
      if (soPendentes && statusDe(p.id).ok) return false
      if (termo && !p.nome.toLowerCase().includes(termo)) return false
      return true
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pessoas, dados, soPendentes, busca])

  const total = pessoas.length
  const prontos = pessoas.filter((p) => statusDe(p.id).ok).length

  function abrir(p: Pessoa) {
    const atual = dados[p.id]
    setEditando(p)
    setAviso(null)
    setErro(null)
    setForm(
      atual
        ? { ...atual }
        : {
            pix_chave: '',
            pix_tipo: '',
            banco_codigo: '',
            banco_nome: '',
            agencia: '',
            agencia_dv: '',
            conta: '',
            conta_dv: '',
            conta_tipo: '',
            titular_nome: '',
            titular_documento: '',
            observacao: '',
          },
    )
  }

  function campo(k: keyof DadoBancario, v: string) {
    setForm((f) => {
      const proximo = { ...f, [k]: v }
      if (k === 'pix_chave' && v.trim() && vazio(f.pix_tipo)) {
        proximo.pix_tipo = inferirTipoPix(v)
      }
      return proximo
    })
  }

  async function salvar() {
    if (!editando) return
    setErro(null)

    const pixOk = !vazio(form.pix_chave) && !vazio(form.pix_tipo)
    const contaOk =
      !vazio(form.banco_codigo) && !vazio(form.agencia) && !vazio(form.conta) && !vazio(form.conta_tipo)

    if (!pixOk && !contaOk) {
      setErro('Preencha a chave Pix com o tipo, ou banco + agência + conta + tipo de conta.')
      return
    }

    setSalvando(true)
    try {
      const coluna = colunaDe(aba)
      const payload: Record<string, unknown> = {
        pix_chave: vazio(form.pix_chave) ? null : form.pix_chave!.trim(),
        pix_tipo: vazio(form.pix_tipo) ? null : form.pix_tipo,
        banco_codigo: vazio(form.banco_codigo) ? null : form.banco_codigo!.trim(),
        banco_nome: vazio(form.banco_nome) ? null : form.banco_nome!.trim(),
        agencia: vazio(form.agencia) ? null : form.agencia!.trim(),
        agencia_dv: vazio(form.agencia_dv) ? null : form.agencia_dv!.trim(),
        conta: vazio(form.conta) ? null : form.conta!.trim(),
        conta_dv: vazio(form.conta_dv) ? null : form.conta_dv!.trim(),
        conta_tipo: vazio(form.conta_tipo) ? null : form.conta_tipo,
        titular_nome: vazio(form.titular_nome) ? null : form.titular_nome!.trim(),
        titular_documento: vazio(form.titular_documento)
          ? null
          : form.titular_documento!.replace(/\D/g, ''),
        observacao: vazio(form.observacao) ? null : form.observacao!.trim(),
        atualizado_em: new Date().toISOString(),
      }

      const existente = dados[editando.id]

      if (existente) {
        const { error } = await supabase
          .from('dados_bancarios')
          .update(payload)
          .eq('id', existente.id)
        if (error) throw error
      } else {
        const { error } = await supabase
          .from('dados_bancarios')
          .insert({ ...payload, [coluna]: editando.id, criado_por: perfil?.id ?? null })
        if (error) throw error
      }

      setAviso(`Dados de ${editando.nome} salvos.`)
      setEditando(null)
      await carregar()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao salvar.')
    } finally {
      setSalvando(false)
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

  if (!autorizado) {
    return <div className="p-6 text-sm text-gray-500">Sem permissão para acessar esta página.</div>
  }

  return (
    <div className="min-h-screen bg-[#f3f4f6] px-0 py-6 sm:px-8">
      <div className="mx-auto max-w-5xl px-4 sm:px-0">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#ff2d9b]/10 text-[#ff2d9b]">
            <Landmark size={20} />
          </div>
          <div>
            <h1 className="text-xl font-bold text-gray-900">Dados bancários</h1>
            <p className="text-sm text-gray-500">
              Chave Pix ou conta de cada beneficiário. É o que permite enviar os pagamentos em
              lote para o banco.
            </p>
          </div>
        </div>

        {btg && (
          <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-gray-200 bg-white p-3">
            <span className="text-sm text-gray-700">
              <strong>Conexão BTG</strong>
              {btg.ambiente === 'sandbox' && (
                <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">
                  teste
                </span>
              )}
            </span>
            {!btg.configurado ? (
              <span className="text-sm text-gray-500">Credenciais ainda não cadastradas na Vercel.</span>
            ) : btg.conectado ? (
              <span className="inline-flex rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-medium text-green-700">
                Conectado
                {btg.expiraEm && ` · renova sozinho (vale até ${new Date(btg.expiraEm).toLocaleDateString('pt-BR')})`}
              </span>
            ) : (
              <span className="inline-flex rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-700">
                Não conectado
              </span>
            )}
            {btg.ultimoErro && <span className="text-xs text-red-600">Último erro: {btg.ultimoErro}</span>}
            {btg.configurado && (
              <button
                onClick={conectarBtg}
                disabled={conectando}
                className="ml-auto inline-flex items-center gap-2 rounded-xl bg-[#ff2d9b] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#e0277f] disabled:opacity-60"
              >
                {conectando && <Loader2 size={16} className="animate-spin" />}
                {btg.conectado ? 'Reconectar BTG' : 'Conectar BTG'}
              </button>
            )}
          </div>
        )}
        {btgMsg && (
          <div
            className={`mb-4 rounded-xl border px-4 py-3 text-sm ${
              btgMsg.ok ? 'border-green-200 bg-green-50 text-green-700' : 'border-red-200 bg-red-50 text-red-700'
            }`}
          >
            {btgMsg.texto}
          </div>
        )}

        <div className="mb-4 flex flex-wrap gap-2">
          {ABAS.map((a) => (
            <button
              key={a.id}
              onClick={() => {
                setAba(a.id)
                setEditando(null)
              }}
              className={`rounded-xl px-4 py-2 text-sm font-medium transition ${
                aba === a.id
                  ? 'bg-[#ff2d9b] text-white'
                  : 'border border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
              }`}
            >
              {a.label}
            </button>
          ))}
        </div>

        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-gray-200 bg-white p-3">
          <span className="text-sm text-gray-600">
            <strong className="text-[#ff2d9b]">{prontos}</strong> de {total} cadastrados
          </span>
          <label className="flex items-center gap-2 text-sm text-gray-600">
            <input
              type="checkbox"
              checked={soPendentes}
              onChange={(e) => setSoPendentes(e.target.checked)}
              className="accent-[#ff2d9b]"
            />
            Só pendentes
          </label>
          <div className="relative ml-auto w-full sm:w-64">
            <Search
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
            />
            <input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar por nome"
              className={`${INPUT} pl-9`}
            />
          </div>
        </div>

        {aviso && (
          <div className="mb-4 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">
            {aviso}
          </div>
        )}
        {erro && !editando && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {erro}
          </div>
        )}

        <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
          {carregando ? (
            <div className="flex items-center justify-center gap-2 py-16 text-gray-500">
              <Loader2 size={18} className="animate-spin" />
              Carregando…
            </div>
          ) : visiveis.length === 0 ? (
            <div className="py-16 text-center text-sm text-gray-500">
              {soPendentes ? 'Nenhum pendente nesta aba.' : 'Nada encontrado.'}
            </div>
          ) : (
            <ul className="divide-y divide-gray-100">
              {visiveis.map((p) => {
                const s = statusDe(p.id)
                return (
                  <li key={p.id}>
                    <button
                      onClick={() => abrir(p)}
                      className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left transition hover:bg-gray-50"
                    >
                      <span>
                        <span className="block text-sm font-medium text-gray-900">{p.nome}</span>
                        {p.documento && (
                          <span className="block text-xs text-gray-500">{p.documento}</span>
                        )}
                      </span>
                      <span
                        className={`inline-flex shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          s.ok ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'
                        }`}
                      >
                        {s.texto}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>

      {editando && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 py-6">
          <div className="max-h-full w-full max-w-lg overflow-y-auto rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
              <div>
                <h2 className="text-lg font-bold text-gray-900">{editando.nome}</h2>
                <p className="text-xs text-gray-500">
                  Preencha a chave Pix, a conta bancária, ou as duas.
                </p>
              </div>
              <button
                onClick={() => setEditando(null)}
                className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-5 px-6 py-5">
              {erro && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
                  {erro}
                </div>
              )}

              <div>
                <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-gray-400">Pix</h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <input
                    value={form.pix_chave ?? ''}
                    onChange={(e) => campo('pix_chave', e.target.value)}
                    placeholder="Chave Pix"
                    className={`${INPUT} sm:col-span-2`}
                  />
                  <select
                    value={form.pix_tipo ?? ''}
                    onChange={(e) => campo('pix_tipo', e.target.value)}
                    className={INPUT}
                  >
                    <option value="">Tipo</option>
                    {TIPOS_PIX.map((t) => (
                      <option key={t.v} value={t.v}>
                        {t.l}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-gray-400">
                  Conta bancária
                </h3>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
                  <input
                    value={form.banco_codigo ?? ''}
                    onChange={(e) => campo('banco_codigo', e.target.value)}
                    placeholder="Banco"
                    className={`${INPUT} col-span-1`}
                  />
                  <input
                    value={form.banco_nome ?? ''}
                    onChange={(e) => campo('banco_nome', e.target.value)}
                    placeholder="Nome do banco"
                    className={`${INPUT} col-span-1 sm:col-span-3`}
                  />
                  <select
                    value={form.conta_tipo ?? ''}
                    onChange={(e) => campo('conta_tipo', e.target.value)}
                    className={`${INPUT} col-span-2`}
                  >
                    <option value="">Tipo de conta</option>
                    {TIPOS_CONTA.map((t) => (
                      <option key={t.v} value={t.v}>
                        {t.l}
                      </option>
                    ))}
                  </select>
                  <input
                    value={form.agencia ?? ''}
                    onChange={(e) => campo('agencia', e.target.value)}
                    placeholder="Agência"
                    className={`${INPUT} col-span-1 sm:col-span-2`}
                  />
                  <input
                    value={form.agencia_dv ?? ''}
                    onChange={(e) => campo('agencia_dv', e.target.value)}
                    placeholder="DV ag."
                    className={`${INPUT} col-span-1`}
                  />
                  <input
                    value={form.conta ?? ''}
                    onChange={(e) => campo('conta', e.target.value)}
                    placeholder="Conta"
                    className={`${INPUT} col-span-1 sm:col-span-2`}
                  />
                  <input
                    value={form.conta_dv ?? ''}
                    onChange={(e) => campo('conta_dv', e.target.value)}
                    placeholder="DV conta"
                    className={`${INPUT} col-span-1`}
                  />
                </div>
              </div>

              <details className="rounded-xl border border-gray-200 p-3">
                <summary className="cursor-pointer text-xs font-medium uppercase tracking-wide text-gray-400">
                  Titular da conta (nome completo e CPF/CNPJ)
                </summary>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input
                    value={form.titular_nome ?? ''}
                    onChange={(e) => campo('titular_nome', e.target.value)}
                    placeholder="Nome do titular"
                    className={INPUT}
                  />
                  <input
                    value={form.titular_documento ?? ''}
                    onChange={(e) => campo('titular_documento', e.target.value)}
                    placeholder="CPF/CNPJ do titular"
                    className={INPUT}
                  />
                </div>
              </details>

              <input
                value={form.observacao ?? ''}
                onChange={(e) => campo('observacao', e.target.value)}
                placeholder="Observação (opcional)"
                className={INPUT}
              />
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-gray-100 px-6 py-4">
              <button
                onClick={() => setEditando(null)}
                disabled={salvando}
                className="rounded-xl px-4 py-2.5 text-sm font-medium text-gray-600 transition hover:bg-gray-100 disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                onClick={salvar}
                disabled={salvando}
                className="inline-flex items-center gap-2 rounded-xl bg-[#ff2d9b] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#e0277f] disabled:opacity-60"
              >
                {salvando && <Loader2 size={16} className="animate-spin" />}
                {salvando ? 'Salvando…' : 'Salvar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
