'use client'
// RH › Documentos (etapa 2 da reformulação do RH, 03/12/2026).
// Por pessoa: o que já chegou (termo de compromisso, documento, seguro), o link
// para o estagiário enviar, e o termo assinado que a equipe devolve — o que for
// guardado como "Termo assinado" aparece para o estagiário baixar no link dele.
// Só Ricardo e Ju: a tela redireciona e as rotas /api/rh/* recusam os demais.
import { Fragment, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/hooks/useAuth'
import { createClient } from '@/lib/supabase'
import { podeVerRH } from '@/lib/rh'
import { carregarPessoas, fmtData, TIPO_LABEL, TIPO_COR, type Pessoa, type Tipo } from '@/lib/rh-pessoas'
import { FolderOpen, Link2, Check, Minus, ChevronDown, ChevronUp, Upload, Trash2, Eye, Loader2, PenLine } from 'lucide-react'

const supabase = createClient()

type Doc = {
  id: string
  base: string
  pessoa_id: string
  tipo: string
  arquivo_nome: string
  origem: 'link' | 'equipe'
  gerado_de: string | null
  criado_em: string
}
type Assinatura = { documento_id: string; papel: 'empresa' | 'supervisora'; nome: string; assinado_em: string }
type MeusDados = { nome: string; cpf: string; empresa_nome: string | null; empresa_cnpj: string | null }
const PAPEL_LABEL: Record<string, string> = { empresa: 'empresa', supervisora: 'supervisora' }
type Convite = { base: string; pessoa_id: string; token: string; expira_em: string }

const EXIGIDOS = [
  { tipo: 'termo_compromisso', label: 'Termo de compromisso' },
  { tipo: 'documento', label: 'Documento' },
  { tipo: 'seguro', label: 'Seguro' },
]
const TIPO_DOC_LABEL: Record<string, string> = {
  termo_compromisso: 'Termo de compromisso',
  documento: 'Documento',
  seguro: 'Seguro',
  termo_assinado: 'Termo assinado',
  outro: 'Outro',
}

export default function RhDocumentosPage() {
  const router = useRouter()
  const { user, loading: authLoading } = useAuth()
  const liberado = podeVerRH(user?.id)

  const [pessoas, setPessoas] = useState<Pessoa[]>([])
  const [docs, setDocs] = useState<Doc[]>([])
  const [convites, setConvites] = useState<Convite[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  const [fTipo, setFTipo] = useState<'todos' | Tipo>('estagiario')
  const [fStatus, setFStatus] = useState<'ativos' | 'inativos' | 'todos'>('ativos')
  const [fPend, setFPend] = useState<'todos' | 'pendentes'>('todos')
  const [aberta, setAberta] = useState<string | null>(null)

  const [upTipo, setUpTipo] = useState('termo_assinado')
  const [ocupado, setOcupado] = useState(false)

  // ---- assinatura ----
  const [assinaturas, setAssinaturas] = useState<Assinatura[]>([])
  const [meuPapel, setMeuPapel] = useState<'empresa' | 'supervisora' | null>(null)
  const [assinando, setAssinando] = useState<Doc | null>(null)
  const [aNome, setANome] = useState('')
  const [aCpf, setACpf] = useState('')
  const [aEmpresa, setAEmpresa] = useState('')
  const [aCnpj, setACnpj] = useState('')
  const [aAceite, setAAceite] = useState(false)
  const [aErro, setAErro] = useState<string | null>(null)
  const [aSalvando, setASalvando] = useState(false)

  async function api(metodo: 'GET' | 'POST', dados?: Record<string, any>, rota = '/api/rh/documentos') {
    const { data } = await supabase.auth.getSession()
    const r = await fetch(rota, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token || ''}` },
      body: dados ? JSON.stringify(dados) : undefined,
    })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(j.error || 'Erro')
    return j
  }

  async function carregarDocs() {
    const j = await api('GET')
    setDocs(j.documentos || [])
    setConvites(j.convites || [])
    setAssinaturas(j.assinaturas || [])
  }

  async function abrirAssinatura(d: Doc) {
    setErro(null)
    setAErro(null)
    setAAceite(false)
    try {
      const j = await api('POST', { acao: 'meus_dados' }, '/api/rh/assinar')
      const m: MeusDados | null = j.dados
      setANome(m?.nome || '')
      setACpf(m?.cpf || '')
      setAEmpresa(m?.empresa_nome || '')
      setACnpj(m?.empresa_cnpj || '')
      setAssinando(d)
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível abrir a assinatura.')
    }
  }

  async function confirmarAssinatura() {
    if (!assinando) return
    setAErro(null)
    setASalvando(true)
    try {
      const j = await api('POST', {
        acao: 'assinar', id: assinando.id, nome: aNome, cpf: aCpf, empresa_nome: aEmpresa, empresa_cnpj: aCnpj,
      }, '/api/rh/assinar')
      setAssinando(null)
      await carregarDocs()
      mostrarAviso(j.gerou
        ? 'Assinado. O termo assinado já está disponível no link do estagiário.'
        : 'Assinatura registrada. O termo assinado é gerado quando a empresa assinar.')
    } catch (e: any) {
      setAErro(e?.message || 'Não foi possível assinar.')
    }
    setASalvando(false)
  }

  async function carregar() {
    setCarregando(true)
    setErro(null)
    try {
      const r = await carregarPessoas(supabase)
      if (r.erro) throw new Error('Não foi possível carregar a equipe.')
      setPessoas(r.pessoas)
      await carregarDocs()
      const j = await api('POST', { acao: 'meus_dados' }, '/api/rh/assinar')
      setMeuPapel(j.papel || null)
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível carregar.')
    }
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

  const docsPorPessoa = useMemo(() => {
    const m = new Map<string, Doc[]>()
    for (const d of docs) {
      const k = `${d.base}:${d.pessoa_id}`
      m.set(k, [...(m.get(k) || []), d])
    }
    return m
  }, [docs])

  function docsDe(p: Pessoa): Doc[] {
    return docsPorPessoa.get(`${p.base}:${p.id}`) || []
  }
  // Termo assinado guardado vale também como termo entregue: só existe assinado se já veio o termo.
  function tem(p: Pessoa, tipo: string): boolean {
    return docsDe(p).some((d) => d.tipo === tipo || (tipo === 'termo_compromisso' && d.tipo === 'termo_assinado'))
  }
  function faltando(p: Pessoa): number {
    return EXIGIDOS.filter((e) => !tem(p, e.tipo)).length
  }

  const filtradas = useMemo(() => {
    return pessoas.filter((p) => {
      if (fStatus === 'ativos' && !p.ativo) return false
      if (fStatus === 'inativos' && p.ativo) return false
      if (fTipo !== 'todos' && p.tipo !== fTipo) return false
      if (fPend === 'pendentes' && faltando(p) === 0 && tem(p, 'termo_assinado')) return false
      return true
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pessoas, fTipo, fStatus, fPend, docsPorPessoa])

  function mostrarAviso(t: string) {
    setAviso(t)
    setTimeout(() => setAviso(null), 3500)
  }

  async function copiarLink(p: Pessoa) {
    setErro(null)
    try {
      const j = await api('POST', { acao: 'link', base: p.base, pessoa_id: p.id })
      const url = `${window.location.origin}/rh/envio/${j.token}`
      await navigator.clipboard.writeText(url)
      mostrarAviso(`Link de ${p.nome} copiado. Vale até ${fmtData(j.expira_em)}.`)
      await carregarDocs()
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível gerar o link.')
    }
  }

  async function enviarArquivo(p: Pessoa, file: File | null) {
    if (!file) return
    setErro(null)
    setOcupado(true)
    try {
      const mime = file.type || 'application/octet-stream'
      const ini = await api('POST', {
        acao: 'iniciar', base: p.base, pessoa_id: p.id, tipo: upTipo, nome: file.name, mime, tamanho: file.size,
      })
      const up = await supabase.storage.from('rh-documentos').uploadToSignedUrl(ini.path, ini.uploadToken, file, { contentType: mime })
      if (up.error) throw new Error('Não foi possível enviar o arquivo.')
      await api('POST', {
        acao: 'confirmar', base: p.base, pessoa_id: p.id, tipo: upTipo, path: ini.path, nome: file.name, mime,
      })
      await carregarDocs()
      mostrarAviso('Arquivo guardado.')
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível enviar o arquivo.')
    }
    setOcupado(false)
  }

  async function abrir(d: Doc) {
    setErro(null)
    try {
      const j = await api('POST', { acao: 'abrir', id: d.id })
      window.open(j.url, '_blank')
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível abrir o arquivo.')
    }
  }

  async function excluir(d: Doc) {
    if (!window.confirm(`Apagar "${d.arquivo_nome}"? Não dá para desfazer.`)) return
    setErro(null)
    try {
      await api('POST', { acao: 'excluir', id: d.id })
      await carregarDocs()
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível apagar.')
    }
  }

  if (authLoading || !liberado) return null

  const selectCls =
    'rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-[#ff2d9b]'

  const marca = (ok: boolean) =>
    ok ? <Check size={16} className="mx-auto text-green-600" /> : <Minus size={16} className="mx-auto text-gray-300" />

  return (
    <div className="min-h-screen bg-[#f3f4f6] px-0 py-6 sm:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#ff2d9b]/10 text-[#ff2d9b]">
            <FolderOpen size={20} />
          </div>
          <div>
            <h1 className="text-xl font-bold text-gray-900">Documentos</h1>
            <p className="text-sm text-gray-500">Contratos e documentos da equipe, e o link para o estagiário enviar os dele</p>
          </div>
        </div>

        {erro && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{erro}</div>
        )}
        {aviso && (
          <div className="mb-4 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{aviso}</div>
        )}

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
          <select value={fPend} onChange={(e) => setFPend(e.target.value as any)} className={selectCls}>
            <option value="todos">Com e sem pendência</option>
            <option value="pendentes">Só com pendência</option>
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
                    <th className="px-3 py-3 text-center font-medium">Termo</th>
                    <th className="px-3 py-3 text-center font-medium">Documento</th>
                    <th className="px-3 py-3 text-center font-medium">Seguro</th>
                    <th className="px-3 py-3 text-center font-medium">Assinado</th>
                    <th className="px-4 py-3 text-right font-medium">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {filtradas.map((p) => {
                    const lista = docsDe(p)
                    const exp = aberta === p.chave
                    const temLink = convites.some((c) => c.base === p.base && c.pessoa_id === p.id)
                    return (
                      <Fragment key={p.chave}>
                        <tr className={`border-b border-gray-50 ${p.ativo ? '' : 'opacity-50'}`}>
                          <td className="px-4 py-3">
                            <div className="font-medium text-gray-900">{p.nome}</div>
                            <div className="text-xs text-gray-500">
                              {p.funcao} · {p.unidades.length ? p.unidades.join(', ') : '—'}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <span className={`rounded-full px-2 py-1 text-xs font-semibold ${TIPO_COR[p.tipo]}`}>
                              {TIPO_LABEL[p.tipo]}
                            </span>
                          </td>
                          <td className="px-3 py-3">{marca(tem(p, 'termo_compromisso'))}</td>
                          <td className="px-3 py-3">{marca(tem(p, 'documento'))}</td>
                          <td className="px-3 py-3">{marca(tem(p, 'seguro'))}</td>
                          <td className="px-3 py-3">{marca(tem(p, 'termo_assinado'))}</td>
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-end gap-2">
                              <button
                                onClick={() => copiarLink(p)}
                                title={temLink ? 'Copiar o link de envio já criado' : 'Criar e copiar o link de envio'}
                                className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:border-[#ff2d9b] hover:text-[#ff2d9b]"
                              >
                                <Link2 size={14} /> Copiar link
                              </button>
                              <button
                                onClick={() => setAberta(exp ? null : p.chave)}
                                className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-semibold text-gray-700 hover:border-gray-300"
                              >
                                Arquivos ({lista.length}) {exp ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                              </button>
                            </div>
                          </td>
                        </tr>
                        {exp && (
                          <tr className="border-b border-gray-100 bg-gray-50">
                            <td colSpan={7} className="px-4 py-4">
                              {lista.length === 0 ? (
                                <div className="mb-3 text-sm text-gray-500">Nenhum arquivo ainda.</div>
                              ) : (
                                <div className="mb-3 space-y-2">
                                  {lista.map((d) => {
                                    const ass = assinaturas.filter((a) => a.documento_id === d.id)
                                    const possoAssinar = d.tipo === 'termo_compromisso' && !!meuPapel && !ass.some((a) => a.papel === meuPapel)
                                    return (
                                    <div key={d.id} className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white px-3 py-2">
                                      <div className="min-w-0 flex-1">
                                        <div className="text-sm font-medium text-gray-900">{TIPO_DOC_LABEL[d.tipo] || d.tipo}</div>
                                        <div className="truncate text-xs text-gray-500">
                                          {d.arquivo_nome} · {fmtData(d.criado_em)} · {d.gerado_de ? 'assinado no sistema' : d.origem === 'link' ? 'enviado pelo link' : 'guardado pela equipe'}
                                        </div>
                                        {ass.map((a) => (
                                          <div key={a.papel} className="text-xs font-medium text-green-700">
                                            Assinado pela {PAPEL_LABEL[a.papel]}: {a.nome} em {fmtData(a.assinado_em)}
                                          </div>
                                        ))}
                                      </div>
                                      {possoAssinar && (
                                        <button onClick={() => abrirAssinatura(d)} className="inline-flex items-center gap-1 rounded-lg bg-[#ff2d9b] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#e0277f]">
                                          <PenLine size={14} /> Assinar
                                        </button>
                                      )}
                                      <button onClick={() => abrir(d)} className="inline-flex items-center gap-1 text-xs font-semibold text-[#ff2d9b] hover:underline">
                                        <Eye size={14} /> Abrir
                                      </button>
                                      <button onClick={() => excluir(d)} className="inline-flex items-center gap-1 text-xs font-semibold text-gray-400 hover:text-red-600">
                                        <Trash2 size={14} /> Apagar
                                      </button>
                                    </div>
                                    )
                                  })}
                                </div>
                              )}
                              <div className="flex flex-wrap items-center gap-2">
                                <select value={upTipo} onChange={(e) => setUpTipo(e.target.value)} className={selectCls}>
                                  <option value="termo_assinado">Termo assinado (volta para o estagiário)</option>
                                  <option value="termo_compromisso">Termo de compromisso</option>
                                  <option value="documento">Documento</option>
                                  <option value="seguro">Seguro</option>
                                  <option value="outro">Outro</option>
                                </select>
                                <label className={`inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#ff2d9b] px-4 py-2 text-sm font-semibold text-white hover:bg-[#e0277f] ${ocupado ? 'pointer-events-none opacity-60' : ''}`}>
                                  {ocupado ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
                                  {ocupado ? 'Enviando…' : 'Guardar arquivo'}
                                  <input
                                    type="file"
                                    accept="application/pdf,image/jpeg,image/png,image/webp"
                                    className="hidden"
                                    disabled={ocupado}
                                    onChange={(e) => { const f = e.target.files?.[0] || null; e.target.value = ''; enviarArquivo(p, f) }}
                                  />
                                </label>
                                <span className="text-xs text-gray-500">PDF ou imagem, até 15 MB</span>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {assinando && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6">
            <h2 className="text-base font-bold text-gray-900">
              Assinar como {meuPapel === 'empresa' ? 'empresa' : 'supervisora'}
            </h2>
            <p className="mt-1 break-all text-sm text-gray-500">{assinando.arquivo_nome}</p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-500">Nome completo</label>
                <input value={aNome} onChange={(e) => setANome(e.target.value)} className={`${selectCls} w-full`} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-500">CPF</label>
                <input value={aCpf} onChange={(e) => setACpf(e.target.value)} inputMode="numeric" className={`${selectCls} w-full`} />
              </div>
              {meuPapel === 'empresa' && (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-gray-500">Razão social da empresa</label>
                    <input value={aEmpresa} onChange={(e) => setAEmpresa(e.target.value)} className={`${selectCls} w-full`} />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-gray-500">CNPJ</label>
                    <input value={aCnpj} onChange={(e) => setACnpj(e.target.value)} inputMode="numeric" className={`${selectCls} w-full`} />
                  </div>
                </>
              )}
              <label className="flex items-start gap-2 text-sm text-gray-700">
                <input type="checkbox" checked={aAceite} onChange={(e) => setAAceite(e.target.checked)} className="mt-1" />
                <span>Li o documento e assino eletronicamente. Meu nome, CPF, data, hora e IP ficam registrados no PDF.</span>
              </label>
            </div>

            {aErro && <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{aErro}</div>}

            <div className="mt-5 flex justify-end gap-2">
              <button onClick={() => setAssinando(null)} disabled={aSalvando} className="rounded-xl border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700">
                Cancelar
              </button>
              <button
                onClick={confirmarAssinatura}
                disabled={!aAceite || aSalvando}
                className="inline-flex items-center gap-2 rounded-xl bg-[#ff2d9b] px-4 py-2 text-sm font-semibold text-white hover:bg-[#e0277f] disabled:opacity-50"
              >
                {aSalvando ? <Loader2 size={16} className="animate-spin" /> : <PenLine size={16} />}
                {aSalvando ? 'Assinando…' : 'Assinar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
