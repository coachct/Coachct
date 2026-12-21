'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import {
  Wallet,
  Plus,
  Pencil,
  Trash2,
  X,
  Loader2,
  CheckCircle2,
  RotateCcw,
  ScanLine,
  Paperclip,
  Check,
} from 'lucide-react'

const supabase = createClient()

type Categoria = { id: string; nome: string; grupo: string }
type Unidade = { id: string; nome: string }
type Fornecedor = { id: string; nome: string; ativo: boolean }

type Despesa = {
  id: string
  unidade_id: string | null
  fornecedor_id: string | null
  categoria_id: string | null
  descricao: string
  valor: number
  competencia: string
  vencimento: string | null
  pago: boolean
  pago_em: string | null
  ciente_vencida_em?: string | null
  forma_pagamento: string | null
  origem: 'manual' | 'recorrente' | 'coach' | 'contabilidade'
  observacao: string | null
  anexo_url: string | null
}

const MESES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
]

const FORMAS = ['Pix', 'Boleto', 'Transferência', 'Cartão', 'Dinheiro', 'Débito automático']

const ORIGEM_LABEL: Record<string, string> = {
  manual: 'Manual',
  recorrente: 'Recorrente',
  coach: 'Coach',
  contabilidade: 'Contabilidade',
  coordenacao: 'Coordenação',
}
const ORIGEM_BADGE: Record<string, string> = {
  manual: 'bg-gray-100 text-gray-600',
  recorrente: 'bg-purple-100 text-purple-700',
  coach: 'bg-pink-100 text-pink-700',
  contabilidade: 'bg-sky-100 text-sky-700',
  coordenacao: 'bg-amber-100 text-amber-700',
}

function hojeLocalStr(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`
}
function competenciaStr(ano: number, mes: number): string {
  return `${ano}-${String(mes).padStart(2, '0')}-01`
}
function addDiasStr(base: string, dias: number): string {
  const [y, m, d] = base.split('-').map(Number)
  const dt = new Date(y, m - 1, d + dias)
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
    dt.getDate()
  ).padStart(2, '0')}`
}
function fmtData(d: string | null): string {
  if (!d) return '—'
  const [y, m, dd] = d.split('-')
  return `${dd}/${m}/${y}`
}
function fmtCompetencia(d: string): string {
  const [y, m] = d.split('-')
  return `${MESES[Number(m) - 1]}/${y}`
}
function fmtBRL(v: number): string {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}
function parseValor(s: string): number {
  if (!s) return 0
  let t = s.trim()
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.')
  const n = parseFloat(t)
  return isNaN(n) ? 0 : n
}

export default function ContasAPagarPage() {
  const { user, loading: authLoading } = useAuth()

  const agora = new Date()
  const anoAtual = agora.getFullYear()
  const mesAtual = agora.getMonth() + 1
  const anos = [anoAtual - 1, anoAtual, anoAtual + 1]
  const hoje = hojeLocalStr()

  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)

  const [despesas, setDespesas] = useState<Despesa[]>([])
  const [categorias, setCategorias] = useState<Categoria[]>([])
  const [unidades, setUnidades] = useState<Unidade[]>([])
  const [fornecedores, setFornecedores] = useState<Fornecedor[]>([])

  // ---- filtros ----
  const [baseMes, setBaseMes] = useState<'competencia' | 'vencimento'>('vencimento')
  const [fPeriodo, setFPeriodo] = useState<'mes' | 'hoje' | '7dias' | 'prox7' | 'data'>('hoje')
  const [fDataDe, setFDataDe] = useState(hoje)
  const [fDataAte, setFDataAte] = useState('')
  const [fTodosMeses, setFTodosMeses] = useState(false)
  const [fMes, setFMes] = useState(mesAtual)
  const [fAno, setFAno] = useState(anoAtual)
  const [fUnidade, setFUnidade] = useState('todas')
  const [fStatus, setFStatus] = useState<'todas' | 'aberto' | 'pago'>('todas')
  const [fCategoria, setFCategoria] = useState('todas')
  const [fValor, setFValor] = useState('')

  // ---- seleção em lote ----
  const [selecionadas, setSelecionadas] = useState<Set<string>>(new Set())
  const [bData, setBData] = useState(hoje)
  const [bSalvando, setBSalvando] = useState(false)

  // ---- modal ----
  const [modalAberto, setModalAberto] = useState(false)
  const [editando, setEditando] = useState<Despesa | null>(null)
  const [mUnidade, setMUnidade] = useState('')
  const [mFornecedor, setMFornecedor] = useState('')
  const [mCategoria, setMCategoria] = useState('')
  const [mDescricao, setMDescricao] = useState('')
  const [mValor, setMValor] = useState('')
  const [mMes, setMMes] = useState(mesAtual)
  const [mAno, setMAno] = useState(anoAtual)
  const [mVencimento, setMVencimento] = useState(hoje)
  const [mForma, setMForma] = useState('')
  const [mObservacao, setMObservacao] = useState('')
  const [mPago, setMPago] = useState(false)
  const [mPagoEm, setMPagoEm] = useState(hoje)
  const [mSalvando, setMSalvando] = useState(false)
  const [mErro, setMErro] = useState<string | null>(null)
  // ---- boleto/conta por foto: o arquivo lido preenche a despesa e fica anexado ----
  const [mAnexo, setMAnexo] = useState<string | null>(null)
  const [mLeitura, setMLeitura] = useState<string | null>(null)
  const [lendoBoleto, setLendoBoleto] = useState(false)
  const boletoRef = useRef<HTMLInputElement>(null)
  // Lançar documento da contabilidade (Questor Zen): /contas-a-pagar?zen=<id>
  const [mOrigem, setMOrigem] = useState<'manual' | 'contabilidade'>('manual')
  const zenTratado = useRef(false)
  // Lançar boleto do DDA do BTG: /contas-a-pagar?dda=<id> (21/12/2026). Ao salvar, liga o boleto à despesa.
  const ddaBoleto = useRef<string | null>(null)
  const [mVinculo, setMVinculo] = useState('')
  // Documento com mais de uma conta (ex.: rescisão = guia FGTS + líquido): as próximas abrem em sequência.
  const filaZen = useRef<{ path: string; titulo: string; contas: any[]; total: number } | null>(null)

  async function carregar() {
    setCarregando(true)
    setErro(null)
    setSelecionadas(new Set())

    // despesas em páginas de 1000 (o PostgREST corta em 1000 linhas sem avisar)
    async function buscarDespesas() {
      const todas: Despesa[] = []
      for (let de = 0; ; de += 1000) {
        const { data, error } = await supabase
          .from('despesas')
          .select('*')
          .is('excluido_em', null)
          .order('vencimento', { ascending: true, nullsFirst: false })
          .order('id', { ascending: true })
          .range(de, de + 999)
        if (error) return { data: null, error }
        todas.push(...((data as Despesa[]) || []))
        if (!data || data.length < 1000) return { data: todas, error: null }
      }
    }

    const [resD, resC, resU, resF] = await Promise.all([
      buscarDespesas(),
      supabase
        .from('categorias_despesa')
        .select('id, nome, grupo')
        .eq('ativo', true)
        .order('ordem', { ascending: true }),
      supabase.from('unidades').select('id, nome').order('nome', { ascending: true }),
      supabase.from('fornecedores').select('id, nome, ativo').order('nome', { ascending: true }),
    ])

    if (resD.error) {
      setErro('Não foi possível carregar as despesas.')
      setCarregando(false)
      return
    }

    setDespesas((resD.data as Despesa[]) || [])
    setCategorias((resC.data as Categoria[]) || [])
    setUnidades((resU.data as Unidade[]) || [])
    setFornecedores((resF.data as Fornecedor[]) || [])
    setCarregando(false)
  }

  useEffect(() => {
    if (!authLoading) carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading])

  const categoriaPorId = useMemo(() => {
    const m = new Map<string, Categoria>()
    categorias.forEach((c) => m.set(c.id, c))
    return m
  }, [categorias])

  const unidadePorId = useMemo(() => {
    const m = new Map<string, string>()
    unidades.forEach((u) => m.set(u.id, u.nome))
    return m
  }, [unidades])

  const fornecedorPorId = useMemo(() => {
    const m = new Map<string, string>()
    fornecedores.forEach((f) => m.set(f.id, f.nome))
    return m
  }, [fornecedores])

  function nomeUnidade(id: string | null): string {
    if (!id) return 'Geral'
    return unidadePorId.get(id) || '—'
  }

  const periodoRange = useMemo(() => {
    if (fPeriodo === 'hoje') return { ini: hoje, fim: hoje }
    if (fPeriodo === '7dias') return { ini: addDiasStr(hoje, -6), fim: hoje }
    if (fPeriodo === 'prox7') return { ini: hoje, fim: addDiasStr(hoje, 6) }
    if (fPeriodo === 'data') {
      // um campo preenchido = data única; os dois = período (inclusive)
      const de = fDataDe || fDataAte
      const ate = fDataAte || fDataDe
      if (!de) return { ini: '￿', fim: '' } // nada preenchido → não mostra nada
      return de <= ate ? { ini: de, fim: ate } : { ini: ate, fim: de }
    }
    return null
  }, [fPeriodo, hoje, fDataDe, fDataAte])

  // busca por valor: procura em TODAS as contas, ignorando os outros filtros
  const valorBusca = fValor.trim() ? parseValor(fValor) : 0

  const lista = useMemo(() => {
    if (valorBusca > 0) {
      const centavos = Math.round(valorBusca * 100)
      return despesas.filter((d) => Math.round(Number(d.valor || 0) * 100) === centavos)
    }
    return despesas.filter((d) => {
      if (periodoRange) {
        // atalhos rápidos filtram sempre por vencimento
        if (!d.vencimento) return false
        if (d.vencimento < periodoRange.ini || d.vencimento > periodoRange.fim) return false
      } else if (!fTodosMeses) {
        const base = baseMes === 'competencia' ? d.competencia : d.vencimento
        if (!base) return false
        const [y, m] = base.split('-').map(Number)
        if (y !== fAno || m !== fMes) return false
      }
      if (fUnidade === 'geral' && d.unidade_id !== null) return false
      if (fUnidade !== 'todas' && fUnidade !== 'geral' && d.unidade_id !== fUnidade) return false
      if (fStatus === 'aberto' && d.pago) return false
      if (fStatus === 'pago' && !d.pago) return false
      if (fCategoria === 'sem' && d.categoria_id !== null) return false
      if (fCategoria !== 'todas' && fCategoria !== 'sem' && d.categoria_id !== fCategoria)
        return false
      return true
    })
  }, [despesas, valorBusca, periodoRange, fTodosMeses, baseMes, fMes, fAno, fUnidade, fStatus, fCategoria])

  const totais = useMemo(() => {
    let aberto = 0
    let pago = 0
    lista.forEach((d) => {
      if (d.pago) pago += Number(d.valor || 0)
      else aberto += Number(d.valor || 0)
    })
    return { aberto, pago, total: aberto + pago }
  }, [lista])

  // ids em aberto da lista filtrada (selecionáveis)
  const idsSelecionaveis = useMemo(
    () => lista.filter((d) => !d.pago).map((d) => d.id),
    [lista]
  )

  const todasSelecionadas =
    idsSelecionaveis.length > 0 && idsSelecionaveis.every((id) => selecionadas.has(id))

  function toggleSel(id: string) {
    setSelecionadas((prev) => {
      const novo = new Set(prev)
      if (novo.has(id)) novo.delete(id)
      else novo.add(id)
      return novo
    })
  }

  function toggleTodas() {
    if (todasSelecionadas) {
      setSelecionadas(new Set())
    } else {
      setSelecionadas(new Set(idsSelecionaveis))
    }
  }

  const somaSelecionadas = useMemo(() => {
    let s = 0
    despesas.forEach((d) => {
      if (selecionadas.has(d.id)) s += Number(d.valor || 0)
    })
    return s
  }, [despesas, selecionadas])

  async function marcarSelecionadasPagas() {
    if (selecionadas.size === 0) return
    setBSalvando(true)
    const ids = [...selecionadas]
    const { error } = await supabase
      .from('despesas')
      .update({ pago: true, pago_em: bData || hoje })
      .in('id', ids)
    setBSalvando(false)
    if (!error) {
      setSelecionadas(new Set())
      carregar()
    }
  }

  async function alternarPago(d: Despesa) {
    const novo = !d.pago
    const payload = novo
      ? { pago: true, pago_em: hoje }
      : { pago: false, pago_em: null }
    const { error } = await supabase.from('despesas').update(payload).eq('id', d.id)
    if (!error) {
      setDespesas((prev) =>
        prev.map((x) =>
          x.id === d.id
            ? { ...x, pago: novo, pago_em: novo ? hoje : null }
            : x
        )
      )
      if (novo) {
        setSelecionadas((prev) => {
          const n = new Set(prev)
          n.delete(d.id)
          return n
        })
      }
    }
  }

  // ---- modal ----
  function abrirNova() {
    setEditando(null)
    setMUnidade('')
    setMFornecedor('')
    setMCategoria('')
    setMDescricao('')
    setMValor('')
    setMMes(mesAtual)
    setMAno(anoAtual)
    setMVencimento(hoje)
    setMForma('')
    setMObservacao('')
    setMPago(false)
    setMPagoEm(hoje)
    setMErro(null)
    setMAnexo(null)
    setMLeitura(null)
    setMOrigem('manual')
    setMVinculo('')
    setModalAberto(true)
  }

  function abrirEdicao(d: Despesa) {
    setEditando(d)
    setMUnidade(d.unidade_id === null ? 'geral' : d.unidade_id)
    setMFornecedor(d.fornecedor_id || '')
    setMCategoria(d.categoria_id || '')
    setMDescricao(d.descricao || '')
    setMValor(String(d.valor).replace('.', ','))
    const [y, m] = d.competencia.split('-')
    setMAno(Number(y))
    setMMes(Number(m))
    setMVencimento(d.vencimento || hoje)
    setMForma(d.forma_pagamento || '')
    setMObservacao(d.observacao || '')
    setMPago(d.pago)
    setMPagoEm(d.pago_em || hoje)
    setMErro(null)
    setMAnexo(d.anexo_url || null)
    setMLeitura(null)
    setModalAberto(true)
  }

  function fecharModal(salvou?: any) {
    if (mSalvando) return
    // Leitura descartada: o arquivo não fica guardado sem despesa.
    if (salvou !== true) filaZen.current = null
    if (salvou !== true) ddaBoleto.current = null
    if (salvou !== true && !editando && mAnexo && !mAnexo.startsWith('zen/')) {
      const descartado = mAnexo
      tokenAtual().then((t) =>
        fetch(`/api/admin/financeiro/boleto?path=${encodeURIComponent(descartado)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${t}` } }).catch(() => {})
      )
    }
    setModalAberto(false)
    setEditando(null)
    setMAnexo(null)
    setMLeitura(null)
  }

  async function tokenAtual(): Promise<string> {
    const { data } = await supabase.auth.getSession()
    return data.session?.access_token || ''
  }

  // Foto de celular passa fácil de 4 MB: reduz antes de enviar (PDF vai como está).
  async function reduzirImagem(file: File): Promise<File> {
    if (!file.type.startsWith('image/')) return file
    try {
      const img = await createImageBitmap(file)
      const escala = Math.min(1, 2000 / Math.max(img.width, img.height))
      if (escala === 1 && file.size < 1.5 * 1024 * 1024) return file
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(img.width * escala)
      canvas.height = Math.round(img.height * escala)
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
      const blob: Blob | null = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.85))
      if (!blob) return file
      return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' })
    } catch {
      return file
    }
  }

  async function lerBoleto(original: File | null) {
    if (!original || lendoBoleto) return
    setErro(null)
    setLendoBoleto(true)
    try {
      const file = await reduzirImagem(original)
      const fd = new FormData()
      fd.append('file', file)
      const r = await fetch('/api/admin/financeiro/boleto', {
        method: 'POST', headers: { Authorization: `Bearer ${await tokenAtual()}` }, body: fd,
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Não foi possível ler o arquivo.')

      abrirNova()
      setMAnexo(j.path)
      setMForma('Boleto')
      if (!j.lido) { setMLeitura(j.aviso || 'Não foi possível ler o arquivo. Preencha à mão.'); return }

      aplicarLeitura(j.dados || {}, [])
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível ler o arquivo.')
    } finally {
      setLendoBoleto(false)
      if (boletoRef.current) boletoRef.current.value = ''
    }
  }

  // Preenche o modal com o que a IA leu (boleto por foto ou documento da contabilidade).
  function aplicarLeitura(d: any, avisos: string[]) {
      if (d.descricao) setMDescricao(d.descricao)
      if (d.valor) setMValor(String(d.valor.toFixed(2)).replace('.', ',')); else avisos.push('Não consegui ler o valor.')
      if (d.vencimento) {
        setMVencimento(d.vencimento)
        const [y, m] = d.vencimento.split('-')
        setMAno(Number(y)); setMMes(Number(m))
      } else avisos.push('Não consegui ler o vencimento.')
      if (d.fornecedor_id) setMFornecedor(d.fornecedor_id)
      else if (d.beneficiario) avisos.push(`Fornecedor "${d.beneficiario}" não está no cadastro.`)
      if (d.categoria_id) setMCategoria(d.categoria_id)
      if (d.linha_digitavel) setMObservacao(`Linha digitável: ${d.linha_digitavel}`)
      if (d.observacao) avisos.push(d.observacao)
      if (d.valor && d.vencimento) {
        // Mesmo valor com vencimento até 15 dias de diferença (ex.: recorrente que vence dia 20 e a guia dia 18).
        const dia = (s: string) => new Date(`${s}T12:00:00`).getTime() / 86400000
        const igual = despesas.find(
          (x) => x.vencimento && Math.abs(Number(x.valor) - d.valor) < 0.005 && Math.abs(dia(x.vencimento) - dia(d.vencimento)) <= 15
        )
        if (igual) {
          avisos.push(
            `Atenção: já existe uma despesa de mesmo valor perto deste vencimento ("${igual.descricao}", vence ${fmtData(igual.vencimento)}${igual.origem === 'recorrente' ? ', recorrente' : ''}). Salvar aqui cria outra.`
          )
        }
      }
      setMLeitura(['Lido do arquivo. Confira os dados e escolha a unidade antes de salvar.', ...avisos].join(' '))
  }

  // Abre a próxima conta do mesmo documento da contabilidade, se houver.
  function abrirProximaDoZen(): boolean {
    const f = filaZen.current
    if (!f || f.contas.length === 0) {
      filaZen.current = null
      return false
    }
    const c = f.contas.shift()
    const n = f.total - f.contas.length
    abrirNova()
    setMOrigem('contabilidade')
    setMAnexo(f.path)
    aplicarLeitura(c, [
      `Conta ${n} de ${f.total} do documento "${f.titulo}".${f.contas.length ? ' Ao salvar, abre a próxima.' : ''}`,
    ])
    if (f.contas.length === 0) filaZen.current = null
    return true
  }

  async function lancarDocumentoZen(id: string, extra: boolean) {
    setErro(null)
    setLendoBoleto(true)
    filaZen.current = null
    try {
      const r = await fetch(`/api/admin/financeiro/contabilidade?ler=${encodeURIComponent(id)}${extra ? '&extra=1' : ''}`, {
        headers: { Authorization: `Bearer ${await tokenAtual()}` },
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Não foi possível ler o documento da contabilidade.')
      abrirNova()
      setMOrigem('contabilidade')
      setMAnexo(j.path)
      const doc = j.documento || {}
      const avisos: string[] = [
        `Documento da contabilidade: "${doc.titulo}"${doc.competencia ? ` (competência ${doc.competencia} no Zen)` : ''}.`,
      ]
      const vLido = j.dados?.vencimento
      if (j.lido && doc.vencimento && vLido && vLido !== doc.vencimento) {
        avisos.push(
          `Atenção: no Zen o prazo está ${fmtData(doc.vencimento)}, mas a guia diz ${fmtData(vLido)}. Ficou o da guia; confira no PDF.`
        )
      }
      if (!j.lido) {
        setMLeitura([...avisos, j.aviso].join(' '))
        return
      }
      const extras: any[] = j.dados?.adicionais || []
      if (extras.length) {
        filaZen.current = { path: j.path, titulo: doc.titulo, contas: [...extras], total: extras.length + 1 }
        avisos.push(`Este documento tem ${extras.length + 1} contas a pagar: esta é a 1ª. Ao salvar, abre a próxima.`)
      }
      aplicarLeitura(j.dados || {}, avisos)
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível ler o documento da contabilidade.')
    } finally {
      setLendoBoleto(false)
    }
  }

  async function lancarBoletoDDA(id: string) {
    setErro(null)
    const { data: b, error } = await supabase.from('btg_dda')
      .select('id, valor, vencimento, linha_digitavel, emissor_doc, emissor_nome, despesa_id')
      .eq('ambiente', 'producao').eq('id', id).maybeSingle()
    if (error || !b) { setErro('Boleto do DDA não encontrado.'); return }
    if (b.despesa_id) { setErro('Este boleto do DDA já está ligado a uma despesa.'); return }
    let fornecedorId: string | null = null
    const avisos = ['Boleto do DDA do BTG. Ao salvar, ele fica ligado a esta despesa.']
    if (b.emissor_doc) {
      const { data: fs } = await supabase.from('fornecedores').select('id, documento').not('documento', 'is', null)
      const achado = (fs || []).find((f: any) => String(f.documento).replace(/\D/g, '') === b.emissor_doc)
      if (achado) fornecedorId = achado.id
    }
    abrirNova()
    ddaBoleto.current = b.id
    aplicarLeitura({
      descricao: b.emissor_nome || 'Boleto DDA', valor: Number(b.valor), vencimento: b.vencimento,
      fornecedor_id: fornecedorId, beneficiario: fornecedorId ? null : b.emissor_nome, linha_digitavel: b.linha_digitavel,
    }, avisos)
    setMForma('Boleto')
    setMLeitura((t) => (t || '').replace('Lido do arquivo.', 'Preenchido com o boleto do DDA.'))
  }

  // Vindo do alerta "contas vencidas" do dashboard: /contas-a-pagar?de=AAAA-MM-DD&ate=AAAA-MM-DD&status=aberto
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const de = params.get('de')
    if (de && /^\d{4}-\d{2}-\d{2}$/.test(de)) {
      const ate = params.get('ate')
      setFPeriodo('data')
      setFDataDe(de)
      setFDataAte(ate && /^\d{4}-\d{2}-\d{2}$/.test(ate) ? ate : '')
    }
    const st = params.get('status')
    if (st === 'aberto' || st === 'pago') setFStatus(st)
  }, [])

  useEffect(() => {
    if (carregando || zenTratado.current) return
    const params = new URLSearchParams(window.location.search)
    const dda = params.get('dda')
    if (dda) {
      zenTratado.current = true
      lancarBoletoDDA(dda)
      return
    }
    const id = params.get('zen')
    if (!id) return
    zenTratado.current = true
    lancarDocumentoZen(id, params.get('extra') === '1')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carregando])

  // Documento da contabilidade: despesas em aberto, sem anexo, vencendo até 25 dias
  // antes/depois E que façam sentido — mesmo fornecedor, mesma categoria ou valor
  // quase igual (±2%). A mais parecida no valor primeiro (ex.: a recorrente do DARF).
  const candidatasVinculo = useMemo(() => {
    if (mOrigem !== 'contabilidade' || !mVencimento) return []
    const dia = (s: string) => new Date(`${s}T12:00:00`).getTime() / 86400000
    const alvo = parseValor(mValor)
    return despesas
      .filter((d) => !d.pago && !d.anexo_url && d.vencimento && Math.abs(dia(d.vencimento) - dia(mVencimento)) <= 25)
      .filter(
        (d) =>
          (mFornecedor && d.fornecedor_id === mFornecedor) ||
          (mCategoria && d.categoria_id === mCategoria) ||
          (alvo > 0 && Math.abs(Number(d.valor) - alvo) <= alvo * 0.02)
      )
      .sort((a, b) => Math.abs(Number(a.valor) - alvo) - Math.abs(Number(b.valor) - alvo))
      .slice(0, 8)
  }, [mOrigem, mVencimento, mValor, mFornecedor, mCategoria, despesas])

  async function vincularExistente() {
    const alvo = despesas.find((d) => d.id === mVinculo)
    if (!alvo || !mAnexo) return
    const valorNum = parseValor(mValor)
    if (valorNum <= 0) {
      setMErro('Informe o valor da guia antes de vincular.')
      return
    }
    setMSalvando(true)
    setMErro(null)
    const obs = [alvo.observacao, mObservacao.trim()].filter(Boolean).join('\n') || null
    const { error } = await supabase
      .from('despesas')
      .update({ anexo_url: mAnexo, valor: valorNum, vencimento: mVencimento || alvo.vencimento, observacao: obs })
      .eq('id', alvo.id)
      .is('anexo_url', null)
    setMSalvando(false)
    if (error) {
      setMErro('Erro ao vincular. Tente novamente.')
      return
    }
    fecharModal(true)
    if (abrirProximaDoZen()) {
      carregar()
      return
    }
    window.location.href = '/admin/financeiro/contabilidade'
  }

  async function abrirAnexo(path: string) {
    const r = await fetch(`/api/admin/financeiro/boleto?path=${encodeURIComponent(path)}`, { headers: { Authorization: `Bearer ${await tokenAtual()}` } })
    const j = await r.json().catch(() => ({}))
    if (r.ok && j.url) window.open(j.url, '_blank', 'noopener')
    else setMErro('Não foi possível abrir o arquivo.')
  }

  async function salvarModal() {
    const valorNum = parseValor(mValor)
    if (!mDescricao.trim()) {
      setMErro('Informe a descrição.')
      return
    }
    if (valorNum <= 0) {
      setMErro('Informe um valor maior que zero.')
      return
    }
    if (!mUnidade) {
      setMErro('Selecione a unidade (ou Geral).')
      return
    }

    setMSalvando(true)
    setMErro(null)

    const payload: any = {
      unidade_id: mUnidade === 'geral' ? null : mUnidade,
      fornecedor_id: mFornecedor || null,
      categoria_id: mCategoria || null,
      descricao: mDescricao.trim(),
      valor: valorNum,
      competencia: competenciaStr(mAno, mMes),
      vencimento: mVencimento || null,
      forma_pagamento: mForma || null,
      observacao: mObservacao.trim() || null,
      pago: mPago,
      pago_em: mPago ? mPagoEm || null : null,
    }

    let res
    if (editando) {
      res = await supabase.from('despesas').update(payload).eq('id', editando.id)
    } else {
      res = await supabase
        .from('despesas')
        .insert({ ...payload, origem: mOrigem, criado_por: user?.id ?? null, ...(mAnexo ? { anexo_url: mAnexo } : {}) })
        .select('id')
        .single()
    }

    if (res.error) {
      setMErro('Erro ao salvar. Tente novamente.')
      setMSalvando(false)
      return
    }

    // Boleto do DDA: liga à despesa recém-criada e volta para Pagamentos do dia.
    const boletoDDA = !editando ? ddaBoleto.current : null
    if (boletoDDA && (res as any).data?.id) {
      ddaBoleto.current = null
      await fetch('/api/btg/dda/ligar', {
        method: 'POST',
        headers: { Authorization: `Bearer ${await tokenAtual()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: boletoDDA, despesaId: (res as any).data.id }),
      }).catch(() => null)
      setMSalvando(false)
      fecharModal(true)
      window.location.href = '/admin/financeiro/pagamentos-do-dia'
      return
    }

    setMSalvando(false)
    const veioDaContabilidade = !editando && mOrigem === 'contabilidade'
    fecharModal(true)
    if (veioDaContabilidade) {
      if (abrirProximaDoZen()) {
        carregar()
        return
      }
      window.location.href = '/admin/financeiro/contabilidade'
      return
    }
    carregar()
  }

  async function excluir(d: Despesa) {
    const ok = window.confirm(`Excluir a despesa "${d.descricao}" (${fmtBRL(Number(d.valor))})?`)
    if (!ok) return
    const { error } = await supabase
      .from('despesas')
      .update({ excluido_em: new Date().toISOString(), excluido_por: user?.id ?? null })
      .eq('id', d.id)
    if (!error) {
      setDespesas((prev) => prev.filter((x) => x.id !== d.id))
    }
  }

  // Selo de status — usado na tabela (desktop) e nos cartões (celular)
  function statusBadge(d: Despesa, vencida: boolean) {
    if (d.pago) {
      return (
        <span className="inline-flex rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-700">
          Pago {d.pago_em ? `· ${fmtData(d.pago_em)}` : ''}
        </span>
      )
    }
    if (vencida) {
      return (
        <span className="inline-flex rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">
          Vencida
        </span>
      )
    }
    return (
      <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">
        Em aberto
      </span>
    )
  }

  // "Ciente" numa conta vencida (21/12/2026): sai do alerta do dashboard; a conta continua em aberto.
  async function alternarCiente(d: Despesa) {
    const valor = d.ciente_vencida_em ? null : new Date().toISOString()
    const { error } = await supabase.from('despesas').update({ ciente_vencida_em: valor }).eq('id', d.id)
    if (!error) setDespesas((prev) => prev.map((x) => (x.id === d.id ? { ...x, ciente_vencida_em: valor } : x)))
  }
  function cienteBtn(d: Despesa, vencida: boolean) {
    if (!vencida) return null
    return d.ciente_vencida_em ? (
      <button onClick={() => alternarCiente(d)} title="Desfazer: volta a aparecer no alerta"
        className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-500 hover:bg-gray-200">
        <Check size={11} /> Ciente
      </button>
    ) : (
      <button onClick={() => alternarCiente(d)} title="Tirar do alerta do dashboard (continua em aberto)"
        className="inline-flex items-center gap-1 rounded-full border border-gray-200 px-2 py-0.5 text-[11px] font-medium text-gray-600 hover:bg-gray-50">
        <Check size={11} /> Ciente
      </button>
    )
  }

  const inputCls =
    'w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm text-gray-900 outline-none focus:border-[#ff2d9b] focus:ring-2 focus:ring-[#ff2d9b]/20'

  const fornecedoresAtivos = fornecedores.filter((f) => f.ativo || f.id === mFornecedor)

  return (
    <div className="min-h-screen bg-[#f3f4f6] px-0 py-6 pb-28 sm:px-8">
      <div className="mx-auto max-w-6xl">
        {/* Cabeçalho */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#ff2d9b]/10 text-[#ff2d9b]">
              <Wallet size={20} />
            </div>
            <div>
              <h1 className="text-xl font-bold text-gray-900">Contas a Pagar</h1>
              <p className="text-sm text-gray-500">Despesas, vencimentos e baixas</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <input
              ref={boletoRef}
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => lerBoleto(e.target.files?.[0] || null)}
            />
            <button
              onClick={() => boletoRef.current?.click()}
              disabled={lendoBoleto}
              className="inline-flex items-center gap-2 rounded-xl border border-[#ff2d9b] bg-white px-4 py-2.5 text-sm font-semibold text-[#ff2d9b] transition hover:bg-[#ff2d9b]/5 disabled:opacity-60"
            >
              {lendoBoleto ? <Loader2 size={18} className="animate-spin" /> : <ScanLine size={18} />}
              {lendoBoleto ? 'Lendo…' : 'Ler boleto ou conta'}
            </button>
            <button
              onClick={abrirNova}
              className="inline-flex items-center gap-2 rounded-xl bg-[#ff2d9b] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#e0277f]"
            >
              <Plus size={18} />
              Nova despesa
            </button>
          </div>
        </div>

        {erro && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {erro}
          </div>
        )}

        {/* Resumo */}
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-gray-200 bg-white p-4">
            <div className="text-xs font-medium uppercase tracking-wide text-gray-400">
              Em aberto
            </div>
            <div className="mt-1 text-xl font-bold text-amber-600">{fmtBRL(totais.aberto)}</div>
          </div>
          <div className="rounded-2xl border border-gray-200 bg-white p-4">
            <div className="text-xs font-medium uppercase tracking-wide text-gray-400">Pago</div>
            <div className="mt-1 text-xl font-bold text-green-600">{fmtBRL(totais.pago)}</div>
          </div>
          <div className="rounded-2xl border border-gray-200 bg-white p-4">
            <div className="text-xs font-medium uppercase tracking-wide text-gray-400">
              Total no período
            </div>
            <div className="mt-1 text-xl font-bold text-gray-900">{fmtBRL(totais.total)}</div>
          </div>
        </div>

        {/* Busca por valor */}
        <div className="mb-4 flex flex-wrap items-end gap-3 rounded-2xl border border-gray-200 bg-white p-4">
          <div className="w-full sm:w-56">
            <label className="mb-1 block text-xs font-medium text-gray-500">Buscar por valor</label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-gray-400">
                R$
              </span>
              <input
                type="text"
                inputMode="decimal"
                value={fValor}
                onChange={(e) => setFValor(e.target.value)}
                placeholder="0,00"
                className={`${inputCls} pl-9`}
              />
            </div>
          </div>
          {valorBusca > 0 && (
            <div className="flex flex-wrap items-center gap-3 pb-2.5">
              <span className="text-sm text-gray-600">
                Buscando {fmtBRL(valorBusca)} em todas as contas (os filtros abaixo não valem)
              </span>
              <button
                onClick={() => setFValor('')}
                className="rounded-xl px-3 py-1.5 text-sm font-medium text-gray-600 transition hover:bg-gray-100"
              >
                Limpar busca
              </button>
            </div>
          )}
        </div>

        {/* Filtros */}
        <div
          className={`mb-4 flex flex-wrap items-end gap-3 rounded-2xl border border-gray-200 bg-white p-4 ${
            valorBusca > 0 ? 'pointer-events-none opacity-50' : ''
          }`}
        >
          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">Base do mês</label>
            <div className="flex rounded-xl border border-gray-200 p-0.5">
              <button
                onClick={() => setBaseMes('competencia')}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                  baseMes === 'competencia'
                    ? 'bg-[#ff2d9b] text-white'
                    : 'text-gray-600 hover:bg-gray-50'
                }`}
              >
                Competência
              </button>
              <button
                onClick={() => setBaseMes('vencimento')}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                  baseMes === 'vencimento'
                    ? 'bg-[#ff2d9b] text-white'
                    : 'text-gray-600 hover:bg-gray-50'
                }`}
              >
                Vencimento
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">Atalhos</label>
            <div className="flex flex-wrap rounded-xl border border-gray-200 p-0.5">
              <button
                onClick={() => setFPeriodo('mes')}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                  fPeriodo === 'mes'
                    ? 'bg-[#ff2d9b] text-white'
                    : 'text-gray-600 hover:bg-gray-50'
                }`}
              >
                Mês
              </button>
              <button
                onClick={() => setFPeriodo('hoje')}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                  fPeriodo === 'hoje'
                    ? 'bg-[#ff2d9b] text-white'
                    : 'text-gray-600 hover:bg-gray-50'
                }`}
              >
                Hoje
              </button>
              <button
                onClick={() => setFPeriodo('7dias')}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                  fPeriodo === '7dias'
                    ? 'bg-[#ff2d9b] text-white'
                    : 'text-gray-600 hover:bg-gray-50'
                }`}
              >
                Últimos 7 dias
              </button>
              <button
                onClick={() => setFPeriodo('prox7')}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                  fPeriodo === 'prox7'
                    ? 'bg-[#ff2d9b] text-white'
                    : 'text-gray-600 hover:bg-gray-50'
                }`}
              >
                Próximos 7 dias
              </button>
              <button
                onClick={() => setFPeriodo('data')}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                  fPeriodo === 'data'
                    ? 'bg-[#ff2d9b] text-white'
                    : 'text-gray-600 hover:bg-gray-50'
                }`}
              >
                Data
              </button>
            </div>
          </div>

          {fPeriodo === 'data' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-500">
                Vencimento (data ou período)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={fDataDe}
                  onChange={(e) => setFDataDe(e.target.value)}
                  className={inputCls}
                />
                <span className="text-sm text-gray-400">até</span>
                <input
                  type="date"
                  value={fDataAte}
                  onChange={(e) => setFDataAte(e.target.value)}
                  className={inputCls}
                />
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">Mês</label>
            <div className="flex gap-2">
              <select
                value={fMes}
                onChange={(e) => setFMes(Number(e.target.value))}
                disabled={fTodosMeses || fPeriodo !== 'mes'}
                className={`${inputCls} ${fTodosMeses || fPeriodo !== 'mes' ? 'opacity-50' : ''}`}
              >
                {MESES.map((m, i) => (
                  <option key={i} value={i + 1}>
                    {m}
                  </option>
                ))}
              </select>
              <select
                value={fAno}
                onChange={(e) => setFAno(Number(e.target.value))}
                disabled={fTodosMeses || fPeriodo !== 'mes'}
                className={`${inputCls} ${fTodosMeses || fPeriodo !== 'mes' ? 'opacity-50' : ''}`}
              >
                {anos.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <label className="mb-2.5 flex items-center gap-2 text-sm text-gray-600">
            <input
              type="checkbox"
              checked={fTodosMeses}
              onChange={(e) => setFTodosMeses(e.target.checked)}
              disabled={fPeriodo !== 'mes'}
              className="h-4 w-4 rounded border-gray-300 text-[#ff2d9b] focus:ring-[#ff2d9b] disabled:opacity-50"
            />
            Todos os meses
          </label>

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">Unidade</label>
            <select value={fUnidade} onChange={(e) => setFUnidade(e.target.value)} className={inputCls}>
              <option value="todas">Todas</option>
              <option value="geral">Geral</option>
              {unidades.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nome}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">Status</label>
            <select
              value={fStatus}
              onChange={(e) => setFStatus(e.target.value as any)}
              className={inputCls}
            >
              <option value="todas">Todas</option>
              <option value="aberto">Em aberto</option>
              <option value="pago">Pago</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">Categoria</label>
            <select value={fCategoria} onChange={(e) => setFCategoria(e.target.value)} className={inputCls}>
              <option value="todas">Todas</option>
              <option value="sem">Sem categoria</option>
              {categorias.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Lista */}
        <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
          {carregando ? (
            <div className="flex items-center justify-center gap-2 py-16 text-gray-500">
              <Loader2 size={18} className="animate-spin" />
              Carregando…
            </div>
          ) : lista.length === 0 ? (
            <div className="py-16 text-center text-sm text-gray-500">
              {valorBusca > 0
                ? `Nenhuma conta com o valor ${fmtBRL(valorBusca)}.`
                : 'Nenhuma despesa encontrada para os filtros selecionados.'}
            </div>
          ) : (
            <>
            {/* Celular: um cartão por despesa (sem rolar pro lado). A tabela aparece a partir de md. */}
            <div className="divide-y divide-gray-100 md:hidden">
              {lista.map((d) => {
                const cat = d.categoria_id ? categoriaPorId.get(d.categoria_id) : null
                const vencida = !!d.vencimento && !d.pago && d.vencimento < hoje
                return (
                  <div key={d.id} className="flex gap-3 px-4 py-3">
                    <div className="pt-0.5">
                      {!d.pago ? (
                        <input
                          type="checkbox"
                          checked={selecionadas.has(d.id)}
                          onChange={() => toggleSel(d.id)}
                          className="h-5 w-5 rounded border-gray-300 text-[#ff2d9b] focus:ring-[#ff2d9b]"
                        />
                      ) : (
                        <span className="block h-5 w-5" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-3">
                        <span className="text-sm font-medium text-gray-900">{d.descricao}</span>
                        <span className="shrink-0 text-sm font-semibold text-gray-900">
                          {fmtBRL(Number(d.valor))}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                        <span className={vencida ? 'font-semibold text-red-600' : 'text-gray-500'}>
                          Venc. {fmtData(d.vencimento)}
                        </span>
                        <span className="text-gray-300">·</span>
                        {statusBadge(d, vencida)}
                        {cienteBtn(d, vencida)}
                      </div>
                      <div className="mt-1 text-xs text-gray-500">
                        {nomeUnidade(d.unidade_id)}
                        {cat ? ` · ${cat.nome}` : ''}
                      </div>
                      <div className="mt-2.5 flex gap-2">
                        <button
                          onClick={() => alternarPago(d)}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-gray-200 bg-white py-2 text-sm font-medium text-gray-700 active:bg-gray-50"
                        >
                          {d.pago ? <RotateCcw size={15} /> : <CheckCircle2 size={15} />}
                          {d.pago ? 'Reverter' : 'Pagar'}
                        </button>
                        <button
                          onClick={() => abrirEdicao(d)}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-gray-200 bg-white py-2 text-sm font-medium text-gray-700 active:bg-gray-50"
                        >
                          <Pencil size={15} />
                          Editar
                        </button>
                        <button
                          onClick={() => excluir(d)}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-red-100 bg-white py-2 text-sm font-medium text-red-600 active:bg-red-50"
                        >
                          <Trash2 size={15} />
                          Excluir
                        </button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-[13px] leading-5">
                <thead>
                  <tr className="border-b border-gray-100 text-xs uppercase tracking-wide text-gray-400">
                    <th className="px-2 py-3">
                      <input
                        type="checkbox"
                        checked={todasSelecionadas}
                        onChange={toggleTodas}
                        disabled={idsSelecionaveis.length === 0}
                        className="h-4 w-4 rounded border-gray-300 text-[#ff2d9b] focus:ring-[#ff2d9b]"
                        title="Selecionar todas em aberto"
                      />
                    </th>
                    <th className="px-2 py-3 font-medium">Descrição</th>
                    <th className="px-2 py-3 font-medium">Fornecedor</th>
                    <th className="px-2 py-3 font-medium">Unidade</th>
                    <th className="px-2 py-3 font-medium">Categoria</th>
                    <th className="px-2 py-3 font-medium">Compet.</th>
                    <th className="px-2 py-3 font-medium">Venc.</th>
                    <th className="px-2 py-3 font-medium">Status</th>
                    <th className="px-2 py-3 text-right font-medium">Valor</th>
                    <th className="sticky right-0 bg-white px-2 py-3 text-right font-medium">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {lista.map((d) => {
                    const cat = d.categoria_id ? categoriaPorId.get(d.categoria_id) : null
                    const vencida = !!d.vencimento && !d.pago && d.vencimento < hoje
                    return (
                      <tr
                        key={d.id}
                        className="border-b border-gray-50 last:border-0 hover:bg-gray-50/60"
                      >
                        <td className="px-2 py-3">
                          {!d.pago ? (
                            <input
                              type="checkbox"
                              checked={selecionadas.has(d.id)}
                              onChange={() => toggleSel(d.id)}
                              className="h-4 w-4 rounded border-gray-300 text-[#ff2d9b] focus:ring-[#ff2d9b]"
                            />
                          ) : (
                            <span className="block h-4 w-4" />
                          )}
                        </td>
                        <td className="px-2 py-3 font-medium text-gray-900">
                          <div className="flex flex-col gap-1">
                            <span>{d.descricao}</span>
                            <span
                              className={`inline-flex w-fit rounded-full px-2 py-0.5 text-[11px] font-medium ${ORIGEM_BADGE[d.origem]}`}
                            >
                              {ORIGEM_LABEL[d.origem]}
                            </span>
                          </div>
                        </td>
                        <td className="px-2 py-3 text-gray-600">
                          {d.fornecedor_id ? fornecedorPorId.get(d.fornecedor_id) || '—' : '—'}
                        </td>
                        <td className="px-2 py-3 text-gray-600">{nomeUnidade(d.unidade_id)}</td>
                        <td className="px-2 py-3">
                          {cat ? (
                            <span className="inline-flex rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-700">
                              {cat.nome}
                            </span>
                          ) : (
                            <span className="text-gray-400">—</span>
                          )}
                        </td>
                        <td className="px-2 py-3 text-gray-600">{fmtCompetencia(d.competencia)}</td>
                        <td className={`px-2 py-3 ${vencida ? 'font-semibold text-red-600' : 'text-gray-600'}`}>
                          {fmtData(d.vencimento)}
                        </td>
                        <td className="px-2 py-3">
                          <div className="flex flex-col items-start gap-1">
                            {statusBadge(d, vencida)}
                            {cienteBtn(d, vencida)}
                          </div>
                        </td>
                        <td className="px-2 py-3 text-right font-semibold text-gray-900">
                          {fmtBRL(Number(d.valor))}
                        </td>
                        <td className="sticky right-0 bg-white px-2 py-3">
                          <div className="flex items-center justify-end gap-0.5">
                            <button
                              onClick={() => alternarPago(d)}
                              title={d.pago ? 'Reverter para em aberto' : 'Marcar como paga'}
                              className={`rounded-lg p-1.5 transition hover:bg-gray-100 ${
                                d.pago
                                  ? 'text-gray-500 hover:text-amber-600'
                                  : 'text-gray-500 hover:text-green-600'
                              }`}
                            >
                              {d.pago ? <RotateCcw size={16} /> : <CheckCircle2 size={16} />}
                            </button>
                            <button
                              onClick={() => abrirEdicao(d)}
                              title="Editar"
                              className="rounded-lg p-1.5 text-gray-500 transition hover:bg-gray-100 hover:text-[#ff2d9b]"
                            >
                              <Pencil size={16} />
                            </button>
                            <button
                              onClick={() => excluir(d)}
                              title="Excluir"
                              className="rounded-lg p-1.5 text-gray-500 transition hover:bg-gray-100 hover:text-red-600"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            </>
          )}
        </div>
      </div>

      {/* Barra de ação em lote */}
      {selecionadas.size > 0 && (
        <div className="fixed inset-x-0 bottom-[calc(56px_+_env(safe-area-inset-bottom))] z-30 border-t border-gray-200 bg-white shadow-[0_-4px_20px_rgba(0,0,0,0.08)] md:bottom-0 md:z-40">
          <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-2.5 sm:px-8 md:flex-row md:flex-wrap md:items-center md:justify-between md:gap-3 md:py-3">
            <div className="flex items-center justify-between gap-3">
              <div className="text-sm text-gray-700">
                <span className="font-semibold text-gray-900">{selecionadas.size}</span> selecionada(s)
                {' · '}
                <span className="font-semibold text-gray-900">{fmtBRL(somaSelecionadas)}</span>
              </div>
              <button
                onClick={() => setSelecionadas(new Set())}
                className="rounded-xl px-3 py-1.5 text-sm font-medium text-gray-600 transition hover:bg-gray-100 md:hidden"
              >
                Limpar
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setSelecionadas(new Set())}
                className="hidden rounded-xl px-3 py-2 text-sm font-medium text-gray-600 transition hover:bg-gray-100 md:block"
              >
                Limpar
              </button>
              <div className="flex items-center gap-2">
                <label className="text-sm text-gray-500">Pago em</label>
                <input
                  type="date"
                  value={bData}
                  onChange={(e) => setBData(e.target.value)}
                  className="rounded-xl border border-gray-200 px-3 py-2 text-sm text-gray-900 outline-none focus:border-[#ff2d9b] focus:ring-2 focus:ring-[#ff2d9b]/20"
                />
              </div>
              <button
                onClick={marcarSelecionadasPagas}
                disabled={bSalvando}
                className="inline-flex items-center gap-2 rounded-xl bg-[#ff2d9b] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#e0277f] disabled:opacity-60"
              >
                {bSalvando && <Loader2 size={16} className="animate-spin" />}
                Marcar como pagas
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal nova / edição */}
      {modalAberto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 py-6">
          <div className="max-h-full w-full max-w-lg overflow-y-auto rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
              <h2 className="text-lg font-bold text-gray-900">
                {editando ? 'Editar despesa' : 'Nova despesa'}
              </h2>
              <button
                onClick={fecharModal}
                className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700"
              >
                <X size={20} />
              </button>
            </div>

            <div className="space-y-4 px-6 py-5">
              {mErro && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
                  {mErro}
                </div>
              )}

              {mLeitura && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
                  {mLeitura}
                </div>
              )}

              {mAnexo && (
                <button
                  type="button"
                  onClick={() => abrirAnexo(mAnexo)}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-[#ff2d9b] hover:underline"
                >
                  <Paperclip size={14} /> Abrir arquivo anexado
                </button>
              )}

              {!editando && mOrigem === 'contabilidade' && candidatasVinculo.length > 0 && (
                <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
                  <div className="mb-2 font-semibold">Essa conta já está lançada?</div>
                  <p className="mb-2 text-xs text-sky-800">
                    Vincular põe o PDF na despesa escolhida e troca o valor e o vencimento pelos que estão aqui embaixo. Não cria outra despesa.
                  </p>
                  <div className="flex gap-2">
                    <select
                      value={mVinculo}
                      onChange={(e) => setMVinculo(e.target.value)}
                      className="min-w-0 flex-1 rounded-lg border border-sky-200 bg-white px-2 py-2 text-sm text-gray-900"
                    >
                      <option value="">Escolha a despesa…</option>
                      {candidatasVinculo.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.descricao} · {fmtBRL(Number(d.valor))} · vence {fmtData(d.vencimento)}
                          {d.origem === 'recorrente' ? ' · recorrente' : ''}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={vincularExistente}
                      disabled={!mVinculo || mSalvando}
                      className="rounded-lg bg-sky-600 px-3 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                    >
                      Vincular
                    </button>
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">
                  Descrição <span className="text-[#ff2d9b]">*</span>
                </label>
                <input
                  type="text"
                  value={mDescricao}
                  onChange={(e) => setMDescricao(e.target.value)}
                  placeholder="Ex.: Conta de energia"
                  className={inputCls}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">Unidade</label>
                  <select value={mUnidade} onChange={(e) => setMUnidade(e.target.value)} className={inputCls}>
                    <option value="">— Selecione —</option>
                    <option value="geral">Geral</option>
                    {unidades.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.nome}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">Categoria</label>
                  <select value={mCategoria} onChange={(e) => setMCategoria(e.target.value)} className={inputCls}>
                    <option value="">— Sem categoria —</option>
                    {categorias.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nome} ({c.grupo})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">Fornecedor</label>
                <select value={mFornecedor} onChange={(e) => setMFornecedor(e.target.value)} className={inputCls}>
                  <option value="">— Sem fornecedor —</option>
                  {fornecedoresAtivos.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.nome}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">
                    Valor <span className="text-[#ff2d9b]">*</span>
                  </label>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-gray-400">
                      R$
                    </span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={mValor}
                      onChange={(e) => setMValor(e.target.value)}
                      placeholder="0,00"
                      className={`${inputCls} pl-9`}
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">Vencimento</label>
                  <input
                    type="date"
                    value={mVencimento}
                    onChange={(e) => setMVencimento(e.target.value)}
                    className={inputCls}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">Competência</label>
                  <div className="flex gap-2">
                    <select value={mMes} onChange={(e) => setMMes(Number(e.target.value))} className={inputCls}>
                      {MESES.map((m, i) => (
                        <option key={i} value={i + 1}>
                          {m}
                        </option>
                      ))}
                    </select>
                    <select value={mAno} onChange={(e) => setMAno(Number(e.target.value))} className={inputCls}>
                      {anos.map((a) => (
                        <option key={a} value={a}>
                          {a}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">
                    Forma de pagamento
                  </label>
                  <select value={mForma} onChange={(e) => setMForma(e.target.value)} className={inputCls}>
                    <option value="">—</option>
                    {FORMAS.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700">Observação</label>
                <textarea
                  value={mObservacao}
                  onChange={(e) => setMObservacao(e.target.value)}
                  rows={2}
                  className={`${inputCls} resize-none`}
                  placeholder="Opcional"
                />
              </div>

              <div className="flex items-center gap-3 rounded-xl bg-gray-50 px-4 py-3">
                <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
                  <input
                    type="checkbox"
                    checked={mPago}
                    onChange={(e) => setMPago(e.target.checked)}
                    className="h-4 w-4 rounded border-gray-300 text-[#ff2d9b] focus:ring-[#ff2d9b]"
                  />
                  Já paga
                </label>
                {mPago && (
                  <input
                    type="date"
                    value={mPagoEm}
                    onChange={(e) => setMPagoEm(e.target.value)}
                    className="rounded-xl border border-gray-200 px-3 py-2 text-sm text-gray-900 outline-none focus:border-[#ff2d9b] focus:ring-2 focus:ring-[#ff2d9b]/20"
                  />
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-gray-100 px-6 py-4">
              <button
                onClick={fecharModal}
                disabled={mSalvando}
                className="rounded-xl px-4 py-2.5 text-sm font-medium text-gray-600 transition hover:bg-gray-100 disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                onClick={salvarModal}
                disabled={mSalvando}
                className="inline-flex items-center gap-2 rounded-xl bg-[#ff2d9b] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#e0277f] disabled:opacity-60"
              >
                {mSalvando && <Loader2 size={16} className="animate-spin" />}
                {editando ? 'Salvar alterações' : 'Cadastrar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
