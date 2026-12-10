'use client'
import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { useUnidade } from '@/hooks/useUnidade'
import { useRouter } from 'next/navigation'
import { AlertCircle, CreditCard, X, Check, AlertTriangle, Filter, DollarSign, Zap, CheckSquare } from 'lucide-react'
import UnidadeSelector from '@/components/UnidadeSelector'

const VALOR_MULTA_CT    = 99.00
const VALOR_MULTA_CLUB  = 49.90
const PRODUTO_MULTA_CT_ID   = '7a0e93e1-98b0-4125-a993-7a688e8e34bb'
const PRODUTO_MULTA_CLUB_ID = '196ac99d-9b0e-45de-b418-471e45e22db3'

type FiltroPeriodo = 'hoje' | 'semana' | 'mes' | 'tudo'
type FiltroStatus  = 'todos' | 'pendente' | 'cobrado' | 'sem_cartao'
type AbaAtiva      = 'ct' | 'club'

// Converte a chave interna de controle de agendamento (tipo_credito) no nome do
// pacote como ele aparece para o cliente. Mesma lógica do parsePlanoKey usado em /agendar.
function nomePacote(key: string): string {
  if (!key) return ''
  const lower = key.toLowerCase()
  let tipo = ''
  if (lower.startsWith('coach_ct_pro')) tipo = 'Coach CT Pro'
  else if (lower.startsWith('wellhub')) tipo = 'Wellhub'
  else if (lower.startsWith('totalpass')) tipo = 'TotalPass'
  else if (lower.startsWith('avulso') || lower.startsWith('credito')) tipo = 'Crédito Avulso'
  else tipo = key
  const slugUnidade = lower.startsWith('coach_ct_pro') ? key.substring('coach_ct_pro_'.length) : key.split('_').slice(1).join('_')
  const nomeUnidade: Record<string, string> = { just_ct: 'Just CT', just_club_vila_olimpia: 'Vila Olímpia', just_club_pinheiros: 'Pinheiros' }
  const unidade = nomeUnidade[slugUnidade] || slugUnidade.replace(/_/g, ' ')
  return unidade ? `${tipo} — ${unidade}` : tipo
}

// Mesmo rótulo usado na recepção (tipoLabelClub em recepcao/clientes).
function tipoAulaClub(t: string): string {
  if (t === 'lift')              return 'Lift'
  if (t === 'lift_for_girls')    return 'Lift for Girls'
  if (t === 'running_funcional') return 'Running + Funcional'
  if (t === 'treino_hibrido')    return 'Running & Hybrid'
  return t
}

function formatarBR(data: string) { return new Date(data + 'T12:00:00').toLocaleDateString('pt-BR') }
function formatarMoeda(v: number) { return `R$ ${Number(v).toFixed(2).replace('.', ',')}` }
function hojeLocal(): string { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}` }
function subtrairDias(dataStr: string, dias: number): string {
  const d = new Date(dataStr + 'T12:00:00'); d.setDate(d.getDate() - dias)
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
}

export default function CobrancaNoShowPage() {
  const { perfil, loading } = useAuth()
  const { unidadeAtiva, loading: loadingUnidade } = useUnidade()
  const router   = useRouter()
  const supabase = createClient()

  const [aba,           setAba]           = useState<AbaAtiva>('ct')
  const [faltas,        setFaltas]        = useState<any[]>([])
  const [loadingFaltas, setLoadingFaltas] = useState(false)
  const [filtroPeriodo, setFiltroPeriodo] = useState<FiltroPeriodo>('hoje')
  const [filtroStatus,  setFiltroStatus]  = useState<FiltroStatus>('todos')

  // Cobrança individual (modal existente — mantido intacto)
  const [modalCobranca,  setModalCobranca]  = useState<any>(null)
  const [cobrando,       setCobrando]       = useState(false)
  const [erroCobranca,   setErroCobranca]   = useState('')
  const [sucessoCobranca,setSucessoCobranca]= useState<any>(null)

  // Seleção + cobrança em lote
  const [selecionados,  setSelecionados]  = useState<Set<string>>(new Set())
  const [erroLote,      setErroLote]      = useState<Record<string, string>>({}) // id -> motivo do último erro
  const [modalLote,     setModalLote]     = useState(false)
  const [loteRodando,   setLoteRodando]   = useState(false)
  const [loteProgresso, setLoteProgresso] = useState({ atual: 0, total: 0 })
  const [loteResultado, setLoteResultado] = useState<null | { cobrados: number; valorTotal: number; falhas: { nome: string; motivo: string }[] }>(null)

  useEffect(() => {
    if (loading) return
    if (!perfil) { router.push('/'); return }
    if (!['admin', 'coordenadora'].includes(perfil.role as any)) { router.push('/'); return }
  }, [loading, perfil])

  useEffect(() => { if (perfil && unidadeAtiva) carregarFaltas() }, [perfil, unidadeAtiva?.id, filtroPeriodo, aba])

  // Cobrança automática (rotina das 22h): chave liga/desliga + resumo da última rodada
  const [autoAtivo,     setAutoAtivo]     = useState<boolean | null>(null)
  const [autoSalvando,  setAutoSalvando]  = useState(false)
  const [autoUltima,    setAutoUltima]    = useState<null | { em: string; modo: string; cobrado: number; recusado: number; pulado: number; simulado: number }>(null)

  useEffect(() => { if (perfil) carregarAuto() }, [perfil])

  async function carregarAuto() {
    const { data: cfg } = await supabase.from('noshow_auto_config').select('ativo').eq('id', true).maybeSingle()
    setAutoAtivo(cfg ? !!cfg.ativo : null)
    const { data: ult } = await supabase.from('noshow_auto_log').select('executado_em, data_ref').order('executado_em', { ascending: false }).limit(1)
    if (!ult?.length) { setAutoUltima(null); return }
    const { data: rodada } = await supabase.from('noshow_auto_log').select('modo, resultado').eq('data_ref', ult[0].data_ref)
    const c = { cobrado: 0, recusado: 0, pulado: 0, simulado: 0, erro: 0 } as Record<string, number>
    for (const l of (rodada || [])) c[l.resultado] = (c[l.resultado] || 0) + 1
    setAutoUltima({ em: ult[0].executado_em, modo: rodada?.[0]?.modo || '', cobrado: c.cobrado, recusado: c.recusado, pulado: c.pulado + c.erro, simulado: c.simulado })
  }

  async function alternarAuto() {
    if (autoAtivo === null || autoSalvando) return
    const novo = !autoAtivo
    const msg = novo
      ? 'Ligar a cobrança automática? Todo dia às 22h as faltas do dia (Wellhub/TotalPass com cartão salvo) serão cobradas no cartão.'
      : 'Desligar a cobrança automática? As faltas passam a ser cobradas só manualmente nesta tela.'
    if (!window.confirm(msg)) return
    setAutoSalvando(true)
    const { data, error } = await supabase.from('noshow_auto_config')
      .update({ ativo: novo, atualizado_em: new Date().toISOString(), atualizado_por: perfil?.id || null })
      .eq('id', true).select('ativo')
    // RLS barra quem não é admin sem dar erro (0 linhas) — por isso confere o retorno
    if (error || !data?.length) window.alert('Não foi possível alterar' + (error ? ': ' + error.message : ' (só admin pode ligar/desligar).'))
    else setAutoAtivo(!!data[0].ativo)
    setAutoSalvando(false)
  }

  function trocarAba(nova: AbaAtiva) {
    setAba(nova)
    setFaltas([])
    setSelecionados(new Set())
    setErroLote({})
    setLoteResultado(null)
  }

  function getRangeData() {
    const ate = hojeLocal()
    const de = filtroPeriodo === 'hoje' ? ate : filtroPeriodo === 'semana' ? subtrairDias(ate, 7) : filtroPeriodo === 'mes' ? subtrairDias(ate, 30) : subtrairDias(ate, 365)
    return { de, ate }
  }

  async function carregarFaltas() {
    if (!unidadeAtiva) return
    setLoadingFaltas(true)
    setSelecionados(new Set())
    const { de, ate } = getRangeData()

    if (aba === 'ct') {
      await carregarFaltasCT(de, ate)
    } else {
      await carregarFaltasClub(de, ate)
    }
    setLoadingFaltas(false)
  }

  async function carregarFaltasCT(de: string, ate: string) {
    const { data: agsRaw } = await supabase
      .from('agendamentos')
      .select(`id, cliente_id, coach_id, data, horario, status, tipo_credito, unidade_id,
        clientes(id, nome, cpf, email, telefone, bloqueado, pagarme_customer_id, pagarme_card_id, pagarme_card_last4, pagarme_card_brand),
        coaches(id, nome)`)
      .eq('status', 'falta').eq('unidade_id', unidadeAtiva!.id)
      // Só plano parceiro gera multa. Crédito de pacote nosso (avulso/Coach CT Pro) só perde o crédito.
      .or('tipo_credito.ilike.wellhub*,tipo_credito.ilike.totalpass*')
      .gte('data', de).lte('data', ate)
      .order('data', { ascending: false }).order('horario', { ascending: true })

    const ags: any[] = agsRaw || []
    const cobrancasMap = await buscarCobrancas(ags.map(a => a.cliente_id), ags.map(a => a.id), PRODUTO_MULTA_CT_ID, 'agendamento')
    setFaltas(ags.map(a => enriquecerFalta(a, cobrancasMap, a.id)))
  }

  async function carregarFaltasClub(de: string, ate: string) {
    // Busca faltas de TODAS as clubs (admin vê tudo)
    const { data: unidadesClub } = await supabase.from('unidades').select('id').eq('tipo', 'club').eq('ativo', true)
    const clubIds = (unidadesClub || []).map((u: any) => u.id)
    if (!clubIds.length) { setFaltas([]); return }

    // Sem filtro de aula ativa: aula desativada depois (troca de grade) ainda tem faltas a cobrar.
    const { data: aulasIds } = await supabase.from('club_aulas').select('id').in('unidade_id', clubIds)
    const aulasIdList = (aulasIds || []).map((a: any) => a.id)
    if (!aulasIdList.length) { setFaltas([]); return }

    const { data: ocsIds } = await supabase.from('club_ocorrencias').select('id').in('aula_id', aulasIdList).gte('data', de).lte('data', ate)
    const ocsIdList = (ocsIds || []).map((o: any) => o.id)
    if (!ocsIdList.length) { setFaltas([]); return }

    const { data: resRaw } = await supabase
      .from('club_reservas')
      .select(`id, cliente_id, tipo_credito, status,
        clientes(id, nome, cpf, email, telefone, bloqueado, pagarme_customer_id, pagarme_card_id, pagarme_card_last4, pagarme_card_brand),
        club_ocorrencias(data, club_aulas(horario, tipo, unidades(nome)))`)
      .eq('status', 'falta')
      // Só plano parceiro gera multa. Crédito de pacote nosso (avulso/Coach CT Pro) só perde o crédito.
      // Reservas via app do Wellhub (via_app) NÃO entram: a punição é do Wellhub, e não temos cartão.
      .or('tipo_credito.ilike.wellhub*,tipo_credito.ilike.totalpass*')
      .eq('via_app', false)
      .in('ocorrencia_id', ocsIdList)
      .order('created_at', { ascending: false })

    const reservas: any[] = (resRaw || []).map((r: any) => ({
      ...r,
      data:    r.club_ocorrencias?.data || '',
      horario: r.club_ocorrencias?.club_aulas?.horario || '',
      unidadeNome: r.club_ocorrencias?.club_aulas?.unidades?.nome || '',
      tipoAula: r.club_ocorrencias?.club_aulas?.tipo || '',
    })).sort((a: any, b: any) => b.data.localeCompare(a.data) || a.horario.localeCompare(b.horario))

    const cobrancasMap = await buscarCobrancas(reservas.map(r => r.cliente_id), reservas.map(r => r.id), PRODUTO_MULTA_CLUB_ID, 'reserva')
    setFaltas(reservas.map(r => enriquecerFalta(r, cobrancasMap, r.id)))
  }

  async function buscarCobrancas(clienteIds: string[], itemIds: string[], produtoId: string, tipoRef: string) {
    const cobrancasMap: Record<string, any> = {}
    if (!clienteIds.length) return cobrancasMap

    const { data: cobs } = await supabase.from('cobrancas_pendentes').select('*').in('cliente_id', clienteIds)
    const refKey = tipoRef === 'agendamento' ? 'agendamento_id' : 'reserva_id'
    for (const c of (cobs || [])) {
      const match = c.observacao?.match(new RegExp(`${refKey}:\\s*([a-f0-9-]{36})`, 'i'))
      if (match) {
        const id = match[1]
        if (!cobrancasMap[id] || (c.status === 'pago' && cobrancasMap[id].status !== 'pago')) cobrancasMap[id] = c
      }
    }

    const { data: vendas } = await supabase.from('vendas').select('id, cliente_id, valor_total, vendido_em, observacao').eq('produto_id', produtoId).in('cliente_id', clienteIds)
    for (const v of (vendas || [])) {
      const match = v.observacao?.match(/([a-f0-9-]{36})/)
      if (match) {
        const id = match[1]
        if (itemIds.includes(id) && (!cobrancasMap[id] || cobrancasMap[id].status !== 'pago')) {
          cobrancasMap[id] = { status: 'pago', valor: v.valor_total, pago_em: v.vendido_em, _venda_direta: true }
        }
      }
    }
    return cobrancasMap
  }

  function enriquecerFalta(item: any, cobrancasMap: Record<string, any>, id: string) {
    const cob = cobrancasMap[id]
    let statusCobranca: 'pendente' | 'cobrado' | 'sem_cartao' = 'pendente'
    if (cob?.status === 'pago') statusCobranca = 'cobrado'
    else if (!item.clientes?.pagarme_card_id) statusCobranca = 'sem_cartao'
    return { ...item, statusCobranca, cobranca: cob }
  }

  async function confirmarCobranca() {
    if (!modalCobranca) return
    setCobrando(true); setErroCobranca('')
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.access_token) { setErroCobranca('Sessão expirada.'); setCobrando(false); return }

      const endpoint = aba === 'ct' ? '/api/admin/cobrar-cartao-salvo' : '/api/admin/cobrar-noshow-club'
      const body = aba === 'ct'
        ? { agendamento_id: modalCobranca.id, valor: VALOR_MULTA_CT }
        : { reserva_id: modalCobranca.id, valor: VALOR_MULTA_CLUB }

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session.access_token}` },
        body: JSON.stringify(body),
      })
      const data = await res.json()
      if (!res.ok) { setErroCobranca(data.error || 'Erro ao processar cobrança'); setCobrando(false); return }
      // Sucesso individual: limpa qualquer erro anterior desse item
      setErroLote(prev => { const n = { ...prev }; delete n[modalCobranca.id]; return n })
      setSucessoCobranca(data)
      await carregarFaltas()
    } catch { setErroCobranca('Erro de conexão. Tente novamente.') }
    finally { setCobrando(false) }
  }

  // ── Seleção ──────────────────────────────────────────────────────────────
  function elegivel(f: any): boolean {
    return !!f.clientes?.pagarme_card_id && f.statusCobranca !== 'cobrado'
  }

  function toggleSel(id: string) {
    setSelecionados(prev => {
      const n = new Set(prev)
      n.has(id) ? n.delete(id) : n.add(id)
      return n
    })
  }

  // ── Cobrança em lote ─────────────────────────────────────────────────────
  async function executarLote() {
    const ids = Array.from(selecionados)
    const alvos = faltas.filter(f => ids.includes(f.id) && elegivel(f))
    if (!alvos.length) return

    setLoteRodando(true)
    setLoteResultado(null)
    setLoteProgresso({ atual: 0, total: alvos.length })

    const { data: { session } } = await supabase.auth.getSession()
    if (!session?.access_token) {
      setLoteRodando(false)
      setLoteResultado({ cobrados: 0, valorTotal: 0, falhas: [{ nome: '—', motivo: 'Sessão expirada. Faça login novamente.' }] })
      return
    }

    const endpoint = aba === 'ct' ? '/api/admin/cobrar-cartao-salvo' : '/api/admin/cobrar-noshow-club'
    const valor    = aba === 'ct' ? VALOR_MULTA_CT : VALOR_MULTA_CLUB

    let cobrados = 0
    let valorTotal = 0
    const falhas: { nome: string; motivo: string }[] = []
    const novosErros: Record<string, string> = {}
    const sucessoIds: string[] = []

    for (let i = 0; i < alvos.length; i++) {
      const f = alvos[i]
      setLoteProgresso({ atual: i + 1, total: alvos.length })
      const body = aba === 'ct'
        ? { agendamento_id: f.id, valor: VALOR_MULTA_CT }
        : { reserva_id: f.id, valor: VALOR_MULTA_CLUB }
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session.access_token}` },
          body: JSON.stringify(body),
        })
        const data = await res.json().catch(() => ({}))
        if (res.ok) {
          cobrados++
          valorTotal += Number(data?.valor || valor)
          sucessoIds.push(f.id)
        } else {
          const motivo = data?.error || `Erro ${res.status}`
          falhas.push({ nome: f.clientes?.nome || 'Cliente', motivo })
          novosErros[f.id] = motivo
        }
      } catch {
        const motivo = 'Erro de conexão'
        falhas.push({ nome: f.clientes?.nome || 'Cliente', motivo })
        novosErros[f.id] = motivo
      }
    }

    // Registra erros (persistem após reload) e limpa erros de quem foi cobrado agora
    setErroLote(prev => {
      const n = { ...prev, ...novosErros }
      for (const id of sucessoIds) delete n[id]
      return n
    })
    setSelecionados(new Set())
    setLoteResultado({ cobrados, valorTotal, falhas })
    await carregarFaltas() // recarrega: cobrados migram para a seção "Cobrados"
    setLoteRodando(false)
  }

  function abrirModalLote() {
    if (selecionados.size === 0) return
    setLoteResultado(null)
    setModalLote(true)
  }

  function fecharModalLote() {
    if (loteRodando) return
    setModalLote(false)
    setLoteResultado(null)
  }

  const valorMulta      = aba === 'ct' ? VALOR_MULTA_CT : VALOR_MULTA_CLUB
  const faltasFiltradas = faltas.filter(f => filtroStatus === 'todos' || f.statusCobranca === filtroStatus)
  const totalFaltas     = faltas.length
  const totalCobrado    = faltas.filter(f => f.statusCobranca === 'cobrado').length
  const totalPendente   = faltas.filter(f => f.statusCobranca === 'pendente').length
  const totalSemCartao  = faltas.filter(f => f.statusCobranca === 'sem_cartao').length

  // Agrupamento na tela: cobrados x não cobrados
  const cobradosList    = faltasFiltradas.filter(f => f.statusCobranca === 'cobrado')
  const naoCobradosList = faltasFiltradas.filter(f => f.statusCobranca !== 'cobrado')

  // Seleção em massa (respeita o filtro ativo)
  const elegiveisFiltrados   = naoCobradosList.filter(elegivel)
  const todosElegSelecionados = elegiveisFiltrados.length > 0 && elegiveisFiltrados.every(f => selecionados.has(f.id))
  const totalSelecionado     = selecionados.size * valorMulta

  function toggleTodos() {
    if (todosElegSelecionados) {
      setSelecionados(new Set())
    } else {
      setSelecionados(new Set(elegiveisFiltrados.map(f => f.id)))
    }
  }

  // ── Render de uma linha de falta ─────────────────────────────────────────
  // Linha enxuta: horário | cliente + aula | plano + cartão | ação.
  // Status só aparece quando foge do normal (erro, sem cartão, cobrado) — o botão já diz "pendente".
  function renderFalta(f: any) {
    const cliente   = f.clientes
    const temCartao = !!cliente?.pagarme_card_id
    const cobrado   = f.statusCobranca === 'cobrado'
    const eleg      = elegivel(f)
    const erro      = erroLote[f.id]
    const sel       = selecionados.has(f.id)
    const aulaInfo  = aba === 'club'
      ? [f.tipoAula ? tipoAulaClub(f.tipoAula) : '', f.unidadeNome].filter(Boolean).join(' · ')
      : (f.coaches?.nome ? `Coach ${f.coaches.nome}` : '')
    return (
      <div key={f.id} className={`px-4 py-3 transition-colors ${sel ? 'bg-orange-50' : 'hover:bg-gray-50'}`}>
        <div className="flex items-center gap-4">
          {/* Checkbox de seleção — só para elegíveis */}
          {eleg ? (
            <input
              type="checkbox"
              checked={sel}
              onChange={() => toggleSel(f.id)}
              className="w-4 h-4 rounded border-gray-300 text-orange-500 focus:ring-orange-400 cursor-pointer flex-shrink-0"
            />
          ) : (
            <div className="w-4 flex-shrink-0" />
          )}

          <div className="w-11 flex-shrink-0 font-mono text-sm text-gray-500">{(f.horario || '').slice(0, 5)}</div>

          <div className="flex-1 min-w-0">
            {f.cliente_id && cliente?.nome ? (
              <a href={`/admin/clientes?id=${f.cliente_id}`} className="block text-sm font-semibold text-gray-900 truncate hover:text-primary-700 hover:underline">{cliente.nome}</a>
            ) : (
              <div className="text-sm font-semibold text-gray-900 truncate">{cliente?.nome || 'Cliente removido'}</div>
            )}
            {aulaInfo && <div className="text-xs text-gray-500 truncate mt-0.5">{aulaInfo}</div>}
          </div>

          <div className="hidden md:block w-44 flex-shrink-0 text-xs leading-5">
            <div className="text-gray-700 truncate">{f.tipo_credito ? nomePacote(f.tipo_credito).split(' — ')[0] : '—'}</div>
            <div className="text-gray-400 truncate">
              {temCartao ? `${cliente.pagarme_card_brand} •••• ${cliente.pagarme_card_last4}` : 'Sem cartão salvo'}
            </div>
          </div>

          <div className="w-40 flex-shrink-0 flex justify-end">
            {cobrado ? (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700 bg-green-50 px-2.5 py-1 rounded-full">
                <Check size={12}/> {formatarMoeda(f.cobranca?.valor || valorMulta)}
              </span>
            ) : !temCartao ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-500">
                <span className="w-1.5 h-1.5 rounded-full bg-red-400" /> Sem cartão
              </span>
            ) : (
              <button onClick={() => { setModalCobranca(f); setErroCobranca(''); setSucessoCobranca(null) }}
                className={`btn btn-sm gap-1.5 border bg-white ${erro ? 'border-red-300 text-red-700 hover:bg-red-50' : 'border-orange-300 text-orange-700 hover:bg-orange-50'}`}>
                <CreditCard size={13}/> {erro ? 'Tentar de novo' : `Cobrar ${formatarMoeda(valorMulta)}`}
              </button>
            )}
          </div>
        </div>

        {/* Plano + cartão no mobile (a coluna some em tela estreita) */}
        <div className="md:hidden text-xs text-gray-400 mt-1 pl-[92px] truncate">
          {f.tipo_credito ? nomePacote(f.tipo_credito).split(' — ')[0] : ''}{temCartao ? ` · ${cliente.pagarme_card_brand} •••• ${cliente.pagarme_card_last4}` : ''}
        </div>

        {!cobrado && erro && (
          <div className="text-xs text-red-600 mt-1.5 pl-[92px] flex items-start gap-1"><AlertCircle size={12} className="mt-0.5 flex-shrink-0"/> {erro}</div>
        )}
        {cobrado && f.cobranca?.pago_em && (
          <div className="text-xs text-gray-400 mt-1 pl-[92px]">Cobrado em {new Date(f.cobranca.pago_em).toLocaleDateString('pt-BR')}</div>
        )}
      </div>
    )
  }

  // Agrupa por dia: a data vira cabeçalho em vez de se repetir em cada linha.
  function renderPorDia(lista: any[]) {
    const dias: { data: string; itens: any[] }[] = []
    for (const f of lista) {
      const ultimo = dias[dias.length - 1]
      if (ultimo && ultimo.data === f.data) ultimo.itens.push(f)
      else dias.push({ data: f.data, itens: [f] })
    }
    return dias.map(d => (
      <div key={d.data || 'sem-data'}>
        <div className="text-xs font-semibold text-gray-500 mb-1.5 px-1 first-letter:uppercase">
          {d.data ? new Date(d.data + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'short' }) : 'Sem data'}
          <span className="text-gray-400 font-normal normal-case"> · {d.itens.length} falta{d.itens.length > 1 ? 's' : ''}</span>
        </div>
        <div className="bg-white rounded-2xl border border-gray-200 divide-y divide-gray-100 overflow-hidden">
          {d.itens.map(renderFalta)}
        </div>
      </div>
    ))
  }

  if (loading || loadingUnidade || !perfil) return (
    <div className="flex items-center justify-center h-screen">
      <div className="w-8 h-8 border-4 border-primary-400 border-t-transparent rounded-full animate-spin" />
    </div>
  )

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-white border-b border-gray-200 px-3 md:px-6 py-4 flex flex-wrap md:flex-nowrap items-center justify-between gap-3 md:gap-0 md:sticky md:top-0 z-10">
        <div>
          <div className="text-base font-semibold text-gray-900">Cobrança No-Show</div>
          <div className="text-xs text-gray-400">Faltas pendentes de cobrança</div>
        </div>
        <UnidadeSelector />
      </div>

      <div className="max-w-5xl mx-auto px-0 md:px-6 py-5">

        {/* Abas CT / JustClub */}
        <div className="flex flex-wrap md:flex-nowrap gap-2 mb-5">
          <button onClick={() => trocarAba('ct')}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all border ${aba === 'ct' ? 'bg-primary-600 text-white border-primary-600' : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300'}`}>
            Just CT
          </button>
          <button onClick={() => trocarAba('club')}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all border ${aba === 'club' ? 'bg-cyan-500 text-white border-cyan-500' : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300'}`}>
            <Zap size={14} /> JustClub
          </button>
          <div className="ml-2 flex items-center text-xs text-gray-400">
            Multa: <strong className="ml-1 text-gray-700">{formatarMoeda(valorMulta)}</strong>
          </div>
        </div>

        {/* Cobrança automática (rotina das 22h) */}
        {autoAtivo !== null && (
          <div className={`rounded-2xl border px-4 py-3 mb-5 flex flex-wrap items-center justify-between gap-3 ${autoAtivo ? 'bg-green-50 border-green-200' : 'bg-white border-gray-200'}`}>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-gray-900 flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full ${autoAtivo ? 'bg-green-500' : 'bg-gray-300'}`} />
                Cobrança automática {autoAtivo ? 'ligada' : 'desligada'}
              </div>
              <div className="text-xs text-gray-500 mt-0.5">
                {autoAtivo
                  ? 'Todo dia às 22h cobra as faltas do dia (CT e JustClub) no cartão salvo.'
                  : 'Nada é cobrado sozinho. Às 22h a rotina só registra quem seria cobrado.'}
                {autoUltima && (
                  <span className="block mt-0.5 text-gray-400">
                    Última rodada: {new Date(autoUltima.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                    {autoUltima.modo === 'simulacao'
                      ? ` · simulação: ${autoUltima.simulado} seriam cobradas`
                      : ` · ${autoUltima.cobrado} cobrada${autoUltima.cobrado !== 1 ? 's' : ''}, ${autoUltima.recusado} recusada${autoUltima.recusado !== 1 ? 's' : ''}`}
                    {autoUltima.pulado > 0 ? `, ${autoUltima.pulado} pulada${autoUltima.pulado !== 1 ? 's' : ''}` : ''}
                  </span>
                )}
              </div>
            </div>
            <button
              onClick={alternarAuto}
              disabled={autoSalvando || perfil?.role !== 'admin'}
              title={perfil?.role !== 'admin' ? 'Só admin pode ligar/desligar' : undefined}
              role="switch" aria-checked={autoAtivo}
              className={`relative inline-flex h-7 w-12 flex-shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${autoAtivo ? 'bg-green-500' : 'bg-gray-300'}`}>
              <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${autoAtivo ? 'translate-x-6' : 'translate-x-1'}`} />
            </button>
          </div>
        )}

        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
          {[
            { label:'Faltas', value: totalFaltas, sub:'no período', cor:'text-gray-900', icon:<AlertTriangle size={14} className="text-orange-500"/> },
            { label:'Potencial', value: formatarMoeda(totalFaltas * valorMulta), sub:'total das multas', cor:'text-blue-700', icon:<DollarSign size={14} className="text-blue-500"/> },
            { label:'Cobrado', value: formatarMoeda(totalCobrado * valorMulta), sub:`${totalCobrado} de ${totalFaltas}`, cor:'text-green-700', icon:<Check size={14} className="text-green-500"/> },
            { label:'Pendente', value: formatarMoeda(totalPendente * valorMulta), sub:`${totalPendente} pendente${totalSemCartao > 0 ? ` · ${totalSemCartao} sem cartão` : ''}`, cor:'text-orange-700', icon:<CreditCard size={14} className="text-orange-500"/> },
          ].map(s => (
            <div key={s.label} className="card">
              <div className="flex items-center gap-2 mb-1">{s.icon}<div className="text-xs text-gray-500 uppercase tracking-wide font-semibold">{s.label}</div></div>
              <div className={`text-xl md:text-2xl font-bold ${s.cor}`}>{s.value}</div>
              <div className="text-xs text-gray-400 mt-0.5">{s.sub}</div>
            </div>
          ))}
        </div>

        {/* Filtros */}
        <div className="bg-white rounded-2xl border border-gray-200 p-3 mb-5">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 text-xs text-gray-500 font-semibold uppercase tracking-wide"><Filter size={12}/> Período:</div>
            {[{key:'hoje',label:'Hoje'},{key:'semana',label:'7 dias'},{key:'mes',label:'30 dias'},{key:'tudo',label:'12 meses'}].map(p => (
              <button key={p.key} onClick={() => setFiltroPeriodo(p.key as FiltroPeriodo)}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-all ${filtroPeriodo === p.key ? 'bg-primary-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
                {p.label}
              </button>
            ))}
            <div className="w-px h-5 bg-gray-200 mx-1"/>
            <div className="flex items-center gap-1 text-xs text-gray-500 font-semibold uppercase tracking-wide">Status:</div>
            {[{key:'todos',label:'Todos'},{key:'pendente',label:'Pendente'},{key:'cobrado',label:'Cobrado'},{key:'sem_cartao',label:'Sem cartão'}].map(s => (
              <button key={s.key} onClick={() => setFiltroStatus(s.key as FiltroStatus)}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-all ${filtroStatus === s.key ? 'bg-primary-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
                {s.label}
              </button>
            ))}
          </div>
        </div>

        {/* Barra de ação em lote (sticky quando há seleção) */}
        {selecionados.size > 0 && (
          <div className="sticky top-0 md:top-[73px] z-20 mb-3">
            <div className="bg-orange-600 text-white rounded-2xl shadow-lg px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2 text-sm">
                <CheckSquare size={16}/>
                <strong>{selecionados.size}</strong> selecionado{selecionados.size > 1 ? 's' : ''}
                <span className="opacity-80">· {formatarMoeda(totalSelecionado)}</span>
              </div>
              <div className="flex items-center gap-2">
                <button onClick={() => setSelecionados(new Set())}
                  className="btn btn-sm bg-orange-500/40 text-white hover:bg-orange-500/60 border border-white/20">
                  Limpar
                </button>
                <button onClick={abrirModalLote}
                  className="btn btn-sm bg-white text-orange-700 hover:bg-orange-50 font-semibold gap-1">
                  <CreditCard size={14}/> Cobrar selecionados
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Lista */}
        {loadingFaltas ? (
          <div className="flex justify-center py-12"><div className="w-8 h-8 border-4 border-primary-400 border-t-transparent rounded-full animate-spin"/></div>
        ) : faltasFiltradas.length === 0 ? (
          <div className="card text-center py-16">
            <Check size={32} className="mx-auto text-green-300 mb-3"/>
            <div className="text-sm text-gray-500 font-medium">Nenhuma falta encontrada</div>
            <div className="text-xs text-gray-400 mt-1">{filtroStatus === 'todos' ? 'Não há faltas no período.' : `Não há faltas com status "${filtroStatus}".`}</div>
          </div>
        ) : (
          <div className="space-y-6">

            {/* Seção: Não cobrados */}
            {naoCobradosList.length > 0 && (
              <div>
                <div className="flex items-center justify-between mb-2 px-1">
                  <div className="text-xs font-bold text-gray-500 uppercase tracking-wide flex items-center gap-2">
                    <AlertTriangle size={13} className="text-orange-500"/> Não cobrados ({naoCobradosList.length})
                  </div>
                  {elegiveisFiltrados.length > 0 && (
                    <button onClick={toggleTodos}
                      className="text-xs font-semibold text-orange-600 hover:text-orange-700 flex items-center gap-1">
                      <CheckSquare size={13}/>
                      {todosElegSelecionados ? 'Desmarcar todos' : `Selecionar todos elegíveis (${elegiveisFiltrados.length})`}
                    </button>
                  )}
                </div>
                <div className="space-y-4">
                  {renderPorDia(naoCobradosList)}
                </div>
              </div>
            )}

            {/* Seção: Cobrados */}
            {cobradosList.length > 0 && (
              <div>
                <div className="text-xs font-bold text-gray-500 uppercase tracking-wide flex items-center gap-2 mb-2 px-1">
                  <Check size={13} className="text-green-500"/> Cobrados ({cobradosList.length})
                </div>
                <div className="space-y-4">
                  {renderPorDia(cobradosList)}
                </div>
              </div>
            )}

          </div>
        )}
      </div>

      {/* Modal cobrança individual */}
      {modalCobranca && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <div className="font-bold text-gray-900 flex items-center gap-2">
                <CreditCard size={18} className="text-orange-600"/>
                {sucessoCobranca ? 'Cobrança realizada' : 'Confirmar cobrança'}
              </div>
              <button onClick={() => { setModalCobranca(null); setErroCobranca(''); setSucessoCobranca(null) }} className="text-gray-400 hover:text-gray-600"><X size={18}/></button>
            </div>
            {!sucessoCobranca ? (
              <>
                <div className="bg-orange-50 border border-orange-200 rounded-xl p-4 mb-4">
                  <div className="text-sm text-orange-900 leading-relaxed">
                    Cobrar <strong>{formatarMoeda(valorMulta)}</strong> no cartão de <strong>{modalCobranca.clientes?.nome}</strong>.
                  </div>
                  <div className="mt-3 pt-3 border-t border-orange-200 text-xs text-orange-800 space-y-1">
                    <div>Cartão: <strong>{modalCobranca.clientes?.pagarme_card_brand} •••• {modalCobranca.clientes?.pagarme_card_last4}</strong></div>
                    <div>Motivo: <strong>Falta em {formatarBR(modalCobranca.data)} às {(modalCobranca.horario || '').slice(0, 5)}</strong></div>
                    {aba === 'club' && modalCobranca.tipoAula && <div>Aula: <strong>{tipoAulaClub(modalCobranca.tipoAula)}</strong></div>}
                    {aba === 'club' && modalCobranca.unidadeNome && <div>Unidade: <strong>{modalCobranca.unidadeNome}</strong></div>}
                  </div>
                </div>
                <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 mb-4 text-xs text-blue-800">
                  💡 Após cobrança aprovada, o cliente será <strong>desbloqueado automaticamente</strong>.
                </div>
                {erroCobranca && (
                  <div className="bg-red-50 border border-red-200 rounded-lg p-3 mb-4 text-sm text-red-600 flex items-start gap-2">
                    <AlertCircle size={14} className="mt-0.5 flex-shrink-0"/>{erroCobranca}
                  </div>
                )}
                <div className="flex gap-2">
                  <button onClick={() => { setModalCobranca(null); setErroCobranca(''); setSucessoCobranca(null) }} className="btn flex-1 text-gray-500 border border-gray-200">Cancelar</button>
                  <button onClick={confirmarCobranca} disabled={cobrando}
                    className="btn flex-1 bg-orange-500 text-white hover:bg-orange-600 gap-1 disabled:opacity-50">
                    <CreditCard size={14}/> {cobrando ? 'Cobrando...' : `Cobrar ${formatarMoeda(valorMulta)}`}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="bg-green-50 border border-green-200 rounded-xl p-4 mb-4 text-center">
                  <Check size={36} className="text-green-600 mx-auto mb-2"/>
                  <div className="text-sm font-bold text-green-900">Cobrança aprovada!</div>
                  <div className="text-xs text-green-700 mt-1 leading-relaxed">
                    {formatarMoeda(sucessoCobranca.valor)} cobrados no {sucessoCobranca.cartao}.<br/>
                    Cliente desbloqueado automaticamente.
                  </div>
                </div>
                <button onClick={() => { setModalCobranca(null); setErroCobranca(''); setSucessoCobranca(null) }} className="w-full btn bg-primary-600 text-white hover:bg-primary-700">Entendi</button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Modal cobrança em lote */}
      {modalLote && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <div className="font-bold text-gray-900 flex items-center gap-2">
                <CreditCard size={18} className="text-orange-600"/>
                {loteResultado ? 'Resultado da cobrança' : loteRodando ? 'Cobrando...' : 'Cobrar selecionados'}
              </div>
              <button onClick={fecharModalLote} disabled={loteRodando}
                className="text-gray-400 hover:text-gray-600 disabled:opacity-30"><X size={18}/></button>
            </div>

            {/* Estado 1: confirmação */}
            {!loteResultado && !loteRodando && (
              <>
                <div className="bg-orange-50 border border-orange-200 rounded-xl p-4 mb-4">
                  <div className="text-sm text-orange-900 leading-relaxed">
                    Cobrar <strong>{formatarMoeda(valorMulta)}</strong> em cada uma das <strong>{selecionados.size}</strong> falta{selecionados.size > 1 ? 's' : ''} selecionada{selecionados.size > 1 ? 's' : ''}.
                  </div>
                  <div className="mt-3 pt-3 border-t border-orange-200 text-sm text-orange-900">
                    Total estimado: <strong>{formatarMoeda(totalSelecionado)}</strong>
                  </div>
                </div>
                <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 mb-4 text-xs text-blue-800">
                  As cobranças são feitas <strong>uma por uma</strong>. Se alguma falhar, ela é <strong>pulada</strong> e o restante continua. No fim você vê o resumo.
                </div>
                <div className="flex gap-2">
                  <button onClick={fecharModalLote} className="btn flex-1 text-gray-500 border border-gray-200">Cancelar</button>
                  <button onClick={executarLote}
                    className="btn flex-1 bg-orange-500 text-white hover:bg-orange-600 gap-1">
                    <CreditCard size={14}/> Cobrar {selecionados.size}
                  </button>
                </div>
              </>
            )}

            {/* Estado 2: rodando */}
            {loteRodando && (
              <div className="py-2">
                <div className="text-sm text-gray-700 mb-2 text-center">
                  Cobrando <strong>{loteProgresso.atual}</strong> de <strong>{loteProgresso.total}</strong>...
                </div>
                <div className="w-full h-2 bg-gray-100 rounded-full overflow-hidden">
                  <div className="h-full bg-orange-500 transition-all duration-300"
                    style={{ width: `${loteProgresso.total ? (loteProgresso.atual / loteProgresso.total) * 100 : 0}%` }} />
                </div>
                <div className="text-xs text-gray-400 mt-3 text-center">Não feche esta janela.</div>
              </div>
            )}

            {/* Estado 3: resultado */}
            {loteResultado && (
              <>
                <div className="bg-green-50 border border-green-200 rounded-xl p-4 mb-3 text-center">
                  <Check size={32} className="text-green-600 mx-auto mb-2"/>
                  <div className="text-sm font-bold text-green-900">
                    {loteResultado.cobrados} cobrança{loteResultado.cobrados !== 1 ? 's' : ''} aprovada{loteResultado.cobrados !== 1 ? 's' : ''}
                  </div>
                  {loteResultado.cobrados > 0 && (
                    <div className="text-xs text-green-700 mt-1">{formatarMoeda(loteResultado.valorTotal)} no total · clientes desbloqueados</div>
                  )}
                </div>

                {loteResultado.falhas.length > 0 && (
                  <div className="bg-red-50 border border-red-200 rounded-xl p-4 mb-3">
                    <div className="text-sm font-bold text-red-800 flex items-center gap-1 mb-2">
                      <AlertCircle size={14}/> {loteResultado.falhas.length} não cobrada{loteResultado.falhas.length > 1 ? 's' : ''}
                    </div>
                    <div className="space-y-1.5 max-h-48 overflow-y-auto">
                      {loteResultado.falhas.map((fa, i) => (
                        <div key={i} className="text-xs text-red-700">
                          <strong>{fa.nome}</strong> — {fa.motivo}
                        </div>
                      ))}
                    </div>
                    <div className="text-xs text-red-600 mt-2 pt-2 border-t border-red-200">
                      Essas faltas continuam na lista marcadas como <strong>Erro na cobrança</strong>. Você pode tentar de novo individualmente.
                    </div>
                  </div>
                )}

                <button onClick={fecharModalLote} className="w-full btn bg-primary-600 text-white hover:bg-primary-700">Entendi</button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
