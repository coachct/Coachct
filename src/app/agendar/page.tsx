'use client'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/hooks/useAuth'
import { useUnidade } from '@/hooks/useUnidade'
import { createClient } from '@/lib/supabase'
import { gradeExtraDoDia, coachesComFixaSubstituida } from '@/lib/grade'
import { coachesFdsPorHora, coachFdsAtende } from '@/lib/fds-ct'
import { escalaFdsValida } from '@/lib/escala-fds-valida'
import { dashboardDoRole } from '@/lib/auth-redirect'
import { filaEncerrada } from '@/lib/tempo'
import { mensagemTravaApp } from '@/lib/utils'
import { TEXTO_TERMO_WELLHUB_TOTALPASS, VERSAO_TERMO_WELLHUB_TOTALPASS } from '@/lib/contratos/termo-wellhub-totalpass'
import SiteHeader from '@/components/SiteHeader'
import ModalTelefone from '@/components/ModalTelefone'
import CompraCreditoExtra, { type CreditoExtraStatus } from '@/components/CompraCreditoExtra'
import AppProCard from '@/components/AppProCard'
import ModalPlanoParceiro from '@/components/ModalPlanoParceiro'
import { appDoTipoCredito, appsComPlanoInformado, gravarPlanoParceiro, type AppParceiro } from '@/lib/plano-parceiro'

const ACCENT  = '#ff2d9b'
const CYAN    = '#00e5ff'
const AMARELO = '#ffaa00'
const VERMELHO = '#ff4444'

// Bloqueio de agendamento do Coach CT: texto que o cliente vê no lugar da grade.
const MSG_CT_1_POR_DIA = 'Você já tem um treino agendado no Coach CT neste dia. É permitido apenas um agendamento por dia.'
const MSG_AGENDAMENTO_CT_BLOQUEADO ='Notamos que você não tem comparecido aos treinos, o que está ocasionando coaches sem atendimentos em horários que temos alunos querendo agendamentos. Favor entrar em contato com a equipe via whatsapp para liberarmos novamente os seus agendamentos.'
const WHATSAPP_EQUIPE = '5511917555878'

// Clientes que veem o aviso de faltas antes de cada reserva (decisão caso a caso).
// Juliana Gomes: reserva e não comparece desde agosto/2026.
const CLIENTES_AVISO_FALTAS = ['1754f8b2-0794-436e-b46c-1cebbfbf60c1']

// Endereço fixo por nome de unidade (mesma fonte usada na home)
const ENDERECOS_UNIDADES: Record<string, string> = {
  'Just CT': 'Rua Fiandeiras, 392 — Itaim Bibi, São Paulo',
  'JustClub Vila Olímpia': 'Av. Dr. Cardoso de Melo, 1337 — Vila Olímpia, São Paulo',
  'JustClub Pinheiros': 'Rua Deputado Lacerda Franco, 342 — Pinheiros, São Paulo',
}

const DIAS_SEMANA  = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const JANELA_DIAS  = 14

function dentroDaJanelaProximoMes(): boolean {
  const hoje = new Date()
  const ultimoDiaMes = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0).getDate()
  return ultimoDiaMes - hoje.getDate() <= 7
}

// Converte um Date para "AAAA-MM-DD" usando componentes LOCAIS.
// Evita o pulo de dia que o toISOString() causa após as 21h em SP (UTC-3).
function dataLocalStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// Telefone válido = DDD + número (10 ou 11 dígitos)
function telefoneValido(tel: any): boolean {
  const d = String(tel || '').replace(/\D/g, '')
  return d.length >= 10 && d.length <= 11
}

const CONTRATO = `CONTRATO DE ADESÃO — COACH CT / JUST CT

1. OBJETO
O presente contrato regula as condições de uso do serviço Coach CT, que consiste no agendamento de sessões de treinamento personalizado com coaches da unidade Just CT.

2. REGRAS DE AGENDAMENTO
2.1. Wellhub Diamond: até 8 sessões Coach CT por mês-calendário.
2.2. TotalPass TP6: até 10 sessões Coach CT por mês-calendário.
2.3. Plano Avulso Coach CT: crédito válido por 30 dias a partir da compra.
2.4. Coach CT Pro: pacote completo de sessões com janela estendida de 14 dias.
2.5. Os créditos dos planos Wellhub e TotalPass não são acumulativos e renovam-se todo dia 1º de cada mês.
2.6. Agendamentos liberados em janela rolante: 7 dias para Wellhub/TotalPass/Avulso · 14 dias para Coach CT Pro.

3. CANCELAMENTO
3.1. Cancelamentos até 12h antes resultam na devolução do crédito.
3.2. Entre 12h e 3h antes: cancelamento só permitido se houver cliente na fila de espera.
3.3. Menos de 3h antes: não é possível cancelar.

4. POLÍTICA DE FALTAS
4.1. Falta sem cancelamento gera bloqueio de novos agendamentos.
4.2. Para reativação: regularização na recepção do Just CT.
4.3. Agendamentos futuros são cancelados automaticamente.

5. FILA DE ESPERA
5.1. Ao entrar na fila de espera, o cliente aceita automaticamente as regras.
5.2. Quando uma vaga abrir, o agendamento é confirmado automaticamente.
5.3. As mesmas regras de cancelamento e falta se aplicam — inclusive multa por no-show.
5.4. A confirmação automática pode ocorrer a qualquer momento até 3h antes do treino.

6. ACEITE
Ao concluir o cadastro, o cliente declara ter lido e concordado com todos os termos acima.`

function parsePlanoKey(key: string): { label: string; icon: string } {
  const lower = key.toLowerCase()
  let tipo = ''
  let icon = '🏋️'
  if (lower.startsWith('coach_ct_pro')) { tipo = 'Coach CT Pro'; icon = '🏆' }
  else if (lower.startsWith('wellhub')) { tipo = 'Wellhub'; icon = '💜' }
  else if (lower.startsWith('totalpass')) { tipo = 'TotalPass'; icon = '🔵' }
  else if (lower.startsWith('avulso') || lower.startsWith('credito')) { tipo = 'Crédito Avulso'; icon = '🎟️' }
  else { tipo = key }
  let slugUnidade = lower.startsWith('coach_ct_pro') ? key.substring('coach_ct_pro_'.length) : key.split('_').slice(1).join('_')
  const nomeUnidade: Record<string, string> = { just_ct: 'Just CT', just_club_vila_olimpia: 'Just Club Vila Olímpia', just_club_pinheiros: 'Just Club Pinheiros' }
  return { label: `${tipo} — ${nomeUnidade[slugUnidade] || slugUnidade.replace(/_/g, ' ')}`, icon }
}

function HalterSVG({ estado, onClick }: { estado: 'livre' | 'ocupado' | 'meu' | 'fila' | 'bloqueado', onClick?: () => void }) {
  const cor = estado === 'ocupado' ? '#555' : estado === 'meu' ? CYAN : estado === 'fila' ? AMARELO : estado === 'bloqueado' ? '#ff4444' : ACCENT
  const opacity = estado === 'bloqueado' ? 0.4 : 1
  // Anilha grande por dentro, pequena por fora. Ocupado = só contorno (não some no fundo preto).
  const contorno = estado === 'ocupado'
  return (
    <svg width="36" height="36" viewBox="0 0 48 28" style={{ opacity, flexShrink: 0, cursor: estado === 'livre' ? 'pointer' : 'default' }} onClick={estado === 'livre' ? onClick : undefined}>
      {contorno ? (
        <g fill="none" stroke={cor} strokeWidth="1.6">
          <rect x="10" y="4" width="5" height="20" rx="1.5" />
          <rect x="33" y="4" width="5" height="20" rx="1.5" />
          <rect x="5" y="8" width="4" height="12" rx="1.5" />
          <rect x="39" y="8" width="4" height="12" rx="1.5" />
          <path d="M15 14h18M1.5 14H5M43 14h3.5" />
        </g>
      ) : (
        <g fill={cor}>
          <rect x="15" y="12" width="18" height="4" rx="1" />
          <rect x="10" y="4" width="5" height="20" rx="1.5" />
          <rect x="33" y="4" width="5" height="20" rx="1.5" />
          <rect x="5" y="8" width="4" height="12" rx="1.5" />
          <rect x="39" y="8" width="4" height="12" rx="1.5" />
          <rect x="1.5" y="12.5" width="3.5" height="3" rx="1" />
          <rect x="43" y="12.5" width="3.5" height="3" rx="1" />
        </g>
      )}
    </svg>
  )
}

// ─── Card de seleção de unidade ───────────────────────────────────────────────
function CardUnidade({ unidade, onClick }: { unidade: any; onClick: () => void }) {
  const [hover, setHover] = useState(false)
  const isClub = unidade.tipo === 'club'
  const cor = isClub ? CYAN : ACCENT

  return (
    <div
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        border: `1.5px solid ${hover ? cor : '#2a2a2a'}`,
        background: hover ? `${cor}10` : '#111',
        borderRadius: 16,
        padding: '1.5rem',
        cursor: 'pointer',
        transition: 'all .2s',
        display: 'flex',
        alignItems: 'center',
        gap: '1.25rem',
      }}
    >
      <div style={{
        width: 56, height: 56, borderRadius: 14, flexShrink: 0,
        background: `${cor}18`, border: `1px solid ${cor}33`,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 28,
      }}>
        {isClub ? '⚡' : '🏋️'}
      </div>

      <div style={{ flex: 1 }}>
        <div style={{
          fontFamily: "'Bebas Neue', sans-serif",
          fontSize: 22, letterSpacing: 1,
          color: hover ? cor : '#fff',
          transition: 'color .2s',
        }}>
          {unidade.nome}
        </div>
        <div style={{ fontSize: 13, color: '#555', marginTop: 2 }}>
          {isClub
            ? `Aulas coletivas · Lift · Running + Funcional${unidade.nome === 'JustClub Vila Olímpia' ? ' · Running & Hybrid' : ''}`
            : 'Personal training · Treino individual com coach'}
        </div>
        {ENDERECOS_UNIDADES[unidade.nome] && (
          <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start', marginTop: 8, fontSize: 12, color: '#666', lineHeight: 1.4 }}>
            <span style={{ flexShrink: 0 }}>📍</span>
            <span>{ENDERECOS_UNIDADES[unidade.nome]}</span>
          </div>
        )}
      </div>

      <div style={{
        width: 36, height: 36, borderRadius: '50%',
        border: `1.5px solid ${hover ? cor : '#333'}`,
        color: hover ? cor : '#444',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 18, transition: 'all .2s', flexShrink: 0,
      }}>›</div>
    </div>
  )
}

export default function AgendarPage() {
  const { user, perfil, loading } = useAuth()
  const { unidadeAtiva, setUnidadeAtiva, unidadesPermitidas, loading: loadingUnidade } = useUnidade()
  const router = useRouter()
  const supabase = createClient()

  const [unidadeConfirmada, setUnidadeConfirmada] = useState(false)

  const [diaSel, setDiaSel] = useState(0)
  const [semanaOffset, setSemanaOffset] = useState(0)
  const [periodo, setPeriodo] = useState<'todos' | 'manha' | 'tarde' | 'noite'>('todos')
  const [horarios, setHorarios] = useState<any[]>([])
  const [cliente, setCliente] = useState<any>(null)
  const [loadingHorarios, setLoadingHorarios] = useState(false)
  // ── FIX: estado de loading de saldos separado ─────────────────────────────
  const [loadingSaldos, setLoadingSaldos] = useState(true)
  // ──────────────────────────────────────────────────────────────────────────
  const [tipoDia, setTipoDia] = useState<'util' | 'fds' | 'feriado'>('util')
  const [feriadoDescricao, setFeriadoDescricao] = useState<string>('')
  const [saldoMesAtual, setSaldoMesAtual] = useState<Record<string, any>>({})
  const [saldoMesProximo, setSaldoMesProximo] = useState<Record<string, any>>({})
  // Benefícios Pro seguem o PLANO vigente, não o saldo — ver carregarSaldos().
  const [temBeneficiosPro, setTemBeneficiosPro] = useState(false)
  const [agendamentosNoDia, setAgendamentosNoDia] = useState<any[]>([])
  const [filasDoCliente, setFilasDoCliente] = useState<any[]>([])
  const [filaGeral, setFilaGeral] = useState<any[]>([])
  const [modalSlot, setModalSlot] = useState<{ data: string; hora: string; vagas: number } | null>(null)
  const [tipoCredito, setTipoCredito] = useState<string>('')
  const [wellhubEmailInput, setWellhubEmailInput] = useState('')
  const [coachEscolhido, setCoachEscolhido] = useState<string>('')
  const [coachesDisponiveis, setCoachesDisponiveis] = useState<{ id: string; nome: string }[]>([])
  const [confirmando, setConfirmando] = useState(false)
  const [erroModal, setErroModal] = useState('')
  const [modalFila, setModalFila] = useState<{ data: string; hora: string } | null>(null)
  const [tipoFilaCredito, setTipoFilaCredito] = useState<string>('')
  const [entrandoFila, setEntrandoFila] = useState(false)
  const [erroFila, setErroFila] = useState('')
  const [filaAceite, setFilaAceite] = useState(false)
  const [notifFila, setNotifFila] = useState<'whatsapp' | 'email' | 'nenhuma'>('email')
  const [mostrarContrato, setMostrarContrato] = useState(false)
  const [contratoAssinado, setContratoAssinado] = useState(false)
  const [aceiteCheck, setAceiteCheck] = useState(false)
  const [modalSemPlano, setModalSemPlano] = useState(false)
  const [modalSemCartao, setModalSemCartao] = useState(false)
  const [modalAvisoFaltas, setModalAvisoFaltas] = useState(false)
  const [cobrancasPendentes, setCobrancasPendentes] = useState<any[]>([])
  // Modal de telefone (Pagar.me exige telefone no customer para cobrar multa)
  const [modalTelefone, setModalTelefone] = useState(false)
  const [pendingReserva, setPendingReserva] = useState<(() => void) | null>(null)
  // Certificação de plano parceiro (Wellhub Diamond+ / TotalPass TP6+) na 1ª reserva com crédito de parceiro
  const [jaUsouParceiro, setJaUsouParceiro] = useState(false)
  const [modalCertParceiro, setModalCertParceiro] = useState(false)
  const [aceiteCertParceiro, setAceiteCertParceiro] = useState(false)
  // Plano que o cliente tem no app parceiro (os apps não repassam): pergunta uma vez
  // por app, na reserva. null = não carregou/consulta falhou → não pergunta (nunca trava a reserva).
  const [appsPlanoInformado, setAppsPlanoInformado] = useState<AppParceiro[] | null>(null)
  const [modalPlanoParceiro, setModalPlanoParceiro] = useState<AppParceiro | null>(null)
  // Termo de Adesão Wellhub/TotalPass (multa de no-show R$99): obrigatório pra
  // reservar ou entrar na fila com crédito de parceiro. Quem não tem aceite
  // gravado em termos_aceites assina aqui antes de seguir.
  const [termoCtAssinado, setTermoCtAssinado] = useState(false)
  const [modalTermoCt, setModalTermoCt] = useState(false)
  const [aceiteTermoCt, setAceiteTermoCt] = useState(false)
  const [salvandoTermoCt, setSalvandoTermoCt] = useState(false)
  const [erroTermoCt, setErroTermoCt] = useState('')
  const [acaoAposTermo, setAcaoAposTermo] = useState<{ tipo: string; seguir: () => void } | null>(null)
  // ── Crédito extra por aula (apps parceiros) ────────────────────────────────
  // Vive FORA do saldo_creditos_cliente de propósito: aquele RPC é iterado como
  // "lista de planos agendáveis" aqui e no /minha-conta, e uma chave a mais
  // viraria um plano fantasma selecionável. Ver credito_extra_status no banco.
  const [creditoExtra, setCreditoExtra] = useState<CreditoExtraStatus | null>(null)
  const [modalCompraCE, setModalCompraCE] = useState(false)

  const janelaProximoMesAberta = dentroDaJanelaProximoMes()
  const tipoVisualizacao: 'visitante' | 'coach_ct_pro' | 'padrao' = !user ? 'visitante' : temBeneficiosPro ? 'coach_ct_pro' : 'padrao'

  const temPlanoParceiroAtivo = Object.entries(saldoMesAtual).some(([k, v]: [string, any]) =>
    (k.startsWith('wellhub_') || k.startsWith('totalpass_')) && v?.disponivel > 0
  )
  const precisaCartao = !!cliente && temPlanoParceiroAtivo && !cliente?.pagarme_card_id
  // Gate de telefone: já tem cartão (customer no Pagar.me existe) mas está sem telefone válido
  const precisaTelefone = () => !!cliente?.pagarme_card_id && !telefoneValido(cliente?.telefone)
  const clienteBloqueado = !!cliente?.bloqueado
  const agendamentoCtBloqueado = !!cliente?.agendamento_ct_bloqueado
  // Os dois escondem a grade do mesmo jeito; o que muda é o aviso que aparece no lugar.
  const bloqueioAgenda = !!cliente?.bloqueado || !!cliente?.agendamento_ct_bloqueado
  const temCobrancaPendente = cobrancasPendentes.length > 0

  const diasSemana = Array.from({ length: 7 }, (_, i) => {
    const d = new Date()
    d.setDate(d.getDate() + semanaOffset * 7 + i)
    return d
  })

  // O dia novo da agenda abre em horário aleatório (sorteado no banco, nunca revelado).
  // Até abrir, o último dia de cada janela aparece trancado. O banco também barra a reserva.
  const [aberturaLiberada, setAberturaLiberada] = useState(true)
  useEffect(() => {
    let vivo = true
    const checar = async () => {
      const { data } = await supabase.rpc('ct_abertura_status')
      if (vivo && data) setAberturaLiberada(!!(data as any).liberada)
    }
    checar()
    const t = setInterval(checar, 60_000)
    return () => { vivo = false; clearInterval(t) }
  }, [])

  useEffect(() => {
    if (!loadingUnidade && unidadesPermitidas.length === 1) {
      setUnidadeConfirmada(true)
    }
  }, [loadingUnidade, unidadesPermitidas.length])

  useEffect(() => {
    if (loading) return
    if (perfil && perfil.role && perfil.role !== 'cliente') router.push(dashboardDoRole(perfil.role))
  }, [perfil, loading])

  useEffect(() => { if (perfil) loadCliente() }, [perfil])

  useEffect(() => {
    if (perfil && cliente && unidadeAtiva) {
      carregarSaldos(cliente.id, unidadeAtiva.id)
      carregarCobrancasPendentes(cliente.id)
    }
  }, [unidadeAtiva?.id, cliente?.id])

  useEffect(() => {
    if (unidadeAtiva && !bloqueioAgenda && unidadeConfirmada) loadHorarios()
  }, [diaSel, semanaOffset, perfil, cliente, unidadeAtiva?.id, bloqueioAgenda, unidadeConfirmada])

  async function loadCliente() {
    if (!perfil) return
    const { data } = await supabase.from('clientes').select('*').eq('user_id', perfil.id).maybeSingle()
    setCliente(data)
    if (data) {
      const { count } = await supabase.from('agendamentos').select('*', { count: 'exact', head: true }).eq('cliente_id', data.id)
      setContratoAssinado((count || 0) > 0)
      const { count: countParceiro } = await supabase.from('agendamentos').select('*', { count: 'exact', head: true }).eq('cliente_id', data.id).or('tipo_credito.ilike.wellhub*,tipo_credito.ilike.totalpass*')
      setJaUsouParceiro((countParceiro || 0) > 0)
      const { count: countTermo } = await supabase.from('termos_aceites').select('id', { count: 'exact', head: true }).eq('cliente_id', data.id).ilike('texto_contrato', '%R$ 99,00%')
      setTermoCtAssinado((countTermo || 0) > 0)
      setAppsPlanoInformado(await appsComPlanoInformado(supabase, data.id))
      setNotifFila('email')
    }
  }

  async function carregarCobrancasPendentes(clienteId: string) {
    const { data } = await supabase.from('cobrancas_pendentes').select('*').eq('cliente_id', clienteId).eq('status', 'pendente').order('cobrado_em', { ascending: false })
    setCobrancasPendentes(data || [])
  }

  async function carregarSaldos(clienteId: string, unidadeId: string) {
    // ── FIX: sinaliza início do carregamento de saldos ────────────────────
    setLoadingSaldos(true)
    // ──────────────────────────────────────────────────────────────────────
    const agora = new Date()
    const mesAtual = agora.getMonth() + 1
    const anoAtual = agora.getFullYear()
    const mesProximo = mesAtual === 12 ? 1 : mesAtual + 1
    const anoProximo = mesAtual === 12 ? anoAtual + 1 : anoAtual
    const { data: atual } = await supabase.rpc('saldo_creditos_cliente', { p_cliente_id: clienteId, p_mes: mesAtual, p_ano: anoAtual, p_unidade_id: unidadeId })
    setSaldoMesAtual(atual || {})
    // Carrega sempre o saldo do próximo mês (a agenda de 14 dias pode alcançar o próximo mês)
    const { data: proximo } = await supabase.rpc('saldo_creditos_cliente', { p_cliente_id: clienteId, p_mes: mesProximo, p_ano: anoProximo, p_unidade_id: unidadeId })
    setSaldoMesProximo(proximo || {})
    // ── Benefícios Pro: derivados do PLANO ativo, não do saldo ────────────
    // Cliente com Coach CT Pro vigente mantém janela estendida e escolha de coach
    // mesmo pagando a sessão com crédito de app (Wellhub/TotalPass), e mesmo depois
    // de zerar as sessões do Pro — ele pagou pelo período, não pelo crédito.
    const hojeStr = dataLocalStr(new Date())
    const { data: planosPro } = await supabase
      .from('cliente_planos')
      .select('fim, planos_disponiveis!inner(tipo, unidade_id)')
      .eq('cliente_id', clienteId)
      .eq('ativo', true)
      .eq('planos_disponiveis.tipo', 'coach_ct_pro')
      .eq('planos_disponiveis.unidade_id', unidadeId)
    setTemBeneficiosPro((planosPro || []).some((p: any) => !p.fim || p.fim >= hojeStr))
    // ──────────────────────────────────────────────────────────────────────
    // Crédito extra por aula: estado próprio, nunca misturado ao saldo acima.
    // Com a chave em 'off' e sem cliente em teste, volta {exige:false} e nada
    // aparece na tela — o fluxo fica idêntico ao de hoje.
    try {
      const { data: ce } = await supabase.rpc('credito_extra_status', { p_cliente_id: clienteId, p_unidade_id: unidadeId })
      setCreditoExtra((ce as CreditoExtraStatus) || null)
    } catch { setCreditoExtra(null) }
    // ── FIX: sinaliza fim do carregamento de saldos ───────────────────────
    setLoadingSaldos(false)
    // ──────────────────────────────────────────────────────────────────────
  }

  // Releitura isolada do crédito extra (usada depois de comprar e antes de gravar
  // o agendamento). Devolve o status novo pra quem chamou decidir na hora.
  async function recarregarCreditoExtra(): Promise<CreditoExtraStatus | null> {
    if (!cliente || !unidadeAtiva) return null
    try {
      const { data } = await supabase.rpc('credito_extra_status', { p_cliente_id: cliente.id, p_unidade_id: unidadeAtiva.id })
      const st = (data as CreditoExtraStatus) || null
      setCreditoExtra(st)
      return st
    } catch { return creditoExtra }
  }

  async function loadHorarios() {
    if (!unidadeAtiva) return
    setLoadingHorarios(true)
    try {
      const dataSel = diasSemana[diaSel]
      if (!dataSel) { setHorarios([]); setLoadingHorarios(false); return }
      const diaSem = dataSel.getDay()
      const dataStr = dataLocalStr(dataSel)
      const hoje = dataLocalStr(new Date())
      const agora = new Date()
      const horaAtual = `${String(agora.getHours()).padStart(2, '0')}:${String(agora.getMinutes()).padStart(2, '0')}`
      const isDiaDe = dataStr === hoje
      const { data: feriadoData } = await supabase.from('feriados').select('*').eq('unidade_id', unidadeAtiva.id).eq('data', dataStr).eq('ativo', true).maybeSingle()
      const ehFeriado = !!feriadoData
      const ehFds = diaSem === 0 || diaSem === 6
      const usaEscalaFds = ehFeriado || ehFds
      if (ehFeriado) { setTipoDia('feriado'); setFeriadoDescricao(feriadoData.descricao || '') }
      else if (ehFds) { setTipoDia('fds'); setFeriadoDescricao('') }
      else { setTipoDia('util'); setFeriadoDescricao('') }
      // Coaches de férias/ausência nesta data — não sobem na grade CT.
      const { data: feriasRows } = await supabase.from('coach_ferias').select('coach_id').lte('data_inicio', dataStr).gte('data_fim', dataStr)
      const feriasSet = new Set((feriasRows || []).map((f: any) => f.coach_id))
      let porHora: Record<string, number> = {}
      if (usaEscalaFds) {
        // Só coach ativo e fora de férias (escala_fds guarda user_id; férias guarda coaches.id).
        const escala = await escalaFdsValida(supabase, unidadeAtiva.id, dataStr)
        // Sábado tem dois turnos; domingo/feriado turno único (src/lib/fds-ct.ts).
        const qtdPorHora = coachesFdsPorHora(dataStr, ehFeriado, escala)
        for (const [hora, qtd] of Object.entries(qtdPorHora)) { if (isDiaDe && hora <= horaAtual) continue; porHora[hora] = qtd }
      } else {
        const { data: hors } = await supabase.from('coach_horarios').select('hora, coach_id').eq('dia_semana', diaSem).eq('ativo', true).eq('unidade_id', unidadeAtiva.id)
        // Grade extra do período: só ACRESCENTA coach novo naquela hora (dedup por coach; férias/horário passado respeitados).
        // Se a extra estiver marcada "substitui a grade fixa", a fixa desse coach sai do dia.
        const extra = await gradeExtraDoDia(supabase, { unidadeId: unidadeAtiva.id, dataStr, diaSemana: diaSem })
        const substituidos = coachesComFixaSubstituida(extra)
        const coachPorHora: Record<string, Set<string>> = {}
        for (const h of (hors || [])) { if (feriasSet.has(h.coach_id) || substituidos.has(h.coach_id)) continue; const hora = (h.hora || '').slice(0, 5); if (isDiaDe && hora <= horaAtual) continue; porHora[hora] = (porHora[hora] || 0) + 1; if (!coachPorHora[hora]) coachPorHora[hora] = new Set(); coachPorHora[hora].add(h.coach_id) }
        for (const s of extra) { if (feriasSet.has(s.coach_id)) continue; if (isDiaDe && s.hora <= horaAtual) continue; if (!coachPorHora[s.hora]) coachPorHora[s.hora] = new Set(); if (coachPorHora[s.hora].has(s.coach_id)) continue; coachPorHora[s.hora].add(s.coach_id); porHora[s.hora] = (porHora[s.hora] || 0) + 1 }
      }
      // Ocupação e fila do dia vêm contadas pelo banco (RPC) — o site não lê agendamentos/fila de outros clientes.
      const [ocupRes, bloqueadasRes, agClienteRes, filasRes] = await Promise.allSettled([
        supabase.rpc('ct_ocupacao_dia', { p_unidade_id: unidadeAtiva.id, p_data: dataStr }),
        supabase.from('vagas_bloqueadas').select('horario, quantidade').eq('data', dataStr).eq('ativo', true).eq('unidade_id', unidadeAtiva.id),
        cliente ? supabase.from('agendamentos').select('horario, tipo_credito, status').eq('data', dataStr).eq('cliente_id', cliente.id).eq('unidade_id', unidadeAtiva.id) : Promise.resolve({ data: [] as any[] }),
        cliente ? supabase.from('fila_espera').select('horario').eq('data', dataStr).eq('cliente_id', cliente.id).eq('unidade_id', unidadeAtiva.id) : Promise.resolve({ data: [] as any[] }),
      ])
      const ocupRows: any[] = (ocupRes.status === 'fulfilled' ? (ocupRes.value as any).data : []) || []
      const filaGeralData = ocupRows.filter((r: any) => (r.fila || 0) > 0).map((r: any) => ({ horario: r.horario }))
      const bloqueadas = bloqueadasRes.status === 'fulfilled' ? (bloqueadasRes.value as any).data : []
      const agCliente = agClienteRes.status === 'fulfilled' ? (agClienteRes.value as any).data : []
      const filas = filasRes.status === 'fulfilled' ? (filasRes.value as any).data : []
      const ocupados: Record<string, number> = {}
      for (const a of ocupRows) { const hora = (a.horario || '').slice(0, 5); ocupados[hora] = (ocupados[hora] || 0) + (a.agendados || 0) }
      const bloqueadasMap: Record<string, number> = {}
      for (const b of (bloqueadas || [])) { const hora = (b.horario || '').slice(0, 5); bloqueadasMap[hora] = (bloqueadasMap[hora] || 0) + (b.quantidade || 1) }
      const resultado = Object.entries(porHora).map(([hora, total]) => {
        const bloq = bloqueadasMap[hora] || 0
        const ocup = ocupados[hora] || 0
        return { hora, total, ocupados: ocup, bloqueadas: bloq, livres: Math.max(0, total - ocup - bloq) }
      })
        // Horário com 100% das vagas bloqueadas (e nenhum aluno agendado) some do site —
        // não vira "LOTADO" fantasma. Equipe continua vendo na recepção/admin.
        .filter(h => h.bloqueadas < h.total)
        .sort((a, b) => a.hora.localeCompare(b.hora))
      setHorarios(resultado)
      setAgendamentosNoDia(agCliente || [])
      setFilasDoCliente(filas || [])
      setFilaGeral(filaGeralData || [])
    } catch (err) {
      console.error('Erro:', err)
      setHorarios([])
    } finally {
      setLoadingHorarios(false)
    }
  }

  async function carregarCoachesDisponiveis(dataStr: string, horaStr: string) {
    if (!unidadeAtiva) return
    const diaSem = new Date(dataStr + 'T12:00:00').getDay()
    const { data: feriadoData } = await supabase.from('feriados').select('*').eq('unidade_id', unidadeAtiva.id).eq('data', dataStr).eq('ativo', true).maybeSingle()
    const usaEscalaFds = !!feriadoData || diaSem === 0 || diaSem === 6
    // Coaches de férias/ausência nesta data (coach_ferias.coach_id = coaches.id).
    const { data: feriasRows } = await supabase.from('coach_ferias').select('coach_id').lte('data_inicio', dataStr).gte('data_fim', dataStr)
    const feriasSet = new Set((feriasRows || []).map((f: any) => f.coach_id))
    // Resolve a lista para coaches.id conforme a fonte:
    //  - escala_fds.coach_id guarda USER_ID → precisa converter pra coaches.id
    //  - coach_horarios.coach_id já é coaches.id
    let coachIds: string[] = []
    if (usaEscalaFds) {
      const { data: escala } = await supabase.from('escala_fds').select('coach_id, turno').eq('unidade_id', unidadeAtiva.id).eq('data', dataStr)
      // Só quem atende esse horário (turno do sábado; domingo/feriado todos).
      const userIds = (escala || []).filter((e: any) => coachFdsAtende(dataStr, !!feriadoData, e.turno, horaStr)).map((e: any) => e.coach_id).filter(Boolean)
      if (userIds.length === 0) { setCoachesDisponiveis([]); return }
      const { data: resolvidos } = await supabase.from('coaches').select('id').in('user_id', userIds).eq('ativo', true)
      coachIds = (resolvidos || []).map((c: any) => c.id).filter(Boolean)
    } else {
      const { data: hors } = await supabase.from('coach_horarios').select('coach_id').eq('dia_semana', diaSem).eq('hora', horaStr).eq('ativo', true).eq('unidade_id', unidadeAtiva.id)
      // Grade extra do período: acrescenta coaches escalados extra nessa hora (dedup; férias filtrada abaixo).
      // Busca o dia inteiro (sem filtro de hora) para enxergar quem teve a fixa substituída.
      const extra = await gradeExtraDoDia(supabase, { unidadeId: unidadeAtiva.id, dataStr, diaSemana: diaSem })
      const substituidos = coachesComFixaSubstituida(extra)
      coachIds = (hors || []).map((h: any) => h.coach_id).filter((id: any) => id && !substituidos.has(id))
      for (const s of extra) if (s.hora === horaStr && !coachIds.includes(s.coach_id)) coachIds.push(s.coach_id)
    }
    // Daqui pra baixo, coachIds são sempre coaches.id (igual a coach_ferias e agendamentos).
    coachIds = coachIds.filter(id => !feriasSet.has(id))
    if (coachIds.length === 0) { setCoachesDisponiveis([]); return }
    const { data: ocupados } = await supabase.rpc('ct_coaches_ocupados', { p_unidade_id: unidadeAtiva.id, p_data: dataStr, p_horario: horaStr + ':00' })
    const idsOcupados = new Set(((ocupados as any[]) || []).map((a: any) => (typeof a === 'string' ? a : a?.ct_coaches_ocupados)))
    const idsDisp = coachIds.filter(id => !idsOcupados.has(id))
    if (idsDisp.length === 0) { setCoachesDisponiveis([]); return }
    const { data: coachesData } = await supabase.from('coaches').select('id, nome').in('id', idsDisp).eq('ativo', true).order('nome')
    setCoachesDisponiveis(coachesData || [])
  }

  const hojeRef = new Date(); hojeRef.setHours(0, 0, 0, 0)
  const dataMaxima = new Date(hojeRef); dataMaxima.setDate(dataMaxima.getDate() + JANELA_DIAS)
  const semanasMaximas = Math.floor(JANELA_DIAS / 7)

  const horariosFiltrados = horarios.filter(h => {
    const hr = parseInt(h.hora)
    if (periodo === 'manha') return hr < 12
    if (periodo === 'tarde') return hr >= 12 && hr < 18
    if (periodo === 'noite') return hr >= 18
    return true
  })

  const dataSelecionada = diasSemana[diaSel]
  const dataSelAposLimite = dataSelecionada > dataMaxima
  const diasDesdHoje = Math.floor((dataSelecionada.getTime() - hojeRef.getTime()) / (1000 * 60 * 60 * 24))
  const isDiaExclusivoPro = diasDesdHoje >= 7 && tipoVisualizacao !== 'coach_ct_pro'
  // Dia novo ainda fechado: 14º dia (Pro) e, fora da visão Pro, também o 7º dia.
  function diaTrancado(d: Date) {
    if (aberturaLiberada) return false
    const off = Math.floor((d.getTime() - hojeRef.getTime()) / (1000 * 60 * 60 * 24))
    return off === 13 || (off === 6 && tipoVisualizacao !== 'coach_ct_pro')
  }
  const diaSelTrancado = diaTrancado(dataSelecionada)

  function jaAgendouNoDia(plano: string) { return agendamentosNoDia.some(a => a.tipo_credito === plano && ['agendado', 'confirmado', 'realizado'].includes(a.status)) }
  // Coach CT: um agendamento por dia, qualquer crédito (trava CT_1_POR_DIA no banco)
  function temAgendamentoNoDia() { return agendamentosNoDia.some(a => ['agendado', 'confirmado', 'realizado'].includes(a.status)) }
  function naFila(hora: string) { return filasDoCliente.some(f => (f.horario || '').slice(0, 5) === hora) }
  function temFilaNoHorario(hora: string) { return filaGeral.some(f => (f.horario || '').slice(0, 5) === hora) }

  function saldoParaData(): Record<string, any> {
    const dataSel = diasSemana[diaSel]
    const agora = new Date()
    const mesmoMes = dataSel.getMonth() === agora.getMonth() && dataSel.getFullYear() === agora.getFullYear()
    if (mesmoMes) return saldoMesAtual
    const saldoMisto: Record<string, any> = { ...saldoMesProximo }
    for (const [chave, info] of Object.entries(saldoMesAtual)) {
      if (chave.startsWith('coach_ct_pro_')) saldoMisto[chave] = info
    }
    return saldoMisto
  }

  function planosDisponiveisParaDia() {
    const saldo = saldoParaData()
    return Object.keys(saldo).filter(p => saldo[p].disponivel > 0 && !jaAgendouNoDia(p))
  }

  const notifOpcoes = [
    { key: 'email', label: 'Email', icon: '📧' },
  ]

  // ── FIX: inclui !loadingSaldos na checagem para evitar falso positivo ─────
  const semPlanoAtivo = !loadingHorarios && !loadingSaldos && !!cliente &&
    Object.keys(saldoMesAtual).length === 0 &&
    Object.keys(saldoMesProximo).length === 0
  // ──────────────────────────────────────────────────────────────────────────

  function tentarAgendar(hora: string, vagas: number, skipTel: boolean = false) {
    if (!user) { router.push('/login'); return }
    if (clienteBloqueado || agendamentoCtBloqueado) return
    if (semPlanoAtivo) { setModalSemPlano(true); return }
    if (precisaCartao) { setModalSemCartao(true); return }
    if (!skipTel && precisaTelefone()) { setPendingReserva(() => () => tentarAgendar(hora, vagas, true)); setModalTelefone(true); return }
    abrirModalReserva(hora, vagas)
  }

  function tentarFila(hora: string, skipTel: boolean = false) {
    if (!user) { router.push('/login'); return }
    if (clienteBloqueado || agendamentoCtBloqueado) return
    // A menos de 3h do treino o cancelamento é bloqueado — nenhuma vaga abre,
    // então a fila fecha e o horário mostra só LOTADO.
    if (filaEncerrada(dataLocalStr(diasSemana[diaSel]), hora)) return
    if (semPlanoAtivo) { setModalSemPlano(true); return }
    if (precisaCartao) { setModalSemCartao(true); return }
    if (!skipTel && precisaTelefone()) { setPendingReserva(() => () => tentarFila(hora, true)); setModalTelefone(true); return }
    abrirModalFila(hora)
  }

  function abrirModalReserva(hora: string, vagas: number) {
    const dataStr = dataLocalStr(diasSemana[diaSel])
    setModalSlot({ data: dataStr, hora, vagas })
    setTipoCredito(''); setCoachEscolhido(''); setCoachesDisponiveis([]); setErroModal('')
    // NÃO pré-preencher com o email da conta (mesma regra do /aulas): quase nunca é o
    // email do Wellhub, e a pessoa confirmava o errado sem perceber.
    setWellhubEmailInput(cliente?.wellhub_email || '')
    if (!contratoAssinado) setMostrarContrato(true)
  }

  // Wellhub sem vínculo (sem wellhub_id nem wellhub_email): o check-in não casa com a
  // reserva e a trava do modo errado (Musculação no lugar de Personal) não pega.
  function faltaVinculoWellhub(tipo: string) {
    return tipo.startsWith('wellhub_') && !cliente?.wellhub_id && !cliente?.wellhub_email
  }
  const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

  function abrirModalFila(hora: string) {
    const dataStr = dataLocalStr(diasSemana[diaSel])
    setModalFila({ data: dataStr, hora })
    setTipoFilaCredito(''); setErroFila(''); setFilaAceite(false)
    setNotifFila('email')
    if (!contratoAssinado) setMostrarContrato(true)
  }

  useEffect(() => {
    if (!modalSlot || !tipoCredito) { setCoachesDisponiveis([]); setCoachEscolhido(''); return }
    if (temBeneficiosPro) carregarCoachesDisponiveis(modalSlot.data, modalSlot.hora)
    else { setCoachesDisponiveis([]); setCoachEscolhido('') }
  }, [tipoCredito, modalSlot?.hora, modalSlot?.data, temBeneficiosPro])

  // Dispara o email de confirmação (fire-and-forget; não trava nem quebra a UX se falhar).
  async function dispararEmailAgendamento(agendamentoId: string) {
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.access_token) return
      fetch('/api/notificacoes/reserva-confirmada', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ tipo: 'ct', agendamentoId }),
      }).catch(() => {})
    } catch {}
  }
  function pedirTermoCt(tipo: string, seguir: () => void) {
    setAceiteTermoCt(false); setErroTermoCt('')
    setAcaoAposTermo({ tipo, seguir })
    setModalTermoCt(true)
  }
  async function aceitarTermoCt() {
    if (!aceiteTermoCt || !cliente || !acaoAposTermo || salvandoTermoCt) return
    setSalvandoTermoCt(true); setErroTermoCt('')
    const tipoPlano = acaoAposTermo.tipo.startsWith('totalpass_') ? 'totalpass' : 'wellhub'
    const { data: cp } = await supabase.from('cliente_planos')
      .select('id, planos_disponiveis!inner(tipo, unidade_id)')
      .eq('cliente_id', cliente.id).eq('ativo', true)
      .eq('planos_disponiveis.tipo', tipoPlano)
      .eq('planos_disponiveis.unidade_id', unidadeAtiva?.id || '')
      .limit(1).maybeSingle()
    const { error } = await supabase.from('termos_aceites').insert({
      cliente_id: cliente.id,
      cliente_plano_id: cp?.id || null,
      tipo_plano: tipoPlano,
      nome_digitado: cliente.nome || '',
      cpf_confirmado: cliente.cpf,
      user_agent: navigator.userAgent,
      modo_aceite: 'online',
      versao_contrato: VERSAO_TERMO_WELLHUB_TOTALPASS,
      texto_contrato: TEXTO_TERMO_WELLHUB_TOTALPASS,
    })
    setSalvandoTermoCt(false)
    if (error) { setErroTermoCt('Não foi possível registrar o aceite. Tente novamente.'); return }
    setTermoCtAssinado(true)
    setModalTermoCt(false)
    const seguir = acaoAposTermo.seguir
    setAcaoAposTermo(null)
    seguir()
  }
  // Cliente marcou o plano do app: grava e segue a reserva. Se a gravação falhar,
  // a reserva segue do mesmo jeito (pergunta de novo na próxima).
  async function confirmarPlanoParceiro(plano: string) {
    const app = modalPlanoParceiro
    if (!app || !cliente) return
    const ok = await gravarPlanoParceiro(supabase, { clienteId: cliente.id, app, plano, origem: 'reserva_ct', unidadeId: unidadeAtiva?.id })
    if (ok) setAppsPlanoInformado(prev => [...(prev || []), app])
    setModalPlanoParceiro(null)
    handleConfirmarReserva(true, true, true)
  }
  function handleConfirmarReserva(avisoFaltasRespondido = false, termoOk = false, planoOk = false) {
    if (!avisoFaltasRespondido && cliente && CLIENTES_AVISO_FALTAS.includes(cliente.id)) {
      setModalAvisoFaltas(true)
      return
    }
    if (faltaVinculoWellhub(tipoCredito) && !EMAIL_RE.test(wellhubEmailInput.trim())) {
      setErroModal('Informe o email que você usa no Wellhub — é o que valida seu check-in na chegada.')
      return
    }
    const ehParceiro = tipoCredito.startsWith('wellhub_') || tipoCredito.startsWith('totalpass_')
    if (ehParceiro && !termoOk && !termoCtAssinado) {
      pedirTermoCt(tipoCredito, () => handleConfirmarReserva(true, true))
      return
    }
    const appParceiro = appDoTipoCredito(tipoCredito)
    if (appParceiro && !planoOk && appsPlanoInformado && !appsPlanoInformado.includes(appParceiro)) {
      setModalPlanoParceiro(appParceiro)
      return
    }
    if (ehParceiro && !jaUsouParceiro) {
      setAceiteCertParceiro(false)
      setModalCertParceiro(true)
      return
    }
    confirmarAgendamento()
  }
  // Resposta "Não" ao aviso de faltas: não reserva e avisa a equipe (fire-and-forget).
  async function responderAvisoFaltasNao() {
    const slot = modalSlot
    setModalAvisoFaltas(false)
    setModalSlot(null)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.access_token || !slot) return
      fetch('/api/notificacoes/aviso-faltas-resposta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ data: slot.data, hora: slot.hora, unidade: unidadeAtiva?.nome || '' }),
      }).catch(() => {})
    } catch {}
  }
  async function confirmarAgendamento() {
    if (!tipoCredito) { setErroModal('Selecione como vai usar esta sessão.'); return }
    if (!modalSlot || !cliente || !unidadeAtiva) return
    if (clienteBloqueado) { setErroModal('Sua conta está bloqueada.'); return }
    if (agendamentoCtBloqueado) { setErroModal(MSG_AGENDAMENTO_CT_BLOQUEADO); return }
    if (temAgendamentoNoDia()) { setErroModal(MSG_CT_1_POR_DIA); return }
    const agora = new Date()
    const dataSel = diasSemana[diaSel]
    const mesmoMes = dataSel.getMonth() === agora.getMonth() && dataSel.getFullYear() === agora.getFullYear()
    const mesRef = mesmoMes ? agora.getMonth() + 1 : (agora.getMonth() === 11 ? 1 : agora.getMonth() + 2)
    const anoRef = mesmoMes ? agora.getFullYear() : (agora.getMonth() === 11 ? agora.getFullYear() + 1 : agora.getFullYear())
    const { data: saldoAtualizado } = await supabase.rpc('saldo_creditos_cliente', { p_cliente_id: cliente.id, p_mes: mesRef, p_ano: anoRef, p_unidade_id: unidadeAtiva.id })
    if (!saldoAtualizado || !saldoAtualizado[tipoCredito] || saldoAtualizado[tipoCredito].disponivel <= 0) {
      setErroModal('Saldo insuficiente.'); await carregarSaldos(cliente.id, unidadeAtiva.id); return
    }
    // Crédito extra por aula: se a regra vale pra este cliente e o saldo é zero,
    // abrimos a compra ANTES de tentar gravar. O modal da reserva continua aberto
    // atrás, então o horário escolhido não se perde.
    const ceAtual = await recarregarCreditoExtra()
    if (ceAtual?.exige && (ceAtual.saldo || 0) <= 0) {
      setErroModal(''); setModalCompraCE(true); return
    }
    setConfirmando(true); setErroModal('')
    // Guarda: não agendar se já está na fila do mesmo dia/tipo (evita fila + agendamento simultâneos).
    const { data: naFilaDiaAg } = await supabase
      .from('fila_espera').select('id')
      .eq('cliente_id', cliente.id).eq('data', modalSlot.data)
      .eq('tipo_credito', tipoCredito).eq('unidade_id', unidadeAtiva.id)
      .eq('status', 'aguardando').limit(1)
    if (naFilaDiaAg && naFilaDiaAg.length > 0) {
      const { label } = parsePlanoKey(tipoCredito)
      setErroModal(`Você está na fila de espera de ${label} neste dia. Saia da fila antes de agendar.`)
      setConfirmando(false); return
    }
    // Wellhub sem vínculo: EXIGE o email do Wellhub (igual ao /aulas). É o que casa o
    // check-in com a reserva na chegada. Uma vez informado, nunca mais pede.
    if (faltaVinculoWellhub(tipoCredito)) {
      const e = wellhubEmailInput.trim().toLowerCase()
      if (!EMAIL_RE.test(e)) {
        setErroModal('Informe o email que você usa no Wellhub — é o que valida seu check-in na chegada.')
        setConfirmando(false); return
      }
      try {
        const { data: { session } } = await supabase.auth.getSession()
        const r = await fetch('/api/conta/wellhub-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
          body: JSON.stringify({ email: e }),
        }).then((x) => x.json()).catch(() => ({}))
        if (!r?.ok) { setErroModal('Não deu pra salvar o email do Wellhub. Tente de novo.'); setConfirmando(false); return }
        setCliente((prev: any) => (prev ? { ...prev, wellhub_email: e } : prev))
      } catch { setErroModal('Não deu pra salvar o email do Wellhub. Tente de novo.'); setConfirmando(false); return }
    }
    const payload: any = { cliente_id: cliente.id, data: modalSlot.data, horario: modalSlot.hora + ':00', status: 'agendado', tipo_credito: tipoCredito, unidade_id: unidadeAtiva.id, criado_via: 'cliente' }
    if (temBeneficiosPro && coachEscolhido) { payload.coach_id = coachEscolhido; payload.alocado_por = perfil?.id || null; payload.alocado_em = new Date().toISOString() }
    const { data: novo, error } = await supabase.from('agendamentos').insert(payload).select('id').single()
    if (error) {
      // Rede de segurança pra corrida entre abas: o trigger do banco recusa o
      // insert quando o saldo zerou no meio do caminho. O aluno nunca vê o
      // código cru — abre a mesma tela de compra.
      if (String(error.message || '').includes('CREDITO_EXTRA_INSUFICIENTE')) {
        setConfirmando(false)
        await recarregarCreditoExtra()
        setModalCompraCE(true)
        return
      }
      // Lotou enquanto a tela estava aberta: atualiza a grade pra mostrar LOTADO/fila.
      if (String(error.message || '').includes('CT_HORARIO_LOTADO')) loadHorarios()
      setErroModal(mensagemTravaApp(error) || 'Erro ao agendar. Tente novamente.'); setConfirmando(false); return
    }
    if (novo?.id) dispararEmailAgendamento(novo.id)
    await Promise.all([carregarSaldos(cliente.id, unidadeAtiva.id), loadHorarios()])
    setContratoAssinado(true); setModalSlot(null); setConfirmando(false)
    router.push('/minha-conta')
  }

  async function confirmarFila(skipTel: boolean = false, termoOk: boolean = false) {
    if (!tipoFilaCredito) { setErroFila('Selecione como vai usar esta sessão.'); return }
    if (!filaAceite) { setErroFila('Confirme que entendeu as regras da fila.'); return }
    if (!modalFila || !cliente || !unidadeAtiva) return
    if (clienteBloqueado) { setErroFila('Sua conta está bloqueada.'); return }
    if (agendamentoCtBloqueado) { setErroFila(MSG_AGENDAMENTO_CT_BLOQUEADO); return }
    const filaParceiro = tipoFilaCredito.startsWith('wellhub_') || tipoFilaCredito.startsWith('totalpass_')
    if (filaParceiro && !termoOk && !termoCtAssinado) {
      pedirTermoCt(tipoFilaCredito, () => confirmarFila(skipTel, true))
      return
    }
    // Fila exige telefone (o aviso de promoção é por WhatsApp). Gate independente de cartão.
    if (!skipTel && !telefoneValido(cliente?.telefone)) {
      setPendingReserva(() => () => confirmarFila(true, termoOk))
      setModalTelefone(true)
      return
    }
    setEntrandoFila(true); setErroFila('')
    // Guarda: não entrar na fila se já há agendamento no mesmo dia, qualquer crédito (um agendamento por dia no CT).
    const { data: jaAgDiaFila } = await supabase
      .from('agendamentos').select('id')
      .eq('cliente_id', cliente.id).eq('data', modalFila.data)
      .neq('status', 'cancelado').limit(1)
    if (jaAgDiaFila && jaAgDiaFila.length > 0) {
      setErroFila('Você já tem um treino agendado no Coach CT neste dia. Como é permitido apenas um agendamento por dia, não é possível entrar na fila de outro horário.')
      setEntrandoFila(false); return
    }
    if (notifFila !== cliente.notificacao_preferida) {
      await supabase.from('clientes').update({ notificacao_preferida: notifFila }).eq('id', cliente.id)
      setCliente({ ...cliente, notificacao_preferida: notifFila })
    }
    const { error } = await supabase.from('fila_espera').insert({ cliente_id: cliente.id, data: modalFila.data, horario: modalFila.hora + ':00', tipo_credito: tipoFilaCredito, status: 'aguardando', unidade_id: unidadeAtiva.id })
    if (error) { setErroFila(mensagemTravaApp(error) || 'Erro ao entrar na fila.'); setEntrandoFila(false); return }
    await Promise.all([carregarSaldos(cliente.id, unidadeAtiva.id), loadHorarios()])
    setContratoAssinado(true); setModalFila(null); setEntrandoFila(false)
    router.push('/minha-conta')
  }

  const dataFormatada = (dataStr: string) => new Date(dataStr + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })

  if (loading || loadingUnidade) return (
    <div style={{ minHeight: '100vh', background: '#080808', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ width: 32, height: 32, border: `4px solid ${ACCENT}`, borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
      <style>{`@keyframes spin { to { transform: rotate(360deg) } }`}</style>
    </div>
  )

  const planosDisp = planosDisponiveisParaDia()
  const saldoExibir = saldoParaData()
  const todosSemSaldo = !!cliente && Object.keys(saldoExibir).length > 0 && planosDisp.length === 0
  const temFila = modalSlot ? temFilaNoHorario(modalSlot.hora) : false
  const dataSelEhProximoMes = diasSemana[diaSel].getMonth() !== new Date().getMonth() || diasSemana[diaSel].getFullYear() !== new Date().getFullYear()
  const mostrarEscolhaCoach = temBeneficiosPro

  const mostrarHero = !bloqueioAgenda && unidadesPermitidas.length > 1 && !unidadeConfirmada

  return (
    <div style={{ minHeight: '100vh', background: '#080808', fontFamily: "'DM Sans', sans-serif", color: '#f0f0f0' }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Bebas+Neue&family=DM+Sans:wght@300;400;500;600&family=DM+Mono:wght@400;500&display=swap');
        * { box-sizing: border-box; margin: 0; padding: 0; }
        .dia-btn-h { transition: all .2s; cursor: pointer; flex: 1; min-width: 0; }
        .dia-btn-h:hover { border-color: ${ACCENT} !important; }
        .dia-btn-disabled { opacity: 0.25; cursor: not-allowed !important; }
        .slot-row-h { transition: all .2s; }
        .slot-row-h:hover { border-color: ${ACCENT} !important; background: #ff2d9b08 !important; }
        .nav-semana-btn:hover:not(:disabled) { border-color: ${ACCENT} !important; color: ${ACCENT} !important; }
        .mini-card-pro:hover { border-color: ${ACCENT} !important; }
        .btn-cobranca:hover { opacity: 0.85; }
      `}</style>

      <SiteHeader />

      <div style={{ maxWidth: 700, margin: '0 auto', padding: '6rem 1.5rem 2rem' }}>

        {/* ══ HERO: Seleção de unidade ══ */}
        {mostrarHero ? (
          <div>
            <div style={{ marginBottom: '2.5rem' }}>
              <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 36, color: '#fff', letterSpacing: 1 }}>
                ONDE VOCÊ QUER TREINAR?
              </div>
              <div style={{ fontSize: 14, color: '#444', marginTop: 6 }}>
                Escolha a unidade para ver os horários disponíveis.
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {unidadesPermitidas.map(u => (
                <CardUnidade
                  key={u.id}
                  unidade={u}
                  onClick={() => {
                    if (u.tipo === 'club') {
                      router.push(`/aulas?unidade=${u.id}`)
                    } else {
                      setUnidadeAtiva(u)
                      setUnidadeConfirmada(true)
                      setHorarios([])
                      setDiaSel(0)
                      setSemanaOffset(0)
                    }
                  }}
                />
              ))}
            </div>

            {!user && (
              <div style={{ marginTop: '2rem', background: '#0a0014', border: `1px solid ${ACCENT}22`, borderRadius: 12, padding: '1rem 1.25rem', fontSize: 13, color: '#666', textAlign: 'center' }}>
                👋 Visitante · <span onClick={() => router.push('/login')} style={{ color: ACCENT, cursor: 'pointer', fontWeight: 600 }}>Faça login</span> para reservar treinos.
              </div>
            )}
          </div>

        ) : (
          <>
            <div style={{ marginBottom: '1.5rem' }}>
              <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 32, color: '#fff' }}>AGENDAR TREINO</div>
              <div style={{ fontSize: 14, color: '#555', marginTop: 4 }}>
                {agendamentoCtBloqueado ? 'Agendamentos bloqueados — veja abaixo' : clienteBloqueado ? 'Conta com pendência — veja os detalhes abaixo' : 'Cada halter = uma vaga disponível'}
              </div>
            </div>

            {unidadesPermitidas.length > 1 && (
              <>
              <div style={{ display: 'flex', gap: 8, marginBottom: unidadeAtiva && ENDERECOS_UNIDADES[unidadeAtiva.nome] ? 10 : '1.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                <span style={{ fontSize: 11, color: '#444', textTransform: 'uppercase', letterSpacing: 1 }}>Unidade:</span>
                {unidadesPermitidas.map(u => {
                  const ativa = unidadeAtiva?.id === u.id
                  const cor = u.tipo === 'club' ? CYAN : ACCENT
                  return (
                    <button
                      key={u.id}
                      onClick={() => {
                        if (u.tipo === 'club') {
                          router.push(`/aulas?unidade=${u.id}`)
                        } else {
                          setUnidadeAtiva(u); setHorarios([]); setDiaSel(0); setSemanaOffset(0)
                        }
                      }}
                      style={{
                        padding: '0.35rem 1rem', borderRadius: 20,
                        border: `1.5px solid ${ativa ? cor : '#333'}`,
                        background: ativa ? `${cor}18` : 'transparent',
                        color: ativa ? cor : '#555',
                        fontSize: 12, fontWeight: 600, cursor: 'pointer',
                        fontFamily: "'DM Sans', sans-serif", transition: 'all .2s',
                      }}>
                      {u.nome}
                    </button>
                  )
                })}
                <button
                  onClick={() => setUnidadeConfirmada(false)}
                  style={{ marginLeft: 'auto', padding: '0.3rem 0.75rem', borderRadius: 20, border: '1px solid #222', background: 'transparent', color: '#444', fontSize: 11, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif" }}>
                  ← Voltar
                </button>
              </div>
              {unidadeAtiva && ENDERECOS_UNIDADES[unidadeAtiva.nome] && (
                <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start', marginBottom: '1.5rem', fontSize: 13, color: '#777', lineHeight: 1.4 }}>
                  <span style={{ flexShrink: 0 }}>📍</span>
                  <span>{ENDERECOS_UNIDADES[unidadeAtiva.nome]}</span>
                </div>
              )}
              </>
            )}

            {unidadesPermitidas.length === 1 && unidadeAtiva && (
              <div style={{ marginBottom: '1.5rem' }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: `${ACCENT}15`, border: `1px solid ${ACCENT}44`, borderRadius: 8, padding: '0.35rem 0.85rem' }}>
                  <span style={{ fontSize: 12, color: ACCENT, fontWeight: 600 }}>{unidadeAtiva.nome}</span>
                </div>
                {ENDERECOS_UNIDADES[unidadeAtiva.nome] && (
                  <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start', marginTop: 8, fontSize: 13, color: '#777', lineHeight: 1.4 }}>
                    <span style={{ flexShrink: 0 }}>📍</span>
                    <span>{ENDERECOS_UNIDADES[unidadeAtiva.nome]}</span>
                  </div>
                )}
              </div>
            )}

            {/* ── Bloqueio por cobrança ── */}
            {clienteBloqueado && temCobrancaPendente && (
              <div style={{ background: '#1a0000', border: `2px solid ${VERMELHO}`, borderRadius: 16, padding: '1.5rem', marginBottom: '1.5rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: '1rem' }}>
                  <div style={{ fontSize: 32 }}>🚫</div>
                  <div>
                    <div style={{ fontSize: 18, color: VERMELHO, fontWeight: 700, fontFamily: "'Bebas Neue', sans-serif", letterSpacing: 1 }}>CARTÃO RECUSADO</div>
                    <div style={{ fontSize: 13, color: '#ccc' }}>Não conseguimos cobrar a multa no seu cartão</div>
                  </div>
                </div>
                <div style={{ background: '#0a0000', border: `1px solid ${VERMELHO}33`, borderRadius: 10, padding: '1rem', marginBottom: '1rem' }}>
                  <div style={{ fontSize: 13, color: '#fff', fontWeight: 600, marginBottom: 8 }}>Multas pendentes:</div>
                  {cobrancasPendentes.map((c, i) => (
                    <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.5rem 0', borderBottom: i < cobrancasPendentes.length - 1 ? '1px solid #220000' : 'none' }}>
                      <div>
                        <div style={{ fontSize: 13, color: '#ddd' }}>{c.motivo}</div>
                        <div style={{ fontSize: 11, color: '#666', marginTop: 2 }}>Tentativa em {new Date(c.cobrado_em).toLocaleDateString('pt-BR')}</div>
                      </div>
                      <div style={{ fontSize: 16, color: VERMELHO, fontWeight: 700, fontFamily: "'DM Mono', monospace" }}>R$ {Number(c.valor).toFixed(2).replace('.', ',')}</div>
                    </div>
                  ))}
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, paddingTop: 8, borderTop: `1px solid ${VERMELHO}33` }}>
                    <div style={{ fontSize: 14, color: '#fff', fontWeight: 700 }}>TOTAL</div>
                    <div style={{ fontSize: 18, color: VERMELHO, fontWeight: 700, fontFamily: "'DM Mono', monospace" }}>R$ {cobrancasPendentes.reduce((s, c) => s + Number(c.valor), 0).toFixed(2).replace('.', ',')}</div>
                  </div>
                </div>
                <button onClick={() => router.push('/cadastrar-cartao')} className="btn-cobranca"
                  style={{ width: '100%', background: VERMELHO, color: '#fff', border: 'none', borderRadius: 10, padding: '0.85rem 1.25rem', fontWeight: 700, fontSize: 14, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif" }}>
                  💳 Atualizar cartão e regularizar
                </button>
              </div>
            )}

            {clienteBloqueado && !temCobrancaPendente && (
              <div style={{ background: '#1a1000', border: `2px solid ${AMARELO}`, borderRadius: 16, padding: '1.5rem', marginBottom: '1.5rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: '0.75rem' }}>
                  <div style={{ fontSize: 32 }}>🔒</div>
                  <div>
                    <div style={{ fontSize: 18, color: AMARELO, fontWeight: 700, fontFamily: "'Bebas Neue', sans-serif", letterSpacing: 1 }}>REGULARIZE PARA LIBERAR</div>
                    <div style={{ fontSize: 13, color: '#ccc' }}>Conta temporariamente bloqueada</div>
                  </div>
                </div>
                <div style={{ fontSize: 14, color: '#ddd', lineHeight: 1.7, marginBottom: '1rem' }}>
                  {cliente?.motivo_bloqueio || 'Há uma multa de falta a regularizar. Cadastre ou atualize seu cartão para acertar o pagamento e liberar novos agendamentos.'}
                </div>
                <button onClick={() => router.push('/cadastrar-cartao')}
                  style={{ width: '100%', background: AMARELO, color: '#000', border: 'none', borderRadius: 10, padding: '0.85rem 1.25rem', fontWeight: 700, fontSize: 14, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif" }}>
                  💳 Cadastrar/atualizar cartão e regularizar
                </button>
              </div>
            )}

            {/* Bloqueio de agendamento do Coach CT (clientes.agendamento_ct_bloqueado).
                Não é o bloqueio de multa: ela entra, treina no Club e compra normal —
                só não reserva o Coach CT até falar com a equipe. */}
            {agendamentoCtBloqueado && (
              <div style={{ background: '#1a1000', border: `2px solid ${AMARELO}`, borderRadius: 16, padding: '1.5rem', marginBottom: '1.5rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: '0.75rem' }}>
                  <div style={{ fontSize: 32 }}>🔒</div>
                  <div>
                    <div style={{ fontSize: 18, color: AMARELO, fontWeight: 700, fontFamily: "'Bebas Neue', sans-serif", letterSpacing: 1 }}>AGENDAMENTOS BLOQUEADOS</div>
                    <div style={{ fontSize: 13, color: '#ccc' }}>Fale com a equipe para liberar</div>
                  </div>
                </div>
                <div style={{ fontSize: 14, color: '#ddd', lineHeight: 1.7, marginBottom: '1rem' }}>
                  {MSG_AGENDAMENTO_CT_BLOQUEADO}
                </div>
                <a href={`https://wa.me/${WHATSAPP_EQUIPE}`} target="_blank" rel="noopener noreferrer"
                  style={{ display: 'block', width: '100%', textAlign: 'center', background: AMARELO, color: '#000', border: 'none', borderRadius: 10, padding: '0.85rem 1.25rem', fontWeight: 700, fontSize: 14, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif", textDecoration: 'none' }}>
                  Falar com a equipe no WhatsApp
                </a>
              </div>
            )}

            {!bloqueioAgenda &&tipoVisualizacao === 'visitante' && (
              <div style={{ background: '#0a0014', border: `1px solid ${ACCENT}33`, borderRadius: 12, padding: '0.85rem 1.25rem', marginBottom: '1.5rem', fontSize: 13, color: '#ccc', lineHeight: 1.6 }}>
                👋 Você está navegando como visitante. Faça login para reservar treinos.
              </div>
            )}

            {/* ── FIX: mostra skeleton enquanto saldos carregam, evitando flash do banner errado ── */}
            {!bloqueioAgenda &&loadingSaldos && cliente && (
              <div style={{ background: '#111', border: '1px solid #1a1a1a', borderRadius: 16, padding: '1rem 1.5rem', marginBottom: '1.5rem', display: 'flex', alignItems: 'center', gap: 12 }}>
                <div style={{ width: 16, height: 16, border: `2px solid ${ACCENT}`, borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite', flexShrink: 0 }} />
                <div style={{ fontSize: 13, color: '#444' }}>Verificando plano...</div>
              </div>
            )}

            {!bloqueioAgenda &&!loadingSaldos && semPlanoAtivo && (
              <div style={{ background: '#110008', border: `1.5px solid ${ACCENT}55`, borderRadius: 16, padding: '1.25rem 1.5rem', marginBottom: '1.5rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontSize: 14, color: ACCENT, fontWeight: 700, marginBottom: 4 }}>⚡ Você não tem um plano ativo</div>
                  <div style={{ fontSize: 13, color: '#888', lineHeight: 1.5 }}>Ative seu Wellhub, TotalPass ou compre sessões avulsas para começar a agendar.</div>
                </div>
                <button onClick={() => router.push('/meus-planos')} style={{ background: ACCENT, color: '#fff', border: 'none', borderRadius: 10, padding: '0.65rem 1.25rem', fontWeight: 600, fontSize: 13, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif", whiteSpace: 'nowrap' }}>Ative seu plano →</button>
              </div>
            )}

            {!bloqueioAgenda &&!loadingSaldos && !semPlanoAtivo && precisaCartao && (
              <div style={{ background: '#1a1000', border: `1.5px solid ${AMARELO}55`, borderRadius: 16, padding: '1.25rem 1.5rem', marginBottom: '1.5rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontSize: 14, color: AMARELO, fontWeight: 700, marginBottom: 4 }}>💳 Cadastre um cartão para liberar agendamentos</div>
                  <div style={{ fontSize: 13, color: '#888', lineHeight: 1.5 }}>Como seu plano é Wellhub/TotalPass, precisamos de um cartão registrado. <strong style={{ color: '#fff' }}>Nada será cobrado agora.</strong></div>
                </div>
                <button onClick={() => router.push('/cadastrar-cartao')} style={{ background: AMARELO, color: '#000', border: 'none', borderRadius: 10, padding: '0.65rem 1.25rem', fontWeight: 700, fontSize: 13, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif", whiteSpace: 'nowrap' }}>Cadastrar cartão →</button>
              </div>
            )}

            {!bloqueioAgenda &&janelaProximoMesAberta && cliente && (
              <div style={{ background: '#0a0014', border: `1px solid ${ACCENT}33`, borderRadius: 12, padding: '0.85rem 1.25rem', marginBottom: '1.5rem', fontSize: 13, color: '#ccc', lineHeight: 1.6 }}>
                ✨ Agendamentos para o próximo mês já estão liberados.
              </div>
            )}

            {!bloqueioAgenda &&todosSemSaldo && !dataSelAposLimite && (
              <div style={{ background: '#1a0a00', border: '1px solid #ff660033', borderRadius: 12, padding: '1rem 1.25rem', marginBottom: '1.5rem' }}>
                <div style={{ fontSize: 14, color: AMARELO, fontWeight: 600, marginBottom: 4 }}>⚠️ Sem créditos disponíveis</div>
                <div style={{ fontSize: 13, color: '#666', lineHeight: 1.6 }}>{dataSelEhProximoMes ? 'Você não tem créditos para o mês selecionado.' : 'Seus créditos renovam no dia 1º do próximo mês.'}</div>
              </div>
            )}

            {!bloqueioAgenda &&cliente && Object.keys(saldoExibir).length > 0 && !dataSelAposLimite && (
              <div style={{ display: 'flex', gap: 8, marginBottom: '1.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                {dataSelEhProximoMes && <span style={{ fontSize: 11, color: AMARELO, fontWeight: 600, marginRight: 4 }}>Saldo do próximo mês:</span>}
                {Object.entries(saldoExibir).map(([plano, info]: [string, any]) => {
                  const restante = info.disponivel
                  const { label } = parsePlanoKey(plano)
                  return (
                    <div key={plano} style={{ background: '#111', border: `1px solid ${restante === 0 ? '#333' : restante <= 2 ? '#ffaa0044' : '#ff2d9b33'}`, borderRadius: 10, padding: '0.5rem 1rem', fontSize: 12, color: restante === 0 ? '#444' : restante <= 2 ? AMARELO : ACCENT }}>
                      <span style={{ fontWeight: 600 }}>{restante}</span>
                      <span style={{ color: '#555', marginLeft: 4 }}>/ {info.total} {label}</span>
                    </div>
                  )
                })}
              </div>
            )}

            {/* Check-ins do app do mês acabaram → oferta do App Coach CT PRO */}
            {!bloqueioAgenda && cliente?.id && !dataSelEhProximoMes && !dataSelAposLimite && (
              <AppProCard clienteId={cliente.id} onde="agendar" ocultarAvisoEsgotado={todosSemSaldo} />
            )}

            {/* ── Crédito extra por aula ─────────────────────────────────────
                O TEXTO do aviso mora só na tela principal da conta
                (/minha-conta) — aqui não se repete. O que aparece nesta tela é
                o operacional: saldo e atalho de compra, e só quando a regra já
                vale. Com a chave em 'off' nada disso aparece. */}
            {!bloqueioAgenda &&cliente && creditoExtra?.exige && (
              <div style={{ background: creditoExtra.saldo > 0 ? '#0a0014' : '#1a1000', border: `1.5px solid ${creditoExtra.saldo > 0 ? ACCENT + '44' : AMARELO + '55'}`, borderRadius: 16, padding: '1rem 1.25rem', marginBottom: '1.5rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: creditoExtra.saldo > 0 ? ACCENT : AMARELO, marginBottom: 4 }}>
                    🎫 Crédito de aula · saldo {creditoExtra.saldo}
                  </div>
                  <div style={{ fontSize: 13, color: '#888', lineHeight: 1.5 }}>
                    {creditoExtra.saldo > 0
                      ? 'Cada treino com o Coach CT usa 1 crédito de aula além do check-in no app. Cancelou ou faltou, o crédito volta.'
                      : 'Você precisa de 1 crédito de aula, além do check-in no app, para reservar um treino com o Coach CT.'}
                  </div>
                </div>
                <button onClick={() => setModalCompraCE(true)}
                  style={{ background: creditoExtra.saldo > 0 ? 'transparent' : AMARELO, color: creditoExtra.saldo > 0 ? ACCENT : '#000', border: creditoExtra.saldo > 0 ? `1px solid ${ACCENT}66` : 'none', borderRadius: 10, padding: '0.65rem 1.25rem', fontWeight: 700, fontSize: 13, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif", whiteSpace: 'nowrap' }}>
                  {creditoExtra.saldo > 0 ? 'Comprar mais' : 'Comprar crédito →'}
                </button>
              </div>
            )}

            {!bloqueioAgenda &&isDiaExclusivoPro && !dataSelAposLimite && (
              <div style={{ background: `linear-gradient(90deg, ${ACCENT}22 0%, #08080800 100%)`, border: `1px solid ${ACCENT}55`, borderRadius: 10, padding: '0.75rem 1rem', marginBottom: '0.75rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
                <div style={{ fontSize: 12, color: ACCENT, fontWeight: 700, fontFamily: "'DM Mono', monospace", letterSpacing: 0.5 }}>🏆 AGENDAMENTOS EXCLUSIVOS COACH CT PRO</div>
                <button onClick={() => router.push('/comprar')} style={{ background: ACCENT, color: '#fff', border: 'none', borderRadius: 8, padding: '0.4rem 0.85rem', fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif" }}>CONHECER PLANO →</button>
              </div>
            )}

            {!bloqueioAgenda &&!isDiaExclusivoPro && tipoVisualizacao === 'visitante' && semanaOffset === 0 && (
              <div style={{ background: 'linear-gradient(90deg, #0a1a14 0%, #08080800 100%)', border: `1px solid #2ddd8b33`, borderRadius: 10, padding: '0.6rem 1rem', marginBottom: '0.75rem', fontSize: 12, color: '#2ddd8b', fontWeight: 600, fontFamily: "'DM Mono', monospace", letterSpacing: 0.5 }}>
                📅 AGENDAMENTO LIVRE · próximos 7 dias
              </div>
            )}

            {!bloqueioAgenda &&(
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1.5rem' }}>
                  <button className="nav-semana-btn" onClick={() => { setSemanaOffset(o => Math.max(0, o - 1)); setDiaSel(0) }} disabled={semanaOffset === 0}
                    style={{ width: 36, height: 36, borderRadius: '50%', border: '1px solid #333', background: 'transparent', color: semanaOffset === 0 ? '#333' : '#fff', fontSize: 18, cursor: semanaOffset === 0 ? 'default' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, transition: 'all .2s' }}>‹</button>
                  <div style={{ display: 'flex', gap: 6, flex: 1 }}>
                    {diasSemana.map((d, i) => {
                      const isHoje = semanaOffset === 0 && i === 0
                      const isSel = i === diaSel
                      const diaForaLimite = d > dataMaxima
                      return (
                        <div key={i} className={`dia-btn-h ${diaForaLimite ? 'dia-btn-disabled' : ''}`} onClick={() => !diaForaLimite && setDiaSel(i)}
                          style={{ padding: '0.6rem 0.25rem', borderRadius: 10, border: `1.5px solid ${isSel ? ACCENT : '#222'}`, background: isSel ? `${ACCENT}15` : 'transparent', textAlign: 'center' }}>
                          <div style={{ fontSize: 9, textTransform: 'uppercase', letterSpacing: 1, color: isSel ? ACCENT : '#555', fontWeight: 600, marginBottom: 2 }}>{isHoje ? 'HOJE' : DIAS_SEMANA[d.getDay()]}</div>
                          <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 20, color: isSel ? '#fff' : '#888', lineHeight: 1 }}>{d.getDate()}</div>
                          <div style={{ fontSize: 9, color: isSel ? ACCENT : '#444', textTransform: 'uppercase' }}>{diaTrancado(d) ? '🔒' : d.toLocaleDateString('pt-BR', { month: 'short' })}</div>
                        </div>
                      )
                    })}
                  </div>
                  <button className="nav-semana-btn" onClick={() => { setSemanaOffset(o => Math.min(semanasMaximas, o + 1)); setDiaSel(0) }} disabled={semanaOffset >= semanasMaximas}
                    style={{ width: 36, height: 36, borderRadius: '50%', border: '1px solid #333', background: 'transparent', color: semanaOffset >= semanasMaximas ? '#333' : '#fff', fontSize: 18, cursor: semanaOffset >= semanasMaximas ? 'default' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, transition: 'all .2s' }}>›</button>
                </div>

                {tipoDia === 'feriado' && (
                  <div style={{ background: '#1a1000', border: `1px solid ${AMARELO}44`, borderRadius: 12, padding: '0.85rem 1.25rem', marginBottom: '1rem', fontSize: 13, color: '#ddd', lineHeight: 1.6 }}>
                    ⭐ <strong style={{ color: AMARELO }}>{feriadoDescricao}</strong> — funcionando com escala especial e horários de fim de semana.
                  </div>
                )}

                <div style={{ display: 'flex', gap: 8, marginBottom: '1.5rem', flexWrap: 'wrap' }}>
                  {[{ key: 'todos', label: 'Todos' }, { key: 'manha', label: '🌅 Manhã' }, { key: 'tarde', label: '☀️ Tarde' }, { key: 'noite', label: '🌙 Noite' }].map(p => (
                    <button key={p.key} onClick={() => setPeriodo(p.key as any)}
                      style={{ padding: '0.35rem 1rem', borderRadius: 20, border: `1px solid ${periodo === p.key ? ACCENT : '#333'}`, background: periodo === p.key ? `${ACCENT}20` : 'transparent', color: periodo === p.key ? ACCENT : '#555', fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif" }}>
                      {p.label}
                    </button>
                  ))}
                </div>

                {diaSelTrancado && !dataSelAposLimite ? (
                  <div style={{ background: '#111', border: '1px solid #222', borderRadius: 16, padding: '3rem', textAlign: 'center', color: '#666' }}>
                    <div style={{ fontSize: 14, marginBottom: 8 }}>🔒 Abre hoje, em horário aleatório</div>
                    <div style={{ fontSize: 12, color: '#555' }}>Os horários deste dia são liberados a qualquer momento ao longo do dia.</div>
                  </div>
                ) : dataSelAposLimite ? (
                  <div style={{ background: '#111', border: '1px solid #222', borderRadius: 16, padding: '3rem', textAlign: 'center', color: '#666' }}>
                    <div style={{ fontSize: 14, marginBottom: 8 }}>📅 Data ainda não liberada</div>
                    <div style={{ fontSize: 12, color: '#555' }}>Agendamentos liberados em janela de 14 dias.</div>
                  </div>
                ) : !unidadeAtiva ? (
                  <div style={{ background: '#111', border: '1px solid #222', borderRadius: 16, padding: '3rem', textAlign: 'center', color: '#444' }}>Selecione uma unidade para ver os horários.</div>
                ) : loadingHorarios ? (
                  <div style={{ textAlign: 'center', padding: '3rem', color: '#555' }}>Carregando horários...</div>
                ) : horariosFiltrados.length === 0 ? (
                  <div style={{ background: '#111', border: '1px solid #222', borderRadius: 16, padding: '3rem', textAlign: 'center', color: '#666', lineHeight: 1.7 }}>
                    {tipoDia === 'fds' ? <><div style={{ fontSize: 32, marginBottom: 8 }}>📅</div><div style={{ fontSize: 14, color: '#888' }}>Não há coaches escalados neste dia ainda.</div></>
                      : tipoDia === 'feriado' ? <><div style={{ fontSize: 32, marginBottom: 8 }}>⭐</div><div style={{ fontSize: 14, color: '#888' }}>Feriado sem coaches escalados.</div></>
                      : semanaOffset === 0 && diaSel === 0 ? 'Não há mais horários disponíveis para hoje.' : 'Nenhum horário disponível neste dia.'}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {horariosFiltrados.map((h, i) => {
                      const lotado = h.livres <= 0
                      const clienteNaFila = naFila(h.hora)
                      const jaAgendado = agendamentosNoDia.some(a => (a.horario || '').slice(0, 5) === h.hora && ['agendado', 'confirmado'].includes(a.status))
                      const temFilaEsperaAqui = temFilaNoHorario(h.hora)
                      const semFila = filaEncerrada(dataLocalStr(diasSemana[diaSel]), h.hora)
                      return (
                        <div key={i} className="slot-row-h"
                          style={{ display: 'flex', alignItems: 'center', gap: '1.5rem', padding: '1rem 1.25rem', borderRadius: 12, border: `1px solid ${jaAgendado ? CYAN + '44' : clienteNaFila ? AMARELO + '44' : '#222'}`, background: jaAgendado ? '#00e5ff08' : clienteNaFila ? '#ffaa0008' : '#111' }}>
                          <div style={{ fontFamily: "'DM Mono', monospace", fontSize: 20, fontWeight: 500, color: '#fff', width: 58, flexShrink: 0 }}>{h.hora}</div>
                          <div style={{ display: 'flex', gap: 6, flex: 1, alignItems: 'center', flexWrap: 'wrap' }}>
                            {/* Vagas bloqueadas ficam ocultas do aluno: mostramos só ocupadas + livres */}
                            {Array.from({ length: h.ocupados + h.livres }).map((_, vi) => {
                              let estado: 'livre' | 'ocupado' | 'meu' | 'fila' = 'livre'
                              if (jaAgendado && vi === 0) estado = 'meu'
                              else if (clienteNaFila && vi === 0) estado = 'fila'
                              else if (vi < h.ocupados) estado = 'ocupado'
                              return <HalterSVG key={vi} estado={estado} onClick={!isDiaExclusivoPro ? () => !lotado && !jaAgendado && tentarAgendar(h.hora, h.livres) : undefined} />
                            })}
                          </div>
                          <div style={{ flexShrink: 0, minWidth: 110, textAlign: 'right' }}>
                            {jaAgendado ? (
                              <div style={{ fontSize: 11, color: CYAN, fontWeight: 600 }}>RESERVADO ✓</div>
                            ) : clienteNaFila ? (
                              <div style={{ fontSize: 11, color: AMARELO, fontWeight: 600 }}>NA FILA ⏳</div>
                            ) : isDiaExclusivoPro ? (
                              <div className="mini-card-pro" onClick={() => router.push('/comprar')}
                                style={{ background: '#0d0010', border: `1px solid ${ACCENT}55`, borderRadius: 10, padding: '0.6rem 0.75rem', cursor: 'pointer', textAlign: 'left', transition: 'border-color .2s' }}>
                                <div style={{ fontSize: 10, color: ACCENT, fontWeight: 700, letterSpacing: 0.5, marginBottom: 4, fontFamily: "'DM Mono', monospace" }}>🏆 Exclusivo Pro</div>
                                <div style={{ fontSize: 11, color: '#aaa', textDecoration: 'underline' }}>Conhecer planos →</div>
                              </div>
                            ) : (
                              <>
                                <div style={{ fontSize: 11, fontFamily: "'DM Mono', monospace", color: lotado ? '#ff4444' : h.livres <= 2 ? AMARELO : ACCENT, fontWeight: 600, marginBottom: 4 }}>
                                  {lotado ? 'LOTADO' : h.livres === 1 ? '1 VAGA' : `${h.livres} VAGAS`}
                                </div>
                                {temFilaEsperaAqui && !lotado && <div style={{ fontSize: 9, color: AMARELO, marginBottom: 4 }}>⏳ há fila</div>}
                                {!lotado && <button onClick={() => tentarAgendar(h.hora, h.livres)} style={{ background: ACCENT, color: '#fff', border: 'none', borderRadius: 6, padding: '0.3rem 0.75rem', fontSize: 11, fontWeight: 600, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif" }}>Reservar</button>}
                                {lotado && !semFila && <button onClick={() => tentarFila(h.hora)} style={{ background: 'transparent', color: AMARELO, border: `1px solid ${AMARELO}`, borderRadius: 6, padding: '0.3rem 0.75rem', fontSize: 11, fontWeight: 600, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif" }}>Entrar na fila</button>}
                              </>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>

      {/* ══ MODAIS ══ */}
      {modalSemPlano && (
        <div style={{ position: 'fixed', inset: 0, background: '#000000cc', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div style={{ background: '#111', border: `1.5px solid ${ACCENT}55`, borderRadius: 20, width: '100%', maxWidth: 400, padding: '1.5rem' }}>
            <div style={{ fontSize: 36, marginBottom: '1rem', textAlign: 'center' }}>⚡</div>
            <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 22, color: '#fff', marginBottom: 8, textAlign: 'center' }}>PLANO NECESSÁRIO</div>
            <div style={{ fontSize: 14, color: '#aaa', lineHeight: 1.7, marginBottom: '1.5rem', textAlign: 'center' }}>
              Para agendar você precisa de um plano ativo. Ative seu <strong style={{ color: '#fff' }}>Wellhub</strong>, <strong style={{ color: '#fff' }}>TotalPass</strong> ou compre sessões avulsas.
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => setModalSemPlano(false)} style={{ flex: 1, background: 'transparent', border: '1px solid #333', borderRadius: 10, padding: '0.85rem', color: '#888', fontSize: 14, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif" }}>Fechar</button>
              <button onClick={() => router.push('/meus-planos')} style={{ flex: 2, background: ACCENT, color: '#fff', border: 'none', borderRadius: 10, padding: '0.85rem', fontWeight: 600, fontSize: 15, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif" }}>Ative seu plano →</button>
            </div>
          </div>
        </div>
      )}

      {modalSemCartao && (
        <div style={{ position: 'fixed', inset: 0, background: '#000000cc', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div style={{ background: '#111', border: `1.5px solid ${AMARELO}55`, borderRadius: 20, width: '100%', maxWidth: 420, padding: '1.5rem' }}>
            <div style={{ fontSize: 36, marginBottom: '1rem', textAlign: 'center' }}>💳</div>
            <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 22, color: '#fff', marginBottom: 8, textAlign: 'center' }}>CARTÃO NECESSÁRIO</div>
            <div style={{ fontSize: 14, color: '#aaa', lineHeight: 1.7, marginBottom: '1rem', textAlign: 'center' }}>
              Como seu plano é <strong style={{ color: '#fff' }}>Wellhub/TotalPass</strong>, precisamos de um cartão cadastrado pra cobrir possíveis multas por faltas.
            </div>
            <div style={{ background: '#0a0a0a', border: `1px solid ${AMARELO}33`, borderRadius: 10, padding: '0.75rem 1rem', marginBottom: '1.5rem', fontSize: 13, color: AMARELO, textAlign: 'center', fontWeight: 600 }}>
              🔒 Nada será cobrado agora
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => setModalSemCartao(false)} style={{ flex: 1, background: 'transparent', border: '1px solid #333', borderRadius: 10, padding: '0.85rem', color: '#888', fontSize: 14, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif" }}>Fechar</button>
              <button onClick={() => router.push('/cadastrar-cartao')} style={{ flex: 2, background: AMARELO, color: '#000', border: 'none', borderRadius: 10, padding: '0.85rem', fontWeight: 700, fontSize: 15, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif" }}>Cadastrar cartão →</button>
            </div>
          </div>
        </div>
      )}

      {mostrarContrato && (
        <div style={{ position: 'fixed', inset: 0, background: '#000000cc', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div style={{ background: '#111', border: '1px solid #333', borderRadius: 20, width: '100%', maxWidth: 500, maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
            <div style={{ padding: '1.5rem 1.5rem 1rem', borderBottom: '1px solid #222' }}>
              <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 22, color: '#fff', letterSpacing: 1 }}>CONTRATO COACH CT</div>
              <div style={{ fontSize: 13, color: '#888', marginTop: 4 }}>Leia antes de fazer sua primeira reserva</div>
            </div>
            <div style={{ flex: 1, overflowY: 'auto', padding: '1rem 1.5rem' }}>
              <pre style={{ fontSize: 13, color: '#aaa', lineHeight: 1.8, whiteSpace: 'pre-wrap', fontFamily: "'DM Sans', sans-serif" }}>{CONTRATO}</pre>
            </div>
            <div style={{ padding: '1rem 1.5rem', borderTop: '1px solid #222' }}>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem', cursor: 'pointer', marginBottom: '1rem' }}>
                <input type="checkbox" checked={aceiteCheck} onChange={e => setAceiteCheck(e.target.checked)} style={{ marginTop: 2, accentColor: ACCENT, width: 16, height: 16, flexShrink: 0 }} />
                <span style={{ fontSize: 13, color: '#aaa', lineHeight: 1.5 }}>Li e aceito o contrato e as regras de agendamento, cancelamento e falta.</span>
              </label>
              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={() => { setMostrarContrato(false); setModalSlot(null); setModalFila(null) }} style={{ flex: 1, background: 'transparent', border: '1px solid #333', borderRadius: 10, padding: '0.75rem', color: '#888', fontSize: 14, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif" }}>Cancelar</button>
                <button onClick={() => { if (aceiteCheck) { setContratoAssinado(true); setMostrarContrato(false) } }} disabled={!aceiteCheck}
                  style={{ flex: 2, background: aceiteCheck ? ACCENT : '#333', color: '#fff', border: 'none', borderRadius: 10, padding: '0.75rem', fontWeight: 600, fontSize: 14, cursor: aceiteCheck ? 'pointer' : 'default', fontFamily: "'DM Sans', sans-serif" }}>
                  Aceitar e continuar →
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {modalSlot && !mostrarContrato && (
        <div style={{ position: 'fixed', inset: 0, background: '#000000cc', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div style={{ background: '#111', border: '1px solid #333', borderRadius: 20, width: '100%', maxWidth: 440, padding: '1.5rem', maxHeight: '90vh', overflowY: 'auto' }}>
            <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 22, color: '#fff', marginBottom: 4 }}>CONFIRMAR RESERVA</div>
            <div style={{ fontSize: 13, color: '#555', marginBottom: 2, textTransform: 'capitalize' }}>{dataFormatada(modalSlot.data)} · {modalSlot.hora}</div>
            {unidadeAtiva && <div style={{ fontSize: 12, color: ACCENT, marginBottom: '1.5rem', fontWeight: 600 }}>📍 {unidadeAtiva.nome}</div>}
            <div style={{ marginBottom: '1.5rem' }}>
              <div style={{ fontSize: 12, color: '#555', marginBottom: 8, textTransform: 'uppercase', letterSpacing: 1 }}>Como vai usar esta sessão?</div>
              {planosDisp.length === 0 ? (
                <div style={{ background: '#1a0a00', border: '1px solid #ff660033', borderRadius: 10, padding: '1rem', fontSize: 13, color: AMARELO }}>⚠️ Você não tem créditos disponíveis.</div>
              ) : planosDisp.map(p => {
                const { label, icon } = parsePlanoKey(p)
                return (
                  <div key={p} onClick={() => setTipoCredito(p)}
                    style={{ border: `1.5px solid ${tipoCredito === p ? ACCENT : '#333'}`, background: tipoCredito === p ? `${ACCENT}12` : 'transparent', borderRadius: 10, padding: '0.75rem 1rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: 8, transition: 'all .15s' }}>
                    <span style={{ fontSize: 18 }}>{icon}</span>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 14, fontWeight: 600, color: tipoCredito === p ? '#fff' : '#888' }}>{label}</div>
                      {saldoExibir[p] && <div style={{ fontSize: 11, color: '#555', marginTop: 2 }}>{saldoExibir[p].disponivel} sessões restantes {p.startsWith('coach_ct_pro_') ? 'no plano' : dataSelEhProximoMes ? 'no próximo mês' : 'este mês'}</div>}
                    </div>
                    <div style={{ width: 16, height: 16, borderRadius: '50%', border: `2px solid ${tipoCredito === p ? ACCENT : '#444'}`, background: tipoCredito === p ? ACCENT : 'transparent', flexShrink: 0 }} />
                  </div>
                )
              })}
              {/* Segunda linha: o crédito de aula. Não entra na lista acima de
                  propósito — não é um plano escolhível, é um custo somado. */}
              {creditoExtra?.exige && (
                <div style={{ marginTop: 10, border: `1px solid ${creditoExtra.saldo > 0 ? '#2a2a2a' : AMARELO + '55'}`, background: creditoExtra.saldo > 0 ? '#0a0a0a' : '#1a1000', borderRadius: 10, padding: '0.75rem 1rem', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                  <span style={{ fontSize: 18 }}>🎫</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: creditoExtra.saldo > 0 ? '#ddd' : AMARELO }}>
                      Crédito de aula — saldo {creditoExtra.saldo}
                    </div>
                    <div style={{ fontSize: 11, color: '#555', marginTop: 2 }}>
                      {creditoExtra.saldo > 0 ? 'Este treino usa 1 crédito' : 'Necessário para confirmar este treino'}
                    </div>
                  </div>
                  {creditoExtra.saldo <= 0 && (
                    <button onClick={() => setModalCompraCE(true)}
                      style={{ background: AMARELO, color: '#000', border: 'none', borderRadius: 8, padding: '0.4rem 0.85rem', fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif", flexShrink: 0 }}>
                      Comprar
                    </button>
                  )}
                </div>
              )}
            </div>
            {mostrarEscolhaCoach && (
              <div style={{ marginBottom: '1.5rem' }}>
                <div style={{ fontSize: 12, color: '#555', marginBottom: 8, textTransform: 'uppercase', letterSpacing: 1 }}>Deseja escolher seu coach?</div>
                <select value={coachEscolhido} onChange={e => setCoachEscolhido(e.target.value)}
                  style={{ width: '100%', background: '#0a0a0a', border: `1.5px solid ${coachEscolhido ? ACCENT : '#333'}`, borderRadius: 10, padding: '0.75rem 1rem', color: '#fff', fontSize: 14, fontFamily: "'DM Sans', sans-serif", cursor: 'pointer' }}>
                  <option value="">Qualquer coach disponível</option>
                  {coachesDisponiveis.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
                </select>
                {coachesDisponiveis.length === 0 && <div style={{ fontSize: 11, color: '#666', marginTop: 6 }}>Sem coaches disponíveis pra escolha neste horário.</div>}
              </div>
            )}
            <div style={{ background: temFila ? '#1a1000' : '#0a0a0a', border: `1px solid ${temFila ? AMARELO + '44' : '#1a1a1a'}`, borderRadius: 10, padding: '0.75rem 1rem', marginBottom: '1.5rem', fontSize: 12, lineHeight: 1.7 }}>
              {temFila
                ? <><div style={{ color: AMARELO, fontWeight: 600, marginBottom: 4 }}>⏳ Há fila de espera para este horário</div><div style={{ color: '#888' }}>Cancelamento gratuito <strong style={{ color: '#fff' }}>até 3h antes</strong>. Abaixo de 3h: <strong style={{ color: '#ff4444' }}>bloqueado</strong>.</div></>
                : temBeneficiosPro
                  ? <div style={{ color: '#555' }}>⚠️ Cancelamento gratuito <strong style={{ color: '#888' }}>até 3h antes</strong>. Falta ou não realização do check-in gera bloqueio.</div>
                  : (tipoCredito && !tipoCredito.startsWith('wellhub_') && !tipoCredito.startsWith('totalpass_'))
                    ? <div style={{ color: '#555' }}>⚠️ Cancelamento em <strong style={{ color: '#888' }}>até 12hr</strong> o crédito volta para você, após esse prazo <strong style={{ color: '#aaa' }}>o crédito será consumido</strong> em caso de falta.</div>
                    : <div style={{ color: '#555' }}>⚠️ Voce pode cancelar o seu treino com 12hrs de antecedencia. Cuidado, faltas geram um valor de no-show de R$99,00</div>
              }
            </div>
            {faltaVinculoWellhub(tipoCredito) && (
              <div style={{ background: '#12081a', border: '1px solid #ff2d9b44', borderRadius: 10, padding: '0.9rem 1rem', marginBottom: '1rem' }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#ff5aa6', marginBottom: 6 }}>💜 Confirme seu email do Wellhub</div>
                <div style={{ fontSize: 12, color: '#888', lineHeight: 1.5, marginBottom: 10 }}>
                  É o email que você usa no app do Wellhub — precisamos dele pra validar seu check-in na chegada, sem fila. (Você só informa uma vez.)
                </div>
                <input type="email" inputMode="email" value={wellhubEmailInput} onChange={(ev) => { setWellhubEmailInput(ev.target.value); setErroModal('') }}
                  placeholder="email do app Wellhub"
                  style={{ width: '100%', background: '#0a0a0a', border: '1px solid #2a2a2a', borderRadius: 8, padding: '0.7rem', color: '#fff', fontSize: 14, fontFamily: "'DM Sans', sans-serif" }} />
                {cliente?.email && wellhubEmailInput.trim().toLowerCase() !== String(cliente.email).trim().toLowerCase() && (
                  <button type="button" onClick={() => setWellhubEmailInput(cliente.email)}
                    style={{ marginTop: 8, width: '100%', background: '#0a0a0a', border: '1px dashed #ff2d9b55', borderRadius: 8, padding: '0.55rem', color: '#ff8ac4', fontSize: 12, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif", textAlign: 'left' }}>
                    Uso este: {cliente.email}
                  </button>
                )}
              </div>
            )}
            {erroModal && <div style={{ background: '#ff2d9b15', border: '1px solid #ff2d9b44', borderRadius: 8, padding: '0.6rem 1rem', fontSize: 13, color: ACCENT, marginBottom: '1rem' }}>{erroModal}</div>}
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => setModalSlot(null)} style={{ flex: 1, background: 'transparent', border: '1px solid #333', borderRadius: 10, padding: '0.85rem', color: '#888', fontSize: 14, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif" }}>Cancelar</button>
              <button onClick={() => handleConfirmarReserva()} disabled={confirmando || planosDisp.length === 0}
                style={{ flex: 2, background: planosDisp.length === 0 ? '#222' : ACCENT, color: '#fff', border: 'none', borderRadius: 10, padding: '0.85rem', fontWeight: 600, fontSize: 15, cursor: confirmando || planosDisp.length === 0 ? 'default' : 'pointer', fontFamily: "'DM Sans', sans-serif", opacity: confirmando ? 0.7 : 1 }}>
                {confirmando ? 'Confirmando...' : 'Confirmar reserva ✓'}
              </button>
            </div>
          </div>
        </div>
      )}

      {modalAvisoFaltas && (
        <div style={{ position: 'fixed', inset: 0, background: '#000000e0', zIndex: 110, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div style={{ background: '#111', border: `1px solid ${AMARELO}55`, borderRadius: 20, width: '100%', maxWidth: 420, padding: '1.5rem' }}>
            <div style={{ fontSize: 15, color: '#ddd', lineHeight: 1.6, marginBottom: '1.5rem' }}>
              Notamos que você tem agendado e não comparecido. Deseja continuar com o agendamento?
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={responderAvisoFaltasNao} style={{ flex: 1, background: 'transparent', border: '1px solid #333', borderRadius: 10, padding: '0.85rem', color: '#888', fontSize: 14, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif" }}>Não</button>
              <button onClick={() => { setModalAvisoFaltas(false); handleConfirmarReserva(true) }}
                style={{ flex: 1, background: ACCENT, color: '#fff', border: 'none', borderRadius: 10, padding: '0.85rem', fontWeight: 600, fontSize: 15, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif" }}>Sim</button>
            </div>
          </div>
        </div>
      )}

      {modalPlanoParceiro && (
        <ModalPlanoParceiro app={modalPlanoParceiro} onConfirmar={confirmarPlanoParceiro} onVoltar={() => setModalPlanoParceiro(null)} />
      )}

      {modalCertParceiro && (
        <div style={{ position: 'fixed', inset: 0, background: '#000000e0', zIndex: 110, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div style={{ background: '#111', border: `1px solid ${AMARELO}55`, borderRadius: 20, width: '100%', maxWidth: 460, padding: '1.5rem', maxHeight: '90vh', overflowY: 'auto' }}>
            <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 24, color: AMARELO, letterSpacing: 1, marginBottom: 4 }}>⚠️ CONFIRME SEU PLANO {tipoCredito.startsWith('wellhub_') ? 'WELLHUB' : 'TOTALPASS'}</div>
            <div style={{ fontSize: 13, color: '#888', marginBottom: '1.25rem', lineHeight: 1.5 }}>Leia com atenção antes de confirmar sua primeira reserva com crédito de parceiro.</div>
            <div style={{ background: '#1a1000', border: `1px solid ${AMARELO}44`, borderRadius: 12, padding: '1rem 1.1rem', marginBottom: '1.25rem', fontSize: 14, color: '#ddd', lineHeight: 1.7 }}>
              Para treinar no <strong style={{ color: '#fff' }}>Coach CT</strong> pelo seu plano parceiro, você precisa ter:
              <div style={{ marginTop: 10, marginBottom: 10, padding: '0.6rem 0.9rem', background: '#0a0a0a', borderRadius: 8, border: '1px solid #2a2a2a', color: '#fff', fontWeight: 600, textAlign: 'center' }}>
                {tipoCredito.startsWith('wellhub_') ? 'Wellhub Diamond ou superior' : 'TotalPass TP6 ou superior'}
              </div>
              Se o seu plano for <strong style={{ color: VERMELHO }}>inferior</strong>, este treino <strong style={{ color: VERMELHO }}>não está coberto</strong> e será cobrado como <strong style={{ color: '#fff' }}>avulso: R$ 79,90</strong>.
            </div>
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem', cursor: 'pointer', marginBottom: '1.25rem' }}>
              <input type="checkbox" checked={aceiteCertParceiro} onChange={e => setAceiteCertParceiro(e.target.checked)} style={{ marginTop: 2, accentColor: AMARELO, width: 18, height: 18, flexShrink: 0 }} />
              <span style={{ fontSize: 13, color: '#bbb', lineHeight: 1.5 }}>Confirmo que possuo <strong style={{ color: '#fff' }}>{tipoCredito.startsWith('wellhub_') ? 'Wellhub Diamond ou superior' : 'TotalPass TP6 ou superior'}</strong> e estou ciente de que, se meu plano for inferior, este treino será cobrado como avulso (R$ 79,90).</span>
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => setModalCertParceiro(false)} style={{ flex: 1, background: 'transparent', border: '1px solid #333', borderRadius: 10, padding: '0.85rem', color: '#888', fontSize: 14, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif" }}>Voltar</button>
              <button onClick={() => { if (aceiteCertParceiro && !confirmando) { setModalCertParceiro(false); confirmarAgendamento() } }} disabled={!aceiteCertParceiro || confirmando}
                style={{ flex: 2, background: aceiteCertParceiro ? AMARELO : '#333', color: aceiteCertParceiro ? '#000' : '#666', border: 'none', borderRadius: 10, padding: '0.85rem', fontWeight: 700, fontSize: 15, cursor: aceiteCertParceiro && !confirmando ? 'pointer' : 'default', fontFamily: "'DM Sans', sans-serif" }}>
                {confirmando ? 'Confirmando...' : 'Confirmar e reservar ✓'}
              </button>
            </div>
          </div>
        </div>
      )}

      {modalTermoCt && (
        <div style={{ position: 'fixed', inset: 0, background: '#000000e0', zIndex: 120, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div style={{ background: '#111', border: '1px solid #333', borderRadius: 20, width: '100%', maxWidth: 500, maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
            <div style={{ padding: '1.5rem 1.5rem 1rem', borderBottom: '1px solid #222' }}>
              <div style={{ fontSize: 11, color: ACCENT, fontWeight: 700, letterSpacing: 1, textTransform: 'uppercase' as const }}>📄 Termo de Adesão — Wellhub / TotalPass</div>
            </div>
            <div style={{ flex: 1, overflowY: 'auto', padding: '1rem 1.5rem' }}>
              <pre style={{ fontSize: 12, color: '#aaa', lineHeight: 1.8, whiteSpace: 'pre-wrap', fontFamily: "'DM Sans', sans-serif" }}>{TEXTO_TERMO_WELLHUB_TOTALPASS}</pre>
            </div>
            <div style={{ padding: '1rem 1.5rem', borderTop: '1px solid #222' }}>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem', cursor: 'pointer', marginBottom: '1rem' }}>
                <input type="checkbox" checked={aceiteTermoCt} onChange={e => setAceiteTermoCt(e.target.checked)} style={{ marginTop: 2, accentColor: ACCENT, width: 16, height: 16, flexShrink: 0 }} />
                <span style={{ fontSize: 13, color: '#aaa', lineHeight: 1.5 }}>Li e aceito integralmente o Termo de Adesão Just CT — Wellhub / TotalPass, incluindo as regras de agendamento, cancelamento, multa por no-show e conduta nas dependências da academia.</span>
              </label>
              {erroTermoCt && <div style={{ background: '#ff2d9b15', border: '1px solid #ff2d9b44', borderRadius: 8, padding: '0.6rem 1rem', fontSize: 13, color: ACCENT, marginBottom: '1rem' }}>{erroTermoCt}</div>}
              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={() => { setModalTermoCt(false); setAcaoAposTermo(null) }} style={{ flex: 1, background: 'transparent', border: '1px solid #333', borderRadius: 10, padding: '0.75rem', color: '#888', fontSize: 14, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif" }}>Voltar</button>
                <button onClick={aceitarTermoCt} disabled={!aceiteTermoCt || salvandoTermoCt}
                  style={{ flex: 2, background: aceiteTermoCt ? ACCENT : '#333', color: '#fff', border: 'none', borderRadius: 10, padding: '0.75rem', fontWeight: 600, fontSize: 14, cursor: aceiteTermoCt && !salvandoTermoCt ? 'pointer' : 'default', fontFamily: "'DM Sans', sans-serif" }}>
                  {salvandoTermoCt ? 'Registrando...' : 'Aceitar e continuar →'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {modalFila && !mostrarContrato && (
        <div style={{ position: 'fixed', inset: 0, background: '#000000cc', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div style={{ background: '#111', border: `1px solid ${AMARELO}33`, borderRadius: 20, width: '100%', maxWidth: 440, padding: '1.5rem', maxHeight: '90vh', overflowY: 'auto' }}>
            <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 22, color: AMARELO, marginBottom: 4 }}>FILA DE ESPERA</div>
            <div style={{ fontSize: 13, color: '#555', marginBottom: 2, textTransform: 'capitalize' }}>{dataFormatada(modalFila.data)} · {modalFila.hora}</div>
            {unidadeAtiva && <div style={{ fontSize: 12, color: AMARELO, marginBottom: '1.5rem', fontWeight: 600 }}>📍 {unidadeAtiva.nome}</div>}
            <div style={{ background: '#1a1000', border: `1px solid ${AMARELO}33`, borderRadius: 10, padding: '1rem', marginBottom: '1.5rem', fontSize: 13, color: '#aaa', lineHeight: 1.7 }}>
              <div style={{ color: AMARELO, fontWeight: 600, marginBottom: 6 }}>⚠️ Atenção antes de entrar na fila</div>
              <ul style={{ paddingLeft: '1.2rem', display: 'flex', flexDirection: 'column', gap: 6 }}>
                <li>Se alguém cancelar, <strong style={{ color: '#fff' }}>você será automaticamente reservado</strong> — até 3h antes.</li>
                <li>Após confirmado, cancelamento <strong style={{ color: '#fff' }}>até 3h antes</strong> — só com outra pessoa na fila.</li>
                <li>Falta ou não realização do check-in gera no-show de R$ 99,00.</li>
              </ul>
            </div>
            <div style={{ marginBottom: '1.5rem' }}>
              <div style={{ fontSize: 12, color: '#555', marginBottom: 8, textTransform: 'uppercase', letterSpacing: 1 }}>Usar crédito de qual plano?</div>
              {planosDisp.map(p => {
                const { label, icon } = parsePlanoKey(p)
                return (
                  <div key={p} onClick={() => setTipoFilaCredito(p)}
                    style={{ border: `1.5px solid ${tipoFilaCredito === p ? AMARELO : '#333'}`, background: tipoFilaCredito === p ? `${AMARELO}12` : 'transparent', borderRadius: 10, padding: '0.75rem 1rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: 8, transition: 'all .15s' }}>
                    <span style={{ fontSize: 18 }}>{icon}</span>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 14, fontWeight: 600, color: tipoFilaCredito === p ? '#fff' : '#888' }}>{label}</div>
                      {saldoExibir[p] && <div style={{ fontSize: 11, color: '#555', marginTop: 2 }}>{saldoExibir[p].disponivel} sessões restantes</div>}
                    </div>
                    <div style={{ width: 16, height: 16, borderRadius: '50%', border: `2px solid ${tipoFilaCredito === p ? AMARELO : '#444'}`, background: tipoFilaCredito === p ? AMARELO : 'transparent', flexShrink: 0 }} />
                  </div>
                )
              })}
            </div>
            <div style={{ marginBottom: '1.5rem' }}>
              <div style={{ fontSize: 12, color: '#555', marginBottom: 8, textTransform: 'uppercase', letterSpacing: 1 }}>Como quer ser avisado?</div>
              <div style={{ display: 'flex', gap: 8 }}>
                {notifOpcoes.map(op => (
                  <div key={op.key} onClick={() => setNotifFila(op.key as any)}
                    style={{ flex: 1, border: `1.5px solid ${notifFila === op.key ? AMARELO : '#333'}`, background: notifFila === op.key ? `${AMARELO}12` : 'transparent', borderRadius: 10, padding: '0.6rem 0.5rem', cursor: 'pointer', textAlign: 'center', transition: 'all .15s' }}>
                    <div style={{ fontSize: 20, marginBottom: 4 }}>{op.icon}</div>
                    <div style={{ fontSize: 12, fontWeight: 600, color: notifFila === op.key ? '#fff' : '#666' }}>{op.label}</div>
                  </div>
                ))}
              </div>
            </div>
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem', cursor: 'pointer', marginBottom: '1.5rem' }}>
              <input type="checkbox" checked={filaAceite} onChange={e => setFilaAceite(e.target.checked)} style={{ marginTop: 2, accentColor: AMARELO, width: 16, height: 16, flexShrink: 0 }} />
              <span style={{ fontSize: 13, color: '#888', lineHeight: 1.5 }}>Entendi as regras. Se uma vaga abrir, aceito o agendamento automático.</span>
            </label>
            {erroFila && <div style={{ background: '#ffaa0015', border: '1px solid #ffaa0044', borderRadius: 8, padding: '0.6rem 1rem', fontSize: 13, color: AMARELO, marginBottom: '1rem' }}>{erroFila}</div>}
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => setModalFila(null)} style={{ flex: 1, background: 'transparent', border: '1px solid #333', borderRadius: 10, padding: '0.85rem', color: '#888', fontSize: 14, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif" }}>Cancelar</button>
              <button onClick={() => confirmarFila()} disabled={entrandoFila}
                style={{ flex: 2, background: AMARELO, color: '#000', border: 'none', borderRadius: 10, padding: '0.85rem', fontWeight: 700, fontSize: 15, cursor: entrandoFila ? 'default' : 'pointer', fontFamily: "'DM Sans', sans-serif", opacity: entrandoFila ? 0.7 : 1 }}>
                {entrandoFila ? 'Entrando...' : 'Entrar na fila ⏳'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Compra do crédito extra. Abre por cima do modal de reserva — o horário
          escolhido continua na tela e a pessoa volta pra confirmar. */}
      <CompraCreditoExtra
        aberto={modalCompraCE}
        status={creditoExtra}
        cliente={cliente}
        onFechar={() => setModalCompraCE(false)}
        onComprado={async () => {
          // loadCliente() releva o CPF que a API pode ter gravado na compra.
          await Promise.all([recarregarCreditoExtra(), loadCliente()])
        }}
        subtitulo={modalSlot
          ? `Seu treino de ${dataFormatada(modalSlot.data)} às ${modalSlot.hora} fica guardado — compre e volte para confirmar.`
          : undefined}
      />

      <ModalTelefone
        aberto={modalTelefone}
        onFechar={() => { setModalTelefone(false); setPendingReserva(null) }}
        onSucesso={(tel) => {
          setCliente((prev: any) => prev ? { ...prev, telefone: tel } : prev)
          setModalTelefone(false)
          const acao = pendingReserva
          setPendingReserva(null)
          if (acao) acao()
        }}
      />
    </div>
  )
}
