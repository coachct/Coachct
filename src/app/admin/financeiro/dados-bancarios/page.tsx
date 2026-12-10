'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'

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
  const { perfil, loading: carregandoAuth } = useAuth()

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

  const autorizado = perfil?.role === 'admin' || perfil?.role === 'coordenadora'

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
    return <div className="p-6 text-white/70">Carregando…</div>
  }

  if (!autorizado) {
    return <div className="p-6 text-white/70">Sem permissão para acessar esta página.</div>
  }

  return (
    <div className="min-h-screen bg-primary-900 p-4 sm:p-6 text-white">
      <div className="mx-auto max-w-5xl">
        <header className="mb-6">
          <h1 className="text-2xl font-semibold">Dados bancários</h1>
          <p className="mt-1 text-sm text-white/60">
            Chave Pix ou conta de cada beneficiário. É o que permite enviar os pagamentos em
            lote para o banco.
          </p>
        </header>

        <div className="mb-4 flex flex-wrap gap-2">
          {ABAS.map((a) => (
            <button
              key={a.id}
              onClick={() => {
                setAba(a.id)
                setEditando(null)
              }}
              className={`rounded-lg px-4 py-2 text-sm transition ${
                aba === a.id ? 'bg-[#ff2d9b] text-white' : 'bg-white/10 text-white/70 hover:bg-white/20'
              }`}
            >
              {a.label}
            </button>
          ))}
        </div>

        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg bg-white/5 p-3">
          <span className="text-sm">
            <strong className="text-[#ff2d9b]">{prontos}</strong>
            <span className="text-white/60"> de {total} cadastrados</span>
          </span>
          <label className="flex items-center gap-2 text-sm text-white/70">
            <input
              type="checkbox"
              checked={soPendentes}
              onChange={(e) => setSoPendentes(e.target.checked)}
              className="accent-[#ff2d9b]"
            />
            Só pendentes
          </label>
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por nome"
            className="ml-auto w-full rounded-lg bg-white/10 px-3 py-2 text-sm outline-none placeholder:text-white/40 sm:w-64"
          />
        </div>

        {aviso && (
          <div className="mb-4 rounded-lg bg-emerald-500/15 px-4 py-3 text-sm text-emerald-200">
            {aviso}
          </div>
        )}
        {erro && (
          <div className="mb-4 rounded-lg bg-red-500/15 px-4 py-3 text-sm text-red-200">{erro}</div>
        )}

        {carregando ? (
          <div className="rounded-lg bg-white/5 p-6 text-white/60">Carregando…</div>
        ) : visiveis.length === 0 ? (
          <div className="rounded-lg bg-white/5 p-6 text-white/60">
            {soPendentes ? 'Nenhum pendente nesta aba.' : 'Nada encontrado.'}
          </div>
        ) : (
          <ul className="divide-y divide-white/10 overflow-hidden rounded-lg bg-white/5">
            {visiveis.map((p) => {
              const s = statusDe(p.id)
              return (
                <li key={p.id}>
                  <button
                    onClick={() => abrir(p)}
                    className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left hover:bg-white/5"
                  >
                    <span>
                      <span className="block text-sm">{p.nome}</span>
                      {p.documento && (
                        <span className="block text-xs text-white/40">{p.documento}</span>
                      )}
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-3 py-1 text-xs ${
                        s.ok ? 'bg-emerald-500/20 text-emerald-200' : 'bg-amber-500/20 text-amber-200'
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

        {editando && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-6">
            <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-primary-900 p-5 sm:rounded-2xl">
              <h2 className="text-lg font-semibold">{editando.nome}</h2>
              <p className="mt-1 text-xs text-white/50">
                Preencha a chave Pix, a conta bancária, ou as duas.
              </p>

              <div className="mt-5 space-y-4">
                <div>
                  <h3 className="mb-2 text-xs uppercase tracking-wider text-white/40">Pix</h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <input
                      value={form.pix_chave ?? ''}
                      onChange={(e) => campo('pix_chave', e.target.value)}
                      placeholder="Chave Pix"
                      className="rounded-lg bg-white/10 px-3 py-2 text-sm outline-none placeholder:text-white/40 sm:col-span-2"
                    />
                    <select
                      value={form.pix_tipo ?? ''}
                      onChange={(e) => campo('pix_tipo', e.target.value)}
                      className="rounded-lg bg-white/10 px-3 py-2 text-sm outline-none"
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
                  <h3 className="mb-2 text-xs uppercase tracking-wider text-white/40">
                    Conta bancária
                  </h3>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
                    <input
                      value={form.banco_codigo ?? ''}
                      onChange={(e) => campo('banco_codigo', e.target.value)}
                      placeholder="Banco"
                      className="col-span-1 rounded-lg bg-white/10 px-3 py-2 text-sm outline-none placeholder:text-white/40"
                    />
                    <input
                      value={form.banco_nome ?? ''}
                      onChange={(e) => campo('banco_nome', e.target.value)}
                      placeholder="Nome do banco"
                      className="col-span-1 rounded-lg bg-white/10 px-3 py-2 text-sm outline-none placeholder:text-white/40 sm:col-span-3"
                    />
                    <select
                      value={form.conta_tipo ?? ''}
                      onChange={(e) => campo('conta_tipo', e.target.value)}
                      className="col-span-2 rounded-lg bg-white/10 px-3 py-2 text-sm outline-none"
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
                      className="col-span-1 rounded-lg bg-white/10 px-3 py-2 text-sm outline-none placeholder:text-white/40 sm:col-span-2"
                    />
                    <input
                      value={form.agencia_dv ?? ''}
                      onChange={(e) => campo('agencia_dv', e.target.value)}
                      placeholder="DV ag."
                      className="col-span-1 rounded-lg bg-white/10 px-3 py-2 text-sm outline-none placeholder:text-white/40"
                    />
                    <input
                      value={form.conta ?? ''}
                      onChange={(e) => campo('conta', e.target.value)}
                      placeholder="Conta"
                      className="col-span-1 rounded-lg bg-white/10 px-3 py-2 text-sm outline-none placeholder:text-white/40 sm:col-span-2"
                    />
                    <input
                      value={form.conta_dv ?? ''}
                      onChange={(e) => campo('conta_dv', e.target.value)}
                      placeholder="DV conta"
                      className="col-span-1 rounded-lg bg-white/10 px-3 py-2 text-sm outline-none placeholder:text-white/40"
                    />
                  </div>
                </div>

                <details className="rounded-lg bg-white/5 p-3">
                  <summary className="cursor-pointer text-xs uppercase tracking-wider text-white/40">
                    Conta de terceiro
                  </summary>
                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <input
                      value={form.titular_nome ?? ''}
                      onChange={(e) => campo('titular_nome', e.target.value)}
                      placeholder="Nome do titular"
                      className="rounded-lg bg-white/10 px-3 py-2 text-sm outline-none placeholder:text-white/40"
                    />
                    <input
                      value={form.titular_documento ?? ''}
                      onChange={(e) => campo('titular_documento', e.target.value)}
                      placeholder="CPF/CNPJ do titular"
                      className="rounded-lg bg-white/10 px-3 py-2 text-sm outline-none placeholder:text-white/40"
                    />
                  </div>
                </details>

                <input
                  value={form.observacao ?? ''}
                  onChange={(e) => campo('observacao', e.target.value)}
                  placeholder="Observação (opcional)"
                  className="w-full rounded-lg bg-white/10 px-3 py-2 text-sm outline-none placeholder:text-white/40"
                />
              </div>

              {erro && (
                <div className="mt-4 rounded-lg bg-red-500/15 px-3 py-2 text-sm text-red-200">
                  {erro}
                </div>
              )}

              <div className="mt-6 flex gap-3">
                <button
                  onClick={() => setEditando(null)}
                  className="flex-1 rounded-lg bg-white/10 px-4 py-2.5 text-sm hover:bg-white/20"
                >
                  Cancelar
                </button>
                <button
                  onClick={salvar}
                  disabled={salvando}
                  className="flex-1 rounded-lg bg-[#ff2d9b] px-4 py-2.5 text-sm font-medium disabled:opacity-50"
                >
                  {salvando ? 'Salvando…' : 'Salvar'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
