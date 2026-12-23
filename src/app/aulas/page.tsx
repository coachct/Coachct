'use client'
import { Suspense, useEffect, useState } from 'react'
import { usaPosicao } from '@/lib/club-formato'
import { useRouter, useSearchParams } from 'next/navigation'
import { useAuth } from '@/hooks/useAuth'
import { createClient } from '@/lib/supabase'
import SiteHeader from '@/components/SiteHeader'
import AvisoUnidade, { AvisoPopupPinheiros, AvisoPopupVilaOlimpia } from '@/components/AvisoUnidade'
import ModalTelefone from '@/components/ModalTelefone'
import ModalTermoApps from '@/components/ModalTermoApps'
import { TRECHO_TERMO_VIGENTE } from '@/lib/contratos/termo-wellhub-totalpass'
import EnqueteHorario from '@/components/EnqueteHorario'
import CamposClassPass, { CLASSPASS_VAZIO, classPassFaltando, classPassPayload } from '@/components/CamposClassPass'
import { enqueteDoHorario } from '@/lib/enquete-horario'
import { aulaEncerrada, aulaJaComecou, dataHojeSP, hojeSP, filaEncerrada } from '@/lib/tempo'
import { PINHEIROS_ID, pinheirosNoSite } from '@/lib/pinheiros'
import AvisoCancelamento from '@/components/AvisoCancelamento'
import { mensagemTravaApp, MSG_PREFERENCIA_FREQUENTES, MSG_QUEIMA_CEIA, TREINO_AVULSO_PRODUTO_ID, TEXTO_SEM_CANCELAMENTO } from '@/lib/utils'
import ModalPlanoParceiro from '@/components/ModalPlanoParceiro'
import PopupSuspensaoChargeback from '@/components/PopupSuspensaoChargeback'
import { appDoTipoCredito, appsComPlanoInformado, gravarPlanoParceiro, type AppParceiro } from '@/lib/plano-parceiro'

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(true)
  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768)
    check()
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [])
  return isMobile
}

const ACCENT  = '#ff2d9b'
const CYAN    = '#00e5ff'
const AMARELO = '#ffaa00'
const VERDE   = '#2ddd8b'
const VERMELHO = '#ff4444'

// Endereço fixo por nome de unidade (mesma fonte usada na home e no /agendar)
const ENDERECOS_UNIDADES: Record<string, string> = {
  'Just CT': 'Rua Fiandeiras, 392 — Itaim Bibi, São Paulo',
  'JustClub Vila Olímpia': 'Av. Dr. Cardoso de Melo, 1337 — Vila Olímpia, São Paulo',
  'JustClub Pinheiros': 'Rua Deputado Lacerda Franco, 342 — Pinheiros, São Paulo',
}

const DIAS_ABREV  = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB']
const MESES_ABREV = ['JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ']

function dataLocalStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
}

// Telefone válido = DDD + número (10 ou 11 dígitos)
function telefoneValido(tel: any): boolean {
  const d = String(tel || '').replace(/\D/g, '')
  return d.length >= 10 && d.length <= 11
}

function parsePlanoKey(key: string): { label: string; icon: string } {
  const lower = (key||'').toLowerCase()
  if (lower.startsWith('wellhub'))    return { label: 'Wellhub',       icon: '💜' }
  if (lower.startsWith('totalpass')) return { label: 'TotalPass',     icon: '🔵' }
  if (lower === 'avulso_importado') return { label: 'Crédito Avulso · Club e CT', icon: '🎟️' }
  if (lower.startsWith('avulso') || lower.startsWith('credito')) return { label: 'Crédito Avulso', icon: '🎟️' }
  return { label: key, icon: '🏋️' }
}

function tipoLabel(t: string) {
  if (t === 'lift')              return 'Lift'
  if (t === 'lift_for_girls')   return 'Lift for Girls'
  if (t === 'running_funcional') return 'Running + Funcional'
  if (t === 'treino_hibrido')    return 'Running & Hybrid'
  return t
}

function tipoColor(t: string) {
  if (t === 'lift')              return { bg: '#0a1520', border: '#00e5ff22', text: CYAN,  badge: '#00e5ff18' }
  if (t === 'lift_for_girls')   return { bg: '#150a15', border: '#ff2d9b22', text: ACCENT, badge: '#ff2d9b18' }
  if (t === 'treino_hibrido')   return { bg: '#140a17', border: '#d946ef22', text: '#d946ef', badge: '#d946ef18' }
  return                               { bg: '#0a150a', border: '#2ddd8b22', text: VERDE,  badge: '#2ddd8b18' }
}

// Prioridade: coach escalado pontualmente na ocorrência > coach da grade > null
function primeiroNomeCoachOc(oc: any): string | null {
  const escaladoNome = oc?.coach_escalado?.nome
  if (escaladoNome) return String(escaladoNome).split(' ')[0]
  const gradeNome = oc?.club_aulas?.coaches?.nome
  if (gradeNome) return String(gradeNome).split(' ')[0]
  if (AULAS_EQUIPE_JUST.has(oc?.aula_id)) return 'Equipe Just'
  return null
}
// Aulas inaugurais do Running & Hybrid de 29/11 (09:15 e 10:30): sem coach escalado, o site mostra "Equipe Just".
const AULAS_EQUIPE_JUST = new Set(['491a5673-7e9a-4699-9c7c-c5afb37be1f1', '9acef7d5-08dc-48ca-924d-01dd46678987'])

function IconEsteira({ color }: { color: string }) {
  return (
    <svg width="26" height="22" viewBox="0 0 26 22">
      <rect x="1" y="17" width="24" height="3" rx="1.5" fill={color} opacity="0.35"/>
      <circle cx="17" cy="4.5" r="2.5" fill={color}/>
      <line x1="17" y1="7" x2="15" y2="12" stroke={color} strokeWidth="1.8" strokeLinecap="round"/>
      <line x1="15" y1="12" x2="11" y2="17" stroke={color} strokeWidth="1.8" strokeLinecap="round"/>
      <line x1="15" y1="12" x2="19" y2="16" stroke={color} strokeWidth="1.8" strokeLinecap="round"/>
      <line x1="17" y1="8.5" x2="13" y2="10.5" stroke={color} strokeWidth="1.8" strokeLinecap="round"/>
      <line x1="17" y1="8.5" x2="21" y2="10.5" stroke={color} strokeWidth="1.8" strokeLinecap="round"/>
    </svg>
  )
}

function IconHaltere({ color }: { color: string }) {
  return (
    <svg width="28" height="18" viewBox="0 0 28 18">
      <rect x="0" y="6" width="5" height="6" rx="1.5" fill={color}/>
      <rect x="2" y="4" width="2" height="10" rx="1" fill={color}/>
      <rect x="7" y="8" width="14" height="2.5" rx="1.25" fill={color}/>
      <rect x="23" y="6" width="5" height="6" rx="1.5" fill={color}/>
      <rect x="24" y="4" width="2" height="10" rx="1" fill={color}/>
    </svg>
  )
}

function PosicaoBtn({ label, tomado, selecionado, cor, onClick }: {
  label: string; tomado: boolean; selecionado: boolean; cor: string; onClick: () => void
}) {
  const isR = label.startsWith('R')
  const iconColor = selecionado ? cor : tomado ? '#1f1f1f' : '#555'
  return (
    <button disabled={tomado} onClick={onClick}
      style={{ width:50, height:60, borderRadius:10, border:`1.5px solid ${selecionado?cor:tomado?'#111':'#252525'}`, background:selecionado?`${cor}20`:tomado?'#0a0a0a':'#141414', cursor:tomado?'not-allowed':'pointer', display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', gap:5, transition:'all .15s', padding:'6px 4px' }}>
      {isR ? <IconEsteira color={iconColor}/> : <IconHaltere color={iconColor}/>}
      <span style={{ fontSize:9, fontFamily:"'DM Mono', monospace", fontWeight:700, color:selecionado?cor:tomado?'#252525':'#555', lineHeight:1 }}>{label}</span>
    </button>
  )
}

function AulasPageInner() {
  const router    = useRouter()
  const params    = useSearchParams()
  const unidadeId = params.get('unidade') || ''
  const { user, perfil } = useAuth()
  const supabase  = createClient()
  const isMobile  = useIsMobile()

  const [unidade,         setUnidade]         = useState<any>(null)
  const [cliente,         setCliente]         = useState<any>(null)
  const [cobrancasPend,   setCobrancasPend]   = useState<any[]>([])
  const [saldo,           setSaldo]           = useState<Record<string, any>>({})
  const [saldoProximo,    setSaldoProximo]    = useState<Record<string, any>>({})
  // Nomes dos planos ilimitados (produtos.subtipo = 'ilimitado_club'). O crédito
  // do ilimitado mora em creditos_avulsos, então cai no mesmo pote 'avulso' do
  // pacote comprado — é por aqui que a tela separa um do outro.
  const [nomesIlimitado,  setNomesIlimitado]  = useState<string[]>([])
  const [ocorrencias,     setOcorrencias]     = useState<any[]>([])
  const [reservasCont,    setReservasCont]    = useState<Record<string, number>>({})
  const [minhasReservas,  setMinhasReservas]  = useState<Record<string, any>>({})
  const [filaCliente,     setFilaCliente]     = useState<Record<string, any>>({})
  const [posicoes,        setPosicoes]        = useState<any[]>([])
  const [posicoesTomadas, setPosicoesTomadas] = useState<string[]>([])
  const [loadingOcs,      setLoadingOcs]      = useState(false)
  const [semanaOffset,    setSemanaOffset]    = useState(0)
  const [diaSel,          setDiaSel]          = useState(0)
  const [periodo,         setPeriodo]         = useState<'todos'|'manha'|'tarde'|'noite'>('todos')
  const [bloqueadasCount, setBloqueadasCount] = useState(0)
  // Bloqueio pontual por ocorrência (manutenção nesta aula): { ocorrenciaId: qtd }
  const [bloqPontualCont, setBloqPontualCont] = useState<Record<string, number>>({})
  const [ocorrenciasSemana, setOcorrenciasSemana] = useState<Record<string, any[]>>({})
  const [loadingSemana,    setLoadingSemana]    = useState(false)

  const [modalReserva,   setModalReserva]   = useState<any>(null)
  const [modalFila,      setModalFila]      = useState<any>(null)
  // true quando a fila foi aberta porque a trava de capacidade barrou a reserva
  // (alguém pegou a última vaga durante a decisão) — mostra o aviso amigável.
  const [avisoLotou,     setAvisoLotou]     = useState(false)
  const [modalSemCartao, setModalSemCartao] = useState(false)
  // Janela preferencial (clientes frequentes): ocorrências que barram quem está logado → até quando
  const [prefBarradas, setPrefBarradas] = useState<Record<string, string>>({})
  // Texto do pop-up quando a janela barra quem está logado (null = fechado)
  const [modalPreferencia, setModalPreferencia] = useState<string | null>(null)
  // Aula que abriu o aviso: segue no link do checkout para reservar direto depois da compra
  const [ocPreferencia, setOcPreferencia] = useState('')
  // Aula já no calendário mas com reserva ainda fechada (abre_em): mostra o texto no lugar do botão
  const [prefAbreEm, setPrefAbreEm] = useState<Record<string, string>>({})
  // Janelas "só Treino Avulso" (ex.: Hybrid 25/12): ocorrência → libera_em
  const [prefSoAvulso, setPrefSoAvulso] = useState<Record<string, string>>({})
  useEffect(() => {
    supabase.from('club_preferencia_janela').select('ocorrencia_id, abre_em, libera_em, so_treino_avulso')
      .then(({ data }: any) => {
        const m: Record<string, string> = {}
        const s: Record<string, string> = {}
        for (const j of (data || [])) {
          if (j.abre_em) m[j.ocorrencia_id] = j.abre_em
          if (j.so_treino_avulso) s[j.ocorrencia_id] = j.libera_em
        }
        setPrefAbreEm(m)
        setPrefSoAvulso(s)
      })
  }, [])
  // "10/12 às 19hr" no horário de São Paulo
  function fmtDiaHora(iso: string): string {
    const d = new Date(new Date(iso).toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }))
    const p = (n: number) => String(n).padStart(2, '0')
    return `${p(d.getDate())}/${p(d.getMonth() + 1)} às ${d.getHours()}hr`
  }
  function textoAbertura(oc: any): string {
    if (!prefAbreEm[oc?.id] && antesDaLiberacaoExtra(oc)) {
      // Dia que entra na janela normal (14 dias) antes de 10/12 19h abre à meia-noite desse dia
      const d = new Date(oc.data + 'T12:00:00'); d.setDate(d.getDate() - 13)
      const p = (n: number) => String(n).padStart(2, '0')
      if (new Date(dataLocalStr(d) + 'T00:00:00-03:00').getTime() < new Date(LIBERACAO_EXTRA.desde).getTime()) return `Reservas abertas em ${p(d.getDate())}/${p(d.getMonth() + 1)}`
      return `Reservas abertas em ${fmtDiaHora(LIBERACAO_EXTRA.desde)}`
    }
    const abre = prefAbreEm[oc?.id]
    return abre ? `Reservas abrem ${fmtDiaHora(abre)}` : 'Em breve'
  }
  // Dia já visível pela liberação extra, mas depois da janela normal de 14 dias e antes de 10/12 19h
  function antesDaLiberacaoExtra(oc: any): boolean {
    return !!oc?.data && oc.data > limiteNormal && !extraAtiva
  }
  // Na hora da abertura a tela troca sozinha o aviso pelo botão (quem ficou esperando com a página aberta
  // não precisa recarregar) e recarrega a lista para mostrar as vagas atualizadas.
  const [, setTique] = useState(0)
  useEffect(() => {
    const agora = Date.now()
    const proximas = [...Object.values(prefAbreEm), LIBERACAO_EXTRA.desde].map(s => new Date(s).getTime()).filter(t => t > agora)
    if (!proximas.length) return
    const espera = Math.min(...proximas) - agora + 500
    if (espera > 24 * 3600 * 1000) return
    const tm = setTimeout(() => {
      setTique(x => x + 1)
      try { carregarOcorrencias(dataSelStr) } catch {}
    }, espera)
    return () => clearTimeout(tm)
  })
  function reservaAindaFechada(oc: any): boolean {
    if (antesDaLiberacaoExtra(oc)) return true
    const abre = prefAbreEm[oc?.id]
    return !!abre && Date.now() < new Date(abre).getTime()
  }
  function barradoPreferencia(oc: any): boolean {
    const libera = prefBarradas[oc?.id]
    if (!libera || Date.now() >= new Date(libera).getTime()) return false
    // Janela que só libera depois do dia da aula = aula exclusiva de Treino Avulso (ex.: Hybrid 25/12, desde 16/12)
    const exclusiva = !!oc?.data && new Date(libera).getTime() >= new Date(oc.data + 'T00:00:00-03:00').getTime()
    // Registro silencioso de quem foi barrado na aula só Treino Avulso (consulta do Ricardo). Falha calada.
    if (prefSoAvulso[oc?.id]) {
      try {
        fetch('/api/track', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
          body: JSON.stringify({
            evento: 'barrado_so_avulso', sessao_id: String(cliente?.id || user?.id || 'anon'),
            cliente_id: cliente?.id, pagina: `ocorrencia:${oc.id}`, campanha: oc.data,
            dispositivo: typeof window !== 'undefined' && window.innerWidth < 768 ? 'mobile' : 'desktop',
          }),
        }).catch(() => {})
      } catch {}
    }
    setOcPreferencia(oc.id)
    setModalPreferencia(prefSoAvulso[oc?.id]
      ? (exclusiva
          ? (oc.data === '2026-12-25' ? MSG_QUEIMA_CEIA : 'Esta aula é exclusiva para reservas com o produto "Treino Avulso".')
          : `Até ${fmtDiaHora(libera)}, esta aula é exclusiva para reservas com o produto "Treino Avulso". Pacotes, planos e apps liberam a partir dessa data.`)
      : MSG_PREFERENCIA_FREQUENTES)
    return true
  }
  const [tipoCredito,    setTipoCredito]    = useState('')
  const [posicaoSel,     setPosicaoSel]     = useState('')
  const [confirmando,    setConfirmando]    = useState(false)
  const [entrandoFila,   setEntrandoFila]   = useState(false)
  const [erroModal,      setErroModal]      = useState('')
  const [filaAceite,     setFilaAceite]     = useState(false)
  const [modalGenero,    setModalGenero]    = useState(false)
  const [filaConfirmada, setFilaConfirmada] = useState<{ posicao: number; oc: any; data: string } | null>(null)
  // Reserva-extra: quando true, o modal de reserva trabalha só com crédito avulso
  const [modalSoAvulso,  setModalSoAvulso]  = useState(false)
  // Modal de telefone (Pagar.me exige telefone no customer para cobrar multa)
  const [modalTelefone,  setModalTelefone]  = useState(false)
  const [wellhubEmailInput, setWellhubEmailInput] = useState('')
  const [pendingReserva, setPendingReserva] = useState<(() => void) | null>(null)
  // Certificação de plano parceiro (Wellhub Gold+ / TotalPass TP3+) na 1ª reserva do Club com crédito de parceiro
  const [jaUsouParceiroClub, setJaUsouParceiroClub] = useState(false)
  const [termoClubAssinado, setTermoClubAssinado] = useState(false)
  const [modalTermoClub, setModalTermoClub] = useState(false)
  const [acaoAposTermo, setAcaoAposTermo] = useState<(() => void) | null>(null)
  const [modalCertParceiro,  setModalCertParceiro]  = useState(false)
  // Plano que o cliente tem no app parceiro (os apps não repassam): pergunta uma vez
  // por app, na reserva. null = não carregou/consulta falhou → não pergunta (nunca trava a reserva).
  const [appsPlanoInformado, setAppsPlanoInformado] = useState<AppParceiro[] | null>(null)
  const [modalPlanoParceiro, setModalPlanoParceiro] = useState<AppParceiro | null>(null)
  const [aceiteCertParceiro, setAceiteCertParceiro] = useState(false)
  // Enquete de horário: chaves que este cliente já respondeu + opção marcada no modal aberto
  const [enqueteFeitas, setEnqueteFeitas] = useState<string[]>([])
  const [enqueteOpcao,  setEnqueteOpcao]  = useState('')
  const [dadosClassPass, setDadosClassPass] = useState(CLASSPASS_VAZIO)

  // Toda a grade parte do "hoje" em São Paulo, não do relógio do dispositivo: cliente
  // em outro fuso (ClassPass fora do Brasil) via o dia errado e as aulas de hoje
  // sumindo antes da hora. Ver lib/tempo.
  const diasSemana = Array.from({ length: 7 }, (_, i) => {
    const d = dataHojeSP(); d.setDate(d.getDate() + semanaOffset * 7 + i); return d
  })
  // Até onde a grade vai: normal = 14 dias (hoje + 13). Liberação extra pontual (Ricardo, 09/12/2026):
  // a grade já MOSTRA até 25/12 (Ricardo, 09/12); dias depois da janela normal só ficam reserváveis a partir
  // de 10/12 19h (até lá o botão mostra "Reservas abertas em 10/12 às 19hr"). Assim 23/12 abre normal à
  // meia-noite, 24/12 às 19h de 10/12 e 25/12 segue a janela própria (club_preferencia_janela).
  // Dias depois do limite ficam sem aulas; quando o limite normal passar de 25/12 isto não muda nada.
  // 09/12 17:30: Ricardo liberou já a reserva de 23 e 24/12 (desde = agora); 25/12 segue a própria janela.
  const LIBERACAO_EXTRA = { ate: '2026-12-25', desde: '2026-12-09T17:00:00-03:00' }
  const limiteNormal = (() => { const d = dataHojeSP(); d.setDate(d.getDate() + 13); return dataLocalStr(d) })()
  const extraAtiva = Date.now() >= new Date(LIBERACAO_EXTRA.desde).getTime()
  const limiteGrade = LIBERACAO_EXTRA.ate > limiteNormal ? LIBERACAO_EXTRA.ate : limiteNormal
  const maxSemanaOffset = Math.floor(
    (new Date(limiteGrade + 'T12:00:00').getTime() - new Date(hojeSP() + 'T12:00:00').getTime()) / 86400000 / 7)
  const dataSel    = diasSemana[diaSel]
  const dataSelStr = dataLocalStr(dataSel)
  const agora      = dataHojeSP()
  const isHoje     = dataSelStr === hojeSP()

  const dataSelEhProximoMes = dataSel.getMonth() !== agora.getMonth() || dataSel.getFullYear() !== agora.getFullYear()
  const mesProximo   = agora.getMonth() === 11 ? 1 : agora.getMonth() + 2
  const anoProximo   = agora.getMonth() === 11 ? agora.getFullYear() + 1 : agora.getFullYear()
  const nomeMesProximo = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'][mesProximo - 1]

  const temPlanoParceiroAtivo = Object.entries(saldo).some(([k, v]: any) => !k.startsWith('avulso') && v?.disponivel > 0) ||
    Object.entries(saldoProximo).some(([k, v]: any) => !k.startsWith('avulso') && v?.disponivel > 0)
  // ClassPass: conta proxy do agregador — nunca exige cartão nem telefone
  const precisaCartao = !!cliente && temPlanoParceiroAtivo && !cliente?.pagarme_card_id && !cliente?.is_classpass
  // Gate de telefone: já tem cartão (customer no Pagar.me existe) mas está sem telefone válido
  const precisaTelefone = () => !cliente?.is_classpass && !!cliente?.pagarme_card_id && !telefoneValido(cliente?.telefone)

  function saldoParaData() { return dataSelEhProximoMes ? saldoProximo : saldo }

  useEffect(() => { if (!unidadeId) router.replace('/agendar') }, [unidadeId])
  useEffect(() => { if (unidadeId) carregarUnidade() }, [unidadeId])
  useEffect(() => { if (perfil) carregarCliente() }, [perfil])
  useEffect(() => { if (unidadeId) carregarOcorrencias(dataSelStr) }, [dataSelStr, unidadeId, cliente?.id])
  useEffect(() => { if (!isMobile && unidadeId) carregarSemana() }, [isMobile, semanaOffset, unidadeId, cliente?.id])
  useEffect(() => { if (cliente && unidadeId) carregarSaldo() }, [cliente?.id, unidadeId])
  useEffect(() => { carregarPlanosIlimitados() }, [])

  async function carregarUnidade() {
    const { data } = await supabase.from('unidades').select('id, nome, tipo, ativo').eq('id', unidadeId).maybeSingle()
    // Unidade encerrada (Pinheiros, desde 28/11 13h): link antigo cai na grade da Vila Olímpia
    if (data && (data.ativo === false || (data.id === PINHEIROS_ID && !pinheirosNoSite()))) {
      router.replace('/aulas?unidade=05eeab3e-5eae-4140-bc3a-1c1d56ac95be')
      return
    }
    setUnidade(data)
  }

  async function carregarPlanosIlimitados() {
    const { data } = await supabase.from('produtos').select('nome').eq('subtipo', 'ilimitado_club')
    setNomesIlimitado((data || []).map((p: any) => p.nome).filter(Boolean))
  }

  async function carregarSemana() {
    if (!unidadeId) return
    setLoadingSemana(true)
    const dataInicio = dataLocalStr(diasSemana[0])
    const dataFim    = dataLocalStr(diasSemana[6]) > limiteGrade ? limiteGrade : dataLocalStr(diasSemana[6])
    if (dataInicio > limiteGrade) { setOcorrenciasSemana({}); setLoadingSemana(false); return }

    const { data: aulasIds } = await supabase.from('club_aulas').select('id').eq('unidade_id', unidadeId).eq('ativo', true)
    const ids = (aulasIds || []).map((a: any) => a.id)
    if (!ids.length) { setOcorrenciasSemana({}); setLoadingSemana(false); return }

    // Inclui coach_escalado (FK coach_id da ocorrência) — sobrescreve o coach da grade quando definido
    const { data: ocs } = await supabase
      .from('club_ocorrencias')
      .select('*, coach_escalado:coaches!coach_id(id, nome), club_aulas(id, tipo, sem_posicao, horario, capacidade, duracao_min, so_mulheres, grupo_muscular_id, coaches(id, nome))')
      .in('aula_id', ids)
      .eq('status', 'ativa')
      .gte('data', dataInicio)
      .lte('data', dataFim)

    const ocsList = (ocs || []).sort((a: any, b: any) => (a.club_aulas?.horario||'').localeCompare(b.club_aulas?.horario||''))

    const grupoIds = [...new Set(ocsList.map((o: any) => o.club_aulas?.grupo_muscular_id).filter(Boolean))]
    let gruposMap: Record<string, string> = {}
    if (grupoIds.length) {
      const { data: grupos } = await supabase.from('grupos_musculares').select('id, nome').in('id', grupoIds)
      for (const g of (grupos || [])) gruposMap[g.id] = g.nome
    }

    const ocsComGrupo = ocsList.map((o: any) => ({
      ...o,
      club_aulas: { ...o.club_aulas, grupo_muscular_nome: o.club_aulas?.grupo_muscular_id ? (gruposMap[o.club_aulas.grupo_muscular_id] || null) : null }
    }))

    const porDia: Record<string, any[]> = {}
    diasSemana.forEach(d => { porDia[dataLocalStr(d)] = [] })
    ocsComGrupo.forEach((oc: any) => { if (porDia[oc.data]) porDia[oc.data].push(oc) })
    setOcorrenciasSemana(porDia)

    const ocIds = ocsComGrupo.map((o: any) => o.id)
    if (ocIds.length) {
      // Contagem por RPC (sem identificação): visitante sem login não lê club_reservas,
      // então a leitura direta vinha vazia e nenhuma aula aparecia como lotada.
      const { data: reservas } = await supabase.rpc('club_ocupacao', { p_ocorrencia_ids: ocIds })
      const cont: Record<string, number> = {}
      for (const r of (reservas||[])) cont[r.ocorrencia_id] = r.reservas
      setReservasCont(cont)

      const { data: bloqData } = await supabase.from('club_posicoes').select('id').eq('unidade_id', unidadeId).eq('ativo', true).eq('bloqueado', true)
      setBloqueadasCount((bloqData || []).length)

      if (cliente) {
        const [{ data: minhas }, { data: filas }] = await Promise.all([
          supabase.from('club_reservas').select('*').in('ocorrencia_id', ocIds).eq('cliente_id', cliente.id).neq('status','cancelado'),
          supabase.from('fila_espera').select('*').in('ocorrencia_id', ocIds).eq('cliente_id', cliente.id).eq('status','aguardando'),
        ])
        const minhasMap: Record<string, any> = {}
        for (const r of (minhas||[])) minhasMap[r.ocorrencia_id] = r
        setMinhasReservas(minhasMap)
        const filaMap: Record<string, any> = {}
        for (const f of (filas||[])) if (f.ocorrencia_id) filaMap[f.ocorrencia_id] = f
        setFilaCliente(filaMap)
      }
    }
    setLoadingSemana(false)
  }
  async function carregarCliente() {
    if (!perfil) return
    const { data } = await supabase.from('clientes').select('*').eq('user_id', perfil.id).maybeSingle()
    setCliente(data)
    // Janela preferencial: se a consulta falhar segue sem aviso (a trava do banco barra do mesmo jeito)
    supabase.rpc('club_preferencia_minhas_barradas').then(({ data: barradas }: any) => {
      const m: Record<string, string> = {}
      for (const b of (barradas || [])) m[b.ocorrencia_id] = b.libera_em
      setPrefBarradas(m)
    })
    if (data) {
      const { data: cobs } = await supabase.from('cobrancas_pendentes').select('*').eq('cliente_id', data.id).eq('status', 'pendente')
      setCobrancasPend(cobs || [])
      // 1ª reserva do Club com crédito de parceiro → exige a certificação de tier mínimo
      const { count: countParceiro } = await supabase.from('club_reservas')
        .select('*', { count: 'exact', head: true })
        .eq('cliente_id', data.id)
        .or('tipo_credito.ilike.wellhub*,tipo_credito.ilike.totalpass*')
      setJaUsouParceiroClub((countParceiro || 0) > 0)
      // Termo v1.4 (débito da multa no cartão): quem ainda não tem aceite gravado
      // com essa cláusula assina na próxima reserva/fila com crédito de parceiro.
      const { count: countTermo } = await supabase.from('termos_aceites')
        .select('id', { count: 'exact', head: true })
        .eq('cliente_id', data.id).ilike('texto_contrato', `%${TRECHO_TERMO_VIGENTE}%`)
      setTermoClubAssinado((countTermo || 0) > 0)
      // Conta ClassPass agenda por terceiros: não tem plano próprio pra informar
      if (!data.is_classpass) appsComPlanoInformado(supabase, data.id).then(setAppsPlanoInformado)
      // Enquetes que este cliente já respondeu (não pergunta de novo)
      const { data: enq } = await supabase.from('enquete_respostas').select('enquete').eq('cliente_id', data.id)
      setEnqueteFeitas((enq || []).map((e: any) => e.enquete))
    }
  }
  async function carregarSaldo() {
    if (!cliente || !unidadeId) return
    const agora = dataHojeSP()
    const mes  = agora.getMonth() + 1
    const ano  = agora.getFullYear()
    const mesP = agora.getMonth() === 11 ? 1 : agora.getMonth() + 2
    const anoP = agora.getMonth() === 11 ? agora.getFullYear() + 1 : agora.getFullYear()
    const [{ data: atual }, { data: proximo }] = await Promise.all([
      supabase.rpc('saldo_creditos_cliente', { p_cliente_id: cliente.id, p_mes: mes,  p_ano: ano,  p_unidade_id: unidadeId }),
      supabase.rpc('saldo_creditos_cliente', { p_cliente_id: cliente.id, p_mes: mesP, p_ano: anoP, p_unidade_id: unidadeId }),
    ])
    setSaldo(atual || {})
    setSaldoProximo(proximo || {})
  }

  async function carregarOcorrencias(data: string) {
    if (!unidadeId) return
    setLoadingOcs(true)
    if (data > limiteGrade) { setOcorrencias([]); setLoadingOcs(false); return }
    const { data: aulasIds } = await supabase.from('club_aulas').select('id').eq('unidade_id', unidadeId).eq('ativo', true)
    const ids = (aulasIds || []).map((a: any) => a.id)
    if (!ids.length) { setOcorrencias([]); setLoadingOcs(false); return }

    // Inclui coach_escalado (FK coach_id da ocorrência) — sobrescreve o coach da grade quando definido
    const { data: ocs } = await supabase
      .from('club_ocorrencias')
      .select('*, coach_escalado:coaches!coach_id(id, nome), club_aulas(id, tipo, sem_posicao, horario, capacidade, duracao_min, so_mulheres, grupo_muscular_id, coaches(id, nome))')
      .in('aula_id', ids).eq('data', data).eq('status', 'ativa')

    const ocsList = (ocs || []).sort((a: any, b: any) => (a.club_aulas?.horario||'').localeCompare(b.club_aulas?.horario||''))

    const grupoIds = [...new Set(ocsList.map((o: any) => o.club_aulas?.grupo_muscular_id).filter(Boolean))]
    let gruposMap: Record<string, string> = {}
    if (grupoIds.length) {
      const { data: grupos } = await supabase.from('grupos_musculares').select('id, nome').in('id', grupoIds)
      for (const g of (grupos || [])) gruposMap[g.id] = g.nome
    }

    const ocsComGrupo = ocsList.map((o: any) => ({
      ...o,
      club_aulas: {
        ...o.club_aulas,
        grupo_muscular_nome: o.club_aulas?.grupo_muscular_id ? (gruposMap[o.club_aulas.grupo_muscular_id] || null) : null,
      }
    }))

    setOcorrencias(ocsComGrupo)
    if (!ocsComGrupo.length) { setLoadingOcs(false); return }

    const ocIds = ocsComGrupo.map((o: any) => o.id)
    const { data: reservas } = await supabase.rpc('club_ocupacao', { p_ocorrencia_ids: ocIds })
    const cont: Record<string, number> = {}
    for (const r of (reservas||[])) cont[r.ocorrencia_id] = r.reservas
    setReservasCont(cont)

    const { data: bloqData } = await supabase.from('club_posicoes').select('id').eq('unidade_id', unidadeId).eq('ativo', true).eq('bloqueado', true)
    setBloqueadasCount((bloqData || []).length)

    // Bloqueio pontual (manutenção só nesta aula) por ocorrência — desconta do contador de vagas.
    const { data: bloqPont } = await supabase.from('club_posicoes_bloqueios_ocorrencia').select('ocorrencia_id').in('ocorrencia_id', ocIds)
    const contPont: Record<string, number> = {}
    for (const b of (bloqPont||[])) contPont[b.ocorrencia_id] = (contPont[b.ocorrencia_id]||0)+1
    setBloqPontualCont(contPont)

    if (cliente) {
      const [{ data: minhas }, { data: filas }] = await Promise.all([
        supabase.from('club_reservas').select('*').in('ocorrencia_id', ocIds).eq('cliente_id', cliente.id).neq('status','cancelado'),
        supabase.from('fila_espera').select('*').in('ocorrencia_id', ocIds).eq('cliente_id', cliente.id).eq('status','aguardando'),
      ])
      const minhasMap: Record<string, any> = {}
      for (const r of (minhas||[])) minhasMap[r.ocorrencia_id] = r
      setMinhasReservas(minhasMap)
      const filaMap: Record<string, any> = {}
      for (const f of (filas||[])) if (f.ocorrencia_id) filaMap[f.ocorrencia_id] = f
      setFilaCliente(filaMap)
    }
    setLoadingOcs(false)
  }

  async function carregarPosicoes(ocorrenciaId: string) {
    const [{ data: pos }, { data: tomadas }] = await Promise.all([
      supabase.from('club_posicoes').select('*').eq('unidade_id', unidadeId).eq('ativo', true).order('tipo').order('numero'),
      supabase.from('club_reservas').select('posicao').eq('ocorrencia_id', ocorrenciaId).in('status',['reservado','presente']),
    ])
    setPosicoes(pos||[])
    const reservadas = (tomadas||[]).map((t: any) => t.posicao).filter(Boolean)
    const bloqueadas = (pos||[]).filter((p: any) => p.bloqueado).map((p: any) => `${p.tipo}${String(p.numero).padStart(2,'0')}`)
    setPosicoesTomadas([...reservadas, ...bloqueadas])
  }

  // Aula sem cancelamento (club_ocorrencias.sem_cancelamento): confirma antes de reservar / entrar na fila
  const [modalSemCancel, setModalSemCancel] = useState<{ seguir: () => void } | null>(null)
  function tentarReservar(oc: any, skipTel: boolean = false, confirmouSemCancel: boolean = false) {
    if (!user) { router.push(`/login?redirect=${encodeURIComponent("/aulas?unidade="+unidadeId)}`); return }
    if (cliente?.bloqueado) return
    if (barradoPreferencia(oc)) return
    if (precisaCartao) { setModalSemCartao(true); return }
    if (!skipTel && precisaTelefone()) { setPendingReserva(() => () => tentarReservar(oc, true)); setModalTelefone(true); return }
    if (oc.club_aulas?.so_mulheres && cliente?.sexo !== "F") { setModalGenero(true); return }
    if (oc.sem_cancelamento && !confirmouSemCancel) {
      setModalSemCancel({ seguir: () => tentarReservar(oc, true, true) }); return
    }
    if (usaPosicao(oc.club_aulas)) { router.push(`/mapa?ocorrencia=${oc.id}&unidade=${unidadeId}`); return }
    abrirModalReserva(oc)
  }
  // Reserva-extra com crédito avulso (Lift / Lift for Girls). Running é tratado no /mapa.
  function reReservarAvulso(oc: any, skipTel: boolean = false) {
    if (!user) { router.push(`/login?redirect=${encodeURIComponent("/aulas?unidade="+unidadeId)}`); return }
    if (cliente?.bloqueado) return
    if (precisaCartao) { setModalSemCartao(true); return }
    if (!skipTel && precisaTelefone()) { setPendingReserva(() => () => reReservarAvulso(oc, true)); setModalTelefone(true); return }
    if (oc.club_aulas?.so_mulheres && cliente?.sexo !== "F") { setModalGenero(true); return }
    abrirModalReserva(oc, true)
  }
  // Reserva-extra de Running: leva ao mapa pra escolher outra posição (a tela /mapa oferece só avulso)
  function reReservarRunning(oc: any, skipTel: boolean = false) {
    if (!user) { router.push(`/login?redirect=${encodeURIComponent("/aulas?unidade="+unidadeId)}`); return }
    if (cliente?.bloqueado) return
    if (precisaCartao) { setModalSemCartao(true); return }
    if (!skipTel && precisaTelefone()) { setPendingReserva(() => () => reReservarRunning(oc, true)); setModalTelefone(true); return }
    router.push(`/mapa?ocorrencia=${oc.id}&unidade=${unidadeId}`)
  }
  function tentarFila(oc: any, skipTel: boolean = false, confirmouSemCancel: boolean = false) {
    if (!user) { router.push(`/login?redirect=${encodeURIComponent('/aulas?unidade='+unidadeId)}`); return }
    if (cliente?.bloqueado) return
    // A menos de 3h da aula ninguém consegue cancelar, então nenhuma vaga abre:
    // a fila fica fechada e o card mostra só LOTADA.
    if (filaEncerrada(oc.data, oc.club_aulas?.horario)) return
    if (barradoPreferencia(oc)) return
    if (precisaCartao) { setModalSemCartao(true); return }
    if (!skipTel && precisaTelefone()) { setPendingReserva(() => () => tentarFila(oc, true)); setModalTelefone(true); return }
    if (oc.sem_cancelamento && !confirmouSemCancel) {
      setModalSemCancel({ seguir: () => tentarFila(oc, true, true) }); return
    }
    setModalFila(oc); setTipoCredito(''); setFilaAceite(false); setErroModal(''); setAvisoLotou(false)
  }
  async function abrirModalReserva(oc: any, soAvulso: boolean = false) {
    setModalReserva(oc); setPosicaoSel(''); setErroModal(''); setModalSoAvulso(soAvulso); setAvisoLotou(false)
    setEnqueteOpcao('')
    setDadosClassPass(CLASSPASS_VAZIO)
    // NÃO pré-preencher com o email da conta: quase nunca é o email do Wellhub, e a
    // pessoa confirmava o errado sem perceber. Vazio força digitar o email certo.
    setWellhubEmailInput(cliente?.wellhub_email || '')
    // ClassPass usa crédito fixo 'classpass'; em modo só-avulso pré-seleciona o avulso disponível
    setTipoCredito(cliente?.is_classpass ? 'classpass' : (soAvulso ? (avulsoParaExtra[0] || '') : ''))
    if (usaPosicao(oc.club_aulas)) await carregarPosicoes(oc.id)
  }
  function fecharModalReserva() {
    setModalReserva(null); setModalSoAvulso(false); setErroModal('')
  }
  // Dispara o email de confirmação (fire-and-forget; não trava nem quebra a UX se falhar).
  async function dispararEmailReserva(reservaId: string) {
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.access_token) return
      fetch('/api/notificacoes/reserva-confirmada', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ tipo: 'club', reservaId }),
      }).catch(() => {})
    } catch {}
  }
  // Grava o voto da enquete DEPOIS que a reserva já entrou (fire-and-forget).
  // Falha aqui não pode, em hipótese alguma, atrapalhar a reserva.
  async function gravarEnquete(chave: string, opcao: string, oc: any) {
    if (!cliente || !opcao) return
    try {
      const { error } = await supabase.from('enquete_respostas').insert({
        enquete: chave,
        cliente_id: cliente.id,
        opcao,
        unidade_id: unidadeId,
        horario: (oc?.club_aulas?.horario || '').slice(0, 5),
        ocorrencia_id: oc?.id || null,
      })
      // 23505 = já respondeu (corrida entre abas): também conta como respondida
      if (!error || (error as any).code === '23505') setEnqueteFeitas(prev => [...prev, chave])
    } catch {}
  }
  // Gate da 1ª reserva com crédito de parceiro: certifica o tier mínimo (Wellhub Gold+ / TotalPass TP3+)
  // antes de gravar. Se ainda falta o email do Wellhub, deixa o confirmarReserva cobrar isso primeiro.
  // Cliente marcou o plano do app: grava e segue a reserva. Se a gravação falhar,
  // a reserva segue do mesmo jeito (pergunta de novo na próxima).
  async function confirmarPlanoParceiro(plano: string) {
    const app = modalPlanoParceiro
    if (!app || !cliente) return
    const ok = await gravarPlanoParceiro(supabase, { clienteId: cliente.id, app, plano, origem: 'reserva_club', unidadeId })
    if (ok) setAppsPlanoInformado(prev => [...(prev || []), app])
    setModalPlanoParceiro(null)
    handleConfirmarReserva(true, true)
  }
  function handleConfirmarReserva(termoOk: boolean = false, planoOk: boolean = false) {
    // Enquete é obrigatória (só aparece uma vez por cliente, e "Tanto faz" é saída válida).
    // Barra aqui também pra não abrir o modal de certificação e só depois reclamar.
    if (enqueteAtiva && !enqueteOpcao) { setErroModal('Escolha uma opção na pergunta acima para continuar.'); return }
    const ehParceiro = /^wellhub/i.test(tipoCredito) || /^totalpass/i.test(tipoCredito)
    const faltaEmailWellhub = /^wellhub/i.test(tipoCredito) && !cliente?.wellhub_id && !cliente?.wellhub_email
      && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(wellhubEmailInput.trim())
    if (ehParceiro && !termoOk && !termoClubAssinado && !faltaEmailWellhub) {
      setAcaoAposTermo(() => () => handleConfirmarReserva(true)); setModalTermoClub(true); return
    }
    const appParceiro = appDoTipoCredito(tipoCredito)
    if (appParceiro && !planoOk && !faltaEmailWellhub && appsPlanoInformado && !appsPlanoInformado.includes(appParceiro)) {
      setModalPlanoParceiro(appParceiro); return
    }
    if (ehParceiro && !jaUsouParceiroClub && !faltaEmailWellhub) {
      setAceiteCertParceiro(false); setModalCertParceiro(true); return
    }
    confirmarReserva()
  }
  async function confirmarReserva() {
    if (!tipoCredito) { setErroModal('Selecione o plano para usar.'); return }
    if (usaPosicao(modalReserva?.club_aulas) && !posicaoSel) { setErroModal('Selecione sua posição no mapa.'); return }
    if (enqueteAtiva && !enqueteOpcao) { setErroModal('Escolha uma opção na pergunta acima para continuar.'); return }
    if (cliente?.is_classpass) { const f = classPassFaltando(dadosClassPass); if (f) { setErroModal(f); return } }
    if (!cliente || !modalReserva) return
    setConfirmando(true); setErroModal('')
    // Wellhub sem vínculo: EXIGE o email do Wellhub (bloqueia a reserva até informar).
    // É o que casa o check-in com a reserva na chegada. Uma vez informado, nunca mais pede.
    if (/^wellhub/i.test(tipoCredito) && !cliente?.wellhub_id && !cliente?.wellhub_email) {
      const e = wellhubEmailInput.trim().toLowerCase()
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) {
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
    // Trava anti-aba-velha: bloqueia reservar aula que já começou (mesmo furo do /mapa —
    // a lista esconde no render, mas o modal aberto há horas gravava sem revalidar a hora).
    // Compara no fuso de São Paulo (lib/tempo), não no relógio do dispositivo.
    if (aulaJaComecou(modalReserva.data, modalReserva.club_aulas?.horario)) {
      setErroModal('Esta aula já começou — não é mais possível reservar.')
      setConfirmando(false); return
    }
    const payload: any = { ocorrencia_id: modalReserva.id, cliente_id: cliente.id, tipo_credito: tipoCredito, status: 'reservado', criado_via: 'cliente' }
    if (posicaoSel) payload.posicao = posicaoSel
    if (cliente.is_classpass) Object.assign(payload, classPassPayload(dadosClassPass))
    const { data: nova, error } = await supabase.from('club_reservas').insert(payload).select('id').single()
    if (error) {
      // Trava de capacidade server-side (trigger trg_club_reservas_capacidade):
      // alguém pegou a última vaga enquanto este cliente decidia. Em vez do erro
      // genérico, fecha a reserva e abre a fila pra mesma aula (mantém o plano já
      // escolhido) com o aviso amigável, e atualiza a contagem da lista.
      if (error.message?.includes('AULA_LOTADA')) {
        const oc = modalReserva
        setConfirmando(false)
        // Dentro das 3h a fila está fechada: só avisa que lotou, sem oferecer fila.
        if (filaEncerrada(oc.data, oc.club_aulas?.horario)) {
          setErroModal('Reservaram a última vaga enquanto você decidia. Esta aula está lotada e a fila de espera já encerrou (menos de 3h para o início).')
          await carregarOcorrencias(dataSelStr)
          return
        }
        setModalReserva(null); setModalSoAvulso(false)
        setFilaAceite(false); setErroModal('')
        setAvisoLotou(true); setModalFila(oc)
        await carregarOcorrencias(dataSelStr)
        return
      }
      const msg = mensagemTravaApp(error) || 'Erro ao reservar: ' + error.message
      setErroModal(msg); setConfirmando(false); return
    }
    if (nova?.id) dispararEmailReserva(nova.id)
    if (enqueteAtiva && enqueteOpcao) gravarEnquete(enqueteAtiva.chave, enqueteOpcao, modalReserva)
    setConfirmando(false); setModalReserva(null); setModalSoAvulso(false)
    // (10/12) Card do Check-in Express (email Wellhub + foto) depois da reserva
    // Wellhub REMOVIDO: reconhecimento facial desligado e o card parecia uma trava.
    // ClassPass reserva em sequência (empilha): mantém na página e recarrega; clientes normais vão pra minha-conta
    if (cliente?.is_classpass) { await carregarOcorrencias(dataSelStr) }
    else { router.push('/minha-conta') }
  }
  async function confirmarFila(skipTel: boolean = false, termoOk: boolean = false) {
    if (!tipoCredito) { setErroModal('Selecione o plano para usar.'); return }
    if (!filaAceite) { setErroModal('Confirme que entendeu as regras da fila.'); return }
    if (!cliente || !modalFila) return
    const filaParceiro = /^wellhub/i.test(tipoCredito) || /^totalpass/i.test(tipoCredito)
    if (filaParceiro && !termoOk && !termoClubAssinado) {
      setAcaoAposTermo(() => () => confirmarFila(skipTel, true)); setModalTermoClub(true); return
    }
    // Fila exige telefone (o aviso de promoção é por WhatsApp). Gate independente de cartão.
    if (!skipTel && !telefoneValido(cliente?.telefone)) {
      setPendingReserva(() => () => confirmarFila(true, termoOk))
      setModalTelefone(true)
      return
    }
    setEntrandoFila(true); setErroModal('')
    const { error } = await supabase.from('fila_espera').insert({
      ocorrencia_id: modalFila.id, cliente_id: cliente.id, tipo_credito: tipoCredito,
      status: 'aguardando', data: modalFila.data || dataSelStr, horario: modalFila.club_aulas?.horario, unidade_id: unidadeId,
    })
    if (error) { setErroModal(mensagemTravaApp(error) || 'Erro ao entrar na fila: '+error.message); setEntrandoFila(false); return }
    const { data: count } = await supabase.rpc('fila_aguardando_qtd', { p_ocorrencia_id: modalFila.id })
    setEntrandoFila(false)
    setFilaConfirmada({ posicao: count || 1, oc: modalFila, data: modalFila.data || dataSelStr })
    setModalFila(null)
    await carregarOcorrencias(dataSelStr)
  }

  const ocsFiltradas = ocorrencias.filter(oc => {
    // Aulas já encerradas não somem mais: aparecem escurecidas/desativadas (ver aulaEncerrada).
    const hora = parseInt((oc.club_aulas?.horario||'').slice(0,2))
    if (periodo === 'manha') return hora < 12
    if (periodo === 'tarde') return hora >= 12 && hora < 18
    if (periodo === 'noite') return hora >= 18
    return true
  })
  const planosDisponiveis = Object.entries(saldoParaData()).filter(([,v]: [string,any]) => v?.disponivel > 0).map(([k]) => k)
  // Avulso disponível (crédito importado/legado) — habilita a reserva-extra no mesmo dia
  const avulsoDisponiveis = planosDisponiveis.filter(p => p.startsWith('avulso'))
  // Reserva extra (acompanhante) só com crédito COMPRADO. O plano ilimitado vive
  // no mesmo pote avulso, mas vale uma posição por aula: o banco barra
  // (ILIMITADO_1_POR_AULA) e aqui o botão nem aparece. Pote com nome_pacote nulo
  // é pote misto — tem crédito de pacote junto, então continua valendo.
  const avulsoParaExtra = avulsoDisponiveis.filter(p => {
    const nome = String(saldoParaData()[p]?.nome_pacote || '')
    return !nomesIlimitado.includes(nome)
  })
  const temAvulsoDisponivel = avulsoParaExtra.length > 0
  // Planos oferecidos no modal: só-avulso quando for reserva-extra; senão todos
  const planosNoModal = modalSoAvulso ? avulsoParaExtra : planosDisponiveis

  // Enquete de horário do modal aberto (null quando não se aplica ou já respondida)
  const enqueteDoModal = modalReserva ? enqueteDoHorario(unidadeId, modalReserva.club_aulas?.horario) : null
  const enqueteAtiva   = enqueteDoModal && !enqueteFeitas.includes(enqueteDoModal.chave) ? enqueteDoModal : null
  function vagasInfo(oc: any) {
    const cap=oc.club_aulas?.capacidade||0; const usadas=reservasCont[oc.id]||0
    const isRunning=usaPosicao(oc.club_aulas)
    // Running: desconta bloqueio global (unidade) + pontual (só desta aula).
    const efetivas = isRunning ? Math.max(0, cap - bloqueadasCount - (bloqPontualCont[oc.id]||0)) : Math.max(0, cap - (oc.vagas_bloqueadas||0))
    const livres=Math.max(0,efetivas-usadas)
    return { livres, lotado: livres<=0 }
  }

  // Rótulo da semana (desktop): "26 mai – 1 jun"
  const semanaLabel = (() => {
    const ini = diasSemana[0]; const fim = diasSemana[6]
    const mesIni = MESES_ABREV[ini.getMonth()].toLowerCase()
    const mesFim = MESES_ABREV[fim.getMonth()].toLowerCase()
    return `${ini.getDate()} ${mesIni} – ${fim.getDate()} ${mesFim}`
  })()

  if (!unidadeId) return (
    <div style={{ minHeight:'100vh', background:'#080808', display:'flex', alignItems:'center', justifyContent:'center' }}>
      <div style={{ width:32, height:32, border:`4px solid ${ACCENT}`, borderTopColor:'transparent', borderRadius:'50%', animation:'spin 0.8s linear infinite' }}/>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  )

  return (
    <div style={{ minHeight:'100vh', background:'#080808', fontFamily:"'DM Sans', sans-serif", color:'#f0f0f0' }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Bebas+Neue&family=DM+Sans:wght@300;400;500;600&family=DM+Mono:wght@400;500&display=swap');
        *{box-sizing:border-box;margin:0;padding:0;}
        .dia-tab:hover{color:#fff!important;}
      `}</style>
      <SiteHeader/>
      <AvisoUnidade unidadeId={unidadeId} />
      <AvisoPopupPinheiros unidadeId={unidadeId} />
      <AvisoPopupVilaOlimpia unidadeId={unidadeId} />
      <div style={{ maxWidth: isMobile ? 700 : 1400, margin:'0 auto', padding: isMobile ? '6rem 1.5rem 4rem' : '6rem 2rem 4rem' }}>

        <div style={{ display:'flex', alignItems:'center', gap:'1rem', marginBottom:'2rem' }}>
          <button onClick={() => router.push('/agendar')} style={{ background:'transparent', border:'1px solid #2a2a2a', borderRadius:'50%', width:36, height:36, color:'#666', cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', fontSize:18, flexShrink:0 }}>‹</button>
          <div>
            <div style={{ fontFamily:"'Bebas Neue', sans-serif", fontSize:28, color:'#fff', letterSpacing:1 }}>{unidade?.nome||'Aulas coletivas'}</div>
            <div style={{ fontSize:13, color:'#888', marginTop:2 }}>
              {unidade?.nome === 'JustClub Vila Olímpia' ? 'Lift · Lift for Girls · Running + Funcional · Running & Hybrid' : 'Lift · Lift for Girls · Running + Funcional'}
            </div>
            {unidade?.nome && ENDERECOS_UNIDADES[unidade.nome] && (
              <div style={{ display:'flex', gap:6, alignItems:'flex-start', marginTop:6, fontSize:13, color:'#777', lineHeight:1.4 }}>
                <span style={{ flexShrink:0 }}>📍</span>
                <span>{ENDERECOS_UNIDADES[unidade.nome]}</span>
              </div>
            )}
          </div>
        </div>

        {user && <PopupSuspensaoChargeback cliente={cliente} cobrancas={cobrancasPend} />}

        {user && cliente?.bloqueado && cobrancasPend.length > 0 && (
          <div style={{ background:'#1a0000', border:'2px solid #ff4444', borderRadius:16, padding:'1.5rem', marginBottom:'1.5rem' }}>
            <div style={{ display:'flex', alignItems:'center', gap:12, marginBottom:'1rem' }}>
              <div style={{ fontSize:32 }}>🚫</div>
              <div>
                <div style={{ fontSize:18, color:'#ff4444', fontWeight:700, fontFamily:"'Bebas Neue', sans-serif", letterSpacing:1 }}>CARTÃO RECUSADO</div>
                <div style={{ fontSize:13, color:'#ccc' }}>Não conseguimos cobrar a multa no seu cartão</div>
              </div>
            </div>
            <div style={{ background:'#0a0000', border:'1px solid #ff444433', borderRadius:10, padding:'1rem', marginBottom:'1rem' }}>
              <div style={{ fontSize:13, color:'#fff', fontWeight:600, marginBottom:8 }}>Multas pendentes:</div>
              {cobrancasPend.map((c:any, i:number) => (
                <div key={c.id} style={{ display:'flex', justifyContent:'space-between', padding:'0.5rem 0', borderBottom: i < cobrancasPend.length-1 ? '1px solid #220000' : 'none' }}>
                  <div style={{ fontSize:13, color:'#ddd' }}>{c.motivo}</div>
                  <div style={{ fontSize:14, color:'#ff4444', fontWeight:700, fontFamily:"'DM Mono', monospace" }}>R$ {Number(c.valor).toFixed(2).replace('.',',')}</div>
                </div>
              ))}
            </div>
            <button onClick={() => router.push('/cadastrar-cartao')} style={{ width:'100%', background:'#ff4444', color:'#fff', border:'none', borderRadius:10, padding:'0.85rem', fontWeight:700, fontSize:14, cursor:'pointer', fontFamily:"'DM Sans', sans-serif" }}>
              💳 Atualizar cartão e regularizar
            </button>
          </div>
        )}

        {user && cliente?.bloqueado && cobrancasPend.length === 0 && (
          <div style={{ background:'#1a1000', border:`2px solid ${AMARELO}`, borderRadius:16, padding:'1.5rem', marginBottom:'1.5rem' }}>
            <div style={{ display:'flex', alignItems:'center', gap:12, marginBottom:'0.75rem' }}>
              <div style={{ fontSize:32 }}>🔒</div>
              <div>
                <div style={{ fontSize:18, color:AMARELO, fontWeight:700, fontFamily:"'Bebas Neue', sans-serif", letterSpacing:1 }}>REGULARIZE PARA LIBERAR</div>
                <div style={{ fontSize:13, color:'#ccc' }}>Conta temporariamente bloqueada</div>
              </div>
            </div>
            <div style={{ fontSize:14, color:'#ddd', lineHeight:1.7, marginBottom:'1rem' }}>{cliente?.motivo_bloqueio || 'Há uma multa de falta a regularizar. Cadastre ou atualize seu cartão para acertar o pagamento e liberar novas reservas.'}</div>
            <button onClick={() => router.push('/cadastrar-cartao')} style={{ width:'100%', background:AMARELO, color:'#000', border:'none', borderRadius:10, padding:'0.85rem', fontWeight:700, fontSize:14, cursor:'pointer', fontFamily:"'DM Sans', sans-serif" }}>
              💳 Cadastrar/atualizar cartão e regularizar
            </button>
          </div>
        )}

        {user && cliente && !cliente.bloqueado && precisaCartao && (
          <div style={{ background:'#1a1000', border:`1.5px solid ${AMARELO}55`, borderRadius:16, padding:'1.25rem 1.5rem', marginBottom:'1.5rem', display:'flex', alignItems:'center', justifyContent:'space-between', gap:'1rem', flexWrap:'wrap' }}>
            <div>
              <div style={{ fontSize:14, color:AMARELO, fontWeight:700, marginBottom:4 }}>💳 Cadastre um cartão para liberar reservas</div>
              <div style={{ fontSize:13, color:'#888', lineHeight:1.5 }}>Para reservar aulas no JustClub, precisamos de um cartão registrado. <strong style={{ color:'#fff' }}>Nada será cobrado agora.</strong></div>
            </div>
            <button onClick={() => router.push('/cadastrar-cartao')} style={{ background:AMARELO, color:'#000', border:'none', borderRadius:10, padding:'0.65rem 1.25rem', fontWeight:700, fontSize:13, cursor:'pointer', fontFamily:"'DM Sans', sans-serif", whiteSpace:'nowrap' }}>Cadastrar cartão →</button>
          </div>
        )}

        {!user && (
          <div style={{ background:'#0a0014', border:`1px solid ${ACCENT}33`, borderRadius:12, padding:'0.85rem 1.25rem', marginBottom:'1.5rem', fontSize:13, color:'#aaa' }}>
            👋 Navegando como visitante.{' '}
            <span onClick={() => router.push(`/login?redirect=${encodeURIComponent('/aulas?unidade='+unidadeId)}`)} style={{ color:ACCENT, cursor:'pointer', fontWeight:600 }}>Faça login</span> para reservar aulas.
          </div>
        )}

        {user && dataSelEhProximoMes && (
          <div style={{ background:'#1a1000', border:`1px solid ${AMARELO}44`, borderRadius:12, padding:'0.85rem 1.25rem', marginBottom:'1.5rem', fontSize:13, color:'#ddd', lineHeight:1.6 }}>
            📅 <strong style={{ color:AMARELO }}>Você está vendo aulas de {nomeMesProximo}.</strong>{' '}
            As reservas feitas aqui consumirão seus créditos de <strong style={{ color:'#fff' }}>{nomeMesProximo}</strong>.
          </div>
        )}

        {/* ── NAVEGAÇÃO DE DATA ── */}
        {isMobile ? (
          /* MOBILE: régua de tabs por dia (inalterada) */
          <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:0 }}>
            <button onClick={() => { setSemanaOffset(o=>Math.max(0,o-1)); setDiaSel(0) }} disabled={semanaOffset===0}
              style={{ width:32, height:32, borderRadius:'50%', border:'1px solid #2a2a2a', background:'transparent', color:semanaOffset===0?'#2a2a2a':'#666', fontSize:16, cursor:semanaOffset===0?'default':'pointer', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>‹</button>
            <div style={{ flex:1, display:'flex', borderBottom:'1px solid #1a1a1a' }}>
              {diasSemana.map((d,i) => {
                const sel=i===diaSel; const isHojeTab=semanaOffset===0&&i===0
                return (
                  <button key={i} className="dia-tab" onClick={() => setDiaSel(i)}
                    style={{ flex:1, minWidth:0, padding:'0.75rem 0.25rem', background:'transparent', border:'none', borderBottom:`2px solid ${sel?ACCENT:'transparent'}`, cursor:'pointer', textAlign:'center', transition:'all .15s', color:sel?'#fff':'#444' }}>
                    <div style={{ fontSize:9, fontWeight:700, letterSpacing:1, marginBottom:4, color:sel?ACCENT:'#333' }}>{isHojeTab?'HOJE':DIAS_ABREV[d.getDay()]}</div>
                    <div style={{ fontFamily:"'Bebas Neue', sans-serif", fontSize:22, lineHeight:1, color:sel?'#fff':'#555' }}>{d.getDate()}</div>
                    <div style={{ fontSize:9, color:sel?ACCENT:'#2a2a2a', textTransform:'uppercase', marginTop:2 }}>{MESES_ABREV[d.getMonth()]}</div>
                  </button>
                )
              })}
            </div>
            <button onClick={() => { setSemanaOffset(o=>Math.min(maxSemanaOffset,o+1)); setDiaSel(0) }} disabled={semanaOffset>=maxSemanaOffset}
              style={{ width:32, height:32, borderRadius:'50%', border:'1px solid #2a2a2a', background:'transparent', color:semanaOffset>=maxSemanaOffset?'#2a2a2a':'#666', fontSize:16, cursor:semanaOffset>=maxSemanaOffset?'default':'pointer', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>›</button>
          </div>
        ) : (
          /* DESKTOP: só navegação de semana (a grade já mostra os 7 dias) */
          <div style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:'1.25rem', marginBottom:0 }}>
            <button onClick={() => { setSemanaOffset(o=>Math.max(0,o-1)); setDiaSel(0) }} disabled={semanaOffset===0}
              style={{ width:40, height:40, borderRadius:'50%', border:`1px solid ${semanaOffset===0?'#2a2a2a':'#444'}`, background:'transparent', color:semanaOffset===0?'#333':'#ccc', fontSize:18, cursor:semanaOffset===0?'default':'pointer', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>‹</button>
            <div style={{ textAlign:'center', minWidth:220 }}>
              <div style={{ fontSize:11, color:'#888', fontWeight:700, letterSpacing:2, textTransform:'uppercase', marginBottom:2 }}>
                {semanaOffset===0 ? 'Esta semana' : `Semana +${semanaOffset}`}
              </div>
              <div style={{ fontFamily:"'Bebas Neue', sans-serif", fontSize:22, color:'#fff', letterSpacing:1 }}>{semanaLabel}</div>
            </div>
            <button onClick={() => { setSemanaOffset(o=>Math.min(maxSemanaOffset,o+1)); setDiaSel(0) }} disabled={semanaOffset>=maxSemanaOffset}
              style={{ width:40, height:40, borderRadius:'50%', border:`1px solid ${semanaOffset>=maxSemanaOffset?'#2a2a2a':'#444'}`, background:'transparent', color:semanaOffset>=maxSemanaOffset?'#333':'#ccc', fontSize:18, cursor:semanaOffset>=maxSemanaOffset?'default':'pointer', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>›</button>
          </div>
        )}

        <div style={{ display:'flex', gap:8, marginTop:'1.25rem', marginBottom:'1.5rem', flexWrap:'wrap' }}>
          {[{key:'todos',label:'Todos'},{key:'manha',label:'🌅 Manhã'},{key:'tarde',label:'☀️ Tarde'},{key:'noite',label:'🌙 Noite'}].map(p => (
            <button key={p.key} onClick={() => setPeriodo(p.key as any)}
              style={{ padding:'0.35rem 1rem', borderRadius:20, border:`1px solid ${periodo===p.key?ACCENT:'#2a2a2a'}`, background:periodo===p.key?`${ACCENT}20`:'transparent', color:periodo===p.key?ACCENT:'#888', fontSize:12, fontWeight:600, cursor:'pointer', fontFamily:"'DM Sans', sans-serif" }}>
              {p.label}
            </button>
          ))}
        </div>

        {/* ── DESKTOP: grade semanal ── */}
        {!isMobile && (
          <div style={{ display:'grid', gridTemplateColumns:'repeat(7, minmax(0, 1fr))', gap:8, marginTop:'1.5rem' }}>
            {diasSemana.map((dia, i) => {
              const diaStr  = dataLocalStr(dia)
              const isHojeDia = diaStr === hojeSP()
              const aulas   = (ocorrenciasSemana[diaStr] || []).filter(oc => {
                const hora = parseInt((oc.club_aulas?.horario||'').slice(0,2))
                if (periodo === 'manha') return hora < 12
                if (periodo === 'tarde') return hora >= 12 && hora < 18
                if (periodo === 'noite') return hora >= 18
                return true
              })
              return (
                <div key={i}>
                  {/* Cabeçalho do dia */}
                  <div style={{ textAlign:'center', padding:'8px 4px', borderRadius:10, background:'#0d0d0d', border:`1px solid ${isHojeDia ? ACCENT+'66' : '#222'}`, marginBottom:8 }}>
                    <div style={{ fontSize:9, fontWeight:700, letterSpacing:1, color: isHojeDia ? ACCENT : '#fff', textTransform:'uppercase' }}>
                      {isHojeDia ? 'HOJE' : DIAS_ABREV[dia.getDay()]}
                    </div>
                    <div style={{ fontFamily:"'Bebas Neue', sans-serif", fontSize:20, lineHeight:1.1, color:'#fff', marginTop:2 }}>
                      {dia.getDate()}
                    </div>
                    <div style={{ fontSize:9, color: isHojeDia ? ACCENT : '#999', textTransform:'uppercase' }}>
                      {MESES_ABREV[dia.getMonth()]}
                    </div>
                  </div>

                  {loadingSemana ? (
                    <div style={{ textAlign:'center', padding:'1rem 0', color:'#555', fontSize:11 }}>...</div>
                  ) : aulas.length === 0 ? (
                    <div style={{ textAlign:'center', padding:'1rem 0', color:'#444', fontSize:11 }}>—</div>
                  ) : aulas.map((oc: any) => {
                    const aula       = oc.club_aulas
                    const { livres, lotado } = vagasInfo(oc)
                    const minhaRes   = minhasReservas[oc.id]
                    const naFila     = filaCliente[oc.id]
                    const cores      = tipoColor(aula?.tipo||'')
                    const nomeCoach  = primeiroNomeCoachOc(oc)
                    const duracao    = aula?.duracao_min||50
                    const poucasVagas = livres > 0 && livres <= 3
                    const encerrada  = aulaEncerrada(oc.data, aula?.horario)
                    const semFila    = filaEncerrada(oc.data, aula?.horario)
                    const borderColor = minhaRes ? CYAN+'55' : naFila ? AMARELO+'55' : cores.border
                    return (
                      <div key={oc.id} style={{ background:cores.bg, border:`1px solid ${borderColor}`, borderRadius:12, padding:'10px', marginBottom:8, overflow:'hidden', opacity: encerrada ? 0.4 : 1, filter: encerrada ? 'grayscale(0.7)' : 'none' }}>
                        {/* Horário + duração */}
                        <div style={{ fontFamily:"'DM Mono', monospace", fontSize:13, fontWeight:700, color:'#fff', lineHeight:1 }}>
                          {(aula?.horario||'').slice(0,5)}
                        </div>
                        <div style={{ fontSize:10, color:'#888', marginBottom:5 }}>{duracao} min</div>

                        {/* Badge nome da aula */}
                        <div style={{ background:cores.badge, color:cores.text, border:`1px solid ${cores.text}55`, fontSize:9, fontWeight:700, padding:'2px 7px', borderRadius:20, letterSpacing:0.4, display:'inline-block', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis', maxWidth:'100%', marginBottom:5 }}>
                          {tipoLabel(aula?.tipo)}
                        </div>

                        {/* Grupo muscular */}
                        {aula?.grupo_muscular_nome && (
                          <div style={{ fontSize:10, color:'#bbb', marginBottom:2, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
                            {aula.grupo_muscular_nome}
                          </div>
                        )}

                        {/* Professor */}
                        <div style={{ fontSize:10, color:nomeCoach?'#aaa':VERMELHO, fontWeight:nomeCoach?400:700, marginBottom:6, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
                          👤 {nomeCoach || 'Coach a definir'}
                        </div>

                        {/* Status ou botão */}
                        {encerrada ? (
                          <div style={{ fontSize:10, color:'#777', fontWeight:700, fontFamily:"'DM Mono', monospace", letterSpacing:0.5 }}>ENCERRADA</div>
                        ) : minhaRes ? (
                          <>
                            <div style={{ fontSize:10, color:CYAN, fontWeight:700 }}>✓ Reservado</div>
                            {!usaPosicao(aula) && temAvulsoDisponivel && (
                              <button onClick={() => reReservarAvulso(oc)} style={{ width:'100%', marginTop:5, background:'transparent', color:VERDE, border:`1px solid ${VERDE}55`, borderRadius:8, padding:'4px', fontSize:9, fontWeight:700, cursor:'pointer', fontFamily:"'DM Sans', sans-serif" }}>
                                + Reservar de novo
                              </button>
                            )}
                            {usaPosicao(aula) && temAvulsoDisponivel && (
                              <button onClick={() => reReservarRunning(oc)} style={{ width:'100%', marginTop:5, background:'transparent', color:VERDE, border:`1px solid ${VERDE}55`, borderRadius:8, padding:'4px', fontSize:9, fontWeight:700, cursor:'pointer', fontFamily:"'DM Sans', sans-serif" }}>
                                + Reservar outra posição
                              </button>
                            )}
                          </>
                        ) : naFila ? (
                          <div style={{ fontSize:10, color:AMARELO, fontWeight:700 }}>⏳ Na fila</div>
                        ) : reservaAindaFechada(oc) ? (
                          <div style={{ width:'100%', textAlign:'center', color:AMARELO, fontSize:10, fontWeight:700, border:'1px solid #2a2a2a', borderRadius:8, padding:'5px' }}>
                            {textoAbertura(oc)}
                          </div>
                        ) : (
                          <>
                            {poucasVagas && (
                              <div style={{ fontSize:9, fontFamily:"'DM Mono', monospace", fontWeight:700, color:livres===1?'#ff4444':AMARELO, marginBottom:4 }}>
                                {livres===1?'ÚLTIMA VAGA':`${livres} VAGAS`}
                              </div>
                            )}
                            {lotado ? ((semFila || !user) ? (
                              <div style={{ width:'100%', textAlign:'center', color:'#ff4444', fontSize:10, fontWeight:700, fontFamily:"'DM Mono', monospace", letterSpacing:0.5, border:'1px solid #2a2a2a', borderRadius:8, padding:'5px' }}>
                                LOTADA
                              </div>
                            ) : (
                              <button onClick={() => tentarFila(oc)} style={{ width:'100%', background:`${AMARELO}15`, color:AMARELO, border:`1px solid ${AMARELO}55`, borderRadius:8, padding:'5px', fontSize:10, fontWeight:700, cursor:'pointer' }}>
                                ⏳ Fila
                              </button>
                            )) : (
                              <button onClick={() => tentarReservar(oc)} style={{ width:'100%', background:'rgba(255,45,155,0.08)', color:'#ff6db8', border:'1px solid rgba(255,45,155,0.45)', borderRadius:8, padding:'6px', fontSize:11, fontWeight:700, cursor:'pointer' }}>
                                Reservar
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    )
                  })}
                </div>
              )
            })}
          </div>
        )}

        {/* ── MOBILE: lista do dia selecionado ── */}
        {isMobile && (
          <>
        {loadingOcs ? (
          <div style={{ textAlign:'center', padding:'3rem', color:'#444' }}>Carregando aulas...</div>
        ) : ocsFiltradas.length===0 ? (
          <div style={{ background:'#0d0d0d', border:'1px solid #1a1a1a', borderRadius:16, padding:'3rem', textAlign:'center', color:'#444' }}>
            <div style={{ fontSize:32, marginBottom:8 }}>📅</div>
            <div style={{ fontSize:14 }}>{isHoje&&ocorrencias.length>0?'Não há mais aulas disponíveis hoje.':'Nenhuma aula disponível neste dia.'}</div>
          </div>
        ) : (
          <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
            {ocsFiltradas.map(oc => {
              const aula=oc.club_aulas; const {livres,lotado}=vagasInfo(oc)
              const minhaRes=minhasReservas[oc.id]; const naFila=filaCliente[oc.id]
              const cores=tipoColor(aula?.tipo||'')
              const isRunning=usaPosicao(aula)
              const nomeCoach=primeiroNomeCoachOc(oc)
              const duracao=aula?.duracao_min||50
              const poucasVagas=livres>0&&livres<=3
              const encerrada=aulaEncerrada(oc.data, aula?.horario)
              const semFila=filaEncerrada(oc.data, aula?.horario)
              const borderColor=minhaRes?CYAN+'55':naFila?AMARELO+'55':cores.border
              return (
                <div key={oc.id} style={{ background:cores.bg, border:`1.5px solid ${borderColor}`, borderRadius:18, overflow:'hidden', opacity: encerrada ? 0.4 : 1, filter: encerrada ? 'grayscale(0.7)' : 'none' }}>
                  {/* Topo: horário à esquerda, badge à direita */}
                  <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between', padding: isMobile ? '1rem 1.25rem 0.25rem' : '0.75rem 1rem 0.2rem' }}>
                    <div style={{ display:'flex', flexDirection:'column', gap:3, flexShrink:0 }}>
                      <div style={{ fontFamily:"'DM Mono', monospace", fontSize: isMobile ? 20 : 15, fontWeight:700, color:'#fff', lineHeight:1, letterSpacing:-0.5 }}>
                        {(aula?.horario||'').slice(0,5)}
                      </div>
                      <div style={{ fontSize: isMobile ? 11 : 10, color:'#555' }}>{duracao} min</div>
                    </div>
                    <span style={{ background:cores.badge, color:cores.text, border:`1px solid ${cores.text}55`, fontSize: isMobile ? 13 : 11, fontWeight:700, padding: isMobile ? '4px 12px' : '3px 9px', borderRadius:20, letterSpacing:0.5, whiteSpace:'nowrap' }}>
                      {tipoLabel(aula?.tipo)}
                    </span>
                  </div>

                  {/* Grupo muscular + professor alinhados à direita */}
                  <div style={{ display:'flex', flexDirection:'column', alignItems:'flex-end', gap:3, padding: isMobile ? '0.5rem 1.25rem 1rem' : '0.35rem 1rem 0.75rem' }}>
                    {aula?.so_mulheres && (
                      <span style={{ background:'#ff2d9b18', color:ACCENT, border:`1px solid ${ACCENT}44`, fontSize:10, fontWeight:600, padding:'2px 8px', borderRadius:20 }}>👩 Só mulheres</span>
                    )}
                    {minhaRes && (
                      <div style={{ background:`${CYAN}18`, border:`1px solid ${CYAN}44`, borderRadius:20, padding:'3px 10px', fontSize:11, color:CYAN, fontWeight:700 }}>✓ Reservado</div>
                    )}
                    {naFila && (
                      <div style={{ background:`${AMARELO}18`, border:`1px solid ${AMARELO}44`, borderRadius:20, padding:'3px 10px', fontSize:11, color:AMARELO, fontWeight:700 }}>⏳ Na fila</div>
                    )}
                    {!minhaRes && !naFila && poucasVagas && (
                      <div style={{ fontFamily:"'DM Mono', monospace", fontSize:11, fontWeight:700, color:livres===1?'#ff4444':AMARELO }}>
                        {livres===1?'ÚLTIMA VAGA':`${livres} VAGAS`}
                      </div>
                    )}
                    {!minhaRes && !naFila && lotado && (
                      <div style={{ fontFamily:"'DM Mono', monospace", fontSize:11, fontWeight:700, color:'#ff4444' }}>LOTADA</div>
                    )}
                    {aula?.grupo_muscular_nome && (
                      <div style={{ fontSize: isMobile ? 13 : 11, color:'#888' }}>{aula.grupo_muscular_nome}</div>
                    )}
                    <div style={{ fontSize: isMobile ? 13 : 11, color: nomeCoach ? '#666' : VERMELHO, fontWeight: nomeCoach ? 400 : 700 }}>
                      👤 {nomeCoach || 'Coach a definir'}
                    </div>
                  </div>

                  {/* Aula já encerrada: sem ação, só o selo */}
                  {encerrada && (
                    <div style={{ padding: isMobile ? '0 1.25rem 1.25rem' : '0 1rem 1rem' }}>
                      <div style={{ width:'100%', textAlign:'center', color:'#777', fontSize:12, fontWeight:700, fontFamily:"'DM Mono', monospace", letterSpacing:1, padding:'0.7rem', border:'1px solid #222', borderRadius:12 }}>ENCERRADA</div>
                    </div>
                  )}

                  {/* Botão de ação — full-width, só aparece se não tiver reservado/fila */}
                  {!encerrada && (!minhaRes || cliente?.is_classpass) && !naFila && (
                    <div style={{ padding: isMobile ? '0 1.25rem 1.25rem' : '0 1rem 1rem' }}>
                      {reservaAindaFechada(oc) ? (
                        <div style={{
                          width:'100%', textAlign:'center', color:AMARELO,
                          border:'1px solid #222', borderRadius:12,
                          padding: isMobile ? '0.8rem' : '0.6rem', fontSize: isMobile ? 13 : 12, fontWeight:700,
                        }}>
                          {textoAbertura(oc)}
                        </div>
                      ) : lotado ? ((semFila || !user) ? (
                        <div style={{
                          width:'100%', textAlign:'center', color:'#ff4444',
                          border:'1px solid #222', borderRadius:12,
                          padding: isMobile ? '0.8rem' : '0.6rem', fontSize: isMobile ? 13 : 12, fontWeight:700,
                          fontFamily:"'DM Mono', monospace", letterSpacing:1
                        }}>
                          LOTADA
                        </div>
                      ) : (
                        <button onClick={() => tentarFila(oc)} style={{
                          width:'100%', background:`${AMARELO}15`, color:AMARELO,
                          border:`1.5px solid ${AMARELO}55`, borderRadius:12,
                          padding: isMobile ? '0.85rem' : '0.6rem', fontSize: isMobile ? 14 : 12, fontWeight:700,
                          cursor:'pointer', fontFamily:"'DM Sans', sans-serif", letterSpacing:0.3
                        }}>
                          ⏳ Entrar na fila de espera
                        </button>
                      )) : (
                        <button onClick={() => tentarReservar(oc)} style={{
                          // Discreto: contorno rosa em vez de rosa cheio (muitos botões cheios cansavam a leitura)
                          width:'100%', background:'rgba(255,45,155,0.08)', color:'#ff6db8',
                          border:'1px solid rgba(255,45,155,0.45)', borderRadius:12,
                          padding: isMobile ? '0.9rem' : '0.65rem', fontSize: isMobile ? 15 : 13, fontWeight:700,
                          cursor:'pointer', fontFamily:"'DM Sans', sans-serif", letterSpacing:0.3
                        }}>
                          Reservar
                        </button>
                      )}
                    </div>
                  )}

                  {/* Reserva-extra com avulso — só Lift/LFG já reservado e com avulso disponível */}
                  {!encerrada && minhaRes && !naFila && !isRunning && temAvulsoDisponivel && (
                    <div style={{ padding: isMobile ? '0 1.25rem 1.25rem' : '0 1rem 1rem' }}>
                      <button onClick={() => reReservarAvulso(oc)} style={{
                        width:'100%', background:'transparent', color:VERDE,
                        border:`1.5px solid ${VERDE}55`, borderRadius:12,
                        padding: isMobile ? '0.75rem' : '0.55rem', fontSize: isMobile ? 13 : 12, fontWeight:700,
                        cursor:'pointer', fontFamily:"'DM Sans', sans-serif", letterSpacing:0.3
                      }}>
                        + Reservar de novo (crédito avulso)
                      </button>
                    </div>
                  )}

                  {/* Reserva-extra Running — vai ao mapa pra escolher outra posição */}
                  {!encerrada && minhaRes && !naFila && isRunning && temAvulsoDisponivel && (
                    <div style={{ padding: isMobile ? '0 1.25rem 1.25rem' : '0 1rem 1rem' }}>
                      <button onClick={() => reReservarRunning(oc)} style={{
                        width:'100%', background:'transparent', color:VERDE,
                        border:`1.5px solid ${VERDE}55`, borderRadius:12,
                        padding: isMobile ? '0.75rem' : '0.55rem', fontSize: isMobile ? 13 : 12, fontWeight:700,
                        cursor:'pointer', fontFamily:"'DM Sans', sans-serif", letterSpacing:0.3
                      }}>
                        + Reservar outra posição
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
          </>
        )}
      </div>

      {modalSemCartao && (
        <div style={{ position:'fixed', inset:0, background:'#000000cc', zIndex:100, display:'flex', alignItems:'center', justifyContent:'center', padding:'1rem' }}>
          <div style={{ background:'#111', border:`1.5px solid ${AMARELO}55`, borderRadius:20, width:'100%', maxWidth:420, padding:'1.5rem' }}>
            <div style={{ fontSize:36, marginBottom:'1rem', textAlign:'center' }}>💳</div>
            <div style={{ fontFamily:"'Bebas Neue', sans-serif", fontSize:22, color:'#fff', marginBottom:8, textAlign:'center' }}>CARTÃO NECESSÁRIO</div>
            <div style={{ fontSize:14, color:'#aaa', lineHeight:1.7, marginBottom:'1rem', textAlign:'center' }}>Para reservar aulas no <strong style={{ color:'#fff' }}>JustClub</strong>, precisamos de um cartão cadastrado pra cobrir possíveis multas por faltas.</div>
            <div style={{ background:'#0a0a0a', border:`1px solid ${AMARELO}33`, borderRadius:10, padding:'0.75rem 1rem', marginBottom:'1.5rem', fontSize:13, color:AMARELO, textAlign:'center', fontWeight:600 }}>🔒 Nada será cobrado agora</div>
            <div style={{ display:'flex', gap:8 }}>
              <button onClick={() => setModalSemCartao(false)} style={{ flex:1, background:'transparent', border:'1px solid #333', borderRadius:10, padding:'0.85rem', color:'#888', fontSize:14, cursor:'pointer', fontFamily:"'DM Sans', sans-serif" }}>Fechar</button>
              <button onClick={() => router.push('/cadastrar-cartao')} style={{ flex:2, background:AMARELO, color:'#000', border:'none', borderRadius:10, padding:'0.85rem', fontWeight:700, fontSize:15, cursor:'pointer', fontFamily:"'DM Sans', sans-serif" }}>Cadastrar cartão →</button>
            </div>
          </div>
        </div>
      )}

      {modalReserva && (
        <div style={{ position:'fixed', inset:0, background:'#000000dd', zIndex:100, display:'flex', alignItems:'flex-end', justifyContent:'center', padding:'1rem' }}>
          <div style={{ background:'#111', border:'1px solid #2a2a2a', borderRadius:'20px 20px 16px 16px', width:'100%', maxWidth:520, maxHeight:'92vh', overflowY:'auto' }}>
            <div style={{ padding:'1.5rem 1.5rem 1rem', borderBottom:'1px solid #1a1a1a' }}>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start' }}>
                <div>
                  <div style={{ fontFamily:"'Bebas Neue', sans-serif", fontSize:22, color:'#fff', letterSpacing:1 }}>{modalSoAvulso ? 'RESERVA EXTRA' : 'CONFIRMAR RESERVA'}</div>
                  <div style={{ fontSize:13, color:'#555', marginTop:3 }}>{tipoLabel(modalReserva.club_aulas?.tipo)} · {(modalReserva.club_aulas?.horario||'').slice(0,5)} · {unidade?.nome}</div>
                </div>
                <button onClick={fecharModalReserva} style={{ background:'transparent', border:'none', color:'#555', fontSize:20, cursor:'pointer', padding:'4px 8px' }}>✕</button>
              </div>
            </div>
            <div style={{ padding:'1.25rem 1.5rem' }}>
              <div style={{ marginBottom:'1.5rem' }}>
                <div style={{ fontSize:11, color:'#555', textTransform:'uppercase', letterSpacing:1, marginBottom:10 }}>Usar crédito de qual plano?</div>
                {modalSoAvulso && (
                  <div style={{ background:`${VERDE}12`, border:`1px solid ${VERDE}44`, borderRadius:8, padding:'0.6rem 1rem', marginBottom:10, fontSize:12, color:VERDE, lineHeight:1.5 }}>
                    🎟️ Reserva extra com <strong>crédito avulso</strong> — você pode marcar mais de uma aula no mesmo dia.
                  </div>
                )}
                {dataSelEhProximoMes && (
                  <div style={{ background:'#1a1000', border:`1px solid ${AMARELO}44`, borderRadius:8, padding:'0.6rem 1rem', marginBottom:10, fontSize:12, color:AMARELO }}>
                    📅 Estes créditos são de <strong>{nomeMesProximo}</strong>
                  </div>
                )}
                {cliente?.is_classpass ? (
                  <div style={{ background:`${ACCENT}12`, border:`1px solid ${ACCENT}44`, borderRadius:12, padding:'1rem 1.25rem', display:'flex', alignItems:'center', gap:'0.75rem' }}>
                    <span style={{ fontSize:22 }}>♾️</span>
                    <div style={{ flex:1 }}>
                      <div style={{ fontSize:14, fontWeight:700, color:'#fff' }}>ClassPass</div>
                      <div style={{ fontSize:12, color:'#aaa', marginTop:2 }}>Reservas ilimitadas — sem consumo de crédito</div>
                    </div>
                  </div>
                ) : planosNoModal.length===0 ? (
                  <div style={{ background:'#0d0d0d', border:`1px solid ${AMARELO}33`, borderRadius:12, padding:'1.25rem' }}>
                    <div style={{ fontSize:14, color:'#fff', fontWeight:700, marginBottom:6 }}>
                      {modalSoAvulso
                        ? 'Você não tem crédito avulso disponível nesta unidade'
                        : `Você ainda não tem um plano ativo ${dataSelEhProximoMes ? `para ${nomeMesProximo}` : 'nesta unidade'}`}
                    </div>
                    <div style={{ fontSize:13, color:'#aaa', lineHeight:1.6, marginBottom:'1.1rem' }}>
                      Para reservar, ative o seu app parceiro (Wellhub ou TotalPass) da unidade onde quer treinar, ou compre um pacote avulso.
                    </div>
                    <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
                      <button onClick={() => router.push('/minha-conta')} style={{ flex:1, minWidth:150, background:ACCENT, color:'#fff', border:'none', borderRadius:10, padding:'0.75rem', fontWeight:700, fontSize:13, cursor:'pointer', fontFamily:"'DM Sans', sans-serif" }}>
                        Ativar app parceiro →
                      </button>
                      <button onClick={() => router.push('/comprar')} style={{ flex:1, minWidth:130, background:'transparent', color:'#ccc', border:'1px solid #333', borderRadius:10, padding:'0.75rem', fontWeight:600, fontSize:13, cursor:'pointer', fontFamily:"'DM Sans', sans-serif" }}>
                        Ver pacotes
                      </button>
                    </div>
                  </div>
                ) : planosNoModal.map(p => {
                  const {label,icon}=parsePlanoKey(p); const info=saldoParaData()[p]
                  return (
                    <div key={p} onClick={() => setTipoCredito(p)}
                      style={{ border:`1.5px solid ${tipoCredito===p?ACCENT:'#2a2a2a'}`, background:tipoCredito===p?`${ACCENT}12`:'transparent', borderRadius:10, padding:'0.85rem 1rem', cursor:'pointer', display:'flex', alignItems:'center', gap:'0.75rem', marginBottom:8, transition:'all .15s' }}>
                      <span style={{ fontSize:20 }}>{icon}</span>
                      <div style={{ flex:1 }}>
                        <div style={{ fontSize:14, fontWeight:600, color:tipoCredito===p?'#fff':'#888' }}>{info?.nome_pacote || label}</div>
                        {info && <div style={{ fontSize:11, color:'#555', marginTop:2 }}>{info.disponivel} crédito{info.disponivel!==1?'s':''} restante{info.disponivel!==1?'s':''} em {dataSelEhProximoMes?nomeMesProximo:'este mês'}</div>}
                      </div>
                      <div style={{ width:16, height:16, borderRadius:'50%', border:`2px solid ${tipoCredito===p?ACCENT:'#444'}`, background:tipoCredito===p?ACCENT:'transparent', flexShrink:0 }}/>
                    </div>
                  )
                })}
              </div>

              {usaPosicao(modalReserva.club_aulas) && (
                <div style={{ marginBottom:'1.5rem' }}>
                  <div style={{ fontSize:11, color:'#555', textTransform:'uppercase', letterSpacing:1, marginBottom:14 }}>Escolha sua posição</div>
                  {posicoes.length===0 ? (
                    <div style={{ fontSize:13, color:'#444', textAlign:'center', padding:'1.5rem' }}>Carregando posições...</div>
                  ) : (
                    <div style={{ background:'#080808', border:'1px solid #1a1a1a', borderRadius:16, padding:'1.25rem 1rem' }}>
                      <div style={{ marginBottom:'1.25rem' }}>
                        <div style={{ fontSize:10, color:'#444', letterSpacing:2, marginBottom:10, textAlign:'center' }}>ESTEIRAS</div>
                        <div style={{ overflowX:'auto', paddingBottom:4 }}>
                          <div style={{ display:'flex', gap:4, flexWrap:'nowrap', minWidth:'max-content', margin:'0 auto', width:'fit-content' }}>
                            {posicoes.filter((p:any) => p.tipo==='R').sort((a:any,b:any) => b.numero-a.numero).map((pos:any) => {
                              const label = `R${String(pos.numero).padStart(2,'0')}`
                              return <PosicaoBtn key={pos.id} label={label} tomado={posicoesTomadas.includes(label)} selecionado={posicaoSel===label} cor={ACCENT} onClick={() => setPosicaoSel(posicaoSel===label?'':label)}/>
                            })}
                          </div>
                        </div>
                      </div>
                      <div style={{ height:1, background:'#1a1a1a', marginBottom:'1.25rem' }}/>
                      <div>
                        <div style={{ fontSize:10, color:'#444', letterSpacing:2, marginBottom:10, textAlign:'center' }}>FUNCIONAL</div>
                        <div style={{ display:'flex', gap:5, justifyContent:'center', marginBottom:5 }}>
                          {posicoes.filter((p:any) => p.tipo==='F' && p.numero%2===1).sort((a:any,b:any) => b.numero-a.numero).map((pos:any) => {
                            const label = `F${String(pos.numero).padStart(2,'0')}`
                            return <PosicaoBtn key={pos.id} label={label} tomado={posicoesTomadas.includes(label)} selecionado={posicaoSel===label} cor={VERDE} onClick={() => setPosicaoSel(posicaoSel===label?'':label)}/>
                          })}
                        </div>
                        <div style={{ display:'flex', gap:5, justifyContent:'center', paddingLeft:27 }}>
                          {posicoes.filter((p:any) => p.tipo==='F' && p.numero%2===0).sort((a:any,b:any) => b.numero-a.numero).map((pos:any) => {
                            const label = `F${String(pos.numero).padStart(2,'0')}`
                            return <PosicaoBtn key={pos.id} label={label} tomado={posicoesTomadas.includes(label)} selecionado={posicaoSel===label} cor={VERDE} onClick={() => setPosicaoSel(posicaoSel===label?'':label)}/>
                          })}
                        </div>
                      </div>
                      <div style={{ display:'flex', gap:'1rem', marginTop:14, paddingTop:12, borderTop:'1px solid #1a1a1a', justifyContent:'center', flexWrap:'wrap' }}>
                        {[['#252525','#444','Disponível'],['#0a0a0a','#222','Ocupado'],[`${ACCENT}20`,ACCENT,'R selecionado'],[`${VERDE}20`,VERDE,'F selecionado']].map(([bg,cor,txt]) => (
                          <span key={txt} style={{ fontSize:10, color:cor==='#222'?'#333':cor, display:'flex', alignItems:'center', gap:5 }}>
                            <span style={{ width:12, height:12, background:bg, border:`1.5px solid ${cor}`, borderRadius:3, display:'inline-block', flexShrink:0 }}/>
                            {txt}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {cliente?.is_classpass && (
                <CamposClassPass valor={dadosClassPass} onChange={(v) => { setDadosClassPass(v); setErroModal('') }} />
              )}
              {!cliente?.is_classpass && (
                <AvisoCancelamento tipoCredito={tipoCredito} mostrarExcecaoFila />
              )}
              {/^wellhub/i.test(tipoCredito) && !cliente?.is_classpass && !cliente?.wellhub_id && !cliente?.wellhub_email && (
                <div style={{ background:'#12081a', border:'1px solid #ff2d9b44', borderRadius:10, padding:'0.9rem 1rem', marginBottom:'1rem' }}>
                  <div style={{ fontSize:13, fontWeight:700, color:'#ff5aa6', marginBottom:6 }}>💜 Confirme seu email do Wellhub</div>
                  <div style={{ fontSize:12, color:'#888', lineHeight:1.5, marginBottom:10 }}>
                    É o email que você usa no app do Wellhub — precisamos dele pra validar seu check-in na chegada, sem fila. (Você só informa uma vez.)
                  </div>
                  <input type="email" inputMode="email" value={wellhubEmailInput} onChange={(ev) => setWellhubEmailInput(ev.target.value)}
                    placeholder="email do app Wellhub"
                    style={{ width:'100%', background:'#0a0a0a', border:'1px solid #2a2a2a', borderRadius:8, padding:'0.7rem', color:'#fff', fontSize:14, fontFamily:"'DM Sans', sans-serif" }} />
                  {cliente?.email && wellhubEmailInput.trim().toLowerCase() !== String(cliente.email).trim().toLowerCase() && (
                    <button type="button" onClick={() => setWellhubEmailInput(cliente.email)}
                      style={{ marginTop:8, width:'100%', background:'#0a0a0a', border:'1px dashed #ff2d9b55', borderRadius:8, padding:'0.55rem', color:'#ff8ac4', fontSize:12, cursor:'pointer', fontFamily:"'DM Sans', sans-serif", textAlign:'left' }}>
                      Uso este: {cliente.email}
                    </button>
                  )}
                </div>
              )}
              {enqueteAtiva && (
                <EnqueteHorario enquete={enqueteAtiva} valor={enqueteOpcao}
                  onChange={(v) => { setEnqueteOpcao(v); setErroModal('') }} />
              )}
              {erroModal && <div style={{ background:'#ff2d9b15', border:'1px solid #ff2d9b44', borderRadius:8, padding:'0.6rem 1rem', fontSize:13, color:ACCENT, marginBottom:'1rem' }}>{erroModal}</div>}
              <div style={{ display:'flex', gap:8 }}>
                <button onClick={fecharModalReserva} style={{ flex:1, background:'transparent', border:'1px solid #2a2a2a', borderRadius:10, padding:'0.85rem', color:'#555', fontSize:14, cursor:'pointer', fontFamily:"'DM Sans', sans-serif" }}>Cancelar</button>
                <button onClick={() => handleConfirmarReserva()} disabled={confirmando||planosNoModal.length===0}
                  style={{ flex:2, background:planosNoModal.length===0?'#1a1a1a':ACCENT, color:planosNoModal.length===0?'#444':'#fff', border:'none', borderRadius:10, padding:'0.85rem', fontWeight:600, fontSize:15, cursor:confirmando||planosNoModal.length===0?'default':'pointer', fontFamily:"'DM Sans', sans-serif", opacity:confirmando?0.7:1 }}>
                  {confirmando?'Confirmando...':'Confirmar reserva ✓'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {modalPlanoParceiro && (
        <ModalPlanoParceiro app={modalPlanoParceiro} onConfirmar={confirmarPlanoParceiro} onVoltar={() => setModalPlanoParceiro(null)} />
      )}

      {modalCertParceiro && (
        <div style={{ position:'fixed', inset:0, background:'#000000e0', zIndex:110, display:'flex', alignItems:'center', justifyContent:'center', padding:'1rem' }}>
          <div style={{ background:'#111', border:`1px solid ${AMARELO}55`, borderRadius:20, width:'100%', maxWidth:460, padding:'1.5rem', maxHeight:'90vh', overflowY:'auto' }}>
            <div style={{ fontFamily:"'Bebas Neue', sans-serif", fontSize:24, color:AMARELO, letterSpacing:1, marginBottom:4 }}>⚠️ CONFIRME SEU PLANO {/^wellhub/i.test(tipoCredito) ? 'WELLHUB' : 'TOTALPASS'}</div>
            <div style={{ fontSize:13, color:'#888', marginBottom:'1.25rem', lineHeight:1.5 }}>Leia com atenção antes de confirmar sua primeira reserva com crédito de parceiro.</div>
            <div style={{ background:'#1a1000', border:`1px solid ${AMARELO}44`, borderRadius:12, padding:'1rem 1.1rem', marginBottom:'1.25rem', fontSize:14, color:'#ddd', lineHeight:1.7 }}>
              Para treinar nas aulas do <strong style={{ color:'#fff' }}>JustClub</strong> pelo seu plano parceiro:
              <div style={{ marginTop:10, marginBottom:10, padding:'0.6rem 0.9rem', background:'#0a0a0a', borderRadius:8, border:'1px solid #2a2a2a', color:'#fff', fontWeight:700, textAlign:'center' }}>
                {/^wellhub/i.test(tipoCredito) ? 'CERTIFIQUE-SE QUE O SEU PLANO É GOLD OU SUPERIOR' : 'CERTIFIQUE-SE QUE O SEU PLANO É TP3 OU SUPERIOR'}
              </div>
              Se o seu plano for <strong style={{ color:VERMELHO }}>inferior</strong>, seu check-in <strong style={{ color:VERMELHO }}>não será validado</strong> pelo app na chegada. É sua responsabilidade conferir o seu plano direto no aplicativo.
            </div>
            <label style={{ display:'flex', alignItems:'flex-start', gap:'0.75rem', cursor:'pointer', marginBottom:'1.25rem' }}>
              <input type="checkbox" checked={aceiteCertParceiro} onChange={e => setAceiteCertParceiro(e.target.checked)} style={{ marginTop:2, accentColor:AMARELO, width:18, height:18, flexShrink:0 }} />
              <span style={{ fontSize:13, color:'#bbb', lineHeight:1.5 }}>Confirmo que possuo <strong style={{ color:'#fff' }}>{/^wellhub/i.test(tipoCredito) ? 'Wellhub Gold ou superior' : 'TotalPass TP3 ou superior'}</strong> e estou ciente de que, se meu plano for inferior, meu check-in não será validado.</span>
            </label>
            <div style={{ display:'flex', gap:8 }}>
              <button onClick={() => setModalCertParceiro(false)} style={{ flex:1, background:'transparent', border:'1px solid #333', borderRadius:10, padding:'0.85rem', color:'#888', fontSize:14, cursor:'pointer', fontFamily:"'DM Sans', sans-serif" }}>Voltar</button>
              <button onClick={() => { if (aceiteCertParceiro && !confirmando) { setModalCertParceiro(false); confirmarReserva() } }} disabled={!aceiteCertParceiro||confirmando}
                style={{ flex:2, background:aceiteCertParceiro?AMARELO:'#333', color:aceiteCertParceiro?'#000':'#666', border:'none', borderRadius:10, padding:'0.85rem', fontWeight:700, fontSize:15, cursor:aceiteCertParceiro&&!confirmando?'pointer':'default', fontFamily:"'DM Sans', sans-serif" }}>
                {confirmando?'Confirmando...':'Confirmar e reservar ✓'}
              </button>
            </div>
          </div>
        </div>
      )}

      {modalFila && (
        <div style={{ position:'fixed', inset:0, background:'#000000dd', zIndex:100, display:'flex', alignItems:'flex-end', justifyContent:'center', padding:'1rem' }}>
          <div style={{ background:'#111', border:`1px solid ${AMARELO}33`, borderRadius:'20px 20px 16px 16px', width:'100%', maxWidth:500, padding:'1.5rem' }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'1.25rem' }}>
              <div>
                <div style={{ fontFamily:"'Bebas Neue', sans-serif", fontSize:22, color:AMARELO, letterSpacing:1 }}>FILA DE ESPERA</div>
                <div style={{ fontSize:13, color:'#555', marginTop:2 }}>{tipoLabel(modalFila.club_aulas?.tipo)} · {(modalFila.club_aulas?.horario||'').slice(0,5)}</div>
              </div>
              <button onClick={() => setModalFila(null)} style={{ background:'transparent', border:'none', color:'#555', fontSize:20, cursor:'pointer' }}>✕</button>
            </div>
            {avisoLotou && (
              <div style={{ background:`${AMARELO}12`, border:`1px solid ${AMARELO}44`, borderRadius:10, padding:'1rem', marginBottom:'1.25rem', fontSize:14, color:'#fff', lineHeight:1.6 }}>
                <div style={{ fontWeight:700, color:AMARELO, marginBottom:4 }}>Ops! Alguém foi mais rápido ⚡</div>
                Reservaram a última vaga enquanto você decidia. Você pode entrar na fila agora ou escolher outro horário.
              </div>
            )}
            <div style={{ background:'#1a1000', border:`1px solid ${AMARELO}22`, borderRadius:10, padding:'1rem', marginBottom:'1.25rem', fontSize:13, color:'#888', lineHeight:1.7 }}>
              <div style={{ color:AMARELO, fontWeight:600, marginBottom:6 }}>⚠️ Atenção</div>
              <ul style={{ paddingLeft:'1.2rem', display:'flex', flexDirection:'column', gap:5 }}>
                <li>Cancelamentos são permitidos <strong style={{ color:'#fff' }}>até 3h antes</strong> — vagas podem abrir até esse limite.</li>
                <li>Se uma vaga abrir, <strong style={{ color:'#fff' }}>você será confirmado automaticamente</strong> a qualquer momento até 3h antes do início.</li>
                <li>Após confirmado, as mesmas regras se aplicam. Falta ou não realização do check-in gera no-show de R$ 49,90.</li>
              </ul>
            </div>
            <div style={{ marginBottom:'1.25rem' }}>
              <div style={{ fontSize:11, color:'#555', textTransform:'uppercase', letterSpacing:1, marginBottom:10 }}>Usar crédito de qual plano?</div>
              {planosDisponiveis.length===0 ? (
                <div style={{ background:'#0d0d0d', border:`1px solid ${AMARELO}33`, borderRadius:12, padding:'1.25rem' }}>
                  <div style={{ fontSize:14, color:'#fff', fontWeight:700, marginBottom:6 }}>
                    Você ainda não tem um plano ativo {dataSelEhProximoMes ? `para ${nomeMesProximo}` : 'nesta unidade'}
                  </div>
                  <div style={{ fontSize:13, color:'#aaa', lineHeight:1.6, marginBottom:'1.1rem' }}>
                    Para entrar na fila, ative o seu app parceiro (Wellhub ou TotalPass) da unidade onde quer treinar, ou compre um pacote avulso.
                  </div>
                  <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
                    <button onClick={() => router.push('/minha-conta')} style={{ flex:1, minWidth:150, background:AMARELO, color:'#000', border:'none', borderRadius:10, padding:'0.75rem', fontWeight:700, fontSize:13, cursor:'pointer', fontFamily:"'DM Sans', sans-serif" }}>
                      Ativar app parceiro →
                    </button>
                    <button onClick={() => router.push('/comprar')} style={{ flex:1, minWidth:130, background:'transparent', color:'#ccc', border:'1px solid #333', borderRadius:10, padding:'0.75rem', fontWeight:600, fontSize:13, cursor:'pointer', fontFamily:"'DM Sans', sans-serif" }}>
                      Ver pacotes
                    </button>
                  </div>
                </div>
              ) : planosDisponiveis.map(p => {
                const {label,icon}=parsePlanoKey(p)
                return (
                  <div key={p} onClick={() => setTipoCredito(p)}
                    style={{ border:`1.5px solid ${tipoCredito===p?AMARELO:'#2a2a2a'}`, background:tipoCredito===p?`${AMARELO}12`:'transparent', borderRadius:10, padding:'0.75rem 1rem', cursor:'pointer', display:'flex', alignItems:'center', gap:'0.75rem', marginBottom:8, transition:'all .15s' }}>
                    <span style={{ fontSize:18 }}>{icon}</span>
                    <div style={{ flex:1 }}><div style={{ fontSize:14, fontWeight:600, color:tipoCredito===p?'#fff':'#888' }}>{saldoParaData()[p]?.nome_pacote || label}</div></div>
                    <div style={{ width:16, height:16, borderRadius:'50%', border:`2px solid ${tipoCredito===p?AMARELO:'#444'}`, background:tipoCredito===p?AMARELO:'transparent', flexShrink:0 }}/>
                  </div>
                )
              })}
            </div>
            <label style={{ display:'flex', alignItems:'flex-start', gap:'0.75rem', cursor:'pointer', marginBottom:'1.25rem' }}>
              <input type="checkbox" checked={filaAceite} onChange={e => setFilaAceite(e.target.checked)} style={{ marginTop:2, accentColor:AMARELO, width:16, height:16, flexShrink:0 }}/>
              <span style={{ fontSize:13, color:'#777', lineHeight:1.5 }}>Entendi as regras e aceito o agendamento automático se uma vaga abrir.</span>
            </label>
            {erroModal && <div style={{ background:'#ffaa0015', border:'1px solid #ffaa0044', borderRadius:8, padding:'0.6rem 1rem', fontSize:13, color:AMARELO, marginBottom:'1rem' }}>{erroModal}</div>}
            <div style={{ display:'flex', gap:8 }}>
              <button onClick={() => setModalFila(null)} style={{ flex:1, background:'transparent', border:'1px solid #2a2a2a', borderRadius:10, padding:'0.85rem', color:'#555', fontSize:14, cursor:'pointer', fontFamily:"'DM Sans', sans-serif" }}>{avisoLotou ? 'Ver outro horário' : 'Cancelar'}</button>
              <button onClick={() => confirmarFila()} disabled={entrandoFila}
                style={{ flex:2, background:AMARELO, color:'#000', border:'none', borderRadius:10, padding:'0.85rem', fontWeight:700, fontSize:15, cursor:entrandoFila?'default':'pointer', fontFamily:"'DM Sans', sans-serif", opacity:entrandoFila?0.7:1 }}>
                {entrandoFila?'Entrando...':'Entrar na fila ⏳'}
              </button>
            </div>
          </div>
        </div>
      )}

      {filaConfirmada && (
        <div style={{ position:'fixed', inset:0, background:'#000000dd', zIndex:100, display:'flex', alignItems:'center', justifyContent:'center', padding:'1.5rem' }}>
          <div style={{ background:'#111', border:`2px solid ${AMARELO}55`, borderRadius:20, width:'100%', maxWidth:420, padding:'2rem', textAlign:'center' }}>
            <div style={{ fontSize:52, marginBottom:'0.75rem' }}>⏳</div>
            <div style={{ fontFamily:"'Bebas Neue', sans-serif", fontSize:26, color:AMARELO, letterSpacing:1, marginBottom:6 }}>VOCÊ ESTÁ NA FILA!</div>
            <div style={{ fontSize:13, color:'#666', marginBottom:'1.5rem' }}>
              {filaConfirmada.data ? `${filaConfirmada.data.split('-')[2]}/${filaConfirmada.data.split('-')[1]} · ` : ''}
              {tipoLabel(filaConfirmada.oc?.club_aulas?.tipo)} · {(filaConfirmada.oc?.club_aulas?.horario||'').slice(0,5)} · {unidade?.nome}
            </div>
            <div style={{ background:'#1a1200', border:`1px solid ${AMARELO}33`, borderRadius:14, padding:'1.25rem', marginBottom:'1.5rem' }}>
              <div style={{ fontSize:13, color:'#888', marginBottom:8 }}>Sua posição na fila</div>
              <div style={{ fontFamily:"'Bebas Neue', sans-serif", fontSize:52, color:AMARELO, lineHeight:1 }}>#{filaConfirmada.posicao}</div>
            </div>
            <div style={{ background:'#0d0d0d', border:'1px solid #222', borderRadius:12, padding:'1rem', marginBottom:'1.5rem', fontSize:13, color:'#666', lineHeight:1.7, textAlign:'left' }}>
              <div style={{ color:'#aaa', fontWeight:600, marginBottom:6 }}>Lembre-se:</div>
              <ul style={{ paddingLeft:'1.1rem', display:'flex', flexDirection:'column', gap:4 }}>
                <li>Se houver cancelamento, você será <strong style={{ color:'#fff' }}>reservado automaticamente</strong></li>
                <li>Vagas podem abrir até <strong style={{ color:'#fff' }}>3h antes</strong> do início</li>
                <li>Fique atento ao seu email e ao <strong style={{ color:'#fff' }}>Minha Conta</strong></li>
              </ul>
            </div>
            <button onClick={() => setFilaConfirmada(null)} style={{ width:'100%', background:AMARELO, color:'#000', border:'none', borderRadius:12, padding:'0.9rem', fontWeight:700, fontSize:15, cursor:'pointer', fontFamily:"'DM Sans', sans-serif" }}>
              Entendido ✓
            </button>
          </div>
        </div>
      )}

      {modalPreferencia && (
        <div style={{ position:'fixed', inset:0, background:'#000000dd', zIndex:100, display:'flex', alignItems:'center', justifyContent:'center', padding:'1.5rem' }}>
          <div style={{ position:'relative', background:'#111', border:`1.5px solid ${ACCENT}55`, borderRadius:20, width:'100%', maxWidth:380, padding:'2rem', textAlign:'center' }}>
            <button aria-label="Fechar" onClick={() => setModalPreferencia(null)} style={{ position:'absolute', top:6, right:6, width:44, height:44, background:'transparent', border:'none', color:'#aaa', fontSize:20, lineHeight:1, cursor:'pointer', fontFamily:"'DM Sans', sans-serif" }}>✕</button>
            <div style={{ fontSize:17, fontWeight:700, color:'#fff', lineHeight:1.5, margin:'1rem 0 1.5rem' }}>
              {modalPreferencia}
            </div>
            {modalPreferencia === MSG_QUEIMA_CEIA && (
              <button onClick={() => router.push(`/comprar/checkout?produto=${TREINO_AVULSO_PRODUTO_ID}&reservar=${ocPreferencia}`)} style={{ width:'100%', background:'#ff2d9b1a', border:'1px solid #ff2d9b40', borderRadius:10, padding:'0.85rem', color:'#e8a0c4', fontSize:14, fontWeight:700, cursor:'pointer', fontFamily:"'DM Sans', sans-serif" }}>Comprar</button>
            )}
            {modalPreferencia === MSG_QUEIMA_CEIA && (
              <div style={{ fontSize:11, fontStyle:'italic', color:'#888', lineHeight:1.5, marginTop:'1rem' }}>*custa menos que um chocotone, e vale mais a pena 😂😉</div>
            )}
          </div>
        </div>
      )}

      {modalSemCancel && (
        <div style={{ position:'fixed', inset:0, background:'#000000dd', zIndex:100, display:'flex', alignItems:'center', justifyContent:'center', padding:'1.5rem' }}>
          <div style={{ background:'#111', border:`1.5px solid ${AMARELO}55`, borderRadius:20, width:'100%', maxWidth:380, padding:'2rem', textAlign:'center' }}>
            <div style={{ fontFamily:"'Bebas Neue', sans-serif", fontSize:22, color:'#fff', marginBottom:10 }}>AULA SEM CANCELAMENTO</div>
            <div style={{ fontSize:14, color:'#ddd', lineHeight:1.7, marginBottom:'1.5rem' }}>
              {TEXTO_SEM_CANCELAMENTO}
            </div>
            <div style={{ display:'flex', gap:8 }}>
              <button onClick={() => setModalSemCancel(null)} style={{ flex:1, background:'transparent', border:'1px solid #2a2a2a', borderRadius:10, padding:'0.85rem', color:'#555', fontSize:14, cursor:'pointer', fontFamily:"'DM Sans', sans-serif" }}>Voltar</button>
              <button onClick={() => { const s = modalSemCancel.seguir; setModalSemCancel(null); s() }} style={{ flex:1, background:ACCENT, border:'none', borderRadius:10, padding:'0.85rem', color:'#000', fontSize:14, fontWeight:700, cursor:'pointer', fontFamily:"'DM Sans', sans-serif" }}>Entendi, reservar</button>
            </div>
          </div>
        </div>
      )}

      {modalGenero && (
        <div style={{ position:'fixed', inset:0, background:'#000000dd', zIndex:100, display:'flex', alignItems:'center', justifyContent:'center', padding:'1.5rem' }}>
          <div style={{ background:'#111', border:`1.5px solid ${ACCENT}55`, borderRadius:20, width:'100%', maxWidth:380, padding:'2rem', textAlign:'center' }}>
            <div style={{ fontSize:48, marginBottom:'1rem' }}>👩</div>
            <div style={{ fontFamily:"'Bebas Neue', sans-serif", fontSize:22, color:'#fff', marginBottom:8 }}>AULA EXCLUSIVA</div>
            <div style={{ fontSize:14, color:'#888', lineHeight:1.7, marginBottom:'1.5rem' }}>
              O <strong style={{ color:'#fff' }}>Lift for Girls</strong> é uma aula exclusiva para mulheres.
              {!cliente?.sexo && <><br/><br/>Seu perfil não tem o gênero cadastrado. Acesse <strong style={{ color:ACCENT }}>Minha conta</strong> e atualize.</>}
            </div>
            <div style={{ display:'flex', gap:8 }}>
              <button onClick={() => setModalGenero(false)} style={{ flex:1, background:'transparent', border:'1px solid #2a2a2a', borderRadius:10, padding:'0.85rem', color:'#555', fontSize:14, cursor:'pointer', fontFamily:"'DM Sans', sans-serif" }}>Fechar</button>
              {!cliente?.sexo && <button onClick={() => router.push('/minha-conta')} style={{ flex:2, background:ACCENT, color:'#fff', border:'none', borderRadius:10, padding:'0.85rem', fontWeight:600, fontSize:14, cursor:'pointer', fontFamily:"'DM Sans', sans-serif" }}>Atualizar perfil →</button>}
            </div>
          </div>
        </div>
      )}

      <ModalTermoApps
        aberto={modalTermoClub}
        cliente={cliente}
        tipoCredito={tipoCredito}
        unidadeId={unidadeId}
        onFechar={() => { setModalTermoClub(false); setAcaoAposTermo(null) }}
        onAceito={() => {
          setTermoClubAssinado(true)
          setModalTermoClub(false)
          const acao = acaoAposTermo
          setAcaoAposTermo(null)
          if (acao) acao()
        }}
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

export default function AulasPage() {
  return (
    <Suspense fallback={
      <div style={{ minHeight:'100vh', background:'#080808', display:'flex', alignItems:'center', justifyContent:'center' }}>
        <div style={{ width:32, height:32, border:'4px solid #ff2d9b', borderTopColor:'transparent', borderRadius:'50%', animation:'spin 0.8s linear infinite' }}/>
        <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
      </div>
    }>
      <AulasPageInner/>
    </Suspense>
  )
}
