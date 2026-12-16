'use client'
import { Suspense, useEffect, useState } from 'react'
import { usaPosicao } from '@/lib/club-formato'
import { useRouter, useSearchParams } from 'next/navigation'
import { useAuth } from '@/hooks/useAuth'
import { createClient } from '@/lib/supabase'
import SiteHeader from '@/components/SiteHeader'
import AvisoUnidade from '@/components/AvisoUnidade'
import ModalTelefone from '@/components/ModalTelefone'
import ModalTermoApps from '@/components/ModalTermoApps'
import { TRECHO_TERMO_VIGENTE } from '@/lib/contratos/termo-wellhub-totalpass'
import EnqueteHorario from '@/components/EnqueteHorario'
import CamposClassPass, { CLASSPASS_VAZIO, classPassFaltando, classPassPayload } from '@/components/CamposClassPass'
import { enqueteDoHorario } from '@/lib/enquete-horario'
import { aulaJaComecou } from '@/lib/tempo'
import AvisoCancelamento from '@/components/AvisoCancelamento'
import { mensagemTravaApp } from '@/lib/utils'
import ModalPlanoParceiro from '@/components/ModalPlanoParceiro'
import { appDoTipoCredito, appsComPlanoInformado, gravarPlanoParceiro, type AppParceiro } from '@/lib/plano-parceiro'

const ACCENT   = '#ff2d9b'
const VERDE    = '#2ddd8b'
const AMARELO  = '#ffaa00'
const VERMELHO = '#ff4444'

// Telefone válido = DDD + número (10 ou 11 dígitos)
function telefoneValido(tel: any): boolean {
  const d = String(tel || '').replace(/\D/g, '')
  return d.length >= 10 && d.length <= 11
}

function parsePlanoKey(key: string): { label: string; icon: string } {
  const lower = (key||'').toLowerCase()
  if (lower.startsWith('wellhub'))   return { label: 'Wellhub',   icon: '💜' }
  if (lower.startsWith('totalpass')) return { label: 'TotalPass', icon: '🔵' }
  if (lower.startsWith('avulso') || lower.startsWith('credito')) return { label: 'Crédito Avulso', icon: '🎟️' }
  return { label: key, icon: '🎟️' }
}

function IconEsteira({ color }: { color: string }) {
  return (
    <svg width="100%" viewBox="0 0 56 48" style={{ display:'block' }}>
      <rect x="3" y="38" width="40" height="6" rx="3" fill={color}/>
      <circle cx="6.5" cy="41" r="3.5" fill={color}/>
      <circle cx="39.5" cy="41" r="3.5" fill={color}/>
      <rect x="38" y="20" width="4" height="20" rx="2" fill={color}/>
      <rect x="36" y="13" width="11" height="8" rx="2" fill={color}/>
      <circle cx="19" cy="7" r="4.5" fill={color}/>
      <line x1="19" y1="11.5" x2="16" y2="24" stroke={color} strokeWidth="4" strokeLinecap="round"/>
      <line x1="18" y1="15" x2="28" y2="19" stroke={color} strokeWidth="3.5" strokeLinecap="round"/>
      <line x1="18" y1="15" x2="9" y2="20" stroke={color} strokeWidth="3.5" strokeLinecap="round"/>
      <line x1="16" y1="24" x2="9" y2="36" stroke={color} strokeWidth="4" strokeLinecap="round"/>
      <line x1="16" y1="24" x2="22" y2="31" stroke={color} strokeWidth="4" strokeLinecap="round"/>
      <line x1="22" y1="31" x2="16" y2="38" stroke={color} strokeWidth="3.5" strokeLinecap="round"/>
    </svg>
  )
}

function IconHaltere({ color }: { color: string }) {
  return (
    <svg width="100%" viewBox="0 0 44 28" style={{ display:'block' }}>
      <rect x="0"  y="9"  width="8"  height="10" rx="2" fill={color}/>
      <rect x="3"  y="6"  width="3"  height="16" rx="1.5" fill={color}/>
      <rect x="11" y="12" width="22" height="4"  rx="2" fill={color}/>
      <rect x="36" y="9"  width="8"  height="10" rx="2" fill={color}/>
      <rect x="38" y="6"  width="3"  height="16" rx="1.5" fill={color}/>
    </svg>
  )
}

function MapaPageInner() {
  const router    = useRouter()
  const params    = useSearchParams()
  const ocId      = params.get('ocorrencia') || ''
  const unidadeId = params.get('unidade') || ''
  const { user, perfil, loading: loadingAuth } = useAuth()
  const supabase  = createClient()

  const [ocorrencia,      setOcorrencia]      = useState<any>(null)
  const [posicoes,        setPosicoes]        = useState<any[]>([])
  const [posicoesTomadas, setPosicoesTomadas] = useState<string[]>([])
  const [posicaoSel,      setPosicaoSel]      = useState('')
  const [cliente,         setCliente]         = useState<any>(null)
  const [saldo,           setSaldo]           = useState<Record<string,any>>({})
  const [loading,         setLoading]         = useState(true)

  const [modalAberto, setModalAberto] = useState(false)
  const [tipoCredito, setTipoCredito] = useState('')
  const [confirmando, setConfirmando] = useState(false)
  const [erroModal,   setErroModal]   = useState('')
  // Reserva-extra: true quando o cliente já tem reserva ativa nesta ocorrência
  const [jaReservouNaOc, setJaReservouNaOc] = useState(false)
  // Modal de telefone (Pagar.me exige telefone no customer para cobrar multa)
  const [modalTelefone,  setModalTelefone]  = useState(false)
  const [pendingReserva, setPendingReserva] = useState<(() => void) | null>(null)
  // Certificação de plano parceiro (Wellhub Gold+ / TotalPass TP3+) na 1ª reserva do Club com crédito de parceiro
  const [jaUsouParceiroClub, setJaUsouParceiroClub] = useState(false)
  const [termoClubAssinado, setTermoClubAssinado] = useState(false)
  const [modalTermoClub, setModalTermoClub] = useState(false)
  const [acaoAposTermo, setAcaoAposTermo] = useState<(() => void) | null>(null)
  const [modalCertParceiro,  setModalCertParceiro]  = useState(false)
  const [aceiteCertParceiro, setAceiteCertParceiro] = useState(false)
  const [certContinuar,      setCertContinuar]      = useState(false)
  // Plano que o cliente tem no app parceiro (os apps não repassam): pergunta uma vez
  // por app, na reserva. null = não carregou/consulta falhou → não pergunta (nunca trava a reserva).
  const [appsPlanoInformado, setAppsPlanoInformado] = useState<AppParceiro[] | null>(null)
  const [modalPlanoParceiro, setModalPlanoParceiro] = useState<AppParceiro | null>(null)
  const [planoContinuar,     setPlanoContinuar]     = useState(false)
  // Enquete de horário: chaves que este cliente já respondeu + opção marcada no modal aberto
  const [enqueteFeitas, setEnqueteFeitas] = useState<string[]>([])
  const [enqueteOpcao,  setEnqueteOpcao]  = useState('')
  const [dadosClassPass, setDadosClassPass] = useState(CLASSPASS_VAZIO)
  // Nomes dos planos ilimitados (produtos.subtipo = 'ilimitado_club'): o crédito
  // deles mora em creditos_avulsos e cai no mesmo pote 'avulso' do pacote
  // comprado — é por aqui que a tela separa um do outro na reserva extra.
  const [nomesIlimitado, setNomesIlimitado] = useState<string[]>([])

  // Gate de telefone: já tem cartão (customer no Pagar.me existe) mas está sem telefone válido. ClassPass nunca exige.
  const precisaTelefone = () => !cliente?.is_classpass && !!cliente?.pagarme_card_id && !telefoneValido(cliente?.telefone)

  useEffect(() => {
    if (loadingAuth) return
    if (!ocId || !unidadeId) { router.replace('/agendar'); return }
    if (!user) { router.push(`/login?redirect=${encodeURIComponent(`/mapa?ocorrencia=${ocId}&unidade=${unidadeId}`)}`); return }
    carregarTudo()
  }, [ocId, unidadeId, user, loadingAuth])

  useEffect(() => {
    if (loadingAuth) return
    if (perfil) carregarCliente()
  }, [perfil])

  useEffect(() => {
    if (cliente?.id && ocorrencia?.data) carregarSaldoDaOcorrencia(cliente.id, ocorrencia.data)
  }, [cliente?.id, ocorrencia?.data])

  useEffect(() => {
    if (cliente?.id && ocId) verificarReservaExistente(cliente.id)
  }, [cliente?.id, ocId])

  useEffect(() => { carregarPlanosIlimitados() }, [])

  async function carregarPlanosIlimitados() {
    const { data } = await supabase.from('produtos').select('nome').eq('subtipo', 'ilimitado_club')
    setNomesIlimitado((data || []).map((p: any) => p.nome).filter(Boolean))
  }

  async function carregarTudo() {
    setLoading(true)
    const [{ data: oc }, { data: pos }, { data: tomadas }, { data: bloqOc }] = await Promise.all([
      supabase.from('club_ocorrencias')
        .select('*, club_aulas(tipo, sem_posicao, horario, capacidade, coaches(id, nome), grupos_musculares(nome))')
        .eq('id', ocId).maybeSingle(),
      supabase.from('club_posicoes').select('*')
        .eq('unidade_id', unidadeId).eq('ativo', true).order('tipo').order('numero'),
      supabase.rpc('posicoes_tomadas', { p_ocorrencia_id: ocId }),
      supabase.from('club_posicoes_bloqueios_ocorrencia')
        .select('posicao').eq('ocorrencia_id', ocId),
    ])
    if (oc && !usaPosicao((oc as any).club_aulas)) { router.replace('/aulas'); return } // aula sem lugar marcado não tem mapa
    setOcorrencia(oc)
    setPosicoes(pos || [])
    // ✅ Inclui posições bloqueadas (globais + pontuais desta ocorrência) como indisponíveis
    const reservadas = (tomadas || []).map((t: any) => t.posicao).filter(Boolean)
    const bloqueadasGlobais = (pos || []).filter((p: any) => p.bloqueado).map((p: any) => `${p.tipo}${String(p.numero).padStart(2,'0')}`)
    const bloqueadasPontual = (bloqOc || []).map((b: any) => b.posicao)
    setPosicoesTomadas([...reservadas, ...bloqueadasGlobais, ...bloqueadasPontual])
    setLoading(false)
  }

  async function carregarCliente() {
    if (!perfil) return
    const { data } = await supabase.from('clientes').select('*').eq('user_id', perfil.id).maybeSingle()
    setCliente(data)
    if (data) {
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

  // Verifica se o cliente já tem reserva ativa nesta ocorrência → ativa modo "reserva extra" (só avulso)
  async function verificarReservaExistente(clienteId: string) {
    const { data } = await supabase.from('club_reservas')
      .select('id').eq('ocorrencia_id', ocId).eq('cliente_id', clienteId).neq('status', 'cancelado')
    setJaReservouNaOc((data || []).length > 0)
  }

  // Carrega o saldo do MÊS DA OCORRÊNCIA (pode ser o próximo mês, dentro da janela de 2 semanas)
  async function carregarSaldoDaOcorrencia(clienteId: string, dataOc: string) {
    if (!unidadeId || !dataOc) return
    const d = new Date(dataOc + 'T12:00:00')
    const { data: s } = await supabase.rpc('saldo_creditos_cliente', {
      p_cliente_id: clienteId, p_mes: d.getMonth()+1, p_ano: d.getFullYear(), p_unidade_id: unidadeId,
    })
    setSaldo(s || {})
  }

  function abrirModalPosicao(label: string, skipTel: boolean = false) {
    // Gate de telefone antes de abrir o modal de confirmação da posição
    if (!skipTel && precisaTelefone()) { setPendingReserva(() => () => abrirModalPosicao(label, true)); setModalTelefone(true); return }
    setPosicaoSel(label)
    setErroModal('')
    // ClassPass usa crédito fixo 'classpass'; em reserva extra (avulso) pré-seleciona o avulso
    if (cliente?.is_classpass) { setTipoCredito('classpass'); setDadosClassPass(CLASSPASS_VAZIO) }
    else if (jaReservouNaOc) setTipoCredito(avulsoParaExtra[0] || '')
    setModalAberto(true)
  }

  // Recarrega só as posições ocupadas (sem full-reload) — usado ao "reservar outra"
  async function recarregarPosicoesTomadas() {
    const [{ data: tomadas }, { data: bloqOc }] = await Promise.all([
      supabase.rpc('posicoes_tomadas', { p_ocorrencia_id: ocId }),
      supabase.from('club_posicoes_bloqueios_ocorrencia').select('posicao').eq('ocorrencia_id', ocId),
    ])
    const reservadas = (tomadas || []).map((t: any) => t.posicao).filter(Boolean)
    const bloqueadasGlobais = posicoes.filter((p: any) => p.bloqueado).map((p: any) => `${p.tipo}${String(p.numero).padStart(2,'0')}`)
    const bloqueadasPontual = (bloqOc || []).map((b: any) => b.posicao)
    setPosicoesTomadas([...reservadas, ...bloqueadasGlobais, ...bloqueadasPontual])
  }

  // Dispara o email de confirmação (fire-and-forget; não trava nem quebra a UX se falhar).
  // Espelha o /aulas: reservas de Running fechadas aqui no /mapa também precisam confirmar por email.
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
  async function gravarEnquete(chave: string, opcao: string) {
    if (!cliente || !opcao) return
    try {
      const { error } = await supabase.from('enquete_respostas').insert({
        enquete: chave,
        cliente_id: cliente.id,
        opcao,
        unidade_id: unidadeId,
        horario: (ocorrencia?.club_aulas?.horario || '').slice(0, 5),
        ocorrencia_id: ocId,
      })
      // 23505 = já respondeu (corrida entre abas): também conta como respondida
      if (!error || (error as any).code === '23505') setEnqueteFeitas(prev => [...prev, chave])
    } catch {}
  }
  // Gate da 1ª reserva com crédito de parceiro: certifica o tier mínimo (Wellhub Gold+ / TotalPass TP3+) antes de gravar
  // Cliente marcou o plano do app: grava e segue a reserva. Se a gravação falhar,
  // a reserva segue do mesmo jeito (pergunta de novo na próxima).
  async function confirmarPlanoParceiro(plano: string) {
    const app = modalPlanoParceiro
    if (!app || !cliente) return
    const ok = await gravarPlanoParceiro(supabase, { clienteId: cliente.id, app, plano, origem: 'reserva_club', unidadeId })
    if (ok) setAppsPlanoInformado(prev => [...(prev || []), app])
    setModalPlanoParceiro(null)
    handleConfirmarReserva(planoContinuar, true, true)
  }
  function handleConfirmarReserva(continuar: boolean = false, termoOk: boolean = false, planoOk: boolean = false) {
    // Enquete é obrigatória (só aparece uma vez por cliente).
    // Barra aqui também pra não abrir o modal de certificação e só depois reclamar.
    if (enqueteAtiva && !enqueteOpcao) { setErroModal('Escolha uma opção na pergunta acima para continuar.'); return }
    const ehParceiro = /^wellhub/i.test(tipoCredito) || /^totalpass/i.test(tipoCredito)
    if (ehParceiro && !termoOk && !termoClubAssinado) {
      setAcaoAposTermo(() => () => handleConfirmarReserva(continuar, true)); setModalTermoClub(true); return
    }
    const appParceiro = appDoTipoCredito(tipoCredito)
    if (appParceiro && !planoOk && appsPlanoInformado && !appsPlanoInformado.includes(appParceiro)) {
      setPlanoContinuar(continuar); setModalPlanoParceiro(appParceiro); return
    }
    if (ehParceiro && !jaUsouParceiroClub) {
      setAceiteCertParceiro(false); setCertContinuar(continuar); setModalCertParceiro(true); return
    }
    confirmarReserva(continuar)
  }
  async function confirmarReserva(continuar: boolean = false) {
    if (!tipoCredito) { setErroModal('Selecione o plano.'); return }
    if (enqueteAtiva && !enqueteOpcao) { setErroModal('Escolha uma opção na pergunta acima para continuar.'); return }
    if (cliente?.is_classpass) { const f = classPassFaltando(dadosClassPass); if (f) { setErroModal(f); return } }
    if (!posicaoSel || !cliente) return
    setConfirmando(true); setErroModal('')
    // Trava anti-aba-velha: bloqueia reservar aula que já começou. A lista (/aulas) esconde
    // aulas passadas só no render; sem esta checagem no clique, uma aba antiga / back / link
    // direto grava reserva de aula já ocorrida (vira Falta). Revalida no momento de gravar.
    // Compara no fuso de São Paulo (lib/tempo): com o relógio do dispositivo, cliente
    // em outro fuso (ClassPass fora do Brasil) era bloqueado horas antes da aula.
    if (aulaJaComecou(ocorrencia?.data, ocorrencia?.club_aulas?.horario)) {
      setErroModal('Esta aula já começou — não é mais possível reservar.')
      setConfirmando(false); return
    }
    // ClassPass: ilimitado, sem checagem de saldo. Clientes normais revalidam o saldo do mês da ocorrência antes de inserir.
    if (!cliente.is_classpass) {
      const d = new Date((ocorrencia?.data || '') + 'T12:00:00')
      const { data: saldoAtual } = await supabase.rpc('saldo_creditos_cliente', {
        p_cliente_id: cliente.id, p_mes: d.getMonth()+1, p_ano: d.getFullYear(), p_unidade_id: unidadeId,
      })
      if (!saldoAtual || !saldoAtual[tipoCredito] || saldoAtual[tipoCredito].disponivel <= 0) {
        setSaldo(saldoAtual || {})
        setErroModal('Você não tem crédito disponível para esta aula.')
        setConfirmando(false); return
      }
    }
    const { data: novaReserva, error } = await supabase.from('club_reservas').insert({
      ocorrencia_id: ocId, cliente_id: cliente.id, tipo_credito: tipoCredito,
      posicao: posicaoSel, status: 'reservado', criado_via: 'cliente',
      ...(cliente.is_classpass ? classPassPayload(dadosClassPass) : {}),
    }).select('id').single()
    if (error) {
      const msg = mensagemTravaApp(error) || 'Erro ao reservar: '+error.message
      setErroModal(msg); setConfirmando(false); return
    }
    // Confirmação por email — dispara nos dois caminhos (continuar e sair) logo após o insert.
    if (novaReserva?.id) dispararEmailReserva(novaReserva.id)
    if (enqueteAtiva && enqueteOpcao) gravarEnquete(enqueteAtiva.chave, enqueteOpcao)
    if (continuar) {
      // Reserva feita, mas fica na mesma tela pra escolher outra posição
      setConfirmando(false)
      setModalAberto(false)
      setPosicaoSel('')
      setTipoCredito('')
      setJaReservouNaOc(true)                                        // a partir daqui o seletor fica só-avulso
      await recarregarPosicoesTomadas()                             // a posição recém-reservada vira ocupada
      await carregarSaldoDaOcorrencia(cliente.id, ocorrencia?.data) // atualiza o saldo avulso
      return
    }
    router.push('/minha-conta')
  }

  // Enquete de horário desta aula (null quando não se aplica ou o cliente já respondeu)
  const enqueteDaAula = enqueteDoHorario(unidadeId, ocorrencia?.club_aulas?.horario)
  const enqueteAtiva  = enqueteDaAula && !enqueteFeitas.includes(enqueteDaAula.chave) ? enqueteDaAula : null

  const planosDisponiveis = Object.entries(saldo).filter(([,v]:any) => v?.disponivel > 0).map(([k]) => k)
  // Avulso disponível (crédito importado/legado)
  const avulsoDisponiveis = planosDisponiveis.filter(p => p.startsWith('avulso'))
  // Reserva extra só com crédito COMPRADO: o plano ilimitado divide o pote
  // avulso, mas vale uma posição por aula (o banco barra com ILIMITADO_1_POR_AULA).
  // Pote com nome_pacote nulo é misto — tem crédito de pacote junto, vale.
  const avulsoParaExtra = avulsoDisponiveis.filter(p => !nomesIlimitado.includes(String(saldo[p]?.nome_pacote || '')))
  // Só o ilimitado sobrou? A mensagem do modal explica a regra em vez de dizer "sem crédito".
  const soTemIlimitado = jaReservouNaOc && avulsoDisponiveis.length > 0 && avulsoParaExtra.length === 0
  // Em reserva extra, só avulso é oferecido; senão, todos
  const planosNoMapa = jaReservouNaOc ? avulsoParaExtra : planosDisponiveis
  // ClassPass nunca fica "sem plano" (crédito ilimitado)
  const semPlano = !cliente?.is_classpass && planosNoMapa.length === 0

  const aula    = ocorrencia?.club_aulas
  const horario = (aula?.horario||'').slice(0,5)
  const coach   = aula?.coaches?.nome?.split(' ')[0] || '—'
  const grupo   = aula?.grupos_musculares?.nome || '—'
  const dataStr = ocorrencia?.data || ''
  const dataFmt = dataStr ? new Date(dataStr+'T12:00:00').toLocaleDateString('pt-BR',{weekday:'short',day:'numeric',month:'short'}) : ''

  const posR     = posicoes.filter((p:any) => p.tipo==='R').sort((a:any,b:any) => b.numero-a.numero)
  const posF_imp = posicoes.filter((p:any) => p.tipo==='F' && p.numero%2===1).sort((a:any,b:any) => b.numero-a.numero)
  const posF_par = posicoes.filter((p:any) => p.tipo==='F' && p.numero%2===0).sort((a:any,b:any) => b.numero-a.numero)

  function corBtn(label: string) {
    const tomado      = posicoesTomadas.includes(label)
    const selecionado = posicaoSel === label
    if (tomado)      return { borderColor:'#111', bg:'#0a0a0a', iconColor:'#1a1a1a', labelColor:'#1a1a1a' }
    if (selecionado) return { borderColor:'#333', bg:'#1a1a1a', iconColor:'#333', labelColor:'#444' }
    return                  { borderColor:ACCENT, bg:`${ACCENT}18`, iconColor:ACCENT, labelColor:'#fff' }
  }

  if (loading) return (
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
        .pos-btn{transition:all .15s;}
        .pos-btn:hover:not(:disabled){opacity:0.8;}
      `}</style>

      <SiteHeader/>
      <AvisoUnidade unidadeId={unidadeId} />

      <div style={{ maxWidth:700, margin:'0 auto', padding:'5.5rem 1rem 6rem' }}>

        <div style={{ display:'flex', alignItems:'center', gap:'0.75rem', marginBottom:'1.25rem' }}>
          <button onClick={() => router.push(`/aulas?unidade=${unidadeId}`)}
            style={{ background:'transparent', border:'1px solid #2a2a2a', borderRadius:'50%', width:36, height:36,
              color:'#666', cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', fontSize:18, flexShrink:0 }}>‹</button>
          <div>
            <div style={{ fontFamily:"'Bebas Neue', sans-serif", fontSize:22, color:'#fff', letterSpacing:1 }}>
              RUNNING + FUNCIONAL
            </div>
            <div style={{ fontSize:12, color:'#555', marginTop:1 }}>
              {dataFmt} · {horario} · {coach} · {grupo}
            </div>
          </div>
        </div>

        {jaReservouNaOc && (soTemIlimitado ? (
          <div style={{ background:`${AMARELO}10`, border:`1px solid ${AMARELO}40`, borderRadius:12, padding:'0.75rem 1rem', marginBottom:'1.25rem', fontSize:12.5, color:AMARELO, lineHeight:1.5, textAlign:'center' }}>
            ♾️ Você já tem sua posição nesta aula. O <strong>plano ilimitado</strong> vale só para o titular: uma posição por aula. Para levar alguém, compre um pacote de créditos avulsos.
          </div>
        ) : (
          <div style={{ background:`${VERDE}10`, border:`1px solid ${VERDE}40`, borderRadius:12, padding:'0.75rem 1rem', marginBottom:'1.25rem', fontSize:12.5, color:VERDE, lineHeight:1.5, textAlign:'center' }}>
            🎟️ Reserva extra — você já tem uma posição nesta aula. Escolha outra posição livre para marcar mais um treino com seu <strong>crédito avulso</strong>.
          </div>
        ))}

        <div style={{ fontSize:12, color:'#444', marginBottom:'1.5rem', textAlign:'center', lineHeight:1.5 }}>
          Escolha a posição por onde deseja iniciar o treino.
        </div>

        <div style={{ background:'#0d0d0d', border:'1px solid #1a1a1a', borderRadius:16, padding:'1.25rem 0.75rem' }}>

          {/* Esteiras */}
          <div style={{ marginBottom:'1.5rem' }}>
            <div style={{ fontSize:10, color:'#444', letterSpacing:2, textAlign:'center', marginBottom:10 }}>ESTEIRAS</div>
            <div style={{ display:'grid', gridTemplateColumns:`repeat(${posR.length}, 1fr)`, gap:3 }}>
              {posR.map((pos:any) => {
                const label = `R${String(pos.numero).padStart(2,'0')}`
                const s = corBtn(label)
                const tomado = posicoesTomadas.includes(label)
                return (
                  <button key={pos.id} className="pos-btn" disabled={tomado}
                    onClick={() => { if (!tomado) abrirModalPosicao(label) }}
                    style={{ border:`1.5px solid ${s.borderColor}`, background:s.bg, borderRadius:8,
                      cursor:tomado?'not-allowed':'pointer', padding:'6px 0',
                      display:'flex', flexDirection:'column', alignItems:'center', gap:4 }}>
                    <div style={{ width:'50%', maxWidth:22 }}><IconEsteira color={s.iconColor}/></div>
                    <span style={{ fontSize:12, fontFamily:"'DM Mono', monospace", fontWeight:700, color:s.labelColor, lineHeight:1 }}>{label}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <div style={{ height:1, background:'#1a1a1a', marginBottom:'1.5rem', marginLeft:'-0.75rem', marginRight:'-0.75rem' }}/>

          {/* Funcional */}
          <div>
            <div style={{ fontSize:10, color:'#444', letterSpacing:2, textAlign:'center', marginBottom:10 }}>FUNCIONAL</div>
            <div style={{ display:'grid', gridTemplateColumns:`repeat(${posF_imp.length}, 1fr)`, gap:3, marginBottom:3 }}>
              {posF_imp.map((pos:any) => {
                const label = `F${String(pos.numero).padStart(2,'0')}`
                const s = corBtn(label)
                const tomado = posicoesTomadas.includes(label)
                return (
                  <button key={pos.id} className="pos-btn" disabled={tomado}
                    onClick={() => { if (!tomado) abrirModalPosicao(label) }}
                    style={{ border:`1.5px solid ${s.borderColor}`, background:s.bg, borderRadius:8,
                      cursor:tomado?'not-allowed':'pointer', padding:'6px 0',
                      display:'flex', flexDirection:'column', alignItems:'center', gap:4 }}>
                    <div style={{ width:'50%', maxWidth:22 }}><IconHaltere color={s.iconColor}/></div>
                    <span style={{ fontSize:12, fontFamily:"'DM Mono', monospace", fontWeight:700, color:s.labelColor, lineHeight:1 }}>{label}</span>
                  </button>
                )
              })}
            </div>
            <div style={{ paddingLeft:`calc(100% / ${posF_imp.length * 2})` }}>
              <div style={{ display:'grid', gridTemplateColumns:`repeat(${posF_par.length}, 1fr)`, gap:3 }}>
                {posF_par.map((pos:any) => {
                  const label = `F${String(pos.numero).padStart(2,'0')}`
                  const s = corBtn(label)
                  const tomado = posicoesTomadas.includes(label)
                  return (
                    <button key={pos.id} className="pos-btn" disabled={tomado}
                      onClick={() => { if (!tomado) abrirModalPosicao(label) }}
                      style={{ border:`1.5px solid ${s.borderColor}`, background:s.bg, borderRadius:8,
                        cursor:tomado?'not-allowed':'pointer', padding:'6px 0',
                        display:'flex', flexDirection:'column', alignItems:'center', gap:4 }}>
                      <div style={{ width:'50%', maxWidth:22 }}><IconHaltere color={s.iconColor}/></div>
                      <span style={{ fontSize:12, fontFamily:"'DM Mono', monospace", fontWeight:700, color:s.labelColor, lineHeight:1 }}>{label}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          {/* Legenda */}
          <div style={{ display:'flex', gap:'1.25rem', marginTop:16, paddingTop:12, borderTop:'1px solid #1a1a1a', justifyContent:'center', flexWrap:'wrap' }}>
            {[[`${ACCENT}18`,ACCENT,'Disponível'],['#0a0a0a','#222','Ocupado']].map(([bg,cor,txt]) => (
              <span key={txt} style={{ fontSize:10, color:cor==='#222'?'#333':cor, display:'flex', alignItems:'center', gap:5 }}>
                <span style={{ width:12, height:12, background:bg, border:`1.5px solid ${cor}`, borderRadius:3, display:'inline-block', flexShrink:0 }}/>
                {txt}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Modal confirmação */}
      {modalAberto && posicaoSel && (
        <div style={{ position:'fixed', inset:0, background:'#000000dd', zIndex:100, display:'flex', alignItems:'flex-end', justifyContent:'center', padding:'1rem' }}>
          <div style={{ background:'#111', border:'1px solid #2a2a2a', borderRadius:'20px 20px 16px 16px', width:'100%', maxWidth:480, padding:'1.5rem' }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'1.25rem' }}>
              <div>
                <div style={{ fontFamily:"'Bebas Neue', sans-serif", fontSize:20, color:'#fff', letterSpacing:1 }}>{jaReservouNaOc ? 'RESERVA EXTRA' : 'CONFIRMAR RESERVA'}</div>
                <div style={{ fontSize:13, color:'#555', marginTop:2 }}>
                  Posição <strong style={{ color:ACCENT, fontFamily:"'DM Mono', monospace" }}>{posicaoSel}</strong> · {horario} · {dataFmt}
                </div>
              </div>
              <button onClick={() => { setModalAberto(false); setPosicaoSel('') }}
                style={{ background:'transparent', border:'none', color:'#555', fontSize:20, cursor:'pointer' }}>✕</button>
            </div>

            <div style={{ marginBottom:'1.25rem' }}>
              <div style={{ fontSize:11, color:'#555', textTransform:'uppercase', letterSpacing:1, marginBottom:10 }}>Usar crédito de qual plano?</div>
              {jaReservouNaOc && planosNoMapa.length > 0 && (
                <div style={{ background:`${VERDE}12`, border:`1px solid ${VERDE}44`, borderRadius:8, padding:'0.6rem 1rem', marginBottom:10, fontSize:12, color:VERDE, lineHeight:1.5 }}>
                  🎟️ Reserva extra com <strong>crédito avulso</strong> — você pode marcar outra posição na mesma aula.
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
              ) : planosNoMapa.length === 0 ? (
                <div style={{ background:'#0d0d0d', border:`1px solid ${AMARELO}33`, borderRadius:12, padding:'1.25rem' }}>
                  <div style={{ fontSize:14, color:'#fff', fontWeight:700, marginBottom:6 }}>
                    {soTemIlimitado
                      ? 'Seu plano ilimitado já está nesta aula'
                      : jaReservouNaOc
                        ? 'Você não tem crédito avulso disponível nesta unidade'
                        : 'Você ainda não tem um plano ativo nesta unidade'}
                  </div>
                  <div style={{ fontSize:13, color:'#aaa', lineHeight:1.6, marginBottom:'1.1rem' }}>
                    {soTemIlimitado
                      ? 'O plano ilimitado vale só para o titular: uma posição por aula. Para levar alguém, compre um pacote de créditos avulsos.'
                      : 'Para reservar, ative o seu app parceiro (Wellhub ou TotalPass) da unidade onde quer treinar, ou compre um pacote avulso.'}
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
              ) : planosNoMapa.map(p => {
                const { label, icon } = parsePlanoKey(p); const info = saldo[p]
                return (
                  <div key={p} onClick={() => setTipoCredito(p)}
                    style={{ border:`1.5px solid ${tipoCredito===p?ACCENT:'#2a2a2a'}`, background:tipoCredito===p?`${ACCENT}12`:'transparent',
                      borderRadius:10, padding:'0.75rem 1rem', cursor:'pointer', display:'flex', alignItems:'center',
                      gap:'0.75rem', marginBottom:8, transition:'all .15s' }}>
                    <span style={{ fontSize:20 }}>{icon}</span>
                    <div style={{ flex:1 }}>
                      <div style={{ fontSize:14, fontWeight:600, color:tipoCredito===p?'#fff':'#888' }}>{info?.nome_pacote || label}</div>
                      {info && <div style={{ fontSize:11, color:'#555', marginTop:2 }}>{info.disponivel} crédito{info.disponivel!==1?'s':''} restante{info.disponivel!==1?'s':''}</div>}
                    </div>
                    <div style={{ width:16, height:16, borderRadius:'50%', border:`2px solid ${tipoCredito===p?ACCENT:'#444'}`,
                      background:tipoCredito===p?ACCENT:'transparent', flexShrink:0 }}/>
                  </div>
                )
              })}
            </div>

            {!cliente?.is_classpass && (
              <AvisoCancelamento tipoCredito={tipoCredito} />
            )}

            {cliente?.is_classpass && (
              <CamposClassPass valor={dadosClassPass} onChange={(v) => { setDadosClassPass(v); setErroModal('') }} />
            )}

            {enqueteAtiva && (
              <EnqueteHorario enquete={enqueteAtiva} valor={enqueteOpcao}
                onChange={(v) => { setEnqueteOpcao(v); setErroModal('') }} />
            )}

            {erroModal && (
              <div style={{ background:'#ff2d9b15', border:'1px solid #ff2d9b44', borderRadius:8,
                padding:'0.6rem 1rem', fontSize:13, color:ACCENT, marginBottom:'1rem' }}>{erroModal}</div>
            )}

            <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
              <button onClick={() => handleConfirmarReserva(false)} disabled={confirmando || semPlano}
                style={{ width:'100%', background:semPlano?'#1a1a1a':ACCENT,
                  color:semPlano?'#444':'#fff', border:'none', borderRadius:10,
                  padding:'0.85rem', fontWeight:600, fontSize:15,
                  cursor:confirmando||semPlano?'default':'pointer',
                  fontFamily:"'DM Sans', sans-serif", opacity:confirmando?0.7:1 }}>
                {confirmando ? 'Confirmando...' : 'Confirmar reserva ✓'}
              </button>
              {(avulsoDisponiveis.length > 0 || cliente?.is_classpass) && (
                <button onClick={() => handleConfirmarReserva(true)} disabled={confirmando || semPlano}
                  style={{ width:'100%', background:'transparent', color:VERDE,
                    border:`1.5px solid ${VERDE}55`, borderRadius:10,
                    padding:'0.8rem', fontWeight:700, fontSize:14,
                    cursor:confirmando||semPlano?'default':'pointer',
                    fontFamily:"'DM Sans', sans-serif", opacity:confirmando?0.7:1 }}>
                  + Reservar e escolher outra posição
                </button>
              )}
              <button onClick={() => { setModalAberto(false); setPosicaoSel('') }}
                style={{ width:'100%', background:'transparent', border:'none', borderRadius:10,
                  padding:'0.4rem', color:'#555', fontSize:13, cursor:'pointer', fontFamily:"'DM Sans', sans-serif" }}>
                Cancelar
              </button>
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
              <button onClick={() => { if (aceiteCertParceiro && !confirmando) { setModalCertParceiro(false); confirmarReserva(certContinuar) } }} disabled={!aceiteCertParceiro||confirmando}
                style={{ flex:2, background:aceiteCertParceiro?AMARELO:'#333', color:aceiteCertParceiro?'#000':'#666', border:'none', borderRadius:10, padding:'0.85rem', fontWeight:700, fontSize:15, cursor:aceiteCertParceiro&&!confirmando?'pointer':'default', fontFamily:"'DM Sans', sans-serif" }}>
                {confirmando?'Confirmando...':'Confirmar e reservar ✓'}
              </button>
            </div>
          </div>
        </div>
      )}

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

export default function MapaPage() {
  return (
    <Suspense fallback={
      <div style={{ minHeight:'100vh', background:'#080808', display:'flex', alignItems:'center', justifyContent:'center' }}>
        <div style={{ width:32, height:32, border:'4px solid #ff2d9b', borderTopColor:'transparent', borderRadius:'50%', animation:'spin 0.8s linear infinite' }}/>
        <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
      </div>
    }>
      <MapaPageInner/>
    </Suspense>
  )
}
