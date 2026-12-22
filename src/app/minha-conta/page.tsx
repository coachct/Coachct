'use client'
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/hooks/useAuth'
import CadastroRosto from '@/components/CadastroRosto'
import { createClient } from '@/lib/supabase'
import { dashboardDoRole } from '@/lib/auth-redirect'
import SiteHeader from '@/components/SiteHeader'
import ModalTelefone from '@/components/ModalTelefone'
import CompraCreditoExtra, { type CreditoExtraStatus } from '@/components/CompraCreditoExtra'
import AppProCard from '@/components/AppProCard'
import ClubExtraCard from '@/components/ClubExtraCard'
import AvisoCoachAusente from '@/components/AvisoCoachAusente'
import RetrospectivaCard from '@/components/RetrospectivaCard'
import PopupSuspensaoChargeback from '@/components/PopupSuspensaoChargeback'
import { useCalendarioCelular, CalendarioTopo, CalendarioBotao } from '@/components/CalendarioCelular'
import { numerarTreinosDoMes, PLANOS_SEM_TETO, poolReservaClub } from '@/lib/treinos-numero'
import { temPlanoProAtivo } from '@/lib/planoPro'
import { TEXTO_SEM_CANCELAMENTO } from '@/lib/utils'
import { TEXTO_TERMO_WELLHUB_TOTALPASS, VERSAO_TERMO_WELLHUB_TOTALPASS } from '@/lib/contratos/termo-wellhub-totalpass'

const ACCENT  = '#ff2d9b'
const CYAN    = '#00e5ff'
const AMARELO = '#ffaa00'
const VERDE   = '#2ddd8b'

const MESES = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro']

// Tier mínimo por app + escopo (texto fixo, casado por tipo + escopo da unidade: ct/club)
const TIER_INFO: Record<string, { tier: string; creditos: number }> = {
  'wellhub|ct':     { tier: 'Diamond', creditos: 8 },
  'totalpass|ct':   { tier: 'TP6',     creditos: 10 },
  'wellhub|club':   { tier: 'Gold',    creditos: 12 },
  'totalpass|club': { tier: 'TP3',     creditos: 12 },
}

function tierDoPlano(tipo: string, unidadeTipo: string): { tier: string; creditos: number } | null {
  const escopo = unidadeTipo === 'club' ? 'club' : 'ct'
  return TIER_INFO[`${tipo}|${escopo}`] || null
}

const CONTRATO_TEXTO = `TERMOS DE USO — JUST CT & JUSTCLUB

Última atualização: maio de 2025

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
1. PLANOS E CRÉDITOS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
1.1. Cada plano gera créditos mensais conforme o tipo de parceiro (Wellhub, TotalPass) ou pacote adquirido.
1.2. Os créditos são pessoais, intransferíveis e expiram ao final de cada mês calendário.
1.3. Créditos não utilizados não acumulam para o mês seguinte.
1.4. Plano Avulso Coach CT: crédito válido por 30 dias a partir da compra.
1.5. Coach CT Pro: pacote completo de sessões com janela estendida de 14 dias.
1.6. Wellhub e TotalPass: renovam automaticamente todo dia 1º de cada mês — 12 treinos/mês por unidade.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
2. AGENDAMENTOS — JUST CT
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
2.1. Janela rolante: 7 dias para Wellhub, TotalPass e Avulso · 14 dias para Coach CT Pro.
2.2. Cada crédito permite reservar uma sessão individual com coach.
2.3. Horários sujeitos à disponibilidade. Máximo de um agendamento por dia no Just CT.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
3. CANCELAMENTO
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
3.1. Cancelamento com mais de 12h de antecedência: crédito devolvido integralmente.
3.2. Entre 12h e 3h antes: cancelamento permitido somente se houver cliente na fila de espera.
3.3. Com menos de 3h de antecedência: cancelamento não é possível.
3.4. Esta regra aplica-se a todas as unidades (Just CT e JustClub).

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
4. POLÍTICA DE FALTAS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
4.1. Falta sem cancelamento prévio gera bloqueio automático de novos agendamentos.
4.2. Para reativar a conta: regularização presencial na recepção da unidade correspondente.
4.3. Agendamentos futuros são cancelados automaticamente em caso de bloqueio.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
5. FILA DE ESPERA
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
5.1. Ao entrar na fila, o cliente aceita automaticamente as regras do agendamento.
5.2. Se uma vaga abrir, o agendamento é confirmado automaticamente sem necessidade de ação.
5.3. As mesmas regras de cancelamento e falta se aplicam — inclusive multa por no-show.
5.4. A confirmação pode ocorrer a qualquer momento até 3h antes do treino.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
6. JUSTCLUB — REGRAS ESPECÍFICAS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
6.1. As aulas do JustClub têm capacidade limitada por modalidade: Lift, Lift for Girls e Running + Funcional.
6.2. Wellhub e TotalPass nas unidades Club: até 12 treinos/mês por unidade. Cada unidade tem saldo independente.
6.3. Janela de agendamento: 7 dias corridos a partir da data atual.
6.4. Cancelamento: mesmas regras gerais (item 3) — mínimo de 3h de antecedência.
6.5. NO-SHOW: falta sem cancelamento prévio nas unidades Club gera multa de R$ 49,90, cobrada no cartão cadastrado.
6.6. Após geração de multa, a conta fica bloqueada para novos agendamentos nas unidades Club até a regularização do pagamento.
6.7. Running + Funcional: posições numéricas são atribuídas no momento da reserva e aparecem no seu agendamento. Trocas de posição devem ser solicitadas presencialmente na recepção.
6.8. Os créditos JustClub são independentes dos créditos Just CT — trocar de unidade não compartilha saldo.
6.9. A modalidade (Lift, Lift for Girls, Running + Funcional) é definida pela grade da unidade e pode variar a cada semana.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
7. ACEITE E VIGÊNCIA
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Ao ativar seu plano e confirmar o aceite abaixo, você declara ter lido, compreendido e concordado integralmente com todos os termos acima. Este contrato entra em vigor imediatamente e permanece válido enquanto houver ao menos um plano ativo vinculado à sua conta.`

function parsePlanoKey(key: string): { label: string; icon: string } {
  const lower = (key||'').toLowerCase()
  if (lower === 'avulso_importado') return { label: 'Crédito Avulso · Club e CT', icon: '🎟️' }
  if (lower === 'avulso') return { label: 'Crédito Avulso · todas as unidades', icon: '🎟️' }
  let tipo = '', icon = '🏋️', slugUnidade = ''
  if (lower.startsWith('coach_ct_pro'))      { tipo = 'Coach CT Pro'; icon = '🏆'; slugUnidade = key.substring('coach_ct_pro_'.length) }
  else if (lower.startsWith('wellhub'))      { tipo = 'Wellhub'; icon = '💜'; slugUnidade = key.split('_').slice(1).join('_') }
  else if (lower.startsWith('totalpass'))    { tipo = 'TotalPass'; icon = '🔵'; slugUnidade = key.split('_').slice(1).join('_') }
  else if (lower.startsWith('avulso')||lower.startsWith('credito')) { tipo = 'Crédito Avulso'; icon = '🎟️'; slugUnidade = key.split('_').slice(1).join('_') }
  else { tipo = key }
  const nomeUnidade: Record<string,string> = { just_ct:'Just CT', just_club_vila_olimpia:'Just Club Vila Olímpia', just_club_pinheiros:'Just Club Pinheiros' }
  return { label: `${tipo} — ${nomeUnidade[slugUnidade]||slugUnidade.replace(/_/g,' ')}`, icon }
}

function tipoAulaLabel(t: string) {
  if (t==='lift')              return 'Lift'
  if (t==='lift_for_girls')   return 'Lift for Girls'
  if (t==='running_funcional') return 'Running + Funcional'
  if (t==='treino_hibrido')    return 'Running & Hybrid'
  return t
}

function dataLocalStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
}

function DiaSemana({ data }: { data: string }) {
  const d = new Date(data + 'T12:00:00')
  const dias = ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb']
  return <span>{dias[d.getDay()]}</span>
}

export default function MinhaContaPage() {
  const { user, perfil, loading } = useAuth()
  const router   = useRouter()
  const supabase = createClient()

  const [cliente,            setCliente]            = useState<any>(null)
  const [agendamentos,       setAgendamentos]       = useState<any[]>([])
  const [agendamentosPassados, setAgendamentosPassados] = useState<any[]>([])
  const [clubReservas,       setClubReservas]       = useState<any[]>([])
  const [clubReservasPassadas,setClubReservasPassadas] = useState<any[]>([])
  const [filas,              setFilas]              = useState<any[]>([])
  const [saldoAtual,         setSaldoAtual]         = useState<Record<string,any>>({})
  const [saldoProximo,       setSaldoProximo]       = useState<Record<string,any>>({})
  // Treinos feitos com cada plano (chave do saldo), carregados ao tocar no card.
  const [treinosPlano,       setTreinosPlano]       = useState<Record<string,any[]|'carregando'>>({})
  const [planoAberto,        setPlanoAberto]        = useState<string|null>(null)
  const [clientePlanos,      setClientePlanos]      = useState<any[]>([])
  const [compras,            setCompras]            = useState<any[]>([])
  const [planosDisponiveis,  setPlanosDisponiveis]  = useState<any[]>([])
  const [cobrancasPendentes, setCobrancasPendentes] = useState<any[]>([])
  const [loadingData,        setLoadingData]        = useState(true)
  const [verTodosHistorico,  setVerTodosHistorico]  = useState(false)
  const [buscaClassPass,     setBuscaClassPass]     = useState('')

  // ── Abas (redesign 05/11/2026): Início · Meus planos · Histórico · Perfil ──
  // Só muda o que aparece na tela; dados, regras e modais são os mesmos.
  const [aba, setAba] = useState<'inicio'|'planos'|'historico'|'perfil'>('inicio')
  const [itemAberto,         setItemAberto]         = useState<string|null>(null)
  const [verTodosFuturo,     setVerTodosFuturo]     = useState(false)
  const [verEncerrados,      setVerEncerrados]      = useState(false)
  const [verComoFunciona,    setVerComoFunciona]    = useState(false)
  const [filtroHistorico,    setFiltroHistorico]    = useState<'treinos'|'compras'>('treinos')
  const [verTodasCompras,    setVerTodasCompras]    = useState(false)
  useEffect(() => {
    try {
      const a = new URLSearchParams(window.location.search).get('aba')
      if (a==='planos'||a==='historico'||a==='perfil') setAba(a)
    } catch {}
  }, [])
  const irParaAba = (a: typeof aba) => { setAba(a); try { window.scrollTo({top:0,behavior:'smooth'}) } catch {} }

  const [modalCancelar, setModalCancelar] = useState<any>(null)
  const calendario = useCalendarioCelular(cliente?.id, clubReservas)
  const [cancelando,    setCancelando]    = useState(false)
  const [erroCancelar,  setErroCancelar]  = useState('')
  const [modalSairFila, setModalSairFila] = useState<any>(null)
  const [saindoFila,    setSaindoFila]    = useState(false)

  // Troca de horário pelo cliente (um horário pra frente ou pra trás, mesmo dia)
  const [trocaInfo,  setTrocaInfo]  = useState<Record<string, any>>({})
  const [modalTroca, setModalTroca] = useState<any>(null)
  const [opcaoTroca, setOpcaoTroca] = useState<any>(null)
  const [posTroca,   setPosTroca]   = useState('')
  const [trocando,   setTrocando]   = useState(false)
  const [erroTroca,  setErroTroca]  = useState('')
  const [trocaFeita, setTrocaFeita] = useState<any>(null)

  // Taxa fora do prazo (cancelar/trocar pagando) — regras em supabase/taxa-flex.sql.
  // Se taxa_flex_info não vier ativo, nada disto aparece e a página segue como sempre.
  const [taxaInfo,       setTaxaInfo]       = useState<any>(null)
  const [trocaTaxaInfo,  setTrocaTaxaInfo]  = useState<Record<string, any>>({})
  const [modalTaxa,      setModalTaxa]      = useState<any>(null)   // { acao, item, valor, info?, motivoTroca?, pro? }
  const [taxaOpcao,      setTaxaOpcao]      = useState<any>(null)
  const [taxaPos,        setTaxaPos]        = useState('')
  const [taxaOutroCartao,setTaxaOutroCartao]= useState(false)
  const [taxaSalvar,     setTaxaSalvar]     = useState(true)
  const [taxaCartao,     setTaxaCartao]     = useState({ numero:'', nome:'', validade:'', cvv:'' })
  const [taxaPagando,    setTaxaPagando]    = useState(false)
  const [taxaErro,       setTaxaErro]       = useState('')
  const [taxaPrecisaCadastro, setTaxaPrecisaCadastro] = useState(false)
  const [taxaFeita,      setTaxaFeita]      = useState<any>(null)

  const [modalAtivar,    setModalAtivar]    = useState<any>(null)
  const [contratoAceito, setContratoAceito] = useState(false)
  const [ativando,       setAtivando]       = useState(false)
  const [erroAtivar,     setErroAtivar]     = useState('')
  const [modalSucesso,   setModalSucesso]   = useState<any>(null)

  // ── Alterar senha ──
  const [modalSenha,     setModalSenha]     = useState(false)
  const [novaSenha,      setNovaSenha]      = useState('')
  const [confirmaSenha,  setConfirmaSenha]  = useState('')
  const [salvandoSenha,  setSalvandoSenha]  = useState(false)
  const [erroSenha,      setErroSenha]      = useState('')
  const [senhaSalva,     setSenhaSalva]     = useState(false)

  // ── Alterar telefone ──
  const [modalTelefone, setModalTelefone] = useState(false)

  // ── Check-in Express (rosto) ─────────────────────────────────────────────
  // null = ainda não sabemos. O convite de cadastro só ocupa o topo da página
  // enquanto NÃO há rosto salvo; depois vira uma linha em "Minha conta", com
  // o refazer num modal. O topo é espaço de aviso, não de tarefa já cumprida.
  const [rostoCadastrado, setRostoCadastrado] = useState<boolean | null>(null)
  const [modalRosto, setModalRosto] = useState(false)

  // ── Crédito extra por aula (apps parceiros) ──────────────────────────────
  // Bloco à parte, NUNCA dentro do saldoAtual: aquele mapa é a lista de planos
  // agendáveis e uma chave a mais viraria um plano fantasma. Uma entrada por
  // unidade onde a pessoa tem app parceiro ativo.
  const [creditosExtras, setCreditosExtras] = useState<{ unidadeId: string; unidadeNome: string; status: CreditoExtraStatus }[]>([])
  const [extratoExtra,   setExtratoExtra]   = useState<any[]>([])
  const [compraExtra,    setCompraExtra]    = useState<{ unidadeId: string; unidadeNome: string; status: CreditoExtraStatus } | null>(null)

  const contratoRef = useRef<HTMLDivElement>(null)

  const agora          = new Date()
  const mesAtual       = agora.getMonth()+1
  const anoAtual       = agora.getFullYear()
  const mesProximo     = mesAtual===12?1:mesAtual+1
  const anoProximo     = mesAtual===12?anoAtual+1:anoAtual
  const nomeMesAtual   = MESES[mesAtual-1]
  const nomeMesProximo = MESES[mesProximo-1]

  useEffect(() => {
    if (loading) return
    if (!user) { router.push('/'); return }
    if (perfil?.role && perfil.role !== 'cliente') router.push(dashboardDoRole(perfil.role))
  }, [user, perfil, loading])

  useEffect(() => { if (perfil) loadDados() }, [perfil])
  useEffect(() => { if (perfil) carregarStatusRosto() }, [perfil])

  // Se a consulta falhar, fica em `false` — a tela volta a oferecer o cadastro,
  // que é o comportamento antigo. Nunca esconde por causa de erro de rede.
  async function carregarStatusRosto() {
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.access_token) { setRostoCadastrado(false); return }
      const r = await fetch('/api/conta/status-rosto', {
        headers: { Authorization: `Bearer ${session.access_token}` },
      }).then(x => x.json()).catch(() => null)
      setRostoCadastrado(!!r?.cadastrado)
    } catch { setRostoCadastrado(false) }
  }

  async function loadDados() {
    const { data: cli } = await supabase.from('clientes').select('*').eq('user_id', perfil!.id).maybeSingle()
    setCliente(cli)
    if (!cli) { setLoadingData(false); return }

    // auto-cura: garante o crédito do mês corrente para os planos ativos (na unidade do plano)
    await supabase.rpc('garantir_creditos_cliente', { p_cliente_id: cli.id, p_mes: mesAtual, p_ano: anoAtual })

    const hoje = dataLocalStr(agora)
    const [
      { data: ags },
      { data: agsPassadas },
      { data: filasData },
      { data: cliPlanos },
      { data: vendasData },
      { data: crData },
      { data: crPassadasData },
      { data: planosData },
      { data: cobrancasData },
    ] = await Promise.all([
      // Futuros CT
      supabase.from('agendamentos').select('*, unidades(nome), coaches(nome)')
        .eq('cliente_id', cli.id).gte('data', hoje)
        .not('status','in','("cancelado")').order('data').order('horario').limit(30),
      // Passados CT
      supabase.from('agendamentos').select('*, unidades(nome)')
        .eq('cliente_id', cli.id).lt('data', hoje)
        .in('status', ['realizado','falta']).order('data',{ascending:false}).limit(20),
      // Fila
      supabase.from('fila_espera').select('*, unidades(nome)')
        .eq('cliente_id', cli.id).eq('status','aguardando').gte('data', hoje)
        .order('data').order('horario'),
      // Planos
      supabase.from('cliente_planos').select('*, planos_disponiveis(id, nome, tipo, unidade_id)')
        .eq('cliente_id', cli.id).eq('ativo', true),
      // Compras
      supabase.from('vendas').select('*, produtos(nome, subtipo, dias_validade, validade_fixa, creditos_por_venda, plano_id)')
        .eq('cliente_id', cli.id).is('excluido_em', null).order('vendido_em',{ascending:false}).limit(10),
      // Club reservas futuras
      supabase.from('club_reservas').select(`
        id, status, tipo_credito, posicao, cancelado_em, classpass_nome, classpass_reserva_id,
        club_ocorrencias!inner(id, data, sem_cancelamento, club_aulas(tipo, horario, duracao_min, unidade_id, unidades(nome)))
      `).eq('cliente_id', cli.id).not('status','in','("cancelado")').gte('club_ocorrencias.data', hoje),
      // Club reservas passadas
      supabase.from('club_reservas').select(`
        id, status, tipo_credito, posicao,
        club_ocorrencias(id, data, club_aulas(tipo, horario, unidade_id, unidades(nome)))
      `).eq('cliente_id', cli.id).in('status',['presente','realizado','falta']).limit(20),
      // Planos disponíveis
      supabase.from('planos_disponiveis')
        .select('id, nome, tipo, creditos_mes, unidade_id, unidades(id, nome, tipo)')
        .in('tipo', ['wellhub', 'totalpass']).eq('ativo', true)
        .order('tipo').order('unidade_id'),
      // Cobranças
      supabase.from('cobrancas_pendentes').select('*').eq('cliente_id', cli.id).eq('status', 'pendente'),
    ])

    setAgendamentos(ags||[])
    setAgendamentosPassados(agsPassadas||[])
    // Posição na fila (mesma ordem da promoção) — falha não derruba a tela
    let filasComPosicao: any[] = filasData||[]
    if (filasComPosicao.length > 0) {
      const { data: pos } = await supabase.rpc('posicao_fila_espera', { p_ids: filasComPosicao.map(f => f.id) })
      const mapaPos = new Map<string, number>((pos||[]).map((p: any) => [p.id, p.posicao]))
      filasComPosicao = filasComPosicao.map(f => ({ ...f, posicao_fila: mapaPos.get(f.id) ?? null }))
    }
    setFilas(filasComPosicao)
    setClientePlanos(cliPlanos||[])
    setCompras(vendasData||[])
    detalharCompras(vendasData||[])
    setPlanosDisponiveis(planosData||[])
    setCobrancasPendentes(cobrancasData||[])

    const crFuturas = (crData||[]).filter((cr:any) => (cr.club_ocorrencias?.data||'') >= hoje)
    setClubReservas(crFuturas)
    const crPass = (crPassadasData||[]).filter((cr:any) => (cr.club_ocorrencias?.data||'') < hoje)
    setClubReservasPassadas(crPass)

    await Promise.all([
      carregarTodosSaldos(cli.id, cliPlanos||[]),
      carregarCreditosExtras(cli.id, cliPlanos||[], planosData||[]),
    ])
    setLoadingData(false)
  }

  // Crédito extra por aula — uma consulta por unidade onde há app parceiro ativo.
  // Com a chave em 'off' o RPC devolve {exige:false, produtos:[]} e o bloco não
  // renderiza; nada muda pra quem não está no escopo da regra.
  async function carregarCreditosExtras(clienteId: string, cliPlanos: any[], planosApp: any[]) {
    const nomePorUnidade: Record<string,string> = {}
    for (const p of planosApp) if (p.unidade_id) nomePorUnidade[p.unidade_id] = p.unidades?.nome || 'Just CT'

    const uids = [...new Set(
      cliPlanos
        .filter((cp:any) => cp.ativo && ['wellhub','totalpass'].includes(cp.planos_disponiveis?.tipo))
        .map((cp:any) => cp.planos_disponiveis?.unidade_id)
        .filter(Boolean)
    )] as string[]

    if (!uids.length) { setCreditosExtras([]); setExtratoExtra([]); return }

    const [statusRes, { data: extrato }] = await Promise.all([
      Promise.all(uids.map(async uid => {
        try {
          const { data } = await supabase.rpc('credito_extra_status', { p_cliente_id: clienteId, p_unidade_id: uid })
          return data ? { unidadeId: uid, unidadeNome: nomePorUnidade[uid] || 'Just CT', status: data as CreditoExtraStatus } : null
        } catch { return null }
      })),
      // A RLS já garante que o cliente só enxerga as próprias linhas.
      supabase.from('creditos_extras').select('*')
        .eq('cliente_id', clienteId).order('criado_em', { ascending: false }).limit(10),
    ])

    setCreditosExtras(statusRes.filter(Boolean) as any[])
    setExtratoExtra(extrato || [])
  }

  async function recarregarCreditosExtras() {
    if (!cliente) return
    await carregarCreditosExtras(cliente.id, clientePlanos, planosDisponiveis)
  }

  // Detalhe de cada compra (mesma regra do e-mail de compra confirmada):
  // créditos, restantes, parcelas e validade (dias + data). Pacote/avulso lê a
  // validade gravada no crédito; plano lê cliente_planos; ilimitado deriva dos
  // meses do produto. Vendas antigas sem venda_id no crédito caem no cálculo
  // pelo produto. Multa não tem crédito nem validade.
  async function detalharCompras(vendas: any[]) {
    if (!vendas.length) return
    const ids = vendas.map(v => v.id)
    const planoIds = [...new Set(vendas.map(v => v.produtos?.plano_id).filter(Boolean))]
    const [{ data: creds }, { data: planos }, { data: pags }, { data: pds }] = await Promise.all([
      supabase.from('creditos_avulsos').select('venda_id, validade, usado').in('venda_id', ids),
      supabase.from('cliente_planos').select('venda_id, inicio, fim').in('venda_id', ids),
      supabase.from('pagamentos_pendentes').select('venda_id, parcelas').in('venda_id', ids),
      planoIds.length ? supabase.from('planos_disponiveis').select('id, total_creditos').in('id', planoIds) : Promise.resolve({ data: [] as any[] }),
    ])
    const hoje = dataLocalStr(new Date())
    const dUTC = (s: string) => Date.UTC(+s.slice(0,4), +s.slice(5,7)-1, +s.slice(8,10))
    const diasEntre = (de: string, ate: string) => Math.round((dUTC(ate) - dUTC(de)) / 86400000)
    const somaDias = (s: string, n: number) => new Date(dUTC(s) + n * 86400000).toISOString().slice(0,10)

    setCompras(vendas.map(v => {
      const p = v.produtos || {}
      const sub: string | null = p.subtipo ?? null
      const dataCompra = new Date(v.vendido_em).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
      const meus = (creds||[]).filter((c:any) => c.venda_id === v.id)
      const parcelas = Number((pags||[]).find((x:any) => x.venda_id === v.id)?.parcelas) || 1
      let creditos: number | null = null, restantes: number | null = null
      let inicio: string | null = null, ate: string | null = null, dias: number | null = null
      if (sub === 'multa') {
        // sem crédito/validade
      } else if (sub === 'credito' || sub === 'pacote' || sub === null) {
        creditos = (Number(v.quantidade) || 1) * (Number(p.creditos_por_venda) || 1)
        if (meus.length) restantes = meus.filter((c:any) => !c.usado && c.validade >= hoje).length
        ate = meus.map((c:any) => c.validade).sort()[0]
          || p.validade_fixa
          || (p.dias_validade ? somaDias(dataCompra, Number(p.dias_validade)) : null)
        if (ate) dias = p.validade_fixa ? diasEntre(dataCompra, ate) : (Number(p.dias_validade) || diasEntre(dataCompra, ate))
      } else if (sub === 'ilimitado_club') {
        const meses = Math.max(1, Math.round((Number(p.dias_validade) || 180) / 30))
        inicio = dataCompra; dias = meses * 30; ate = somaDias(dataCompra, dias)
      } else if (sub === 'acesso' || sub === 'coach_ct_pro') {
        const cp = (planos||[]).find((x:any) => x.venda_id === v.id)
        if (cp?.inicio && cp?.fim) { inicio = cp.inicio; ate = cp.fim; dias = diasEntre(cp.inicio, cp.fim) }
        if (sub === 'coach_ct_pro') creditos = Number((pds||[]).find((x:any) => x.id === p.plano_id)?.total_creditos) || null
      }
      return { ...v, _det: { dataCompra, creditos, restantes, parcelas, inicio, ate, dias, vencido: !!ate && ate < hoje } }
    }))
  }

  async function carregarTodosSaldos(clienteId: string, cliPlanos: any[]) {
    // Unidades dos planos parceiros (wellhub/totalpass) ativos
    const uidsPlanos = cliPlanos.map((cp:any) => cp.planos_disponiveis?.unidade_id).filter(Boolean)
    // Unidades onde a pessoa tem crédito avulso disponível (mesmo sem plano parceiro ativo)
    const { data: avuls } = await supabase.from('creditos_avulsos')
      .select('unidade_id')
      .eq('cliente_id', clienteId)
      .eq('usado', false)
      .gte('validade', dataLocalStr(agora))
    const uidsAvulso = (avuls||[]).map((a:any) => a.unidade_id).filter(Boolean)
    // Crédito avulso GLOBAL (unidade_id NULL = vale em todas as unidades, ex.: "Pacote 40 Treinos").
    // Como não tem unidade, precisa de uma chamada com p_unidade_id=null pra RPC devolver a chave 'avulso'.
    const temGlobal = (avuls||[]).some((a:any) => !a.unidade_id)
    const uids = [...new Set([...uidsPlanos, ...uidsAvulso])] as string[]
    if (!uids.length && !temGlobal) { setSaldoAtual({}); setSaldoProximo({}); return }
    // null representa a consulta do crédito global (todas as unidades)
    const alvos: (string|null)[] = temGlobal ? [...uids, null] : [...uids]
    const [sa, sp] = await Promise.all([
      Promise.all(alvos.map(uid => supabase.rpc('saldo_creditos_cliente',{p_cliente_id:clienteId,p_mes:mesAtual,p_ano:anoAtual,p_unidade_id:uid}))),
      Promise.all(alvos.map(uid => supabase.rpc('saldo_creditos_cliente',{p_cliente_id:clienteId,p_mes:mesProximo,p_ano:anoProximo,p_unidade_id:uid}))),
    ])
    const ma:Record<string,any>={}; sa.forEach(r=>Object.assign(ma,r.data||{})); setSaldoAtual(ma)
    const mp:Record<string,any>={}; sp.forEach(r=>Object.assign(mp,r.data||{})); setSaldoProximo(mp)
  }

  // A reserva grava tipo_credito = "<tipo>_<slug da unidade>" (ou "<tipo>_app" quando
  // veio do app do parceiro), então o plano casa pelo prefixo + unidade. Avulso/pacote
  // casa por "avulso%". Busca nas duas tabelas (CT e Club); canceladas ficam de fora.
  async function alternarTreinosPlano(chave: string, info: any) {
    if (planoAberto === chave) { setPlanoAberto(null); return }
    setPlanoAberto(chave)
    if (treinosPlano[chave] || !cliente) return
    setTreinosPlano(prev => ({ ...prev, [chave]: 'carregando' }))
    const tipo = info?.tipo_plano
    const prefixo = ['wellhub','totalpass','coach_ct_pro'].includes(tipo) ? `${tipo}_%` : 'avulso%'
    const unidadeId = info?.unidade_id || null
    let qCt = supabase.from('agendamentos').select('id, data, horario, status, coaches(nome)')
      .eq('cliente_id', cliente.id).like('tipo_credito', prefixo).neq('status', 'cancelado')
      .order('data', { ascending: false }).order('horario', { ascending: false }).limit(200)
    if (unidadeId) qCt = qCt.eq('unidade_id', unidadeId)
    let qClub = supabase.from('club_reservas')
      .select('id, status, club_ocorrencias!inner(data, club_aulas!inner(tipo, horario, unidade_id))')
      .eq('cliente_id', cliente.id).like('tipo_credito', prefixo).neq('status', 'cancelado')
      .order('created_at', { ascending: false }).limit(200)
    if (unidadeId) qClub = qClub.eq('club_ocorrencias.club_aulas.unidade_id', unidadeId)
    const [{ data: ags }, { data: crs }] = await Promise.all([qCt, qClub])
    const lista = [
      ...(ags || []).map((a: any) => ({ id: a.id, data: a.data, horario: (a.horario || '').slice(0, 5), status: a.status, detalhe: a.coaches?.nome ? `Coach ${a.coaches.nome}` : 'Coach CT' })),
      ...(crs || []).map((r: any) => ({
        id: r.id, data: r.club_ocorrencias?.data, horario: (r.club_ocorrencias?.club_aulas?.horario || '').slice(0, 5),
        status: r.status, detalhe: tipoAulaLabel(r.club_ocorrencias?.club_aulas?.tipo || ''),
      })),
    ].sort((a, b) => `${b.data} ${b.horario}`.localeCompare(`${a.data} ${a.horario}`))
    setTreinosPlano(prev => ({ ...prev, [chave]: lista }))
  }

  // Numeração "X/N" dos treinos no mês — Coach CT (agendamentos) e Club
  // (club_reservas), cada pool de crédito contado separadamente (só planos com
  // teto mensal — avulso/pacote não recebem). N vem do saldo do mês (total do
  // pool); X é a ordem cronológica dos treinos que consomem crédito. Só temos
  // saldo do mês atual e do próximo, então meses anteriores ficam sem rótulo.
  const anoMesAtual   = `${anoAtual}-${String(mesAtual).padStart(2,'0')}`
  const anoMesProximo = `${anoProximo}-${String(mesProximo).padStart(2,'0')}`
  const saldoTodosMeses = { ...saldoProximo, ...saldoAtual } // só para resolver a chave do pool (`_app` → unidade)
  const numeroTreino = numerarTreinosDoMes(
    [
      ...[...agendamentos, ...agendamentosPassados].map((a:any) => ({
        id: a.id, data: a.data, horario: a.horario, status: a.status, tipo_credito: a.tipo_credito,
      })),
      ...[...clubReservas, ...clubReservasPassadas].map((cr:any) => ({
        id: cr.id,
        data: cr.club_ocorrencias?.data,
        horario: cr.club_ocorrencias?.club_aulas?.horario,
        status: cr.status,
        tipo_credito: poolReservaClub(cr.tipo_credito, cr.club_ocorrencias?.club_aulas?.unidade_id, saldoTodosMeses),
      })),
    ],
    (tipo, ym) => {
      const saldo = ym === anoMesAtual ? saldoAtual : ym === anoMesProximo ? saldoProximo : null
      const info = saldo?.[tipo]
      if (!info || PLANOS_SEM_TETO.has(info.tipo_plano)) return null
      return typeof info.total === 'number' ? info.total : null
    },
  )

  // Feed futuro unificado
  const feedFuturo = [
    ...(agendamentos.map(ag => ({
      id: ag.id, tipo:'ct' as const,
      data: ag.data, horario:(ag.horario||'').slice(0,5),
      unidadeNome: ag.unidades?.nome||'Just CT',
      tipoCredito: ag.tipo_credito||'', status: ag.status,
      tipoAula: undefined as string|undefined, posicao: undefined as string|undefined,
      original: ag,
    }))),
    ...(clubReservas.map(cr => ({
      id: cr.id, tipo:'club' as const,
      data: cr.club_ocorrencias?.data||'',
      horario: (cr.club_ocorrencias?.club_aulas?.horario||'').slice(0,5),
      unidadeNome: cr.club_ocorrencias?.club_aulas?.unidades?.nome||'JustClub',
      tipoCredito: cr.tipo_credito||'', status: cr.status,
      tipoAula: cr.club_ocorrencias?.club_aulas?.tipo as string|undefined,
      posicao: cr.posicao as string|undefined,
      original: cr,
    }))),
  ].sort((a,b) => `${a.data}T${a.horario}`.localeCompare(`${b.data}T${b.horario}`))

  // Conta ClassPass: busca pelo nome do cliente ou Reservation ID (sem acento/caixa)
  const normalizar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
  const termoBusca = cliente?.is_classpass ? normalizar(buscaClassPass) : ''
  const feedFuturoExibido = termoBusca
    ? feedFuturo.filter(item => {
        const o: any = item.original
        return normalizar(o?.classpass_nome || '').includes(termoBusca) || normalizar(o?.classpass_reserva_id || '').includes(termoBusca)
      })
    : feedFuturo

  // Feed histórico unificado
  const feedHistorico = [
    ...(agendamentosPassados.map(ag => ({
      id: ag.id, tipo:'ct' as const,
      data: ag.data, horario:(ag.horario||'').slice(0,5),
      unidadeNome: ag.unidades?.nome||'Just CT',
      status: ag.status, tipoAula: undefined as string|undefined,
    }))),
    ...(clubReservasPassadas.map(cr => ({
      id: cr.id, tipo:'club' as const,
      data: cr.club_ocorrencias?.data||'',
      horario:(cr.club_ocorrencias?.club_aulas?.horario||'').slice(0,5),
      unidadeNome: cr.club_ocorrencias?.club_aulas?.unidades?.nome||'JustClub',
      status: cr.status,
      tipoAula: cr.club_ocorrencias?.club_aulas?.tipo as string|undefined,
    }))),
  ].sort((a,b) => b.data.localeCompare(a.data))

  function planoJaAtivo(planoId: string): boolean {
    return clientePlanos.some(cp => cp.plano_id === planoId && cp.ativo)
  }

  function abrirModalAtivar(plano: any) {
    setModalAtivar({ plano }); setContratoAceito(false); setErroAtivar('')
  }

  async function confirmarAtivacao() {
    if (!contratoAceito || !modalAtivar || ativando) return
    setAtivando(true); setErroAtivar('')
    try {
      // Quem já teve este plano e foi desativado tem a linha guardada (UNIQUE cliente_id+plano_id):
      // reativa a mesma linha em vez de inserir outra, senão o banco recusa por duplicidade.
      const { data: existente, error: errBusca } = await supabase.from('cliente_planos')
        .select('id').eq('cliente_id', cliente.id).eq('plano_id', modalAtivar.plano.id).maybeSingle()
      if (errBusca) throw errBusca
      let novoCp: { id: string } | null = null
      if (existente) {
        const { error } = await supabase.from('cliente_planos').update({
          ativo: true, contrato_aceito_em: new Date().toISOString(),
          aceite_pendente: false, inicio: dataLocalStr(new Date()), fim: null,
          token_aceite: null, token_expira_em: null,
        }).eq('id', existente.id)
        if (error) throw error
        novoCp = { id: existente.id }
      } else {
        const { data, error } = await supabase.from('cliente_planos').insert({
          cliente_id: cliente.id, plano_id: modalAtivar.plano.id,
          ativo: true, contrato_aceito_em: new Date().toISOString(),
          aceite_pendente: false, inicio: dataLocalStr(new Date()),
        }).select('id').single()
        if (error) throw error
        novoCp = data
      }
      // Plano do Just CT: grava o aceite do Termo de Adesão (multa R$99). Se falhar,
      // não desfaz a ativação — a trava do /agendar pede o termo de novo na reserva.
      if (modalAtivar.plano.unidades?.tipo === 'ct') {
        await supabase.from('termos_aceites').insert({
          cliente_id: cliente.id,
          cliente_plano_id: novoCp?.id || null,
          tipo_plano: modalAtivar.plano.tipo === 'totalpass' ? 'totalpass' : 'wellhub',
          nome_digitado: cliente.nome || '',
          cpf_confirmado: cliente.cpf,
          user_agent: navigator.userAgent,
          modo_aceite: 'online',
          versao_contrato: VERSAO_TERMO_WELLHUB_TOTALPASS,
          texto_contrato: TEXTO_TERMO_WELLHUB_TOTALPASS,
        })
      }
      // cria o crédito do mês na unidade do plano (idempotente)
      await supabase.rpc('garantir_creditos_cliente', { p_cliente_id: cliente.id, p_mes: mesAtual, p_ano: anoAtual })
      setModalAtivar(null)
      setModalSucesso({ plano: modalAtivar.plano })
      await loadDados()
    } catch { setErroAtivar('Erro ao ativar plano. Tente novamente ou fale com a recepção.') }
    finally { setAtivando(false) }
  }

  // ── Alterar senha ──
  function abrirModalSenha() {
    setNovaSenha(''); setConfirmaSenha(''); setErroSenha(''); setSenhaSalva(false); setModalSenha(true)
  }

  async function salvarNovaSenha() {
    setErroSenha('')
    if (novaSenha.length < 6) { setErroSenha('A senha deve ter pelo menos 6 caracteres.'); return }
    if (novaSenha !== confirmaSenha) { setErroSenha('As senhas não coincidem.'); return }
    setSalvandoSenha(true)
    const { error } = await supabase.auth.updateUser({ password: novaSenha })
    setSalvandoSenha(false)
    if (error) { setErroSenha('Erro ao alterar a senha. Tente novamente.'); return }
    setSenhaSalva(true)
    setNovaSenha(''); setConfirmaSenha('')
  }

  // ── Gênero (necessário para aulas exclusivas, ex: Lift for Girls) ──
  async function salvarGenero(valor: 'F' | 'M') {
    if (!cliente || cliente.sexo === valor) return
    const { error } = await supabase.from('clientes').update({ sexo: valor }).eq('id', cliente.id)
    if (!error) setCliente({ ...cliente, sexo: valor })
  }

  async function abrirModalCancelar(item: typeof feedFuturo[0]) {
    // Aula sem cancelamento (ex.: Hybrid 25/12): nenhum prazo, nem pagando taxa — só o aviso.
    if (item.tipo === 'club' && (item as any).original?.club_ocorrencias?.sem_cancelamento) {
      setModalCancelar({...item, pode: false, aviso: TEXTO_SEM_CANCELAMENTO}); setErroCancelar('')
      return
    }
    const dataHora = new Date(`${item.data}T${item.horario}`)
    const diffHoras = (dataHora.getTime()-agora.getTime())/(1000*60*60)
    const faltaTxt = diffHoras >= 1 ? `~${Math.floor(diffHoras)}h` : 'menos de 1h'
    const multaTxt = item.tipo === 'ct' ? 'R$99,00' : 'R$49,90'
    // Multa de no-show só vale para Wellhub/TotalPass. Demais (pacote/avulso/
    // plano direto) NÃO têm multa — só perdem o crédito.
    const temMulta = /^(wellhub|totalpass)_/.test(String(item.tipoCredito || ''))
    const consequencia = temMulta
      ? `Se não comparecer, conta como falta e gera multa de ${multaTxt}.`
      : `Se não comparecer, você não tem multa — só perde o crédito deste treino.`
    let aviso = '', pode = true
    if (diffHoras <= 3) {
      pode = false
      aviso = `Faltam ${faltaTxt} para o treino. Com menos de 3h o cancelamento não é permitido em nenhum caso. ${consequencia}`
    } else if (diffHoras <= 12 && item.tipo==='ct' && temPlanoProAtivo(clientePlanos)) {
      // Coach CT Pro (qualquer um dos 3 planos, inclusive App PRO): no CT cancela
      // livre até 3h antes em QUALQUER treino — mesmo agendado com crédito do app.
      aviso = `Faltam ${faltaTxt} para o treino. Como você tem o Coach CT Pro, o cancelamento é liberado até 3h antes — seu crédito volta integralmente.`
    } else if (diffHoras <= 12) {
      aviso = `Faltam ${faltaTxt}. Verificando fila de espera...`
    } else {
      aviso = `Faltam ${faltaTxt} para o treino. Cancelamento liberado — seu crédito volta integralmente.`
    }
    if (pode && diffHoras <= 12 && !(item.tipo==='ct' && temPlanoProAtivo(clientePlanos))) {
      let temFila = false
      if (item.tipo==='ct') {
        // Fila DESTE horário — não basta haver fila em qualquer horário do dia
        // (bug antigo: filtrava só data+unidade e liberava cancelamento tardio).
        const {data:n} = await supabase.rpc('fila_aguardando_qtd',{p_unidade_id:item.original.unidade_id,p_data:item.data,p_horario:item.original.horario})
        temFila = Number(n||0)>0
      } else {
        const {data:n} = await supabase.rpc('fila_aguardando_qtd',{p_ocorrencia_id:item.original.club_ocorrencias?.id})
        temFila = Number(n||0)>0
      }
      if (!temFila) {
        pode = false
        aviso = `Faltam ${faltaTxt}. Entre 3h e 12h o cancelamento só é permitido se houver alguém na fila de espera para este horário — e não há ninguém. Por isso não é possível cancelar agora. ${consequencia}`
      } else {
        aviso = `Faltam ${faltaTxt}. Nessa faixa (3h–12h) o cancelamento só é liberado se houver alguém na fila de espera — e há. Você pode cancelar; o crédito volta e a vaga passa para o próximo da fila.`
      }
    }
    // Fora do prazo gratuito: se a taxa estiver ativa e o banco liberar, abre a oferta
    // de cancelar pagando no lugar do aviso de bloqueio. Qualquer falha → modal de sempre.
    if (!pode && taxaInfo?.ativo) {
      try {
        const { data: t } = await supabase.rpc('taxa_cancelamento_cliente', { p_tipo: item.tipo, p_id: item.id })
        if (t?.pode) {
          abrirModalTaxa({ acao:'cancelar', item, valor: Number(t.valor), pro: item.tipo==='ct' && temPlanoProAtivo(clientePlanos) })
          return
        }
      } catch {}
    }
    setModalCancelar({...item, pode, aviso}); setErroCancelar('')
  }

  // ───────────────────────────────────────────────────────────────────────────
  // TAXA FORA DO PRAZO — cancelar/trocar pagando
  // A tela só pergunta ao banco e manda pagar em /api/taxa-flex/pagar, que cobra
  // e SÓ ENTÃO cancela/troca (e estorna se a ação falhar depois de cobrar).
  // ───────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!cliente?.id) return
    let vivo = true
    ;(async () => {
      try {
        const { data, error } = await supabase.rpc('taxa_flex_info')
        if (vivo) setTaxaInfo(error ? null : data)
      } catch { if (vivo) setTaxaInfo(null) }
    })()
    return () => { vivo = false }
  }, [cliente?.id])

  useEffect(() => {
    if (!taxaInfo?.ativo) { setTrocaTaxaInfo({}); return }
    // Só pergunta pelas reservas em que a troca gratuita está travada por um
    // motivo que a taxa destrava (origem lotada ou já trocou uma vez).
    const alvos = Object.entries(trocaInfo).filter(([,v]:any) => !v?.pode && ['ORIGEM_LOTADA','JA_TROCOU'].includes(v?.motivo))
    if (alvos.length===0) { setTrocaTaxaInfo({}); return }
    let vivo = true
    ;(async () => {
      const res = await Promise.all(alvos.map(async ([chave, v]:any) => {
        try {
          const i = chave.indexOf('-')
          const { data, error } = await supabase.rpc('opcoes_troca_taxa_cliente', { p_tipo: chave.slice(0,i), p_id: chave.slice(i+1) })
          return error || !data?.pode ? null : ([chave, { ...data, motivoTroca: v.motivo }] as const)
        } catch { return null }
      }))
      if (!vivo) return
      const mapa: Record<string, any> = {}
      for (const r of res) if (r) mapa[r[0]] = r[1]
      setTrocaTaxaInfo(mapa)
    })()
    return () => { vivo = false }
  }, [trocaInfo, taxaInfo?.ativo])

  const reais = (v:any) => `R$ ${Number(v||0).toFixed(2).replace('.',',')}`

  function abrirModalTaxa(m: any) {
    setModalTaxa(m)
    setTaxaErro(''); setTaxaFeita(null); setTaxaPrecisaCadastro(false)
    setTaxaOutroCartao(false); setTaxaSalvar(true)
    setTaxaCartao({ numero:'', nome:'', validade:'', cvv:'' })
    const unica = (m.info?.opcoes||[]).length===1 ? m.info.opcoes[0] : null
    setTaxaOpcao(unica)
    setTaxaPos(unica?.exige_posicao ? (unica.posicoes_livres?.[0]||'') : '')
  }

  async function pagarTaxa() {
    if (!modalTaxa || taxaPagando) return
    const { acao, item } = modalTaxa
    if (acao==='trocar' && (!taxaOpcao || (taxaOpcao.exige_posicao && !taxaPos))) return
    setTaxaPagando(true); setTaxaErro(''); setTaxaPrecisaCadastro(false)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.access_token) { setTaxaErro('Sessão expirada. Faça login novamente.'); return }
      const headers = { 'Content-Type':'application/json', 'Authorization':`Bearer ${session.access_token}` }

      const temSalvo = !!(cliente?.pagarme_card_id && cliente?.pagarme_card_last4)
      let cartao: any = null
      if (!temSalvo || taxaOutroCartao) {
        const numero = taxaCartao.numero.replace(/\D/g,'')
        const val = taxaCartao.validade.replace(/\D/g,'')
        const mes = val.slice(0,2), ano = val.length>=4 ? `20${val.slice(2,4)}` : ''
        if (numero.length<13 || !taxaCartao.nome.trim() || !(Number(mes)>=1 && Number(mes)<=12) || !ano || taxaCartao.cvv.length<3) {
          setTaxaErro('Dados do cartão inválidos. Confira e tente de novo.'); return
        }
        if (taxaSalvar) {
          // Salva pelo fluxo de sempre (valida o cartão e passa a ser o cartão do cadastro)
          const r = await fetch('/api/cliente/cadastrar-cartao', { method:'POST', headers,
            body: JSON.stringify({ numero, nome: taxaCartao.nome.trim(), cvv: taxaCartao.cvv, mes, ano }) })
          const d = await r.json().catch(()=>({}))
          if (!r.ok) {
            setTaxaErro(d.error || 'Cartão recusado. Nada mudou na sua reserva. Tente outro cartão.')
            if (d.precisa_cpf || d.precisa_telefone) setTaxaPrecisaCadastro(true)
            return
          }
          setCliente((c:any) => ({ ...c, pagarme_card_id: c?.pagarme_card_id || 'salvo', pagarme_card_last4: d.cartao?.last4, pagarme_card_brand: d.cartao?.brand }))
          setTaxaOutroCartao(false)
        } else {
          cartao = { numero, nome: taxaCartao.nome.trim(), mes, ano, cvv: taxaCartao.cvv }
        }
      }

      const res = await fetch('/api/taxa-flex/pagar', { method:'POST', headers, body: JSON.stringify({
        acao, tipo: item.tipo, id: item.id,
        destino: acao==='trocar' ? (item.tipo==='ct' ? taxaOpcao.horario : taxaOpcao.ocorrencia_id) : undefined,
        posicao: acao==='trocar' && taxaOpcao.exige_posicao ? (taxaPos||null) : null,
        cartao,
      }) })
      const data = await res.json().catch(()=>({}))
      if (!res.ok) {
        setTaxaErro(data.error || 'Não foi possível concluir agora. Tente de novo.')
        if (data.precisa_cadastro) setTaxaPrecisaCadastro(true)
        if (data.precisa_cartao) setTaxaOutroCartao(true)
        return
      }
      if (acao==='cancelar') { setModalTaxa(null) }
      else setTaxaFeita({ de: item.horario, para: taxaOpcao.horario, tipo: item.tipo, tipoAula: taxaOpcao.tipo })
      await loadDados()
    } catch {
      setTaxaErro('Não foi possível concluir agora. Tente de novo.')
    } finally {
      setTaxaPagando(false)
    }
  }

  async function confirmarCancelamento() {
    if (!modalCancelar?.pode) return
    setCancelando(true); setErroCancelar('')
    let error:any = null
    if (modalCancelar.tipo==='ct') {
      const {error:e} = await supabase.from('agendamentos').update({status:'cancelado',cancelado_em:new Date().toISOString(),motivo_cancelamento:'Cancelado pelo cliente'}).eq('id',modalCancelar.id)
      error=e
    } else {
      const {error:e} = await supabase.from('club_reservas').update({status:'cancelado',cancelado_em:new Date().toISOString(),cancelado_via:'site_cliente'}).eq('id',modalCancelar.id)
      error=e
    }
    if (error) { setErroCancelar('Erro ao cancelar. Tente novamente.'); setCancelando(false); return }
    setModalCancelar(null); setCancelando(false); await loadDados()
  }

  // ───────────────────────────────────────────────────────────────────────────
  // TROCA DE HORÁRIO PELO CLIENTE
  //
  // Regra: só se a aula RESERVADA não estiver lotada, e só pro horário vizinho
  // (um pra frente ou um pra trás) do mesmo dia e unidade, com vaga. Uma troca
  // por reserva. NÃO é cancelamento — crédito, fila e multa não são tocados.
  //
  // Quem decide tudo isso é o banco (opcoes_troca_cliente). A tela só pergunta.
  // Se a RPC falhar por qualquer motivo, o mapa fica vazio, o botão não aparece
  // e a página segue funcionando exatamente como antes.
  // ───────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    // Conta do ClassPass: a troca não vale pra eles (nunca usaram) e, com dezenas de
    // reservas abertas, essa checagem item a item sobrecarregava o banco.
    if (cliente?.is_classpass) { setTrocaInfo({}); return }
    const itens = [
      ...agendamentos.filter((a:any) => ['agendado','confirmado'].includes(a.status))
        .map((a:any) => ({ chave:`ct-${a.id}`,   tipo:'ct',   id:a.id })),
      ...clubReservas.filter((r:any) => r.status==='reservado')
        .map((r:any) => ({ chave:`club-${r.id}`, tipo:'club', id:r.id })),
    ]
    if (itens.length===0) { setTrocaInfo({}); return }
    let vivo = true
    ;(async () => {
      const res = await Promise.all(itens.map(async it => {
        try {
          const { data, error } = await supabase.rpc('opcoes_troca_cliente', { p_tipo: it.tipo, p_id: it.id })
          return error ? null : ([it.chave, data] as const)
        } catch { return null }
      }))
      if (!vivo) return
      const mapa: Record<string, any> = {}
      for (const r of res) if (r && r[1]) mapa[r[0]] = r[1]
      setTrocaInfo(mapa)
    })()
    return () => { vivo = false }
  }, [agendamentos, clubReservas, cliente?.is_classpass])

  function abrirModalTroca(item: any, info: any) {
    setModalTroca({ item, info })
    setErroTroca(''); setTrocaFeita(null)
    const unica = (info?.opcoes||[]).length===1 ? info.opcoes[0] : null
    setOpcaoTroca(unica)
    setPosTroca(unica?.exige_posicao ? (unica.posicoes_livres?.[0]||'') : '')
  }

  function selecionarOpcaoTroca(op: any) {
    setOpcaoTroca(op); setErroTroca('')
    setPosTroca(op.exige_posicao ? (op.posicoes_livres?.[0]||'') : '')
  }

  function traduzErroTroca(m: string) {
    if (m.includes('ORIGEM_LOTADA'))       return 'Sua aula está lotada — nessa situação a troca não é liberada.'
    if (m.includes('DESTINO_LOTADO'))      return 'Esse horário acabou de lotar. Volte e escolha outro.'
    if (m.includes('DESTINO_JA_COMECOU'))  return 'Esse horário já começou. Não dá mais pra ir pra ele.'
    if (m.includes('NAO_E_VIZINHO') || m.includes('LONGE_DEMAIS'))
                                           return 'Só dá pra trocar por um horário logo antes ou logo depois do seu.'
    if (m.includes('JA_TROCOU'))           return 'Essa reserva já foi trocada uma vez.'
    if (m.includes('JA_FEZ_CHECKIN'))      return 'Você já fez check-in nessa aula.'
    if (m.includes('POSICAO_OCUPADA'))     return 'Essa posição acabou de ser ocupada. Escolha outra.'
    if (m.includes('POSICAO_BLOQUEADA') || m.includes('POSICAO_INVALIDA'))
                                           return 'Essa posição não está disponível. Escolha outra.'
    if (m.includes('JA_TEM_NESSE_HORARIO') || m.includes('JA_TEM_NESSA_AULA'))
                                           return 'Você já tem uma reserva nesse horário.'
    if (m.includes('RESERVA_APP_PARCEIRO')) return 'Reserva feita pelo app do parceiro não pode ser trocada por aqui.'
    if (m.includes('STATUS_INVALIDO'))     return 'Essa reserva não está mais ativa.'
    return 'Não foi possível trocar agora. Tente de novo.'
  }

  async function confirmarTroca() {
    if (!modalTroca || !opcaoTroca) return
    setTrocando(true); setErroTroca('')
    const item = modalTroca.item
    let error:any = null
    if (item.tipo==='ct') {
      const {error:e} = await supabase.rpc('trocar_horario_ct_cliente', {
        p_agendamento_id: item.id,
        p_novo_horario:   opcaoTroca.horario,
      })
      error = e
    } else {
      const {error:e} = await supabase.rpc('trocar_aula_club_cliente', {
        p_reserva_id:            item.id,
        p_destino_ocorrencia_id: opcaoTroca.ocorrencia_id,
        p_nova_posicao:          opcaoTroca.exige_posicao ? (posTroca||null) : null,
      })
      error = e
    }
    setTrocando(false)
    if (error) { setErroTroca(traduzErroTroca(error.message||'')); return }
    setTrocaFeita({ de: item.horario, para: opcaoTroca.horario, tipo: item.tipo, tipoAula: opcaoTroca.tipo })
    await loadDados()
  }

  async function sairDaFila() {
    if (!modalSairFila) return
    setSaindoFila(true)
    const {error} = await supabase.from('fila_espera').delete().eq('id',modalSairFila.id)
    if (!error) { setModalSairFila(null); await loadDados() }
    setSaindoFila(false)
  }

  async function sair() { await supabase.auth.signOut(); window.location.href='/' }
  function formatarValor(v:number) { return `R$ ${Number(v).toFixed(2).replace('.',',')}` }
  function formatarData(d:string)  { return new Date(d+'T12:00:00').toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit',year:'numeric'}) }
  function labelPagamento(f:string) { return f==='cartao_credito'?'Cartão de crédito':f==='cartao_debito'?'Cartão de débito':f==='pix'?'PIX':f==='dinheiro'?'Dinheiro':f==='cortesia'?'Cortesia':f }

  if (loading||loadingData) return (
    <div style={{minHeight:'100vh',background:'#080808',display:'flex',alignItems:'center',justifyContent:'center'}}>
      <div style={{width:32,height:32,border:`4px solid ${ACCENT}`,borderTopColor:'transparent',borderRadius:'50%',animation:'spin 0.8s linear infinite'}}/>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  )

  const temPlanoAtivo       = clientePlanos.length>0
  const estaBloqueado       = !!cliente?.bloqueado
  const temCobrancaPendente = cobrancasPendentes.length>0
  const historicoExibido    = verTodosHistorico ? feedHistorico : feedHistorico.slice(0,5)

  // Agrupa os planos parceiros por unidade (para o bloco de ativação visível)
  const gruposParceiros = planosDisponiveis.reduce((acc:any[],p:any)=>{
    const uid=p.unidade_id
    if(!acc.find((g:any)=>g.uid===uid)) acc.push({uid,nome:p.unidades?.nome,tipo:p.unidades?.tipo,planos:[]})
    acc.find((g:any)=>g.uid===uid).planos.push(p)
    return acc
  },[])

  const statusConfig: Record<string,{label:string;cor:string}> = {
    agendado:   {label:'Agendado',   cor:CYAN},
    confirmado: {label:'Confirmado', cor:'#aaff00'},
    reservado:  {label:'Reservado',  cor:VERDE},
    realizado:  {label:'Realizado',  cor:'#666'},
    falta:      {label:'Falta',      cor:'#ff8c00'},
    cancelado:  {label:'Cancelado',  cor:'#ff6b6b'},
  }

  // ── Apoio às abas (redesign 05/11/2026) — só apresentação ──
  const DIAS = ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb']
  const secLabel: React.CSSProperties = {fontSize:11,color:'#aaa',fontWeight:700,letterSpacing:2,textTransform:'uppercase'}
  const hojeStr   = dataLocalStr(agora)
  const amanhaStr = dataLocalStr(new Date(agora.getFullYear(),agora.getMonth(),agora.getDate()+1))

  // Plano "encerrado" = sem saldo agora e sem renovação no mês que vem (avulso,
  // pacote, plano vencido). Plano mensal esgotado continua em "ativos".
  const planoEncerrado = (plano:string, info:any) => Number(info?.disponivel)===0 && !(Number(saldoProximo[plano]?.total)>0)
  const labelPlano = (plano:string, info:any) => (plano==='avulso' && info?.nome_pacote) ? info.nome_pacote : parsePlanoKey(plano).label
  const planosAtivosLista     = Object.entries(saldoAtual).filter(([p,i]:any)=>!planoEncerrado(p,i))
  const planosEncerradosLista = Object.entries(saldoAtual).filter(([p,i]:any)=>planoEncerrado(p,i))

  const tituloTreino = (item:any) => item.tipo==='club' ? (item.tipoAula ? tipoAulaLabel(item.tipoAula) : 'Aula') : 'Coach CT'
  const botaoCalendario = (item:any) => (
    <CalendarioBotao cal={calendario} treino={{
      id: item.id, tipo: item.tipo, data: item.data, horario: item.horario,
      titulo: tituloTreino(item), unidadeNome: item.unidadeNome,
      duracaoMin: item.original?.club_ocorrencias?.club_aulas?.duracao_min ?? null,
    }}/>
  )
  const quandoTreino = (data:string) => data===hojeStr ? 'hoje' : data===amanhaStr ? 'amanhã' : ''

  // Próximo treino em destaque; os demais + a fila de espera numa lista curta.
  const LIMITE_FUTURO = 3
  const proximoTreino = feedFuturoExibido[0] || null
  const restoFuturo = [
    ...feedFuturoExibido.slice(1).map(item => ({kind:'ag' as const, key:`${item.tipo}-${item.id}`, ord:`${item.data}T${item.horario}`, item, f:null as any})),
    ...filas.map((f:any) => ({kind:'fila' as const, key:`fila-${f.id}`, ord:`${f.data}T${(f.horario||'').slice(0,5)}`, item:null as any, f})),
  ].sort((a,b)=>a.ord.localeCompare(b.ord))
  const mostrarTodoFuturo = verTodosFuturo || !!cliente?.is_classpass
  const restoExibido = mostrarTodoFuturo ? restoFuturo : restoFuturo.slice(0, LIMITE_FUTURO)

  const chipsDoTreino = (item:any) => {
    const isClub = item.tipo==='club'
    const d = new Date(item.data+'T12:00:00')
    const isProxMes = d.getMonth()!==agora.getMonth()||d.getFullYear()!==agora.getFullYear()
    const chip = (cor:string, txt:any, mono=false) => (
      <span style={{fontSize:10.5,color:cor,background:`${cor}15`,padding:'2px 8px',borderRadius:20,fontWeight:600,fontFamily:mono?"'DM Mono', monospace":undefined}}>{txt}</span>
    )
    return (
      <div style={{display:'flex',gap:6,alignItems:'center',flexWrap:'wrap'}}>
        {item.tipoCredito && (()=>{ const {label,icon}=parsePlanoKey(item.tipoCredito); return (
          <span style={{fontSize:10.5,color:'#999',background:'#1a1a1a',padding:'2px 8px',borderRadius:20,border:'1px solid #2a2a2a'}}>{icon} {label}</span>
        )})()}
        {numeroTreino.get(item.id) && chip(ACCENT, numeroTreino.get(item.id), true)}
        {isClub && item.posicao && chip(VERDE, item.posicao, true)}
        {!isClub && item.original?.coaches?.nome && chip(VERDE, `Coach ${item.original.coaches.nome}`)}
        {isProxMes && chip(AMARELO, `crédito ${MESES[d.getMonth()]}`)}
      </div>
    )
  }
  const nomeClassPass = (item:any) => cliente?.is_classpass && item.tipo==='club' ? (
    <div style={{fontSize:13,color:'#ddd',marginTop:4,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>
      {item.original?.classpass_nome || <span style={{color:'#555'}}>Sem nome</span>}
      {item.original?.classpass_reserva_id && (
        <span style={{fontSize:11,color:'#555',fontFamily:"'DM Mono', monospace",marginLeft:6}}>{item.original.classpass_reserva_id}</span>
      )}
    </div>
  ) : null
  const botoesTreino = (item:any, grande=false) => {
    const podeCancelar = ['agendado','confirmado','reservado'].includes(item.status)
    // Aula sem cancelamento: nem troca grátis nem troca paga (o banco também barra)
    const semCancel = item.tipo === 'club' && !!item.original?.club_ocorrencias?.sem_cancelamento
    const infoTroca = semCancel ? null : trocaInfo[`${item.tipo}-${item.id}`]
    // Troca paga: só quando a gratuita não está disponível e a taxa destrava
    const infoTaxa = !semCancel && !infoTroca?.pode ? trocaTaxaInfo[`${item.tipo}-${item.id}`] : null
    if (!podeCancelar && !infoTroca?.pode && !infoTaxa?.pode) return null
    const b: React.CSSProperties = {flex:1,background:'transparent',borderRadius:10,padding:grande?'0.6rem':'0.45rem',fontSize:grande?13:12,fontWeight:600,cursor:'pointer',fontFamily:"'DM Sans', sans-serif"}
    return (
      <div style={{display:'flex',gap:8,marginTop:grande?14:10}}>
        {infoTroca?.pode && <button onClick={()=>abrirModalTroca(item,infoTroca)} style={{...b,border:`1px solid ${CYAN}55`,color:CYAN}}>⇄ Trocar horário</button>}
        {infoTaxa?.pode && (
          <button onClick={()=>abrirModalTaxa({acao:'trocar',item,info:infoTaxa,valor:Number(infoTaxa.valor),motivoTroca:infoTaxa.motivoTroca})} style={{...b,border:`1px solid ${CYAN}55`,color:CYAN}}>
            ⇄ Trocar horário <span style={{marginLeft:4,background:`${AMARELO}22`,color:AMARELO,fontSize:11,padding:'1px 7px',borderRadius:20,fontWeight:700}}>{reais(infoTaxa.valor)}</span>
          </button>
        )}
        {podeCancelar && <button onClick={()=>abrirModalCancelar(item)} style={{...b,border:'1px solid #333',color:'#bbb'}}>Cancelar</button>}
      </div>
    )
  }
  const dataMini = (data:string, cor='#fff') => {
    const d = new Date(data+'T12:00:00')
    return (
      <div style={{flexShrink:0,textAlign:'center',width:38}}>
        <div style={{fontSize:9,color:cor==='#fff'?'#666':cor,fontWeight:700,letterSpacing:1,textTransform:'uppercase'}}>{DIAS[d.getDay()]}</div>
        <div style={{fontFamily:"'Bebas Neue', sans-serif",fontSize:22,color:cor,lineHeight:1}}>{d.getDate()}</div>
      </div>
    )
  }

  // Card de plano (igual ao de antes; só mudou de lugar).
  const cardPlano = ([plano,info]:any) => {
    const icon=parsePlanoKey(plano).icon
    const label=labelPlano(plano,info)
    const restante=info.disponivel; const total=info.total
    const pct=total>0?Math.round((restante/total)*100):0
    const cor=restante===0?'#333':plano.startsWith('coach_ct_pro')?AMARELO:plano.startsWith('avulso')||plano.startsWith('credito')?CYAN:ACCENT
    const saldoProx=saldoProximo[plano]
    return (
      <div key={plano} onClick={()=>alternarTreinosPlano(plano,info)} style={{background:'#111',border:`1px solid ${restante===0?'#1a1a1a':cor+'22'}`,borderRadius:12,padding:'1rem',cursor:'pointer'}}>
        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:'0.65rem'}}>
          <div style={{display:'flex',alignItems:'center',gap:8}}>
            <span style={{fontSize:16}}>{icon}</span>
            <span style={{fontSize:13,fontWeight:600,color:restante===0?'#666':'#ddd'}}>{label}</span>
          </div>
          <div style={{textAlign:'right'}}>
            <span style={{fontFamily:"'Bebas Neue', sans-serif",fontSize:22,color:restante===0?'#555':cor,lineHeight:1}}>{restante}</span>
            <span style={{fontSize:12,color:'#555'}}> / {total}</span>
          </div>
        </div>
        <div style={{height:3,background:'#1a1a1a',borderRadius:2,overflow:'hidden',marginBottom:6}}>
          <div style={{height:'100%',borderRadius:2,background:restante===0?'#222':cor,width:`${pct}%`,transition:'width .3s'}}/>
        </div>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}>
          <span style={{fontSize:11,color:'#666'}}>{restante===0?`Esgotado em ${nomeMesAtual}`:`${restante} restante${restante!==1?'s':''} em ${nomeMesAtual}`}</span>
          {saldoProx?.disponivel>0 && <span style={{fontSize:11,color:'#777'}}>{saldoProx.disponivel} em {nomeMesProximo} →</span>}
        </div>
        <div style={{fontSize:11,color:'#888',marginTop:8}}>{planoAberto===plano?'▴ Ocultar treinos':'▾ Ver treinos feitos com este plano'}</div>
        {planoAberto===plano && (() => {
          const rs = treinosPlano[plano]
          const caixa = {marginTop:10,paddingTop:10,borderTop:'1px solid #1e1e1e'}
          if (!rs || rs==='carregando') return <div style={{...caixa,fontSize:12,color:'#555'}}>Carregando...</div>
          if (rs.length===0) return <div style={{...caixa,fontSize:12,color:'#555'}}>Nenhum treino feito com este plano ainda.</div>
          const porMes: Record<string,any[]> = {}
          for (const r of rs) (porMes[(r.data||'').slice(0,7)] ||= []).push(r)
          return (
            <div style={{...caixa,maxHeight:320,overflowY:'auto',display:'flex',flexDirection:'column',gap:12}}>
              {Object.entries(porMes).map(([ym,itens]) => {
                const [ano,mes] = ym.split('-')
                const presentes = itens.filter(r=>r.status==='realizado'||r.status==='presente').length
                const faltas = itens.filter(r=>r.status==='falta').length
                return (
                  <div key={ym}>
                    <div style={{fontSize:12,fontWeight:600,color:'#ddd',marginBottom:4}}>
                      {MESES[Number(mes)-1]} {ano}
                      <span style={{fontWeight:400,color:'#555'}}> · {presentes} presença{presentes!==1?'s':''}{faltas>0?` · ${faltas} falta${faltas!==1?'s':''}`:''}</span>
                    </div>
                    <div style={{display:'flex',flexDirection:'column',gap:3,paddingLeft:8,borderLeft:`2px solid ${cor}33`}}>
                      {itens.map(r => {
                        const st = r.status==='realizado'||r.status==='presente' ? {t:'Presente',c:VERDE}
                          : r.status==='falta' ? {t:'Falta',c:'#ff5555'}
                          : {t:'Agendado',c:'#5dade2'}
                        return (
                          <div key={r.id} style={{fontSize:12,color:'#999'}}>
                            <DiaSemana data={r.data}/> {r.data?.split('-').reverse().join('/')} · {r.horario}{r.detalhe?` · ${r.detalhe}`:''} · <span style={{color:st.c,fontWeight:600}}>{st.t}</span>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>
          )
        })()}
      </div>
    )
  }

  return (
    <div style={{minHeight:'100vh',background:'#080808',fontFamily:"'DM Sans', sans-serif",color:'#f0f0f0'}}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Bebas+Neue&family=DM+Sans:wght@300;400;500;600&family=DM+Mono:wght@400;500&display=swap');
        *{box-sizing:border-box;margin:0;padding:0;}
        .contrato-scroll::-webkit-scrollbar{width:4px}
        .contrato-scroll::-webkit-scrollbar-track{background:#1a1a1a}
        .contrato-scroll::-webkit-scrollbar-thumb{background:#444;border-radius:2px}
        @keyframes fadeIn{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:translateY(0)}}
        @keyframes pulse{0%,100%{opacity:1}50%{opacity:.6}}
        input:focus{outline:none;border-color:${ACCENT} !important;}
      `}</style>
      <SiteHeader/>

      <div style={{maxWidth:680,margin:'0 auto',padding:'6rem 1.25rem 4rem'}}>

        {/* ── HEADER ── */}
        <div style={{marginBottom:'1.75rem'}}>
          <div style={{fontFamily:"'Bebas Neue', sans-serif",fontSize:30,color:'#fff',letterSpacing:1}}>
            Olá, {perfil?.nome?.split(' ')[0]}! 👋
          </div>
          <div style={{fontSize:13,color:'#555',marginTop:3}}>Área do aluno</div>
        </div>

        <PopupSuspensaoChargeback cliente={cliente} cobrancas={cobrancasPendentes} />

        {/* ── BANNER BLOQUEIO ── */}
        {estaBloqueado && (
          temCobrancaPendente ? (
            <div style={{background:'#150000',border:'1.5px solid #ff444455',borderRadius:14,padding:'1.25rem',marginBottom:'1.5rem',animation:'fadeIn .2s ease'}}>
              <div style={{display:'flex',gap:12,alignItems:'flex-start'}}>
                <span style={{fontSize:22,flexShrink:0}}>🔒</span>
                <div style={{flex:1}}>
                  <div style={{fontFamily:"'Bebas Neue', sans-serif",fontSize:18,color:'#ff6b6b',letterSpacing:1,marginBottom:6}}>CONTA BLOQUEADA — PAGAMENTO PENDENTE</div>
                  <div style={{fontSize:13,color:'#ffaaaa',lineHeight:1.6,marginBottom:'1rem'}}>{cliente.motivo_bloqueio||'Há uma cobrança pendente. Novos agendamentos estão suspensos.'}</div>
                  {cobrancasPendentes.map((c:any)=>(
                    <div key={c.id} style={{background:'#0a0000',border:'1px solid #ff444433',borderRadius:8,padding:'0.65rem 1rem',display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:8}}>
                      <div style={{fontSize:12,color:'#ff9999',fontWeight:600}}>{c.motivo||'Multa pendente'}</div>
                      <div style={{fontFamily:"'Bebas Neue', sans-serif",fontSize:18,color:'#ff6b6b'}}>R$ {Number(c.valor).toFixed(2).replace('.',',')}</div>
                    </div>
                  ))}
                  <button onClick={()=>router.push('/cadastrar-cartao')} style={{width:'100%',background:'#cc0000',color:'#fff',border:'none',borderRadius:10,padding:'0.75rem',fontWeight:700,fontSize:14,cursor:'pointer',fontFamily:"'DM Sans', sans-serif"}}>
                    💳 Atualizar cartão e regularizar →
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div style={{background:'#120d00',border:'1.5px solid #ffaa0055',borderRadius:14,padding:'1.25rem',marginBottom:'1.5rem',animation:'fadeIn .2s ease'}}>
              <div style={{display:'flex',gap:12,alignItems:'flex-start'}}>
                <span style={{fontSize:22,flexShrink:0,animation:'pulse 2s ease infinite'}}>⚠️</span>
                <div style={{flex:1}}>
                  <div style={{fontFamily:"'Bebas Neue', sans-serif",fontSize:18,color:AMARELO,letterSpacing:1,marginBottom:4}}>REGULARIZE PARA LIBERAR</div>
                  <div style={{fontSize:13,color:'#ffddaa',lineHeight:1.6,marginBottom:'1rem'}}>{cliente.motivo_bloqueio||'Há uma multa de falta a regularizar. Cadastre ou atualize seu cartão para acertar o pagamento e liberar sua conta.'}</div>
                  <button onClick={()=>router.push('/cadastrar-cartao')} style={{width:'100%',background:AMARELO,color:'#000',border:'none',borderRadius:10,padding:'0.75rem',fontWeight:700,fontSize:14,cursor:'pointer',fontFamily:"'DM Sans', sans-serif"}}>
                    💳 Cadastrar/atualizar cartão e regularizar →
                  </button>
                </div>
              </div>
            </div>
          )
        )}

        {/* ══════════════════════════════════════════
            AVISOS IMPORTANTES
            O topo da página é reservado a comunicado — o que a pessoa precisa
            saber AGORA. Tarefa já cumprida (rosto cadastrado) não mora aqui.
        ══════════════════════════════════════════ */}
        {creditosExtras.filter(ce => ce.status.mostra_aviso && ce.status.aviso).map(ce => (
          <div key={`aviso-${ce.unidadeId}`} style={{background:'#120d00',border:`1.5px solid ${AMARELO}55`,borderRadius:14,padding:'1.25rem',marginBottom:'1.5rem',animation:'fadeIn .2s ease'}}>
            <div style={{display:'flex',gap:12,alignItems:'flex-start'}}>
              <span style={{fontSize:22,flexShrink:0}}>📣</span>
              <div style={{flex:1,minWidth:0}}>
                <div style={{fontFamily:"'Bebas Neue', sans-serif",fontSize:18,color:AMARELO,letterSpacing:1,marginBottom:6}}>
                  AVISO IMPORTANTE · {ce.unidadeNome}
                </div>
                {/* pre-line preserva os parágrafos do texto escrito no admin */}
                <div style={{fontSize:13.5,color:'#ffddaa',lineHeight:1.7,whiteSpace:'pre-line'}}>{ce.status.aviso}</div>
              </div>
            </div>
          </div>
        ))}

        {/* (10/12) Convite de foto do Check-in Express no topo REMOVIDO:
            reconhecimento facial desligado; o site não pede foto. */}

        {/* Coach escolhido ficou ausente — cliente escolhe outro ou deixa sem coach */}
        <AvisoCoachAusente agendamentos={agendamentos} onResolvido={loadDados} />

        {/* ── ABAS ── */}
        <div style={{display:'flex',gap:4,background:'#141414',border:'1px solid #1e1e1e',borderRadius:12,padding:4,marginBottom:'1.5rem',position:'sticky',top:72,zIndex:5}}>
          {([['inicio','Início'],['planos','Meus planos'],['historico','Histórico'],['perfil','Perfil']] as const).map(([k,l])=>(
            <button key={k} onClick={()=>irParaAba(k)} style={{flex:1,background:aba===k?ACCENT:'transparent',color:aba===k?'#fff':'#999',border:'none',borderRadius:9,padding:'0.55rem 0.25rem',fontSize:12.5,fontWeight:600,cursor:'pointer',fontFamily:"'DM Sans', sans-serif",whiteSpace:'nowrap'}}>
              {l}
            </button>
          ))}
        </div>

        {/* ══════════════════════════════════════════
            ABA INÍCIO — próximo treino, saldo, atalhos e ofertas
        ══════════════════════════════════════════ */}
        {aba==='inicio' && (<>
          {/* Retrospectiva em destaque, antes de tudo — o banco decide quem vê */}
          <RetrospectivaCard soDestaque />

          <div style={{marginBottom:'1.75rem'}}>
            <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:'0.75rem'}}>
              <div style={secLabel}>Próximos treinos</div>
              {feedFuturo.length>0 && <div style={{fontSize:12,color:'#666'}}>{feedFuturo.length} agendado{feedFuturo.length!==1?'s':''}</div>}
            </div>

            <CalendarioTopo cal={calendario}/>

            {cliente?.is_classpass && feedFuturo.length>0 && (
              <div style={{marginBottom:'0.85rem'}}>
                <input value={buscaClassPass} onChange={e=>setBuscaClassPass(e.target.value)}
                  placeholder="🔍 Buscar por nome do cliente ou Reservation ID" autoComplete="off" spellCheck={false}
                  style={{width:'100%',background:'#111',border:'1px solid #2a2a2a',borderRadius:10,padding:'0.75rem 1rem',color:'#fff',fontSize:14,fontFamily:"'DM Sans', sans-serif"}}/>
                {termoBusca && feedFuturoExibido.length===0 && (
                  <div style={{fontSize:12,color:'#555',marginTop:8}}>Nenhum agendamento encontrado para essa busca.</div>
                )}
              </div>
            )}

            {feedFuturo.length===0 && (
              <div style={{background:'#111',border:'1px solid #1e1e1e',borderRadius:14,padding:'1.75rem',textAlign:'center'}}>
                <div style={{fontSize:28,marginBottom:8}}>🏋️</div>
                <div style={{fontSize:14,color:'#666'}}>Nenhum treino agendado</div>
              </div>
            )}

            {/* Próximo treino — em destaque */}
            {proximoTreino && (()=>{
              const item = proximoTreino
              const d = new Date(item.data+'T12:00:00')
              const sc = statusConfig[item.status]||{label:item.status,cor:'#888'}
              const quando = quandoTreino(item.data)
              return (
                <div style={{background:'#111',border:`1px solid ${ACCENT}55`,borderRadius:14,padding:'1rem 1.1rem'}}>
                  <div style={{display:'flex',alignItems:'flex-start',justifyContent:'space-between',gap:10}}>
                    <div>
                      <div style={{fontFamily:"'Bebas Neue', sans-serif",fontSize:34,color:'#fff',lineHeight:1}}>{item.horario}</div>
                      <div style={{fontSize:12,color:'#888',marginTop:3}}>
                        {DIAS[d.getDay()]}, {d.getDate()} {d.toLocaleDateString('pt-BR',{month:'short'}).replace('.','')}{quando?` · ${quando}`:''}
                      </div>
                    </div>
                    <div style={{fontSize:11,fontWeight:700,color:sc.cor,textTransform:'uppercase'}}>{sc.label}</div>
                  </div>
                  <div style={{fontSize:15,fontWeight:600,color:'#fff',margin:'10px 0 6px'}}>{tituloTreino(item)} · {item.unidadeNome}</div>
                  {nomeClassPass(item)}
                  {chipsDoTreino(item)}
                  {botoesTreino(item, true)}
                  {botaoCalendario(item)}
                </div>
              )
            })()}

            {/* Demais treinos e fila de espera — lista curta; toque abre as ações */}
            {restoExibido.length>0 && (
              <div style={{background:'#111',border:'1px solid #1e1e1e',borderRadius:14,padding:'0.15rem 1rem',marginTop:8}}>
                {restoExibido.map((r,i) => {
                  const aberto = itemAberto===r.key
                  const linha: React.CSSProperties = {borderTop:i?'1px solid #1e1e1e':'none',padding:'0.7rem 0'}
                  if (r.kind==='fila') {
                    const f = r.f
                    return (
                      <div key={r.key} style={linha}>
                        <div onClick={()=>setItemAberto(aberto?null:r.key)} style={{display:'flex',alignItems:'center',gap:12,cursor:'pointer'}}>
                          {dataMini(f.data, AMARELO)}
                          <div style={{flex:1,minWidth:0}}>
                            <div style={{fontSize:13.5,color:'#eee',fontWeight:500}}>{(f.horario||'').slice(0,5)} · {f.unidades?.nome||'Just CT'}</div>
                            <div style={{fontSize:11.5,color:AMARELO}}>na fila{f.posicao_fila?`, ${f.posicao_fila}º`:''}</div>
                          </div>
                          <span style={{color:ACCENT,fontSize:14}}>{aberto?'▴':'›'}</span>
                        </div>
                        {aberto && (
                          <div style={{paddingLeft:50,marginTop:8}}>
                            <div style={{fontSize:11.5,color:'#aaa',lineHeight:1.5}}>Se abrir vaga, você pode ser avisado até 3h antes do treino</div>
                            <button onClick={()=>setModalSairFila(f)} style={{marginTop:10,width:'100%',background:'transparent',border:`1px solid ${AMARELO}55`,borderRadius:10,padding:'0.45rem',fontSize:12,fontWeight:600,color:AMARELO,cursor:'pointer',fontFamily:"'DM Sans', sans-serif"}}>Sair da fila</button>
                          </div>
                        )}
                      </div>
                    )
                  }
                  const item = r.item
                  const sc = statusConfig[item.status]||{label:item.status,cor:'#888'}
                  return (
                    <div key={r.key} style={linha}>
                      <div onClick={()=>setItemAberto(aberto?null:r.key)} style={{display:'flex',alignItems:'center',gap:12,cursor:'pointer'}}>
                        {dataMini(item.data)}
                        <div style={{flex:1,minWidth:0}}>
                          <div style={{fontSize:13.5,color:'#eee',fontWeight:500}}>{item.horario} · {tituloTreino(item)}</div>
                          <div style={{fontSize:11.5,color:'#888'}}>{item.unidadeNome}</div>
                        </div>
                        <span style={{color:ACCENT,fontSize:14}}>{aberto?'▴':'›'}</span>
                      </div>
                      {aberto && (
                        <div style={{paddingLeft:50,marginTop:8}}>
                          <div style={{fontSize:10.5,fontWeight:700,color:sc.cor,textTransform:'uppercase',marginBottom:6}}>{sc.label}</div>
                          {nomeClassPass(item)}
                          {chipsDoTreino(item)}
                          {botoesTreino(item)}
                          {botaoCalendario(item)}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}

            {!cliente?.is_classpass && restoFuturo.length>LIMITE_FUTURO && (
              <button onClick={()=>setVerTodosFuturo(!verTodosFuturo)} style={{width:'100%',marginTop:8,background:'transparent',border:'none',padding:'0.5rem',fontSize:12.5,color:'#999',cursor:'pointer',fontFamily:"'DM Sans', sans-serif"}}>
                {verTodosFuturo?'Ver menos':'Ver todos os agendamentos ›'}
              </button>
            )}
          </div>

          {/* Ações (o saldo saiu do Início em 05/11 — fica só em "Meus planos") */}
          {!estaBloqueado && (
            <div style={{marginBottom:'1.75rem'}}>
              <button onClick={()=>router.push('/agendar')} style={{width:'100%',background:ACCENT,color:'#fff',border:'none',borderRadius:12,padding:'0.9rem',fontWeight:700,fontSize:14,cursor:'pointer',fontFamily:"'DM Sans', sans-serif"}}>
                + Agendar treino
              </button>
              <div style={{display:'flex',gap:8,marginTop:8}}>
                <button onClick={()=>router.push('/treinos')} style={{flex:1,background:'transparent',color:'#ddd',border:'1px solid #333',borderRadius:12,padding:'0.75rem 0.5rem',fontWeight:600,fontSize:13,cursor:'pointer',fontFamily:"'DM Sans', sans-serif"}}>
                  💪 Treinos · Musculação livre
                </button>
                <button onClick={()=>router.push('/comprar')} style={{flex:1,background:'transparent',color:'#ddd',border:'1px solid #333',borderRadius:12,padding:'0.75rem 0.5rem',fontWeight:600,fontSize:13,cursor:'pointer',fontFamily:"'DM Sans', sans-serif"}}>
                  🛍️ Comprar
                </button>
              </div>
            </div>
          )}

          {/* Ofertas — cada uma com a sua regra; se valer as duas, aparecem as duas */}
          {!estaBloqueado && cliente?.id && <ClubExtraCard clienteId={cliente.id} />}
          {!estaBloqueado && cliente?.id && <AppProCard clienteId={cliente.id} onde="conta" />}
        </>)}

        {/* ══════════════════════════════════════════
            ABA MEUS PLANOS
        ══════════════════════════════════════════ */}
        {aba==='planos' && (<>
          <div style={{marginBottom:'2rem'}}>
            <div style={{...secLabel,marginBottom:'0.85rem'}}>Planos ativos</div>
            {planosAtivosLista.length===0 ? (
              <div style={{background:'#111',border:'1px solid #1e1e1e',borderRadius:14,padding:'1.5rem',textAlign:'center'}}>
                <div style={{fontSize:13,color:'#666'}}>Nenhum plano ativo no momento.</div>
              </div>
            ) : (
              <div style={{display:'flex',flexDirection:'column',gap:6}}>
                {planosAtivosLista.map(cardPlano)}
              </div>
            )}

            {planosEncerradosLista.length>0 && (
              <>
                <button onClick={()=>setVerEncerrados(!verEncerrados)} style={{width:'100%',marginTop:10,background:'transparent',border:'none',padding:'0.5rem 0.25rem',fontSize:12.5,color:'#888',cursor:'pointer',fontFamily:"'DM Sans', sans-serif",display:'flex',justifyContent:'space-between'}}>
                  <span>Planos encerrados ({planosEncerradosLista.length})</span><span>{verEncerrados?'▴':'▾'}</span>
                </button>
                {verEncerrados && (
                  <div style={{display:'flex',flexDirection:'column',gap:6,marginTop:4}}>
                    {planosEncerradosLista.map(cardPlano)}
                  </div>
                )}
              </>
            )}

            <button onClick={()=>router.push('/comprar')} style={{width:'100%',marginTop:10,background:'transparent',color:'#aaa',border:'1px solid #222',borderRadius:10,padding:'0.65rem',fontSize:12.5,cursor:'pointer',fontFamily:"'DM Sans', sans-serif"}}>
              🛍️ Ver planos e pacotes
            </button>
          </div>

        {/* ══════════════════════════════════════════
            SEÇÃO 2A — CRÉDITOS DE AULA (apps parceiros)
            Bloco separado do saldo dos planos de propósito — ver
            carregarCreditosExtras(). Só aparece pra quem está no escopo.
        ══════════════════════════════════════════ */}
        {/* Só renderiza quando a regra vale pra pessoa (exige/aviso) ou quando
            ela ainda tem saldo. Os produtos existem no catálogo mesmo com a
            chave em 'off' — usar só produtos.length faria o bloco aparecer pra
            todo cliente de app antes da ativação. */}
        {creditosExtras.some(ce => ce.status.exige || ce.status.saldo > 0) && (
          <div style={{marginBottom:'2rem'}}>
            <div style={{fontSize:11,color:'#aaa',fontWeight:700,letterSpacing:2,textTransform:'uppercase',marginBottom:'0.85rem'}}>🎫 Créditos de aula</div>

            <div style={{display:'flex',flexDirection:'column',gap:8}}>
              {creditosExtras
                .filter(ce => ce.status.exige || ce.status.saldo > 0)
                .map(ce => (
                <div key={ce.unidadeId} style={{background:'#111',border:`1px solid ${ce.status.saldo>0?VERDE+'22':'#1e1e1e'}`,borderRadius:12,padding:'1rem'}}>
                  <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:10,flexWrap:'wrap'}}>
                    <div style={{minWidth:0}}>
                      <div style={{fontSize:13,fontWeight:600,color:'#ddd'}}>{ce.unidadeNome}</div>
                      <div style={{fontSize:11.5,color:'#666',marginTop:3,lineHeight:1.5}}>
                        1 crédito por treino com o Coach CT, somado ao check-in do app · não expira
                      </div>
                    </div>
                    <div style={{textAlign:'right',flexShrink:0}}>
                      <span style={{fontFamily:"'Bebas Neue', sans-serif",fontSize:26,color:ce.status.saldo>0?VERDE:'#444',lineHeight:1}}>{ce.status.saldo}</span>
                      <span style={{fontSize:12,color:'#444'}}> crédito{ce.status.saldo===1?'':'s'}</span>
                    </div>
                  </div>

                  {/* O texto do aviso não se repete aqui — ele abre a página,
                      no bloco de AVISOS IMPORTANTES. */}
                  {(ce.status.produtos||[]).length > 0 && (
                    <button onClick={()=>setCompraExtra(ce)}
                      style={{marginTop:10,width:'100%',background:'transparent',color:ACCENT,border:`1px solid ${ACCENT}44`,borderRadius:10,padding:'0.6rem',fontSize:12,fontWeight:600,cursor:'pointer',fontFamily:"'DM Sans', sans-serif"}}>
                      🎫 Comprar créditos de aula
                    </button>
                  )}
                </div>
              ))}
            </div>

            {extratoExtra.length > 0 && (
              <div style={{marginTop:10,background:'#0d0d0d',border:'1px solid #1a1a1a',borderRadius:12,padding:'0.9rem 1rem'}}>
                <div style={{fontSize:10,color:'#555',fontWeight:700,letterSpacing:1.5,textTransform:'uppercase',marginBottom:8}}>Últimas movimentações</div>
                <div style={{display:'flex',flexDirection:'column',gap:6}}>
                  {extratoExtra.map((m:any) => {
                    const entrou = Number(m.quantidade) > 0
                    const rotulo: Record<string,string> = {
                      compra:'Compra', consumo:'Treino agendado', estorno:'Devolvido',
                      cortesia:'Cortesia', ajuste:'Ajuste',
                    }
                    return (
                      <div key={m.id} style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:10,paddingBottom:6,borderBottom:'1px solid #151515'}}>
                        <div style={{minWidth:0}}>
                          <div style={{fontSize:12.5,color:'#bbb'}}>{rotulo[m.movimento] || m.movimento}</div>
                          <div style={{fontSize:10.5,color:'#555',marginTop:2}}>
                            {new Date(m.criado_em).toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit',year:'2-digit'})}
                            {m.observacao ? ` · ${m.observacao}` : ''}
                          </div>
                        </div>
                        <div style={{fontFamily:"'DM Mono', monospace",fontSize:13,fontWeight:700,color:entrou?VERDE:'#ff8c00',flexShrink:0}}>
                          {entrou ? '+' : ''}{m.quantidade}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        )}

          {/* Apps parceiros — só o que ainda falta ativar */}
          {(()=>{
            const grupos = gruposParceiros
              .map((g:any)=>({...g, planos:g.planos.filter((p:any)=>!planoJaAtivo(p.id))}))
              .filter((g:any)=>g.planos.length>0)
            if (grupos.length===0) return null
            return (
              <div style={{marginBottom:'2rem'}}>
                <div style={{...secLabel,marginBottom:'0.85rem'}}>Apps parceiros</div>
                <div style={{display:'flex',flexDirection:'column',gap:6}}>
                  {grupos.flatMap((grupo:any)=>grupo.planos.map((plano:any)=>{
                    const isWell=plano.tipo==='wellhub'
                    const info=tierDoPlano(plano.tipo, grupo.tipo)
                    const creditosTxt = info ? info.creditos : plano.creditos_mes
                    return (
                      <div key={plano.id} style={{background:'#111',border:'1px solid #222',borderRadius:12,padding:'0.85rem 1rem',display:'flex',alignItems:'center',justifyContent:'space-between',gap:10}}>
                        <div style={{display:'flex',alignItems:'center',gap:11,minWidth:0}}>
                          <span style={{fontSize:18,flexShrink:0}}>{isWell?'💜':'🔵'}</span>
                          <div style={{minWidth:0}}>
                            <div style={{fontSize:13.5,fontWeight:600,color:'#eee'}}>{isWell?'Wellhub':'TotalPass'} · {grupo.nome}</div>
                            <div style={{fontSize:11.5,color:'#888',marginTop:2,lineHeight:1.4}}>
                              {info ? <>a partir do <strong style={{color:'#aaa'}}>{info.tier}</strong> · {creditosTxt} treinos/mês</> : <>{creditosTxt} treinos/mês</>}
                            </div>
                          </div>
                        </div>
                        <button onClick={()=>abrirModalAtivar(plano)} style={{background:isWell?'#7c3aed':'#0284c7',color:'#fff',border:'none',borderRadius:20,padding:'0.45rem 1.1rem',fontSize:12,fontWeight:700,cursor:'pointer',fontFamily:"'DM Sans', sans-serif",flexShrink:0}}>
                          Ativar
                        </button>
                      </div>
                    )
                  }))}
                </div>
                <button onClick={()=>setVerComoFunciona(!verComoFunciona)} style={{width:'100%',marginTop:8,background:'transparent',border:'none',padding:'0.5rem',fontSize:12.5,color:'#999',cursor:'pointer',fontFamily:"'DM Sans', sans-serif"}}>
                  {verComoFunciona?'Fechar':'Como funciona? ›'}
                </button>
                {verComoFunciona && (
                  <div style={{background:'#0d0d0d',border:'1px solid #1e1e1e',borderRadius:14,padding:'1.1rem 1.25rem',marginTop:4}}>
                    <p style={{fontSize:13,color:'#bbb',lineHeight:1.7,marginBottom:'0.75rem'}}>
                      É cliente <strong style={{color:'#a78bfa'}}>Wellhub</strong> ou <strong style={{color:'#38bdf8'}}>TotalPass</strong>? Ative o plano da unidade onde quer treinar. Cada unidade tem seu próprio limite de treinos no mês, e você pode ter os dois apps ativos ao mesmo tempo, sem problema.
                    </p>
                    <div style={{background:'#0a0a0a',border:`1px solid ${AMARELO}22`,borderRadius:10,padding:'0.75rem 0.9rem',fontSize:12.5,color:'#ddd',lineHeight:1.6}}>
                      💡 No <strong>Just CT</strong>, só precisa ativar se quiser agendar <strong>Coach CT</strong>. Para <strong>musculação livre</strong>, é só fazer o check-in direto na recepção da unidade.
                    </div>
                  </div>
                )}
              </div>
            )
          })()}
        </>)}

        {/* ══════════════════════════════════════════
            ABA HISTÓRICO — treinos feitos e compras
        ══════════════════════════════════════════ */}
        {aba==='historico' && (<>
          <div style={{display:'flex',gap:6,marginBottom:'1rem'}}>
            {([['treinos','Treinos'],['compras','Compras']] as const).map(([k,l])=>(
              <button key={k} onClick={()=>setFiltroHistorico(k)} style={{background:filtroHistorico===k?`${ACCENT}18`:'transparent',border:`1px solid ${filtroHistorico===k?ACCENT:'#2a2a2a'}`,color:filtroHistorico===k?ACCENT:'#999',borderRadius:999,padding:'0.4rem 1rem',fontSize:12.5,fontWeight:600,cursor:'pointer',fontFamily:"'DM Sans', sans-serif"}}>{l}</button>
            ))}
          </div>

          {filtroHistorico==='treinos' && (
            <div style={{marginBottom:'2rem'}}>
              {feedHistorico.length===0 ? (
                <div style={{background:'#111',border:'1px solid #1e1e1e',borderRadius:14,padding:'1.5rem',textAlign:'center',fontSize:13,color:'#666'}}>Nenhum treino feito ainda.</div>
              ) : (<>
                <div style={{display:'flex',flexDirection:'column',gap:4}}>
                  {historicoExibido.map(item => {
                    const sc=statusConfig[item.status]||{label:item.status,cor:'#888'}
                    return (
                      <div key={`h-${item.tipo}-${item.id}`} style={{background:'#0d0d0d',border:'1px solid #181818',borderRadius:10,padding:'0.75rem 1rem',display:'flex',alignItems:'center',gap:'0.75rem'}}>
                        {dataMini(item.data, '#888')}
                        <div style={{flex:1,minWidth:0}}>
                          <div style={{fontSize:13,color:'#bbb',fontWeight:500,display:'flex',alignItems:'center',gap:6,flexWrap:'wrap'}}>
                            <span>{item.horario} · {tituloTreino(item)}</span>
                            {numeroTreino.get(item.id) && (
                              <span title="treino do mês" style={{fontSize:10,color:ACCENT,fontFamily:"'DM Mono', monospace",fontWeight:700}}>{numeroTreino.get(item.id)}</span>
                            )}
                          </div>
                          <div style={{fontSize:11.5,color:'#666',marginTop:1}}>{item.unidadeNome}</div>
                        </div>
                        <div style={{fontSize:10,fontWeight:700,color:sc.cor,textTransform:'uppercase',flexShrink:0}}>
                          {item.status==='realizado'?'✓':item.status==='falta'?'✗':''} {sc.label}
                        </div>
                      </div>
                    )
                  })}
                </div>
                {feedHistorico.length>5 && (
                  <button onClick={()=>setVerTodosHistorico(!verTodosHistorico)} style={{width:'100%',marginTop:8,background:'transparent',border:'1px solid #1e1e1e',borderRadius:10,padding:'0.6rem',fontSize:12,color:'#777',cursor:'pointer',fontFamily:"'DM Sans', sans-serif"}}>
                    {verTodosHistorico?'Ver menos':'Ver todos os treinos'}
                  </button>
                )}
              </>)}
            </div>
          )}

          {filtroHistorico==='compras' && (
            <div style={{marginBottom:'2rem'}}>
              {compras.length===0 ? (
                <div style={{background:'#111',border:'1px solid #1e1e1e',borderRadius:14,padding:'1.5rem',textAlign:'center',fontSize:13,color:'#666'}}>Nenhuma compra ainda.</div>
              ) : (<>
                <div style={{display:'flex',flexDirection:'column',gap:4}}>
                  {(verTodasCompras ? compras : compras.slice(0,3)).map(c=>{
                    const d = c._det
                    const br = (s:string) => s.slice(0,10).split('-').reverse().join('/')
                    const dataCompraBR = d ? br(d.dataCompra) : new Date(c.vendido_em).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'})
                    const pagamento = labelPagamento(c.forma_pagamento) + (d?.parcelas>1 ? ` ${d.parcelas}x` : '')
                    const linha = (rotulo:string, valor:any) => (
                      <div style={{display:'flex',gap:8,fontSize:12,lineHeight:1.6}}>
                        <span style={{color:'#777',minWidth:74}}>{rotulo}</span>
                        <span style={{color:d?.vencido?'#888':'#ddd'}}>{valor}</span>
                      </div>
                    )
                    return (
                    <div key={c.id} style={{background:'#111',border:'1px solid #1e1e1e',borderRadius:10,padding:'0.85rem 1rem'}}>
                      <div style={{display:'flex',alignItems:'flex-start',justifyContent:'space-between',gap:'1rem',marginBottom:6}}>
                        <div style={{flex:1,minWidth:0}}>
                          <div style={{fontSize:14,color:d?.vencido?'#bbb':'#fff',fontWeight:600,marginBottom:2}}>{c.produtos?.nome||'Produto'}</div>
                          <div style={{fontSize:12,color:'#888'}}>{dataCompraBR} · {pagamento}</div>
                        </div>
                        <div style={{textAlign:'right',flexShrink:0}}>
                          <div style={{fontFamily:"'Bebas Neue', sans-serif",fontSize:18,color:d?.vencido?'#999':'#fff'}}>{formatarValor(c.valor_total)}</div>
                          {d?.vencido
                            ? <div style={{fontSize:10.5,color:'#777',marginTop:2,fontWeight:600}}>Encerrado</div>
                            : <div style={{fontSize:10.5,color:VERDE,marginTop:2,fontWeight:600}}>✓ Pago</div>}
                        </div>
                      </div>
                      {d && (d.creditos!=null || d.ate) && (
                        <div style={{borderTop:'1px solid #1e1e1e',paddingTop:6}}>
                          {d.creditos!=null && linha('Créditos',
                            `${d.creditos} ${d.creditos===1?'treino':'treinos'}${d.restantes!=null ? ` · ${d.restantes} ${d.restantes===1?'restante':'restantes'}` : ''}`)}
                          {d.ate && (d.inicio
                            ? linha('Validade', `${br(d.inicio)} até ${br(d.ate)} (${d.dias} dias)`)
                            : linha('Validade', `${d.dias} ${d.dias===1?'dia':'dias'}, até ${br(d.ate)}`))}
                        </div>
                      )}
                    </div>
                    )
                  })}
                </div>
                {compras.length>3 && (
                  <button onClick={()=>setVerTodasCompras(!verTodasCompras)} style={{width:'100%',marginTop:8,background:'transparent',border:'none',padding:'0.5rem',fontSize:12.5,color:'#999',cursor:'pointer',fontFamily:"'DM Sans', sans-serif"}}>
                    {verTodasCompras?'Ver menos':'Ver todas as compras ›'}
                  </button>
                )}
              </>)}
            </div>
          )}
        </>)}

        {/* ══════════════════════════════════════════
            ABA PERFIL
        ══════════════════════════════════════════ */}
        {aba==='perfil' && (<>
        {/* Retrospectiva do ano — o banco decide quem vê (retrospectiva-aluno.sql) */}
        <RetrospectivaCard />

        {/* ══════════════════════════════════════════
            SEÇÃO 5 — MINHA CONTA
        ══════════════════════════════════════════ */}
        <div style={{background:'#0d0d0d',border:'1px solid #181818',borderRadius:14,padding:'1.25rem',marginBottom:'2rem'}}>
          <div style={{fontSize:11,color:'#aaa',fontWeight:700,letterSpacing:2,textTransform:'uppercase',marginBottom:'1rem'}}>👤 Minha conta</div>
          {[
            {label:'Nome',  value:cliente?.nome},
            {label:'Email', value:cliente?.email||'—'},
          ].map((item,i)=>(
            <div key={i} style={{display:'flex',justifyContent:'space-between',padding:'0.5rem 0',borderBottom:'1px solid #181818'}}>
              <span style={{fontSize:13,color:'#444'}}>{item.label}</span>
              <span style={{fontSize:13,color:'#888'}}>{item.value}</span>
            </div>
          ))}

          {/* Telefone — editável (reaproveita a API /api/cliente/atualizar-telefone) */}
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:10,padding:'0.5rem 0',borderBottom:'1px solid #181818'}}>
            <span style={{fontSize:13,color:'#444'}}>Telefone</span>
            <div style={{display:'flex',alignItems:'center',gap:10,minWidth:0}}>
              <span style={{fontSize:13,color:'#888',whiteSpace:'nowrap'}}>{cliente?.telefone||'—'}</span>
              <button onClick={()=>setModalTelefone(true)} style={{background:'transparent',border:`1px solid ${ACCENT}44`,borderRadius:8,padding:'0.2rem 0.6rem',fontSize:11,color:ACCENT,fontWeight:600,cursor:'pointer',fontFamily:"'DM Sans', sans-serif",flexShrink:0}}>
                Alterar
              </button>
            </div>
          </div>

          {/* Gênero — libera aulas exclusivas (ex: Lift for Girls) */}
          <div style={{padding:'0.75rem 0',borderBottom:'1px solid #181818'}}>
            <div style={{fontSize:13,color:'#444',marginBottom:8}}>Gênero</div>
            <div style={{display:'flex',gap:8}}>
              {([['F','Feminino'],['M','Masculino']] as const).map(([val,label])=>{
                const ativo = cliente?.sexo === val
                return (
                  <button key={val} onClick={()=>salvarGenero(val)} style={{flex:1,background:ativo?`${ACCENT}18`:'transparent',border:`1px solid ${ativo?ACCENT:'#2a2a2a'}`,color:ativo?ACCENT:'#888',borderRadius:10,padding:'0.6rem',fontSize:13,fontWeight:600,cursor:'pointer',fontFamily:"'DM Sans', sans-serif",transition:'all .15s'}}>
                    {label}
                  </button>
                )
              })}
            </div>
            <div style={{fontSize:11,color:'#555',marginTop:6,lineHeight:1.5}}>Necessário para aulas exclusivas, como a Lift for Girls.</div>
          </div>

          {/* Check-in Express — mora aqui depois de cadastrado. Fica acessível
              para trocar a foto, sem ocupar o topo da página. */}
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:10,padding:'0.75rem 0',borderBottom:'1px solid #181818'}}>
            <div style={{minWidth:0}}>
              <div style={{fontSize:13,color:'#444'}}>Check-in Express</div>
              <div style={{fontSize:11,color:'#555',marginTop:3,lineHeight:1.5}}>
                {rostoCadastrado
                  ? 'Foto cadastrada — é só chegar ao totem.'
                  : 'Sem foto. Cadastre para entrar sem digitar CPF.'}
              </div>
            </div>
            <div style={{display:'flex',alignItems:'center',gap:10,flexShrink:0}}>
              {rostoCadastrado && <span style={{fontSize:12,color:VERDE,fontWeight:600,whiteSpace:'nowrap'}}>✓ Ativo</span>}
              <button onClick={()=>setModalRosto(true)} style={{background:'transparent',border:`1px solid ${ACCENT}44`,borderRadius:8,padding:'0.2rem 0.6rem',fontSize:11,color:ACCENT,fontWeight:600,cursor:'pointer',fontFamily:"'DM Sans', sans-serif",whiteSpace:'nowrap'}}>
                {rostoCadastrado ? 'Trocar foto' : 'Cadastrar'}
              </button>
            </div>
          </div>

          <button onClick={abrirModalSenha} style={{width:'100%',marginTop:'1rem',background:'transparent',border:`1px solid ${ACCENT}44`,borderRadius:10,padding:'0.7rem',fontSize:13,color:ACCENT,fontWeight:600,cursor:'pointer',fontFamily:"'DM Sans', sans-serif"}}>
            🔑 Alterar senha
          </button>
        </div>

        <div style={{textAlign:'center',paddingBottom:'3rem'}}>
          <span onClick={sair} style={{fontSize:13,color:'#333',cursor:'pointer',textDecoration:'underline'}}
            onMouseEnter={e=>(e.currentTarget.style.color='#666')}
            onMouseLeave={e=>(e.currentTarget.style.color='#333')}>
            Sair da conta
          </span>
        </div>
        </>)}
      </div>

      {/* ══════════════════════════════════════════
          MODAL — CHECK-IN EXPRESS (cadastrar/trocar foto)
      ══════════════════════════════════════════ */}
      {modalRosto && (
        <div style={{position:'fixed',inset:0,background:'#000000dd',zIndex:200,display:'flex',alignItems:'center',justifyContent:'center',padding:'1rem'}}>
          <div style={{background:'#111',border:'1px solid #333',borderRadius:20,width:'100%',maxWidth:420,padding:'1.5rem',maxHeight:'92vh',overflowY:'auto'}}>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',gap:10,marginBottom:'1rem'}}>
              <div style={{fontFamily:"'Bebas Neue', sans-serif",fontSize:20,color:'#fff',letterSpacing:1}}>
                {rostoCadastrado ? '📸 TROCAR FOTO DO CHECK-IN' : '📸 CHECK-IN EXPRESS'}
              </div>
              <button onClick={()=>setModalRosto(false)} style={{background:'transparent',border:'none',color:'#555',fontSize:20,cursor:'pointer',lineHeight:1}}>✕</button>
            </div>
            <CadastroRosto
              semMoldura
              textoIdle={rostoCadastrado
                ? 'Sua foto atual será substituída pela nova. O check-in continua funcionando normalmente.'
                : 'Cadastre seu rosto uma vez e faça o check-in nas unidades só chegando ao totem — sem digitar CPF.'}
              onCadastrado={()=>setRostoCadastrado(true)}
            />
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════
          MODAL — COMPRAR CRÉDITO DE AULA
      ══════════════════════════════════════════ */}
      <CompraCreditoExtra
        aberto={!!compraExtra}
        status={compraExtra?.status || null}
        cliente={cliente}
        subtitulo={compraExtra ? `Créditos de aula do ${compraExtra.unidadeNome}. Cada treino com o Coach CT usa 1 crédito, somado ao check-in do seu app.` : undefined}
        onFechar={()=>setCompraExtra(null)}
        onComprado={async ()=>{
          const { data: cli } = await supabase.from('clientes').select('*').eq('id', cliente.id).maybeSingle()
          if (cli) setCliente(cli)
          await recarregarCreditosExtras()
        }}
      />

      {/* ══════════════════════════════════════════
          MODAL — ALTERAR TELEFONE
      ══════════════════════════════════════════ */}
      <ModalTelefone
        aberto={modalTelefone}
        onFechar={()=>setModalTelefone(false)}
        titulo="ATUALIZAR TELEFONE"
        descricao="Informe seu número de contato com DDD. Ele é usado para avisos de reserva e para manter seu cadastro de pagamento em dia."
        valorInicial={cliente?.telefone||''}
        onSucesso={(tel)=>{ setCliente((c:any)=>c?{...c,telefone:tel}:c); setModalTelefone(false) }}
      />

      {/* ══════════════════════════════════════════
          MODAL — ALTERAR SENHA
      ══════════════════════════════════════════ */}
      {modalSenha && (
        <div style={{position:'fixed',inset:0,background:'#000000dd',zIndex:200,display:'flex',alignItems:'center',justifyContent:'center',padding:'1rem'}}>
          <div style={{background:'#111',border:'1px solid #333',borderRadius:20,width:'100%',maxWidth:400,padding:'1.5rem'}}>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:'1.25rem'}}>
              <div style={{fontFamily:"'Bebas Neue', sans-serif",fontSize:22,color:'#fff',letterSpacing:1}}>ALTERAR SENHA</div>
              <button onClick={()=>setModalSenha(false)} style={{background:'transparent',border:'none',color:'#555',fontSize:20,cursor:'pointer'}}>✕</button>
            </div>

            {senhaSalva ? (
              <div style={{textAlign:'center',padding:'1rem 0'}}>
                <div style={{fontSize:40,marginBottom:'1rem'}}>✅</div>
                <div style={{fontSize:16,fontWeight:600,color:'#fff',marginBottom:6}}>Senha alterada!</div>
                <div style={{fontSize:13,color:'#888',marginBottom:'1.5rem',lineHeight:1.6}}>Sua nova senha já está valendo. Use ela no próximo login.</div>
                <button onClick={()=>setModalSenha(false)} style={{width:'100%',background:VERDE,color:'#000',border:'none',borderRadius:10,padding:'0.85rem',fontWeight:700,fontSize:15,cursor:'pointer',fontFamily:"'DM Sans', sans-serif"}}>
                  Fechar
                </button>
              </div>
            ) : (
              <>
                <div style={{marginBottom:'1rem'}}>
                  <label style={{fontSize:12,color:'#555',display:'block',marginBottom:6,textTransform:'uppercase',letterSpacing:1}}>Nova senha</label>
                  <input type="password" placeholder="Mínimo 6 caracteres" value={novaSenha}
                    onChange={e=>setNovaSenha(e.target.value)}
                    style={{width:'100%',background:'#080808',border:'1px solid #333',borderRadius:10,padding:'0.75rem 1rem',color:'#fff',fontSize:14,fontFamily:"'DM Sans', sans-serif"}}/>
                </div>
                <div style={{marginBottom:'1.25rem'}}>
                  <label style={{fontSize:12,color:'#555',display:'block',marginBottom:6,textTransform:'uppercase',letterSpacing:1}}>Confirmar nova senha</label>
                  <input type="password" placeholder="Digite novamente" value={confirmaSenha}
                    onChange={e=>setConfirmaSenha(e.target.value)}
                    onKeyDown={e=>{ if(e.key==='Enter') salvarNovaSenha() }}
                    style={{width:'100%',background:'#080808',border:'1px solid #333',borderRadius:10,padding:'0.75rem 1rem',color:'#fff',fontSize:14,fontFamily:"'DM Sans', sans-serif"}}/>
                </div>
                {erroSenha && <div style={{background:'#ff2d9b15',border:'1px solid #ff2d9b44',borderRadius:8,padding:'0.6rem 1rem',fontSize:13,color:ACCENT,marginBottom:'1rem'}}>{erroSenha}</div>}
                <div style={{display:'flex',gap:8}}>
                  <button onClick={()=>setModalSenha(false)} style={{flex:1,background:'transparent',border:'1px solid #333',borderRadius:10,padding:'0.85rem',color:'#888',fontSize:14,cursor:'pointer',fontFamily:"'DM Sans', sans-serif"}}>Cancelar</button>
                  <button onClick={salvarNovaSenha} disabled={salvandoSenha} style={{flex:2,background:ACCENT,color:'#fff',border:'none',borderRadius:10,padding:'0.85rem',fontWeight:600,fontSize:15,cursor:salvandoSenha?'default':'pointer',fontFamily:"'DM Sans', sans-serif",opacity:salvandoSenha?0.7:1}}>
                    {salvandoSenha?'Salvando...':'Salvar nova senha'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* MODAL CONTRATO */}
      {modalAtivar && (
        <div style={{position:'fixed',inset:0,background:'#000000dd',zIndex:200,display:'flex',alignItems:'center',justifyContent:'center',padding:'1rem'}}>
          <div style={{background:'#111',border:'1px solid #333',borderRadius:20,width:'100%',maxWidth:480,maxHeight:'90vh',display:'flex',flexDirection:'column',overflow:'hidden'}}>
            <div style={{padding:'1.25rem 1.5rem 1rem',borderBottom:'1px solid #222',flexShrink:0}}>
              <div style={{display:'flex',alignItems:'center',gap:10,marginBottom:4}}>
                <span style={{fontSize:22}}>{modalAtivar.plano.tipo==='wellhub'?'💜':'🔵'}</span>
                <div style={{fontFamily:"'Bebas Neue', sans-serif",fontSize:22,color:'#fff',letterSpacing:1}}>
                  ATIVAR {modalAtivar.plano.tipo==='wellhub'?'WELLHUB':'TOTALPASS'}
                </div>
              </div>
              <div style={{fontSize:13,color:'#555'}}>{modalAtivar.plano.unidades?.nome} · {modalAtivar.plano.creditos_mes} treinos/mês</div>
            </div>
            <div ref={contratoRef} className="contrato-scroll" style={{flex:1,overflow:'auto',padding:'1.25rem 1.5rem',fontSize:12,color:'#bbb',lineHeight:1.8,whiteSpace:'pre-wrap',fontFamily:"'DM Mono', monospace",letterSpacing:0.3}}>
              {modalAtivar.plano.unidades?.tipo === 'ct' ? TEXTO_TERMO_WELLHUB_TOTALPASS : CONTRATO_TEXTO}
            </div>
            <div style={{padding:'1rem 1.5rem 1.25rem',borderTop:'1px solid #222',flexShrink:0,background:'#0d0d0d'}}>
              <label style={{display:'flex',alignItems:'flex-start',gap:10,cursor:'pointer',marginBottom:'1rem'}} onClick={()=>setContratoAceito(!contratoAceito)}>
                <div style={{width:20,height:20,borderRadius:5,flexShrink:0,marginTop:1,border:`2px solid ${contratoAceito?VERDE:'#555'}`,background:contratoAceito?VERDE:'transparent',display:'flex',alignItems:'center',justifyContent:'center',cursor:'pointer',transition:'all .15s'}}>
                  {contratoAceito&&<span style={{fontSize:12,color:'#000',fontWeight:900,lineHeight:1}}>✓</span>}
                </div>
                <span style={{fontSize:13,color:'#ccc',lineHeight:1.5}}>{modalAtivar.plano.unidades?.tipo === 'ct' ? 'Li e aceito integralmente o Termo de Adesão Just CT — Wellhub / TotalPass, incluindo as regras de agendamento, cancelamento, multa por no-show e conduta nas dependências da academia.' : 'Li e concordo com os Termos de Uso'}</span>
              </label>
              {erroAtivar&&<div style={{background:'#1a0a0a',border:`1px solid ${ACCENT}44`,borderRadius:8,padding:'0.6rem 1rem',fontSize:12,color:ACCENT,marginBottom:'0.75rem'}}>{erroAtivar}</div>}
              <div style={{display:'flex',gap:8}}>
                <button onClick={()=>setModalAtivar(null)} style={{flex:1,background:'transparent',border:'1px solid #444',borderRadius:10,padding:'0.85rem',color:'#bbb',fontSize:14,cursor:'pointer',fontFamily:"'DM Sans', sans-serif"}}>Voltar</button>
                <button onClick={confirmarAtivacao} disabled={!contratoAceito||ativando} style={{flex:2,background:contratoAceito?`linear-gradient(135deg,${VERDE},#00b37e)`:'#1a1a1a',color:contratoAceito?'#000':'#444',border:'none',borderRadius:10,padding:'0.85rem',fontWeight:700,fontSize:15,cursor:contratoAceito&&!ativando?'pointer':'default',fontFamily:"'DM Sans', sans-serif",transition:'all .2s'}}>
                  {ativando?'Ativando...':'✓ Aceitar e Ativar'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL SUCESSO */}
      {modalSucesso && (()=>{
        const plano=modalSucesso.plano
        const isClub=plano?.unidades?.tipo==='club'
        const isWell=plano?.tipo==='wellhub'
        const temCartao=cliente?.pagarme_card_id&&cliente?.pagarme_card_last4
        return (
          <div style={{position:'fixed',inset:0,background:'#000000ee',zIndex:200,display:'flex',alignItems:'center',justifyContent:'center',padding:'1rem'}}>
            <div style={{background:'#111',border:'1px solid #333',borderRadius:20,width:'100%',maxWidth:400,padding:'1.75rem',display:'flex',flexDirection:'column',gap:'1rem'}}>
              <div style={{textAlign:'center'}}>
                <div style={{fontSize:44,marginBottom:8}}>🎉</div>
                <div style={{fontFamily:"'Bebas Neue', sans-serif",fontSize:24,color:VERDE,letterSpacing:1}}>PLANO ATIVADO!</div>
                <div style={{fontSize:13,color:'#777',marginTop:4}}>{isWell?'💜 Wellhub':'🔵 TotalPass'} · {plano?.unidades?.nome}</div>
              </div>
              <div style={{background:'#0a1a0a',border:`1px solid ${VERDE}33`,borderRadius:12,padding:'1rem',textAlign:'center'}}>
                <div style={{fontSize:11,color:VERDE,fontWeight:700,letterSpacing:1.5,textTransform:'uppercase',marginBottom:4}}>Seu direito mensal</div>
                <div style={{fontFamily:"'Bebas Neue', sans-serif",fontSize:40,color:'#fff',lineHeight:1}}>{plano?.creditos_mes}</div>
                <div style={{fontSize:12,color:VERDE,fontWeight:600,marginTop:2}}>treinos por mês</div>
              </div>
              <div style={{background:'#120d00',border:`1px solid ${AMARELO}33`,borderRadius:10,padding:'0.85rem',fontSize:12,color:'#ccc',lineHeight:1.7}}>
                ⚠️ Cancele com <strong>12h de antecedência</strong> para recuperar o crédito. Falta ou não realização do check-in gera <strong>bloqueio</strong>{isClub?' e no-show de R$ 49,90':''}.
              </div>
              {!temCartao&&(
                <div style={{background:'#0d000a',border:`1px solid ${ACCENT}33`,borderRadius:10,padding:'0.85rem',fontSize:12,color:'#ccc',lineHeight:1.6}}>
                  💳 <strong style={{color:'#fff'}}>Cadastre um cartão</strong> para poder confirmar seus agendamentos. Nada será cobrado agora.
                </div>
              )}
              <div style={{display:'flex',flexDirection:'column',gap:8}}>
                {!temCartao?(
                  <button onClick={()=>{setModalSucesso(null);router.push('/cadastrar-cartao')}} style={{width:'100%',background:ACCENT,color:'#fff',border:'none',borderRadius:12,padding:'0.85rem',fontWeight:700,fontSize:14,cursor:'pointer',fontFamily:"'DM Sans', sans-serif"}}>
                    💳 Cadastrar cartão →
                  </button>
                ):(
                  <button onClick={()=>{setModalSucesso(null);router.push(isClub?'/aulas':'/agendar')}} style={{width:'100%',background:VERDE,color:'#000',border:'none',borderRadius:12,padding:'0.85rem',fontWeight:700,fontSize:14,cursor:'pointer',fontFamily:"'DM Sans', sans-serif"}}>
                    {isClub?'Ver aulas →':'Agendar treino →'}
                  </button>
                )}
                <button onClick={()=>setModalSucesso(null)} style={{width:'100%',background:'transparent',color:'#555',border:'1px solid #2a2a2a',borderRadius:12,padding:'0.75rem',fontSize:13,cursor:'pointer',fontFamily:"'DM Sans', sans-serif"}}>
                  Fechar
                </button>
              </div>
            </div>
          </div>
        )
      })()}

      {/* MODAL CANCELAR */}
      {modalCancelar&&(
        <div style={{position:'fixed',inset:0,background:'#000000cc',zIndex:100,display:'flex',alignItems:'center',justifyContent:'center',padding:'1rem'}}>
          <div style={{background:'#111',border:'1px solid #333',borderRadius:20,width:'100%',maxWidth:420,padding:'1.5rem'}}>
            <div style={{fontFamily:"'Bebas Neue', sans-serif",fontSize:20,color:'#fff',marginBottom:4}}>CANCELAR AGENDAMENTO</div>
            <div style={{fontSize:13,color:'#555',marginBottom:'1.25rem',textTransform:'capitalize'}}>
              {new Date(modalCancelar.data+'T12:00:00').toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'long'})} · {modalCancelar.horario}
              {modalCancelar.tipo==='club'&&modalCancelar.tipoAula&&<span style={{marginLeft:6,color:ACCENT,fontSize:12}}>· {tipoAulaLabel(modalCancelar.tipoAula)}</span>}
            </div>
            {cliente?.is_classpass && modalCancelar.original?.classpass_nome && (
              <div style={{fontSize:14,color:'#fff',marginTop:-8,marginBottom:'1.25rem'}}>
                {modalCancelar.original.classpass_nome}
                {modalCancelar.original.classpass_reserva_id && <span style={{fontSize:11,color:'#555',fontFamily:"'DM Mono', monospace",marginLeft:6}}>{modalCancelar.original.classpass_reserva_id}</span>}
              </div>
            )}
            <div style={{background:modalCancelar.pode?'#0a1a0a':'#150a0a',border:`1px solid ${modalCancelar.pode?'#aaff0033':'#ff444433'}`,borderRadius:10,padding:'0.85rem',marginBottom:'1.25rem',fontSize:13,color:modalCancelar.pode?'#cfc':'#ffaaaa',lineHeight:1.6}}>
              {modalCancelar.pode?'✅ ':'❌ '}{modalCancelar.aviso}
            </div>
            {erroCancelar&&<div style={{background:'#ff2d9b15',border:'1px solid #ff2d9b44',borderRadius:8,padding:'0.6rem 1rem',fontSize:13,color:ACCENT,marginBottom:'1rem'}}>{erroCancelar}</div>}
            <div style={{display:'flex',gap:8}}>
              <button onClick={()=>setModalCancelar(null)} style={{flex:1,background:'transparent',border:'1px solid #333',borderRadius:10,padding:'0.85rem',color:'#888',fontSize:14,cursor:'pointer',fontFamily:"'DM Sans', sans-serif"}}>Voltar</button>
              {modalCancelar.pode&&(
                <button onClick={confirmarCancelamento} disabled={cancelando} style={{flex:2,background:'#cc2222',color:'#fff',border:'none',borderRadius:10,padding:'0.85rem',fontWeight:600,fontSize:14,cursor:cancelando?'default':'pointer',fontFamily:"'DM Sans', sans-serif",opacity:cancelando?0.7:1}}>
                  {cancelando?'Cancelando...':'Confirmar cancelamento'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL TROCAR HORÁRIO */}
      {modalTroca&&(()=>{
        const it = modalTroca.item
        const opcoes = modalTroca.info?.opcoes || []
        return (
          <div style={{position:'fixed',inset:0,background:'#000000cc',zIndex:100,display:'flex',alignItems:'center',justifyContent:'center',padding:'1rem'}}>
            <div style={{background:'#111',border:`1px solid ${CYAN}44`,borderRadius:20,width:'100%',maxWidth:440,padding:'1.5rem',maxHeight:'88vh',overflowY:'auto'}}>
              {trocaFeita ? (
                <div style={{textAlign:'center'}}>
                  <div style={{fontSize:40,marginBottom:8}}>⇄</div>
                  <div style={{fontFamily:"'Bebas Neue', sans-serif",fontSize:24,color:VERDE,letterSpacing:1}}>HORÁRIO TROCADO!</div>
                  <div style={{fontSize:14,color:'#ddd',marginTop:10}}>
                    <span style={{color:'#666',textDecoration:'line-through'}}>{trocaFeita.de}</span>
                    <span style={{margin:'0 8px',color:CYAN}}>→</span>
                    <strong style={{color:'#fff'}}>{trocaFeita.para}</strong>
                    {trocaFeita.tipo==='club'&&trocaFeita.tipoAula&&<span style={{color:ACCENT,fontSize:12}}> · {tipoAulaLabel(trocaFeita.tipoAula)}</span>}
                  </div>
                  <div style={{fontSize:12,color:'#777',marginTop:10,lineHeight:1.6}}>
                    Seu crédito continua o mesmo — isso não foi um cancelamento.
                    {it.tipo==='ct' && ' A recepção define seu coach no horário novo.'}
                  </div>
                  <button onClick={()=>{setModalTroca(null);setTrocaFeita(null)}} style={{width:'100%',marginTop:'1.25rem',background:VERDE,color:'#000',border:'none',borderRadius:12,padding:'0.85rem',fontWeight:700,fontSize:14,cursor:'pointer',fontFamily:"'DM Sans', sans-serif"}}>
                    Fechar
                  </button>
                </div>
              ) : (
                <>
                  <div style={{fontFamily:"'Bebas Neue', sans-serif",fontSize:20,color:'#fff',marginBottom:4}}>TROCAR HORÁRIO</div>
                  <div style={{fontSize:13,color:'#555',marginBottom:'1rem',textTransform:'capitalize'}}>
                    Hoje você está às {it.horario} · {new Date(it.data+'T12:00:00').toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'long'})}
                    {it.tipo==='club'&&it.tipoAula&&<span style={{marginLeft:6,color:ACCENT,fontSize:12}}>· {tipoAulaLabel(it.tipoAula)}</span>}
                  </div>

                  <div style={{background:'#001a1a',border:`1px solid ${CYAN}33`,borderRadius:10,padding:'0.85rem',marginBottom:'1rem',fontSize:12,color:'#bcd',lineHeight:1.6}}>
                    Sua aula ainda tem vaga, então você pode ir para o horário logo antes ou logo depois, no mesmo dia.
                    <strong style={{color:'#fff'}}> Não é cancelamento</strong>: seu crédito continua igual. Vale uma troca por reserva.
                  </div>

                  <div style={{fontSize:10,color:'#666',fontWeight:700,letterSpacing:1.5,textTransform:'uppercase',marginBottom:8}}>Escolha o novo horário</div>
                  <div style={{display:'flex',flexDirection:'column',gap:6,marginBottom:'1rem'}}>
                    {opcoes.map((op:any) => {
                      const sel = it.tipo==='ct' ? opcaoTroca?.horario===op.horario : opcaoTroca?.ocorrencia_id===op.ocorrencia_id
                      return (
                        <button key={op.ocorrencia_id||op.horario} onClick={()=>selecionarOpcaoTroca(op)}
                          style={{background:sel?`${CYAN}15`:'#161616',border:`1px solid ${sel?CYAN:'#2a2a2a'}`,borderRadius:10,padding:'0.75rem 0.9rem',cursor:'pointer',textAlign:'left',display:'flex',alignItems:'center',justifyContent:'space-between',gap:8,fontFamily:"'DM Sans', sans-serif"}}>
                          <span style={{display:'flex',alignItems:'center',gap:8,minWidth:0}}>
                            <span style={{fontSize:15,fontWeight:700,color:sel?'#fff':'#ddd'}}>{op.horario}</span>
                            {op.tipo&&<span style={{fontSize:10,color:ACCENT,background:`${ACCENT}15`,padding:'1px 7px',borderRadius:20,fontWeight:600}}>{tipoAulaLabel(op.tipo)}</span>}
                          </span>
                          <span style={{fontSize:11,color:op.vagas<=2?AMARELO:'#777',flexShrink:0}}>{op.vagas} vaga{op.vagas!==1?'s':''}</span>
                        </button>
                      )
                    })}
                  </div>

                  {opcaoTroca?.exige_posicao && (
                    <div style={{marginBottom:'1rem'}}>
                      <div style={{fontSize:10,color:'#666',fontWeight:700,letterSpacing:1.5,textTransform:'uppercase',marginBottom:8}}>Sua posição</div>
                      <div style={{display:'flex',flexWrap:'wrap',gap:6,maxHeight:150,overflowY:'auto'}}>
                        {(opcaoTroca.posicoes_livres||[]).map((p:string) => (
                          <button key={p} onClick={()=>setPosTroca(p)}
                            style={{background:posTroca===p?VERDE:'#161616',color:posTroca===p?'#000':'#999',border:`1px solid ${posTroca===p?VERDE:'#2a2a2a'}`,borderRadius:8,padding:'0.35rem 0.6rem',fontSize:11,fontWeight:700,fontFamily:"'DM Mono', monospace",cursor:'pointer'}}>
                            {p}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {erroTroca&&<div style={{background:'#ff2d9b15',border:'1px solid #ff2d9b44',borderRadius:8,padding:'0.6rem 1rem',fontSize:13,color:ACCENT,marginBottom:'1rem'}}>{erroTroca}</div>}

                  <div style={{display:'flex',gap:8}}>
                    <button onClick={()=>setModalTroca(null)} style={{flex:1,background:'transparent',border:'1px solid #333',borderRadius:10,padding:'0.85rem',color:'#888',fontSize:14,cursor:'pointer',fontFamily:"'DM Sans', sans-serif"}}>Voltar</button>
                    <button onClick={confirmarTroca} disabled={!opcaoTroca||trocando||(opcaoTroca?.exige_posicao&&!posTroca)}
                      style={{flex:2,background:(!opcaoTroca||trocando)?'#1a3a3a':CYAN,color:(!opcaoTroca||trocando)?'#557':'#000',border:'none',borderRadius:10,padding:'0.85rem',fontWeight:700,fontSize:14,cursor:(!opcaoTroca||trocando)?'default':'pointer',fontFamily:"'DM Sans', sans-serif"}}>
                      {trocando?'Trocando...':'Confirmar troca'}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )
      })()}

      {/* MODAL TAXA FORA DO PRAZO (cancelar / trocar pagando) */}
      {modalTaxa&&(()=>{
        const it = modalTaxa.item
        const ehTroca = modalTaxa.acao==='trocar'
        const opcoes = modalTaxa.info?.opcoes || []
        const temSalvo = !!(cliente?.pagarme_card_id && cliente?.pagarme_card_last4)
        const formNovo = !temSalvo || taxaOutroCartao
        const marca = String(cliente?.pagarme_card_brand||'Cartão')
        const dataCurta = new Date(it.data+'T12:00:00').toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit'})
        const nomeAula = it.tipo==='club' && it.tipoAula ? tipoAulaLabel(it.tipoAula) : 'Treino'
        const inp: React.CSSProperties = {width:'100%',background:'#161616',border:'1px solid #2a2a2a',borderRadius:10,padding:'0.7rem 0.85rem',color:'#fff',fontSize:14,fontFamily:"'DM Sans', sans-serif",outline:'none',boxSizing:'border-box'}
        const linha = (rot:string, val:React.ReactNode, forte=false) => (
          <div style={{display:'flex',justifyContent:'space-between',gap:12,padding:'3px 0',fontSize:13}}>
            <span style={{color:'#777'}}>{rot}</span><span style={{color:'#fff',fontWeight:forte?700:400,textAlign:'right'}}>{val}</span>
          </div>
        )
        const travado = taxaPagando || (ehTroca && (!taxaOpcao || (taxaOpcao.exige_posicao && !taxaPos)))
        const fechar = () => { if (!taxaPagando) { setModalTaxa(null); setTaxaFeita(null) } }
        return (
          <div style={{position:'fixed',inset:0,background:'#000000cc',zIndex:100,display:'flex',alignItems:'center',justifyContent:'center',padding:'1rem'}}>
            <div style={{background:'#111',border:`1px solid ${AMARELO}44`,borderRadius:20,width:'100%',maxWidth:440,padding:'1.5rem',maxHeight:'88vh',overflowY:'auto'}}>
              {taxaFeita ? (
                <div style={{textAlign:'center'}}>
                  <div style={{fontSize:40,marginBottom:8}}>⇄</div>
                  <div style={{fontFamily:"'Bebas Neue', sans-serif",fontSize:24,color:VERDE,letterSpacing:1}}>HORÁRIO TROCADO!</div>
                  <div style={{fontSize:14,color:'#ddd',marginTop:10}}>
                    <span style={{color:'#666',textDecoration:'line-through'}}>{taxaFeita.de}</span>
                    <span style={{margin:'0 8px',color:CYAN}}>→</span>
                    <strong style={{color:'#fff'}}>{taxaFeita.para}</strong>
                    {taxaFeita.tipo==='club'&&taxaFeita.tipoAula&&<span style={{color:ACCENT,fontSize:12}}> · {tipoAulaLabel(taxaFeita.tipoAula)}</span>}
                  </div>
                  <button onClick={fechar} style={{width:'100%',marginTop:'1.25rem',background:VERDE,color:'#000',border:'none',borderRadius:12,padding:'0.85rem',fontWeight:700,fontSize:14,cursor:'pointer',fontFamily:"'DM Sans', sans-serif"}}>
                    Fechar
                  </button>
                </div>
              ) : (
                <>
                  <div style={{fontFamily:"'Bebas Neue', sans-serif",fontSize:20,color:'#fff',marginBottom:6,letterSpacing:0.5}}>
                    {ehTroca ? 'TROCAR DE HORÁRIO' : 'CANCELAR FORA DO PRAZO'}
                  </div>
                  <div style={{fontSize:13,color:'#aaa',lineHeight:1.6,marginBottom:'1rem'}}>
                    {ehTroca
                      ? (modalTaxa.motivoTroca==='JA_TROCOU'
                          ? 'Você já usou a troca gratuita desta reserva. Você pode trocar de novo pagando a taxa.'
                          : 'Sua aula está lotada, então a troca gratuita não está disponível. Você pode trocar pagando a taxa.')
                      : `O prazo gratuito de ${modalTaxa.pro?'3h':'12h'} já passou. Você ainda pode cancelar até 1h antes pagando a taxa. Seu crédito volta.`}
                  </div>

                  {ehTroca && opcoes.length>1 && (
                    <>
                      <div style={{fontSize:10,color:'#666',fontWeight:700,letterSpacing:1.5,textTransform:'uppercase',marginBottom:8}}>Escolha o novo horário</div>
                      <div style={{display:'flex',flexDirection:'column',gap:6,marginBottom:'1rem'}}>
                        {opcoes.map((op:any) => {
                          const sel = it.tipo==='ct' ? taxaOpcao?.horario===op.horario : taxaOpcao?.ocorrencia_id===op.ocorrencia_id
                          return (
                            <button key={op.ocorrencia_id||op.horario} onClick={()=>{setTaxaOpcao(op);setTaxaErro('');setTaxaPos(op.exige_posicao?(op.posicoes_livres?.[0]||''):'')}}
                              style={{background:sel?`${CYAN}15`:'#161616',border:`1px solid ${sel?CYAN:'#2a2a2a'}`,borderRadius:10,padding:'0.75rem 0.9rem',cursor:'pointer',textAlign:'left',display:'flex',alignItems:'center',justifyContent:'space-between',gap:8,fontFamily:"'DM Sans', sans-serif"}}>
                              <span style={{display:'flex',alignItems:'center',gap:8,minWidth:0}}>
                                <span style={{fontSize:15,fontWeight:700,color:sel?'#fff':'#ddd'}}>{op.horario}</span>
                                {op.tipo&&<span style={{fontSize:10,color:ACCENT,background:`${ACCENT}15`,padding:'1px 7px',borderRadius:20,fontWeight:600}}>{tipoAulaLabel(op.tipo)}</span>}
                              </span>
                              <span style={{fontSize:11,color:op.vagas<=2?AMARELO:'#777',flexShrink:0}}>{op.vagas} vaga{op.vagas!==1?'s':''}</span>
                            </button>
                          )
                        })}
                      </div>
                    </>
                  )}

                  {ehTroca && taxaOpcao?.exige_posicao && (
                    <div style={{marginBottom:'1rem'}}>
                      <div style={{fontSize:10,color:'#666',fontWeight:700,letterSpacing:1.5,textTransform:'uppercase',marginBottom:8}}>Sua posição</div>
                      <div style={{display:'flex',flexWrap:'wrap',gap:6,maxHeight:150,overflowY:'auto'}}>
                        {(taxaOpcao.posicoes_livres||[]).map((p:string) => (
                          <button key={p} onClick={()=>setTaxaPos(p)}
                            style={{background:taxaPos===p?VERDE:'#161616',color:taxaPos===p?'#000':'#999',border:`1px solid ${taxaPos===p?VERDE:'#2a2a2a'}`,borderRadius:8,padding:'0.35rem 0.6rem',fontSize:11,fontWeight:700,fontFamily:"'DM Mono', monospace",cursor:'pointer'}}>
                            {p}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div style={{borderTop:'1px solid #222',borderBottom:'1px solid #222',padding:'10px 0',marginBottom:'1rem'}}>
                    {ehTroca ? (
                      <>
                        {linha('De', `${nomeAula} às ${it.horario}`)}
                        {linha('Para', taxaOpcao ? `${taxaOpcao.tipo?tipoAulaLabel(taxaOpcao.tipo):nomeAula} às ${taxaOpcao.horario}` : '—')}
                      </>
                    ) : linha('Reserva', `${nomeAula}, ${dataCurta} às ${it.horario}`)}
                    {linha('Taxa', reais(modalTaxa.valor), true)}
                  </div>

                  {!formNovo ? (
                    <>
                      <div style={{border:'1px solid #333',borderRadius:10,padding:'0.7rem 0.85rem',display:'flex',alignItems:'center',gap:10,fontSize:13,color:'#fff',marginBottom:8}}>
                        <span>💳</span>
                        <span style={{flex:1,textTransform:'capitalize'}}>{marca} final {cliente.pagarme_card_last4}</span>
                        <span style={{color:VERDE}}>✓</span>
                      </div>
                      <button onClick={()=>{setTaxaOutroCartao(true);setTaxaErro('')}} style={{background:'transparent',border:'none',padding:0,color:CYAN,fontSize:13,cursor:'pointer',marginBottom:'1rem',fontFamily:"'DM Sans', sans-serif"}}>Usar outro cartão</button>
                    </>
                  ) : (
                    <div style={{marginBottom:'1rem'}}>
                      <input style={{...inp,marginBottom:8}} type="text" inputMode="numeric" autoComplete="cc-number" placeholder="Número do cartão" value={taxaCartao.numero}
                        onChange={e=>setTaxaCartao({...taxaCartao,numero:e.target.value.replace(/\D/g,'').slice(0,19).replace(/(\d{4})(?=\d)/g,'$1 ')})} />
                      <input style={{...inp,marginBottom:8}} type="text" autoComplete="cc-name" placeholder="Nome impresso no cartão" value={taxaCartao.nome}
                        onChange={e=>setTaxaCartao({...taxaCartao,nome:e.target.value.toUpperCase()})} />
                      <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8,marginBottom:10}}>
                        <input style={inp} type="text" inputMode="numeric" autoComplete="cc-exp" placeholder="MM/AA" value={taxaCartao.validade}
                          onChange={e=>{const d=e.target.value.replace(/\D/g,'').slice(0,4);setTaxaCartao({...taxaCartao,validade:d.length>2?`${d.slice(0,2)}/${d.slice(2)}`:d})}} />
                        <input style={inp} type="text" inputMode="numeric" autoComplete="cc-csc" placeholder="CVV" maxLength={4} value={taxaCartao.cvv}
                          onChange={e=>setTaxaCartao({...taxaCartao,cvv:e.target.value.replace(/\D/g,'')})} />
                      </div>
                      <label style={{display:'flex',alignItems:'center',gap:8,fontSize:13,color:'#aaa',cursor:'pointer'}}>
                        <input type="checkbox" checked={taxaSalvar} onChange={e=>setTaxaSalvar(e.target.checked)} />
                        Salvar cartão para as próximas
                      </label>
                    </div>
                  )}

                  {taxaErro&&<div style={{background:'#ff2d9b15',border:'1px solid #ff2d9b44',borderRadius:8,padding:'0.6rem 1rem',fontSize:13,color:ACCENT,marginBottom:'1rem'}}>{taxaErro}</div>}
                  {taxaPrecisaCadastro&&(
                    <button onClick={()=>router.push('/cadastrar-cartao')} style={{width:'100%',background:'transparent',border:`1px solid ${AMARELO}66`,color:AMARELO,borderRadius:10,padding:'0.7rem',fontSize:13,fontWeight:600,cursor:'pointer',marginBottom:'1rem',fontFamily:"'DM Sans', sans-serif"}}>Cadastrar cartão</button>
                  )}

                  <button onClick={pagarTaxa} disabled={travado}
                    style={{width:'100%',background:travado?'#3a3320':AMARELO,color:travado?'#887':'#000',border:'none',borderRadius:10,padding:'0.85rem',fontWeight:700,fontSize:14,cursor:travado?'default':'pointer',fontFamily:"'DM Sans', sans-serif"}}>
                    {taxaPagando ? 'Processando...' : `Pagar ${reais(modalTaxa.valor)} e ${ehTroca?'trocar':'cancelar'}`}
                  </button>
                  <button onClick={fechar} disabled={taxaPagando} style={{width:'100%',marginTop:8,background:'transparent',border:'1px solid #333',borderRadius:10,padding:'0.85rem',color:'#888',fontSize:14,cursor:taxaPagando?'default':'pointer',fontFamily:"'DM Sans', sans-serif"}}>
                    {ehTroca ? 'Manter horário atual' : 'Manter reserva'}
                  </button>
                </>
              )}
            </div>
          </div>
        )
      })()}

      {/* MODAL SAIR FILA */}
      {modalSairFila&&(
        <div style={{position:'fixed',inset:0,background:'#000000cc',zIndex:100,display:'flex',alignItems:'center',justifyContent:'center',padding:'1rem'}}>
          <div style={{background:'#111',border:`1px solid ${AMARELO}44`,borderRadius:20,width:'100%',maxWidth:400,padding:'1.5rem'}}>
            <div style={{fontFamily:"'Bebas Neue', sans-serif",fontSize:20,color:AMARELO,marginBottom:4}}>SAIR DA FILA</div>
            <div style={{fontSize:13,color:'#555',marginBottom:'1.25rem',textTransform:'capitalize'}}>
              {new Date(modalSairFila.data+'T12:00:00').toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'long'})} · {(modalSairFila.horario||'').slice(0,5)}
            </div>
            <div style={{background:'#120d00',border:`1px solid ${AMARELO}33`,borderRadius:10,padding:'0.85rem',marginBottom:'1.25rem',fontSize:13,color:'#ddd',lineHeight:1.6}}>
              Você ainda não foi confirmado. Pode sair sem multa ou desconto de crédito.
            </div>
            <div style={{display:'flex',gap:8}}>
              <button onClick={()=>setModalSairFila(null)} style={{flex:1,background:'transparent',border:'1px solid #333',borderRadius:10,padding:'0.85rem',color:'#888',fontSize:14,cursor:'pointer',fontFamily:"'DM Sans', sans-serif"}}>Voltar</button>
              <button onClick={sairDaFila} disabled={saindoFila} style={{flex:2,background:AMARELO,color:'#000',border:'none',borderRadius:10,padding:'0.85rem',fontWeight:700,fontSize:14,cursor:saindoFila?'default':'pointer',fontFamily:"'DM Sans', sans-serif",opacity:saindoFila?0.7:1}}>
                {saindoFila?'Saindo...':'Confirmar saída'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
