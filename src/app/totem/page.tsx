'use client'
// Totem Self Check-in Express — Just Club.
// Rota isolada, fullscreen/quiosque, travada na unidade do ?unidade=.
// Entrada por rosto (face-api.js, embedding 128-d no servidor) OU CPF.
// Fonte visual/comportamental: self-checkin-club.html.
import { useCallback, useEffect, useRef, useState } from 'react'

type Unidade = { id: string; slug: string; nome: string; tipo: 'club' | 'ct' }
type Reserva = {
  id: string; aulaTipo: string; aulaNome: string; horario: string; coach: string
  posicao: string | null; origem: string; isPartner: boolean; flow: string
}
type Screen =
  | 'loading' | 'config' | 'idle' | 'face' | 'cpf' | 'validate' | 'reserva' | 'recepcao'
  | 'waiting' | 'done' | 'enrollConsent' | 'enrollCapture' | 'enrollDone'
  | 'ctLiberado' | 'ctAguardando' | 'ctJaRegistrada'
  | 'ctCoachAguardando' | 'ctCoachEscolher' | 'ctCoachPronto'
  | 'ctUsarCredito'

const POLL_MS = 3000
const FEED_POLL_MS = 2000 // feed da tela parada do CT: consulta check-ins novos a cada 2s (parceiro entrega em 1–3s; 10s deixava o cliente esperando)
const FEED_POLL_FALLBACK_MS = 10000 // Club: o servidor manda o ritmo (2s perto de aula, 30s fora); sem resposta, 10s
const FEED_CARD_MS = 120000 // CT: card "Entrada liberada" fica 2 min na tela e some sozinho
const CLUB_CARD_MS = 60000 // Club: card "Presença confirmada" fica 1 min na tela
const CLUB_FEED_MAX = 6    // Club: no máximo 6 cards; chegando mais, o mais antigo sai
const CLUB_COMPACTO_DE = 4 // Club: a partir de 4 cards, eles ficam compactos
const RESET_DONE_MS = 12000
const INATIVIDADE_MS = 60000
const SCAN_MS = 1600

export default function TotemPage() {
  const [unidade, setUnidade] = useState<Unidade | null>(null)
  const [screen, setScreen] = useState<Screen>('loading')
  const [cpf, setCpf] = useState('')
  const [cpfMode, setCpfMode] = useState<'checkin' | 'enroll'>('checkin')
  const [nome, setNome] = useState('')
  const [reserva, setReserva] = useState<Reserva | null>(null)
  const [recepcaoMsg, setRecepcaoMsg] = useState('')
  const [statusMsg, setStatusMsg] = useState('')
  const [ctInfo, setCtInfo] = useState<{ origem: string; produto?: string } | null>(null)
  // Crédito avulso: só consome se a pessoa confirmar
  const [creditoInfo, setCreditoInfo] = useState<{ clienteId: string; creditos: number } | null>(null)
  // Coach CT: agendamento + escolha do coach
  const [coachAg, setCoachAg] = useState<{ id: string; horario: string; presente: boolean; coachId: string | null; coachNome: string | null } | null>(null)
  const [coachesCt, setCoachesCt] = useState<{ id: string; nome: string }[]>([])
  const [coachSel, setCoachSel] = useState('')
  const [confCoach, setConfCoach] = useState(false)
  const [coachMsg, setCoachMsg] = useState('')
  const [coachErro, setCoachErro] = useState(false) // bateu no modo errado (Musculação Livre)
  // Feed de check-ins do CT: "Nome · Entrada liberada", some sozinho após FEED_CARD_MS
  const [ctFeed, setCtFeed] = useState<{ id: string; nome: string; origem: string; expira: number }[]>([])
  const feedVistosRef = useRef<Set<string>>(new Set())
  // Feed do Club: quem fez check-in no app parceiro e já teve a presença marcada
  const [clubFeed, setClubFeed] = useState<{ id: string; nome: string; aulaTipo: string; horario: string; coach: string; posicao: string | null; expira: number }[]>([])
  // Lista da recepção: últimos check-ins de hoje (botão discreto no topo do Club)
  const [histAberto, setHistAberto] = useState(false)
  const [histCarregando, setHistCarregando] = useState(false)
  const [histLista, setHistLista] = useState<{ id: string; nome: string; aulaTipo: string; horario: string; coach: string; posicao: string | null; hora: string; origem: string }[]>([])
  const [scale, setScale] = useState(1)
  const [faceReady, setFaceReady] = useState(false)
  const [faceMsg, setFaceMsg] = useState('Câmera ativa · olhe para reconhecer')
  const [consentOk, setConsentOk] = useState(false)
  const [enrollNome, setEnrollNome] = useState('')
  const [enrollCpf, setEnrollCpf] = useState('')
  const [enrollMsg, setEnrollMsg] = useState('Posicione seu rosto')

  const tokenRef = useRef<string | null>(null)
  const testRef = useRef(false)
  const pollRef = useRef<any>(null)
  const inatRef = useRef<any>(null)
  const idleVideoRef = useRef<HTMLVideoElement | null>(null)
  const enrollVideoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const faRef = useRef<any>(null)
  const busyRef = useRef(false)
  const tryRef = useRef<(force: boolean) => void>(() => {})

  // ---------- fetch helper ----------
  const api = useCallback(async (path: string, init?: RequestInit) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(init?.headers as any) }
    if (tokenRef.current) headers['x-totem-token'] = tokenRef.current
    const r = await fetch(path, { ...init, headers, cache: 'no-store' })
    return r.json().catch(() => ({}))
  }, [])

  // ---------- carregamento inicial: valida unidade ----------
  useEffect(() => {
    const qs = new URLSearchParams(window.location.search)
    const u = qs.get('unidade') || ''
    tokenRef.current = qs.get('k')
    testRef.current = qs.get('test') === '1'
    if (!u) { setScreen('config'); return }
    api(`/api/totem/unidade?u=${encodeURIComponent(u)}`)
      .then((res) => { if (res?.unidade) { setUnidade(res.unidade); setScreen('idle') } else setScreen('config') })
      .catch(() => setScreen('config'))
  }, [api])

  // ---------- carrega os modelos de rosto (self-hosted em /models) ----------
  const loadFace = useCallback(async () => {
    if (faRef.current) return faRef.current
    try {
      const fa = await import('@vladmandic/face-api')
      await fa.nets.tinyFaceDetector.loadFromUri('/models')
      await fa.nets.faceLandmark68Net.loadFromUri('/models')
      await fa.nets.faceRecognitionNet.loadFromUri('/models')
      faRef.current = fa
      setFaceReady(true)
      return fa
    } catch { setFaceReady(false); return null }
  }, [])
  useEffect(() => { if (unidade) loadFace() }, [unidade, loadFace])

  // extrai o embedding 128-d do vídeo (ou null)
  const detectar = useCallback(async (el: HTMLVideoElement | null): Promise<number[] | null> => {
    const fa = faRef.current || (await loadFace())
    if (!fa || !el || !el.videoWidth) return null
    const det = await fa
      .detectSingleFace(el, new fa.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.5 }))
      .withFaceLandmarks()
      .withFaceDescriptor()
    return det?.descriptor ? Array.from(det.descriptor as Float32Array) : null
  }, [loadFace])

  // ---------- câmera ----------
  const attachCamera = useCallback(async (el: HTMLVideoElement | null) => {
    try {
      if (!streamRef.current && navigator.mediaDevices?.getUserMedia) {
        streamRef.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false })
      }
      if (el && streamRef.current) el.srcObject = streamRef.current
    } catch { /* câmera negada → placeholder; CPF segue funcionando */ }
  }, [])
  const stopCamera = useCallback(() => {
    if (streamRef.current) { streamRef.current.getTracks().forEach((t) => t.stop()); streamRef.current = null }
  }, [])
  useEffect(() => () => stopCamera(), [stopCamera])

  // ---------- relógio ----------
  const [clock, setClock] = useState({ h: '--:--', d: '' })
  useEffect(() => {
    const tick = () => {
      const dt = new Date()
      const wd = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'][dt.getDay()]
      const mo = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'][dt.getMonth()]
      setClock({ h: `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`, d: `${wd} · ${dt.getDate()} ${mo}` })
    }
    tick(); const t = setInterval(tick, 1000); return () => clearInterval(t)
  }, [])

  // ---- escala pra preencher o máximo do tablet (proporcional, sem distorcer) ----
  useEffect(() => {
    const calc = () => {
      const s = Math.min(window.innerWidth / 440, window.innerHeight / 840)
      setScale(s > 0 ? s : 1)
    }
    calc(); window.addEventListener('resize', calc)
    return () => window.removeEventListener('resize', calc)
  }, [])

  // ---------- reset por inatividade ----------
  const limparPoll = useCallback(() => { if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null } }, [])
  const irIdle = useCallback(() => {
    limparPoll(); busyRef.current = false
    setCpf(''); setNome(''); setReserva(null); setRecepcaoMsg(''); setStatusMsg('')
    setConsentOk(false); setEnrollNome(''); setEnrollCpf(''); setEnrollMsg('Posicione seu rosto')
    setCtInfo(null); setCreditoInfo(null)
    setCoachAg(null); setCoachesCt([]); setCoachSel(''); setCoachMsg(''); setCoachErro(false)
    setFaceMsg('Câmera ativa · olhe para reconhecer'); setScreen('idle')
  }, [limparPoll])
  useEffect(() => {
    if (inatRef.current) clearTimeout(inatRef.current)
    // Club: teclado do CPF fica na idle — CPF digitado pela metade some após 60s parado
    if (screen === 'idle' && cpf) { inatRef.current = setTimeout(irIdle, INATIVIDADE_MS); return () => { if (inatRef.current) clearTimeout(inatRef.current) } }
    if (screen === 'idle' || screen === 'loading' || screen === 'config') return
    if (screen === 'reserva' && reserva?.flow === 'aguardar_parceiro') return
    if (screen === 'ctCoachAguardando') return // aguardando check-in Personal, não expira
    const ms = (screen === 'done' || screen === 'ctLiberado' || screen === 'ctJaRegistrada' || screen === 'ctCoachPronto') ? RESET_DONE_MS
      : (screen === 'ctAguardando' || screen === 'ctCoachEscolher') ? 120000
      : INATIVIDADE_MS
    inatRef.current = setTimeout(irIdle, ms)
    return () => { if (inatRef.current) clearTimeout(inatRef.current) }
  }, [screen, reserva, irIdle, cpf])

  // ---------- roteia a resposta do servidor (mesma p/ rosto e CPF) ----------
  const iniciarPolling = (r: Reserva) => {
    limparPoll()
    pollRef.current = setInterval(async () => {
      const res = await api(`/api/totem/reserva-status?unidade=${encodeURIComponent(unidade!.slug)}&reservaId=${r.id}`)
      if (res?.status === 'presente') {
        limparPoll()
        // usa a posição da reserva realmente presente (robusto a reservas duplicadas)
        const rr: Reserva = res.posicao != null ? { ...r, posicao: String(res.posicao) } : r
        setReserva(rr)
        registrarPresenca(rr, true)
      }
    }, POLL_MS)
  }
  const registrarPresenca = async (r: Reserva, jaConfirmado = false) => {
    setScreen('waiting')
    setStatusMsg(r.posicao ? `Reservando ${posLabel(r.posicao)}` : 'Registrando sua presença')
    if (!jaConfirmado) await api('/api/totem/confirmar', { method: 'POST', body: JSON.stringify({ unidade: unidade!.slug, reservaId: r.id }) })
    await new Promise((res) => setTimeout(res, 1000))
    setScreen('done')
  }
  const iniciarPollingCT = (clienteId: string) => {
    limparPoll()
    pollRef.current = setInterval(async () => {
      const r = await api(`/api/totem/ct-status?unidade=${encodeURIComponent(unidade!.slug)}&clienteId=${clienteId}`)
      if (r?.liberado) { limparPoll(); setCtInfo({ origem: r.origem, produto: r.produto }); setScreen('ctLiberado') }
    }, POLL_MS)
  }

  // ---------- Coach CT ----------
  const carregarCoachesCt = async (agId: string) => {
    setCoachMsg('Carregando coaches…'); setCoachesCt([]); setCoachSel('')
    const r = await api(`/api/totem/coach-ct-coaches?unidade=${encodeURIComponent(unidade!.slug)}&agendamentoId=${agId}`)
    const list = (r?.coaches || []) as { id: string; nome: string }[]
    setCoachesCt(list)
    setCoachMsg(list.length ? '' : 'Nenhum coach disponível agora — fale com a recepção.')
  }
  const iniciarPollingCoachCt = (agId: string) => {
    limparPoll()
    pollRef.current = setInterval(async () => {
      const r = await api(`/api/totem/coach-ct-status?unidade=${encodeURIComponent(unidade!.slug)}&agendamentoId=${agId}`)
      if (r?.presente) {
        limparPoll(); setCoachErro(false)
        setCoachAg((prev) => (prev ? { ...prev, presente: true, coachId: r.coachId ?? null, coachNome: r.coachNome ?? null } : prev))
        if (r.coachId) setScreen('ctCoachPronto')
        else { setScreen('ctCoachEscolher'); carregarCoachesCt(agId) }
      } else {
        // bateu no modo errado (Musculação Livre) → avisa o cliente na tela
        setCoachErro(r?.modoErrado === true)
      }
    }, POLL_MS)
  }
  const irParaCoachCt = (ag: { id: string; presente: boolean; coachId: string | null }) => {
    if (!ag.presente) { setScreen('ctCoachAguardando'); iniciarPollingCoachCt(ag.id) }
    else if (!ag.coachId) { setScreen('ctCoachEscolher'); carregarCoachesCt(ag.id) }
    else { setScreen('ctCoachPronto') }
  }
  const confirmarCoachEscolhido = async () => {
    if (!coachSel || !coachAg) return
    setConfCoach(true)
    const r = await api('/api/totem/coach-ct-confirmar', { method: 'POST', body: JSON.stringify({ unidade: unidade!.slug, agendamentoId: coachAg.id, coachId: coachSel }) })
    setConfCoach(false)
    if (r?.ok) {
      const nome = coachesCt.find((c) => c.id === coachSel)?.nome || ''
      setCoachAg((prev) => (prev ? { ...prev, coachId: coachSel, coachNome: nome } : prev))
      setScreen('ctCoachPronto')
    } else {
      setCoachMsg('Esse coach ficou indisponível. Escolha outro.')
      carregarCoachesCt(coachAg.id)
    }
  }

  // ---------- Feed de check-ins do CT ----------
  const carregarFeed = useCallback(async () => {
    if (!unidade || unidade.tipo !== 'ct') return
    const r = await api(`/api/totem/ct-checkins?unidade=${encodeURIComponent(unidade.slug)}`)
    // API vem do mais novo pro mais antigo; enfileira na ordem de chegada
    const novos = ((r?.checkins || []) as { id: string; nome: string; origem: string }[])
      .filter((c) => !feedVistosRef.current.has(c.id))
      .reverse()
    if (!novos.length) return
    const agora = Date.now()
    novos.forEach((c) => {
      feedVistosRef.current.add(c.id)
      // carimba "mostrado no totem" pra não voltar no próximo poll / recarga
      api('/api/totem/ct-confirmar-entrada', { method: 'POST', body: JSON.stringify({ unidade: unidade.slug, entradaId: c.id }) }).catch(() => ({}))
    })
    // mesmo teto do Club: no máximo CLUB_FEED_MAX na tela, o mais antigo sai antes da hora
    setCtFeed((prev) => [...prev, ...novos.map((c) => ({ ...c, expira: agora + FEED_CARD_MS }))].slice(-CLUB_FEED_MAX))
  }, [unidade, api])

  // ---------- Feed de check-ins do Club ----------
  const carregarFeedClub = useCallback(async () => {
    if (!unidade || unidade.tipo === 'ct') return FEED_POLL_FALLBACK_MS
    const r = await api(`/api/totem/club-checkins?unidade=${encodeURIComponent(unidade.slug)}`)
    // o servidor diz o ritmo: rápido perto do início de uma aula, lento fora
    const proximo = typeof r?.proximoMs === 'number' && r.proximoMs >= 1000 ? r.proximoMs : FEED_POLL_FALLBACK_MS
    // API vem do mais novo pro mais antigo; enfileira na ordem de chegada
    const novos = ((r?.checkins || []) as { id: string; nome: string; aulaTipo: string; horario: string; coach: string; posicao: string | null }[])
      .filter((c) => !feedVistosRef.current.has(c.id))
      .reverse()
    if (!novos.length) return proximo
    const agora = Date.now()
    novos.forEach((c) => {
      feedVistosRef.current.add(c.id)
      // carimba "mostrado no totem" pra não voltar no próximo poll / recarga
      api('/api/totem/ct-confirmar-entrada', { method: 'POST', body: JSON.stringify({ unidade: unidade.slug, entradaId: c.id }) }).catch(() => ({}))
    })
    // no máximo CLUB_FEED_MAX na tela: o mais antigo sai antes da hora
    setClubFeed((prev) => [...prev, ...novos.map((c) => ({ ...c, expira: agora + CLUB_CARD_MS }))].slice(-CLUB_FEED_MAX))
    return proximo
  }, [unidade, api])

  // ---------- Lista da recepção: últimos check-ins de hoje ----------
  const abrirHistorico = useCallback(async () => {
    if (!unidade || unidade.tipo === 'ct') return
    setHistAberto(true); setHistCarregando(true)
    const r = await api(`/api/totem/club-checkins?unidade=${encodeURIComponent(unidade.slug)}&historico=1`).catch(() => ({}))
    setHistLista((r as any)?.checkins || [])
    setHistCarregando(false)
  }, [unidade, api])

  // lista esquecida aberta fecha sozinha e volta pro feed
  useEffect(() => {
    if (!histAberto) return
    const t = setTimeout(() => setHistAberto(false), INATIVIDADE_MS)
    return () => clearTimeout(t)
  }, [histAberto])
  useEffect(() => { if (screen !== 'idle') setHistAberto(false) }, [screen])

  // tira da tela os cards do Club que já cumpriram 1 min
  useEffect(() => {
    if (!clubFeed.length) return
    const t = setInterval(() => {
      const agora = Date.now()
      setClubFeed((prev) => (prev.some((c) => c.expira <= agora) ? prev.filter((c) => c.expira > agora) : prev))
    }, 500)
    return () => clearInterval(t)
  }, [clubFeed.length])

  // tira da tela os cards do CT que já cumpriram os 2 min
  useEffect(() => {
    if (!ctFeed.length) return
    const t = setInterval(() => {
      const agora = Date.now()
      setCtFeed((prev) => (prev.some((c) => c.expira <= agora) ? prev.filter((c) => c.expira > agora) : prev))
    }, 500)
    return () => clearInterval(t)
  }, [ctFeed.length])

  // Musculação livre (pula o coach); usarCredito=true só quando a pessoa toca "Usar 1 crédito"
  const entrarLivre = async (usarCredito: boolean) => {
    if (!unidade || cpf.length !== 11) { irIdle(); return }
    setScreen('validate')
    const res = await api('/api/totem/identificar', { method: 'POST', body: JSON.stringify({ unidade: unidade.slug, cpf, modo: 'livre', usarCredito }) })
    tratarResposta(res)
  }

  const tratarResposta = (res: any) => {
    // Coach CT (tem agendamento hoje) → fazer check-in Personal e escolher coach
    if (res?.resultado === 'coach_ct' && res.agendamento) { setNome(res.nome || ''); setCoachAg(res.agendamento); irParaCoachCt(res.agendamento); return }
    // Crédito avulso → pergunta antes de consumir
    if (res?.resultado === 'ct_confirmar_credito') { setNome(res.nome || ''); setCreditoInfo({ clienteId: res.clienteId, creditos: res.creditos || 1 }); setScreen('ctUsarCredito'); return }
    // CT (musculação/acesso)
    if (res?.resultado === 'liberado') { setNome(res.nome || ''); setCtInfo({ origem: res.origem, produto: res.produto }); setScreen('ctLiberado'); return }
    if (res?.resultado === 'ct_ja_registrada') { setNome(res.nome || ''); setCtInfo({ origem: res.origem }); setScreen('ctJaRegistrada'); return }
    if (res?.resultado === 'aguardando_ct') { setNome(res.nome || ''); iniciarPollingCT(res.clienteId); setScreen('ctAguardando'); return }
    // Club (reserva)
    if (res?.resultado === 'reserva' && res.reserva) {
      setNome(res.nome || ''); setReserva(res.reserva)
      if (res.reserva.flow === 'confirmado') { registrarPresenca(res.reserva, true); return }
      setScreen('reserva')
      if (res.reserva.flow === 'aguardar_parceiro') iniciarPolling(res.reserva)
      return
    }
    if (res?.resultado === 'bloqueado') { setRecepcaoMsg('Seu acesso está com uma pendência. Passe na recepção para resolver. 💪'); setScreen('recepcao'); return }
    if (res?.resultado === 'nao_encontrado') { setRecepcaoMsg('Não encontramos esse CPF. Se é sua 1ª vez, passe na recepção para fazer seu cadastro. 👋'); setScreen('recepcao'); return }
    setRecepcaoMsg('Você não tem uma reserva para agora. Passe na recepção para garantir sua vaga. 💪'); setScreen('recepcao')
  }

  // ---------- reconhecimento facial (loop + botão) ----------
  const reconhecer = async (force: boolean) => {
    if (busyRef.current || !unidade) return
    busyRef.current = true
    if (force) setFaceMsg('Reconhecendo…')
    try {
      const emb = await detectar(idleVideoRef.current)
      if (!emb) { setFaceMsg('Câmera ativa · olhe para reconhecer'); return }
      setFaceMsg('Reconhecendo…')
      const res = await api('/api/totem/reconhecer', { method: 'POST', body: JSON.stringify({ unidade: unidade.slug, embedding: emb, test: testRef.current }) })
      if (res?.resultado === 'sem_match') { setFaceMsg(force ? 'Não reconhecemos seu rosto. Use o CPF ou cadastre.' : 'Câmera ativa · olhe para reconhecer'); return }
      tratarResposta(res)
    } catch { setFaceMsg('Câmera ativa · olhe para reconhecer') }
    finally { busyRef.current = false }
  }
  tryRef.current = reconhecer

  // ---------- câmera + loop de reconhecimento por tela ----------
  useEffect(() => {
    if (!unidade) return
    let interval: any
    if (screen === 'face') {
      // Câmera + reconhecimento SÓ nesta tela (aberta sob toque). A idle fica sem
      // câmera — evita ler quem passa na recepção, poupa CPU e respeita a LGPD.
      attachCamera(idleVideoRef.current)
      if (faceReady) interval = setInterval(() => tryRef.current(false), SCAN_MS)
    } else if (screen === 'enrollCapture') {
      attachCamera(enrollVideoRef.current)
    } else {
      // Qualquer outra tela (idle inclusive): câmera desligada.
      stopCamera()
    }
    return () => { if (interval) clearInterval(interval) }
  }, [screen, faceReady, unidade, attachCamera, stopCamera])

  // ---------- feed de check-ins: atualiza na idle do CT ----------
  useEffect(() => {
    if (screen !== 'idle' || unidade?.tipo !== 'ct') return
    carregarFeed()
    const id = setInterval(carregarFeed, FEED_POLL_MS)
    return () => clearInterval(id)
  }, [screen, unidade?.tipo, carregarFeed])

  // ---------- feed de check-ins: atualiza na idle do Club ----------
  useEffect(() => {
    if (screen !== 'idle' || !unidade || unidade.tipo === 'ct') return
    let vivo = true
    let id: ReturnType<typeof setTimeout> | undefined
    const rodar = async () => {
      const proximo = await carregarFeedClub().catch(() => FEED_POLL_FALLBACK_MS)
      if (vivo) id = setTimeout(rodar, proximo)
    }
    rodar()
    return () => { vivo = false; if (id) clearTimeout(id) }
  }, [screen, unidade, carregarFeedClub])

  // ---------- CPF ----------
  const kp = (k: string) => setCpf((c) => (k === 'back' ? c.slice(0, -1) : c.length < 11 ? c + k : c))
  const cpfFmt = () => { const p = cpf.padEnd(11, '•'); return `${p.slice(0, 3)}.${p.slice(3, 6)}.${p.slice(6, 9)}-${p.slice(9, 11)}` }
  const abrirCpf = (mode: 'checkin' | 'enroll') => { setCpfMode(mode); setCpf(''); setScreen('cpf') }

  const cpfConfirm = async () => {
    if (cpf.length !== 11 || !unidade) return
    if (cpfMode === 'enroll') {
      setScreen('validate')
      const res = await api('/api/totem/identificar', { method: 'POST', body: JSON.stringify({ unidade: unidade.slug, cpf }) })
      if (res?.nome) { setEnrollNome(res.nome); setEnrollCpf(cpf); setConsentOk(false); setScreen('enrollConsent') }
      else { setRecepcaoMsg('Não encontramos esse CPF. Passe na recepção para fazer seu cadastro. 👋'); setScreen('recepcao') }
      return
    }
    setScreen('validate')
    const res = await api('/api/totem/identificar', { method: 'POST', body: JSON.stringify({ unidade: unidade.slug, cpf, test: testRef.current }) })
    await new Promise((r) => setTimeout(r, 700))
    if (res?.resultado === 'cpf_invalido') { setCpf(''); setScreen('cpf'); return }
    tratarResposta(res)
  }

  // ---------- cadastro facial ----------
  const capturarRosto = async () => {
    if (!unidade) return
    setEnrollMsg('Capturando…')
    const emb = await detectar(enrollVideoRef.current)
    if (!emb) { setEnrollMsg('Não achamos seu rosto. Centralize, boa luz, sem boné.'); return }
    setEnrollMsg('Salvando no sistema…')
    const res = await api('/api/totem/cadastrar-rosto', { method: 'POST', body: JSON.stringify({ unidade: unidade.slug, cpf: enrollCpf, embedding: emb }) })
    if (res?.ok) setScreen('enrollDone')
    else setEnrollMsg('Não deu para salvar. Tente de novo ou fale com a recepção.')
  }

  const toggleFull = () => {
    const el: any = document.documentElement
    if (!document.fullscreenElement) (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el)
    else (document.exitFullscreen || (document as any).webkitExitFullscreen)?.call(document)
  }

  const posLabel = (p: string | null) => (!p ? '' : p.toUpperCase().startsWith('F') ? `Funcional ${p}` : `Esteira ${p}`)
  const tipoClasse = (t: string) => (t === 'running_funcional' ? 'run' : t === 'treino_hibrido' ? 'hibrido' : 'lift')
  const tipoLabel = (t: string) => (t === 'running_funcional' ? 'Running + Funcional' : t === 'treino_hibrido' ? 'Running & Hybrid' : t === 'lift_for_girls' ? 'Lift For Girls' : 'Lift')

  // =================== RENDER ===================
  return (
    <div id="tt">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="stage">
        <div className="totem" style={{ transform: `scale(${scale})` }}>
          <div className="top">
            <div>
              <div className="logo">JUST <b>{unidade?.tipo === 'ct' ? 'CT' : 'CLUB'}</b></div>
              <div className="unit">{unidade ? `Check-in Express · ${unidade.nome}` : 'Self Check-in'}</div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div className="clock"><span>{clock.h}</span><small>{clock.d}</small></div>
              {screen === 'idle' && unidade && unidade.tipo !== 'ct' && (
                <button className="fullbtn histbtn" onClick={abrirHistorico} aria-label="Últimos check-ins">≡</button>
              )}
              <button className="fullbtn" onClick={toggleFull} aria-label="Tela cheia">⛶</button>
            </div>
          </div>

          <div className="screens">
            {screen === 'loading' && (
              <section className="screen on center"><div className="spinner" /><p className="sub">Iniciando…</p></section>
            )}

            {screen === 'config' && (
              <section className="screen on center">
                <div className="badge-warn">!</div>
                <h2>Totem não configurado</h2>
                <p className="sub">Falta o parâmetro da unidade na URL. Ex.:<br /><b>/totem?unidade=just_club_vila_olimpia</b></p>
              </section>
            )}

            {/* IDLE CT — feed de check-ins (conferência) + Coach CT (rosto/CPF) */}
            {screen === 'idle' && unidade?.tipo === 'ct' && (
              <section className="screen on ctidle">
                <div className="express-hdr" style={{ margin: 0 }}>
                  <div className="ex-title" style={{ fontSize: 28 }}>CHECK-IN <span>EXPRESS</span></div>
                  <div className="ex-sub ct">Cliente Wellhub e Totalpass, efetue o check in no app para liberar a entrada.</div>
                </div>
                <div className={'feed' + (ctFeed.length >= CLUB_COMPACTO_DE ? ' compact' : '')} style={ctFeed.length ? undefined : { display: 'none' }}>
                  {ctFeed.map((c) => (
                    <div key={c.id} className="feedcard">
                      <div className="fc-nome">{c.nome}</div>
                      <div className="fc-lib"><span className="fc-ck">✓</span> ENTRADA LIBERADA</div>
                      <div className="fc-org">check-in via {c.origem}</div>
                      <div className="fc-bar" style={{ animationDuration: `${FEED_CARD_MS}ms` }} />
                    </div>
                  ))}
                </div>
                <button className="tile primary coachcard" onClick={() => abrirCpf('checkin')}>
                  <span className="tlab">Reservas Coach, ou clientes CT, clique aqui e digite o seu cpf</span>
                </button>
              </section>
            )}

            {/* IDLE Club — feed de quem fez check-in no app (presença já marcada) + card do CPF */}
            {screen === 'idle' && unidade?.tipo !== 'ct' && (
              <section className={'screen on clubidle ' + (clubFeed.length === 0 ? 'vazio' : clubFeed.length >= CLUB_COMPACTO_DE ? 'cheio' : 'medio')}>
                <div className="express-hdr" style={{ margin: 0 }}>
                  <div className="ex-title">CHECK-IN <span>EXPRESS</span></div>
                  {/* Aviso principal (90% são clientes de app): quebras fixas, sempre 3 linhas */}
                  <div className="ex-sub ct apps">
                    <span className="ln">Cliente Wellhub e TotalPass,</span>
                    <span className="ln">faça o check-in no app</span>
                    <span className="ln">para confirmar sua reserva.</span>
                  </div>
                </div>
                <div className={'feed' + (clubFeed.length >= CLUB_COMPACTO_DE ? ' compact' : '')} style={clubFeed.length ? undefined : { display: 'none' }}>
                  {clubFeed.map((c) => (
                    <div key={c.id} className="clubcard">
                      <div className="cc-main">
                        <div className="cc-nome">{c.nome}</div>
                        <div className="cc-lib"><span className="cc-ck">✓</span> PRESENÇA CONFIRMADA</div>
                        <div className="row">
                          <span className={'chip ' + tipoClasse(c.aulaTipo)}>{tipoLabel(c.aulaTipo)}</span>
                          <span className="chip time">{c.horario}</span>
                          {c.coach && <span className="chip time">{c.coach}</span>}
                        </div>
                      </div>
                      {c.posicao && (
                        <div className="cc-pos">
                          <div className="l">Sua posição</div>
                          <div className="n">{c.posicao}</div>
                          <div className="pt">{c.posicao.toUpperCase().startsWith('F') ? 'Funcional' : 'Esteira'}</div>
                        </div>
                      )}
                      <div className="fc-bar" style={{ animationDuration: `${CLUB_CARD_MS}ms` }} />
                    </div>
                  ))}
                </div>
                <button className="tile coachcard cpfsoft" onClick={() => abrirCpf('checkin')}>
                  <span className="tlab">Clientes Just, <b>digite seu CPF</b></span>
                </button>
              </section>
            )}

            {/* FACE — câmera aberta sob toque, com a pessoa já na frente */}
            {screen === 'face' && (
              <section className="screen on center">
                <button className="back" onClick={irIdle} style={{ alignSelf: 'flex-start' }}>← Voltar</button>
                <h2>Olhe para a câmera</h2>
                <p className="sub">Rosto centralizado, boa luz. O reconhecimento é automático.</p>
                <div className="idlecam">
                  <span className="face">🙂</span>
                  <video ref={idleVideoRef} autoPlay playsInline muted />
                  <div className="scanline" />
                  <i className="fc fc1" /><i className="fc fc2" /><i className="fc fc3" /><i className="fc fc4" />
                </div>
                <div className="live"><span className="dot" /> {faceReady ? faceMsg : 'Preparando reconhecimento…'}</div>
                <div className="grow" />
                <div className="stack">
                  <button className="btn ghost sm" onClick={() => abrirCpf('checkin')}>Prefiro digitar o CPF</button>
                </div>
              </section>
            )}

            {/* CPF */}
            {screen === 'cpf' && (
              <section className="screen on">
                <button className="back" onClick={irIdle}>← Voltar</button>
                <h2>{cpfMode === 'enroll' ? 'Cadastrar rosto · seu CPF' : 'Digite seu CPF'}</h2>
                <div className="cpf-disp">{cpf ? cpfFmt() : <span className="ph">000.000.000-00</span>}</div>
                <div className="keys">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((n) => (<div key={n} className="key" onClick={() => kp(n)}>{n}</div>))}
                  <div className="key" onClick={() => kp('back')}>⌫</div>
                  <div className="key" onClick={() => kp('0')}>0</div>
                  <div className={'key act' + (cpf.length === 11 ? '' : ' off')} onClick={cpfConfirm}>OK</div>
                </div>
                <div className="grow" />
              </section>
            )}

            {screen === 'validate' && (
              <section className="screen on center">
                <div className="avatar">🧑</div><h2>Um instante…</h2><div className="spinner" />
                <p className="sub">Verificando seus dados</p>
              </section>
            )}

            {/* RESERVA */}
            {screen === 'reserva' && reserva && (
              <section className="screen on center">
                {reserva.flow === 'aguardar_parceiro' ? (
                  // PENDENTE: NÃO mostra infos da aula (evita a pessoa achar que já
                  // está confirmada). Só o aviso de fazer o check-in no app.
                  <>
                    {nome && <p className="wait-hi">Olá, {nome.split(' ')[0]} 👋</p>}
                    <div className="wait-emoji">⏳</div>
                    <div className="wait-big">Confirme o seu check-in no app parceiro</div>
                    <p className="wait-sub">Abra o app do <b>{reserva.origem}</b> aqui na unidade e confirme seu check-in. Assim que confirmar, sua reserva aparece aqui automaticamente.</p>
                    <div className="live"><span className="dot" /> aguardando seu check-in…</div>
                    <div className="grow" />
                    <div className="stack">
                      <button className="btn" onClick={irIdle}>Voltar ao início</button>
                    </div>
                  </>
                ) : (
                  // CONFIRMAR (crédito Just Club): mostra aula + posição e o botão.
                  <>
                    <h2 style={{ marginBottom: 8 }}>Olá, {nome.split(' ')[0]}</h2>
                    <div className="status ok" style={{ fontSize: 15 }}><span className="si">✓</span><span>Reserva com crédito Just Club — confirme que você chegou.</span></div>
                    <div className="nextcard">
                      <div className="lbl">Sua aula</div>
                      <div className="cls" style={{ fontSize: 24 }}>{reserva.aulaNome}</div>
                      <div className="row">
                        <span className={'chip ' + tipoClasse(reserva.aulaTipo)}>{tipoLabel(reserva.aulaTipo)}</span>
                        <span className="chip time">{reserva.horario}</span>
                        {reserva.coach && <span className="chip time">{reserva.coach}</span>}
                      </div>
                      <div className="origem">
                        <span className="oico" style={{ background: reserva.isPartner ? 'rgba(245,158,11,.18)' : 'rgba(91,141,239,.18)' }}>{reserva.isPartner ? '🎫' : '💳'}</span>
                        Reserva via <b>{reserva.origem}</b>
                      </div>
                    </div>
                    {reserva.aulaTipo === 'running_funcional' && reserva.posicao && (
                      <div className="posbox">
                        <div className="l">Sua posição</div>
                        <div className="n">{reserva.posicao}</div>
                        <div className="pt">{reserva.posicao.toUpperCase().startsWith('F') ? 'Funcional' : 'Esteira'}</div>
                        <div className="posnote-in">⚠️ Respeite a posição agendada</div>
                      </div>
                    )}
                    <div className="grow" />
                    <div className="stack"><button className="btn ok" onClick={() => registrarPresenca(reserva)}>Confirmar presença ✓</button></div>
                  </>
                )}
              </section>
            )}

            {screen === 'recepcao' && (
              <section className="screen on center">
                <div className="badge-warn">!</div><h2>Procure a recepção</h2>
                <p className="sub">{recepcaoMsg}</p><div className="grow" />
                <button className="btn" onClick={irIdle}>Entendi</button>
              </section>
            )}

            {screen === 'waiting' && (
              <section className="screen on center"><div className="spinner" /><h2>Confirmando…</h2><p className="sub">{statusMsg}</p></section>
            )}

            {/* DONE */}
            {screen === 'done' && reserva && (
              <section className="screen on center">
                <div className="check-badge">✓</div><div className="bigmsg">Bom treino!</div>
                <p className="sub">{nome} · presença confirmada</p>
                {reserva.aulaTipo === 'running_funcional' && reserva.posicao && (
                  <div className="posbox">
                    <div className="l">Sua posição</div>
                    <div className="n">{reserva.posicao}</div>
                    <div className="pt">{reserva.posicao.toUpperCase().startsWith('F') ? 'Funcional' : 'Esteira'}</div>
                    <div className="posnote-in">⚠️ Respeite a posição agendada</div>
                  </div>
                )}
                <div className="nextcard" style={{ marginTop: 6 }}>
                  <div className="lbl">Presença registrada</div>
                  <div className="cls" style={{ fontSize: 16 }}>{reserva.aulaNome}</div>
                  <div className="row">
                    <span className="chip time">{reserva.horario}{reserva.coach ? ` · ${reserva.coach}` : ''}</span>
                    <span className="chip time">via {reserva.origem}</span>
                  </div>
                </div>
                <div className="grow" />
                <button className="btn ghost sm" onClick={irIdle}>Concluir</button>
              </section>
            )}

            {/* CT: acesso liberado */}
            {screen === 'ctLiberado' && (
              <section className="screen on center">
                <div className="check-badge">✓</div>
                <div className="bigmsg">Acesso liberado!</div>
                <p className="sub">{nome} · bom treino 💪</p>
                <div className="nextcard" style={{ marginTop: 6 }}>
                  <div className="lbl">Entrada registrada</div>
                  <div className="cls" style={{ fontSize: 16 }}>{ctInfo?.produto || 'Musculação'}</div>
                  {ctInfo?.origem && <div className="row"><span className="chip time">via {ctInfo.origem}</span></div>}
                </div>
                <div className="grow" />
                <button className="btn ghost sm" onClick={irIdle}>Concluir</button>
              </section>
            )}

            {/* CT: entrada já registrada hoje */}
            {screen === 'ctJaRegistrada' && (
              <section className="screen on center">
                <div className="badge-warn">✓</div>
                <div className="bigmsg" style={{ fontSize: 24 }}>Entrada já registrada hoje</div>
                <p className="sub">{nome} · você já fez seu check-in hoje 💪</p>
                {ctInfo?.origem && (
                  <div className="nextcard" style={{ marginTop: 6 }}>
                    <div className="lbl">Acesso de hoje</div>
                    <div className="row"><span className="chip time">via {ctInfo.origem}</span></div>
                  </div>
                )}
                <div className="grow" />
                <button className="btn ghost sm" onClick={irIdle}>Concluir</button>
              </section>
            )}

            {/* CT: aguardando check-in do parceiro */}
            {screen === 'ctAguardando' && (
              <section className="screen on center">
                {nome && <p className="wait-hi">Olá, {nome.split(' ')[0]} 👋</p>}
                <div className="wait-emoji">⏳</div>
                <div className="wait-big">FAÇA SEU<br />CHECK-IN NO<br />APP PARCEIRO</div>
                <p className="wait-sub">Abra o <b>Wellhub</b> ou <b>TotalPass</b> aqui na unidade e faça o check-in. Seu acesso libera <b>automaticamente</b>.</p>
                <div className="live"><span className="dot" /> aguardando seu check-in…</div>
                <div className="grow" />
                <div className="stack">
                  <button className="btn" onClick={irIdle}>Voltar ao início</button>
                </div>
              </section>
            )}

            {/* CT: crédito avulso → só consome se a pessoa confirmar */}
            {screen === 'ctUsarCredito' && creditoInfo && (
              <section className="screen on center">
                {nome && <p className="wait-hi">Olá, {nome.split(' ')[0]} 👋</p>}
                <h2 style={{ marginBottom: 6 }}>Você tem {creditoInfo.creditos} crédito{creditoInfo.creditos > 1 ? 's' : ''}.</h2>
                <p className="sub" style={{ fontSize: 17, marginBottom: 18 }}>Usar 1 para entrar hoje?</p>
                <div className="stack" style={{ width: '100%' }}>
                  <button className="btn ok" onClick={() => entrarLivre(true)}>Usar 1 crédito ✓</button>
                  <button className="btn pinkghost" onClick={() => { iniciarPollingCT(creditoInfo.clienteId); setScreen('ctAguardando') }}>Vou fazer check-in no app</button>
                </div>
                <div className="grow" />
                <button className="btn ghost sm" onClick={irIdle}>Voltar ao início</button>
              </section>
            )}

            {/* COACH CT: aguardando check-in Personal */}
            {screen === 'ctCoachAguardando' && (
              <section className="screen on center">
                {nome && <p className="wait-hi">Olá, {nome.split(' ')[0]} 👋</p>}
                <div className="wait-emoji">{coachErro ? '⚠️' : '🏋️'}</div>
                <div className="wait-big">COACH CT · {coachAg?.horario}</div>
                {coachErro ? (
                  <div className="modoerro">Você fez o check-in no modo <b>Musculação Livre</b>. Refaça no app parceiro escolhendo o <b>modo Personal</b> para liberar a escolha do coach.</div>
                ) : (
                  <p className="wait-sub">Faça seu check-in no <b>app parceiro</b>, no <b>modo Personal</b>, para escolher o seu coach.</p>
                )}
                <div className="live"><span className="dot" /> aguardando seu check-in…</div>
                <div className="grow" />
                <div className="stack">
                  <button className="btn" onClick={irIdle}>Voltar ao início</button>
                </div>
              </section>
            )}

            {/* COACH CT: escolher coach */}
            {screen === 'ctCoachEscolher' && (
              <section className="screen on">
                <h2 style={{ textAlign: 'center' }}>Escolha seu coach</h2>
                <p className="sub" style={{ textAlign: 'center' }}>Coach CT às {coachAg?.horario} · presença confirmada ✓</p>
                {coachMsg && <div className="live" style={{ margin: '0 auto 12px' }}>{coachMsg}</div>}
                <div className="grow" style={{ overflowY: 'auto' }}>
                  <div className="coachlist">
                    {coachesCt.map((c) => (
                      <button key={c.id} className={'coachpick' + (coachSel === c.id ? ' sel' : '')} onClick={() => setCoachSel(c.id)}>
                        <span className="ci">{c.nome.slice(0, 2).toUpperCase()}</span>
                        <span className="cn">{c.nome}</span>
                        {coachSel === c.id && <span className="ck">✓</span>}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="stack">
                  <button className="btn ok" disabled={!coachSel || confCoach} onClick={confirmarCoachEscolhido}>
                    {confCoach ? 'Confirmando…' : 'Confirmar coach ✓'}
                  </button>
                </div>
              </section>
            )}

            {/* COACH CT: pronto */}
            {screen === 'ctCoachPronto' && (
              <section className="screen on center">
                <div className="check-badge">✓</div>
                <div className="bigmsg">Bom treino!</div>
                <p className="sub">{nome} · presença confirmada</p>
                <div className="nextcard" style={{ marginTop: 6 }}>
                  <div className="lbl">Coach CT · {coachAg?.horario}</div>
                  <div className="cls" style={{ fontSize: 18 }}>Coach: {coachAg?.coachNome || '—'}</div>
                  <div className="row"><span className="chip time">Seu coach já foi avisado 🔔</span></div>
                </div>
                <div className="grow" />
                <button className="btn ghost sm" onClick={irIdle}>Concluir</button>
              </section>
            )}

            {/* ENROLL: consentimento */}
            {screen === 'enrollConsent' && (
              <section className="screen on">
                <button className="back" onClick={irIdle}>← Voltar</button>
                <h2>Cadastrar seu rosto</h2>
                <p className="sub">Da próxima vez você entra só chegando ao totem, sem digitar CPF.</p>
                <div className="idpill"><span className="idico">👤</span> <b>{enrollNome}</b></div>
                <div className="consent">
                  <div className="lbl">Termo de consentimento · LGPD</div>
                  <p>Autorizo o Just Club a capturar e armazenar minha biometria facial com a finalidade exclusiva de identificar meu acesso e registrar minha presença nas aulas. Os dados ficam protegidos, não são compartilhados com terceiros, e posso revogar este consentimento a qualquer momento na recepção.</p>
                </div>
                <label className="check" onClick={() => setConsentOk((v) => !v)}>
                  <span className={'box' + (consentOk ? ' on' : '')}>{consentOk ? '✓' : ''}</span> Li e autorizo o uso da minha imagem
                </label>
                <div className="grow" />
                <button className="btn" disabled={!consentOk} onClick={() => { setEnrollMsg('Posicione seu rosto'); setScreen('enrollCapture') }}>Continuar</button>
              </section>
            )}

            {/* ENROLL: captura */}
            {screen === 'enrollCapture' && (
              <section className="screen on center">
                <button className="back" onClick={() => setScreen('enrollConsent')} style={{ alignSelf: 'flex-start' }}>← Voltar</button>
                <h2>Olhe para a câmera</h2>
                <p className="sub">Rosto centralizado, boa luz, sem boné.</p>
                <div className="cam-big">
                  <span className="face">🙂</span>
                  <video ref={enrollVideoRef} autoPlay playsInline muted />
                  <div className="scanline" />
                  <i className="fc fc1" /><i className="fc fc2" /><i className="fc fc3" /><i className="fc fc4" />
                </div>
                <div className="live" style={{ marginTop: 10 }}>{enrollMsg}</div>
                <div className="grow" />
                <button className="btn" onClick={capturarRosto}>📸 Capturar e salvar</button>
              </section>
            )}

            {screen === 'enrollDone' && (
              <section className="screen on center">
                <div className="check-badge">✓</div><div className="bigmsg">Rosto cadastrado!</div>
                <p className="sub">Na próxima visita é só chegar ao totem — a gente te reconhece automaticamente.</p>
                <div className="grow" />
                <button className="btn ok" onClick={irIdle}>Concluir</button>
              </section>
            )}
          </div>

          {/* Lista da recepção: últimos check-ins de hoje (aberta pelo botão ≡ do topo) */}
          {histAberto && (
            <div className="hist" onClick={() => setHistAberto(false)}>
              <div className="hist-box" onClick={(ev) => ev.stopPropagation()}>
                <div className="hist-hdr">
                  <div>
                    <div className="hist-tit">Últimos check-ins</div>
                    <div className="hist-sub">Hoje · presença confirmada</div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button className="fullbtn" onClick={abrirHistorico} aria-label="Atualizar">↻</button>
                    <button className="fullbtn" onClick={() => setHistAberto(false)} aria-label="Fechar">✕</button>
                  </div>
                </div>
                <div className="hist-lista">
                  {histCarregando && !histLista.length && <div className="feed-empty">Carregando…</div>}
                  {!histCarregando && !histLista.length && <div className="feed-empty">Nenhum check-in hoje ainda.</div>}
                  {histLista.map((c) => (
                    <div key={c.id} className="hist-item">
                      <div className="hist-hora">{c.hora}</div>
                      <div className="hist-main">
                        <div className="hist-nome">{c.nome}</div>
                        <div className="row">
                          <span className={'chip ' + tipoClasse(c.aulaTipo)}>{tipoLabel(c.aulaTipo)}</span>
                          <span className="chip time">{c.horario}</span>
                          {c.coach && <span className="chip time">{c.coach}</span>}
                          <span className="chip time">{c.origem}</span>
                        </div>
                      </div>
                      {c.posicao && <div className="hist-pos">{c.posicao}</div>}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// CSS escopado sob #tt (adaptado do protótipo self-checkin-club.html)
const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Montserrat:ital,wght@1,300;1,400&display=swap');
#tt{position:fixed;inset:0;z-index:99999;overflow:hidden;
  --bg:#0a0a0f;--panel:#111119;--panel2:#16161f;--line:#26263a;--pink:#ff2d8e;--pink2:#ff5aa6;
  --lift:#5b8def;--run:#22c55e;--run2:#16a34a;--txt:#f5f5fa;--mut:#9a9ab0;--ok:#22c55e;--warn:#f59e0b;
  font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;
  color:var(--txt);background:radial-gradient(1200px 600px at 50% -10%,#1a0f18 0%,#050509 60%);
  display:flex;align-items:center;justify-content:center;padding:20px}
#tt *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
#tt .stage{display:flex;flex-direction:column;align-items:center}
#tt .totem{position:relative;width:440px;height:840px;background:var(--bg);
  overflow:hidden;display:flex;flex-direction:column;transform-origin:center center;flex:0 0 auto}
#tt .top{display:flex;align-items:center;justify-content:space-between;padding:16px 20px 8px;flex:0 0 auto}
#tt .logo{font-weight:800;letter-spacing:1px;font-size:15px}
#tt .logo b{color:var(--pink)}
#tt .unit{font-size:11px;color:var(--mut);margin-top:2px}
#tt .clock{font-variant-numeric:tabular-nums;font-weight:700;font-size:15px;text-align:right}
#tt .clock small{display:block;font-weight:500;font-size:10px;color:var(--mut)}
#tt .fullbtn{background:var(--panel);border:1px solid var(--line);color:var(--mut);border-radius:9px;width:30px;height:30px;font-size:15px;cursor:pointer;flex:0 0 auto;display:flex;align-items:center;justify-content:center}
#tt .fullbtn:active{transform:scale(.94)}
#tt .histbtn{opacity:.55;font-size:17px}
#tt .hist{position:absolute;inset:0;z-index:20;background:rgba(5,5,9,.82);display:flex;align-items:flex-start;justify-content:center;padding:58px 14px 14px;animation:ttin .2s ease}
#tt .hist-box{width:100%;max-height:100%;display:flex;flex-direction:column;background:var(--panel);border:1px solid var(--line);border-radius:18px;overflow:hidden}
#tt .hist-hdr{display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid var(--line);flex:0 0 auto}
#tt .hist-tit{font-size:18px;font-weight:800}
#tt .hist-sub{font-size:11px;color:var(--mut);margin-top:2px}
#tt .hist-lista{flex:1 1 auto;overflow-y:auto;padding:8px 10px 12px;-webkit-overflow-scrolling:touch}
#tt .hist-item{display:flex;align-items:center;gap:10px;padding:10px 6px;border-bottom:1px solid var(--line)}
#tt .hist-item:last-child{border-bottom:none}
#tt .hist-hora{font-variant-numeric:tabular-nums;font-weight:700;font-size:14px;color:var(--mut);flex:0 0 44px}
#tt .hist-main{flex:1 1 auto;min-width:0}
#tt .hist-nome{font-size:16px;font-weight:800;line-height:1.2;word-break:break-word}
#tt .hist-main .row{margin-top:5px;flex-wrap:wrap;gap:5px}
#tt .hist-main .chip{font-size:10.5px;padding:3px 7px;white-space:nowrap}
#tt .hist-pos{flex:0 0 auto;font-weight:900;font-size:18px;color:#86efac;background:rgba(34,197,94,.12);border:1px solid rgba(34,197,94,.45);border-radius:10px;padding:6px 9px}
#tt .screens{position:relative;flex:1 1 auto;overflow:hidden}
#tt .screen{position:absolute;inset:0;padding:10px 22px 18px;display:flex;flex-direction:column;animation:ttin .32s ease}
@keyframes ttin{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
#tt .center{align-items:center;justify-content:center;text-align:center}
#tt h2{font-size:22px;margin:4px 0 2px;font-weight:800;line-height:1.15}
#tt .sub{color:var(--mut);font-size:13px;margin:0 0 12px}
#tt .grow{flex:1 1 auto}
#tt .btn{border:none;border-radius:18px;padding:22px;font-size:20px;font-weight:700;color:#fff;
  background:linear-gradient(135deg,var(--pink),#e01f7c);cursor:pointer;width:100%;box-shadow:0 10px 26px rgba(255,45,142,.28)}
#tt .btn:active{transform:scale(.975)}
#tt .btn.ghost{background:var(--panel);border:1px solid var(--line);color:var(--txt);box-shadow:none;font-size:15px;padding:15px}
#tt .btn.sm{padding:13px;font-size:14px}
#tt .btn.ok{background:linear-gradient(135deg,#22c55e,#16a34a);box-shadow:0 10px 26px rgba(34,197,94,.28)}
#tt .btn.pinkghost{background:rgba(255,45,142,.08);border:1px solid rgba(255,45,142,.4);color:var(--pink2);box-shadow:none;font-size:18px;padding:18px}
#tt .btn[disabled]{opacity:.45;cursor:not-allowed;box-shadow:none}
#tt .stack{display:flex;flex-direction:column;gap:12px}
#tt .wait-hi{font-size:19px;font-weight:700;color:#e9e9f2;margin:0 0 6px}
#tt .wait-emoji{font-size:76px;line-height:1;margin-bottom:8px;animation:pulse 1.6s infinite}
#tt .wait-big{font-size:38px;font-weight:900;line-height:1.1;letter-spacing:.5px;color:#fcd34d;margin:2px 0 16px}
#tt .wait-sub{font-size:17px;line-height:1.5;color:#dcdce8;max-width:360px;margin:0 0 18px}
#tt .wait-sub b{color:#fde68a}
#tt .tiles{display:grid;grid-template-columns:1fr 1fr;gap:14px;width:100%}
#tt .tile{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:32px 12px;border-radius:22px;cursor:pointer;background:var(--panel2);border:1px solid var(--line);color:var(--txt)}
#tt .tile:active{transform:scale(.97)}
#tt .tile.primary{background:linear-gradient(135deg,var(--pink),#e01f7c);border-color:transparent;color:#fff;box-shadow:0 10px 26px rgba(255,45,142,.28)}
#tt .tile .tico{font-size:50px;line-height:1;color:var(--pink2)}
#tt .tile.primary .tico{color:#fff}
#tt .tile .tlab{font-size:18px;font-weight:800;line-height:1.2;text-align:center}
#tt .tile.coachcard{width:100%;flex:0 0 auto;padding:28px 14px;border-radius:20px}
#tt .tile.coachcard .tlab{font-family:'Montserrat',sans-serif;font-style:italic;font-weight:400;font-size:17px;line-height:1.45;text-wrap:balance}
#tt .express-hdr{text-align:center;margin:8px 0 14px}
#tt .ex-title{font-size:36px;font-weight:900;letter-spacing:1px;line-height:1}
#tt .ex-title span{color:var(--pink)}
#tt .ex-sub{margin-top:14px;font-size:15px;font-weight:700;color:#fcd34d;background:rgba(245,158,11,.1);
  border:1px solid rgba(245,158,11,.32);padding:14px 18px;border-radius:16px;display:inline-block;line-height:1.55}
#tt .ex-sub b{color:#fde68a}
#tt .ex-sub.ct{display:block;width:100%;margin-top:18px;padding:20px 14px;border-radius:20px;color:var(--txt);background:rgba(255,45,142,.08);border-color:rgba(255,45,142,.4);
  font-family:'Montserrat',sans-serif;font-style:italic;font-weight:300;font-size:15.5px;line-height:1.5;text-wrap:balance}
#tt .ctidle{justify-content:center;gap:22px}
#tt .ctidle .feed{flex:0 1 auto;margin:0;overflow:hidden;min-height:0}
#tt .feed.compact .feedcard{padding:8px 14px 11px;border-radius:14px}
#tt .feed.compact .feedcard .fc-nome{font-size:21px}
#tt .feed.compact .feedcard .fc-lib{font-size:16px;margin-top:4px;gap:7px}
#tt .feed.compact .feedcard .fc-ck{width:22px;height:22px;font-size:13px}
#tt .feed.compact .feedcard .fc-org{display:none}
#tt .idlecam{position:relative;width:300px;height:360px;border-radius:26px;margin:0 auto;overflow:hidden;
  background:linear-gradient(160deg,#14141f,#0c0c14);border:1px solid var(--line);display:flex;align-items:center;justify-content:center}
#tt .idlecam .face{font-size:150px;opacity:.6;position:absolute}
#tt .idlecam video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;transform:scaleX(-1)}
#tt .scanline{position:absolute;left:0;right:0;height:3px;background:linear-gradient(90deg,transparent,var(--pink),transparent);box-shadow:0 0 14px var(--pink);animation:scan 2s ease-in-out infinite}
@keyframes scan{0%{top:6%}50%{top:92%}100%{top:6%}}
#tt .fc{position:absolute;width:22px;height:22px;border:3px solid var(--pink)}
#tt .fc1{top:12px;left:12px;border-right:none;border-bottom:none;border-radius:6px 0 0 0}
#tt .fc2{top:12px;right:12px;border-left:none;border-bottom:none;border-radius:0 6px 0 0}
#tt .fc3{bottom:12px;left:12px;border-right:none;border-top:none;border-radius:0 0 0 6px}
#tt .fc4{bottom:12px;right:12px;border-left:none;border-top:none;border-radius:0 0 6px 0}
#tt .live{display:inline-flex;gap:9px;align-items:center;justify-content:center;font-size:15px;color:var(--pink2);
  background:rgba(255,45,142,.1);border:1px solid rgba(255,45,142,.25);padding:11px 20px;border-radius:999px;margin-top:22px;text-align:center}
#tt .dot{width:7px;height:7px;border-radius:50%;background:var(--pink);box-shadow:0 0 10px var(--pink);animation:pulse 1.6s infinite;flex:0 0 auto}
@keyframes pulse{0%,100%{opacity:1}50%{opacity:.3}}
#tt .enroll-link{color:var(--pink2);font-size:13px;border-bottom:1px dashed rgba(255,90,166,.5);cursor:pointer}
#tt .cpf-disp{font-variant-numeric:tabular-nums;font-size:26px;font-weight:800;letter-spacing:2px;text-align:center;
  background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:14px;margin-bottom:12px;min-height:56px}
#tt .cpf-disp .ph{color:#3d3d52}
#tt .keys{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
#tt .key{background:var(--panel2);border:1px solid var(--line);border-radius:14px;padding:16px;font-size:22px;font-weight:700;color:var(--txt);cursor:pointer;text-align:center}
#tt .key:active{transform:scale(.95)}
#tt .key.act{background:linear-gradient(135deg,var(--pink),#e01f7c);border-color:transparent}
#tt .key.act.off{opacity:.5}
#tt .avatar{width:96px;height:96px;border-radius:50%;background:linear-gradient(135deg,#2a2a3d,#16161f);display:flex;align-items:center;justify-content:center;font-size:40px;margin:0 auto 12px;border:2px solid var(--line)}
#tt .spinner{width:54px;height:54px;border-radius:50%;border:5px solid #22223a;border-top-color:var(--pink);animation:spin 1s linear infinite;margin:0 auto 16px}
@keyframes spin{to{transform:rotate(360deg)}}
#tt .check-badge{width:96px;height:96px;border-radius:50%;background:rgba(34,197,94,.14);border:2px solid var(--ok);display:flex;align-items:center;justify-content:center;font-size:52px;margin:0 auto 14px;animation:pop .4s ease}
@keyframes pop{0%{transform:scale(.5);opacity:0}100%{transform:scale(1);opacity:1}}
#tt .badge-warn{width:88px;height:88px;border-radius:50%;background:rgba(245,158,11,.14);border:2px solid var(--warn);display:flex;align-items:center;justify-content:center;font-size:46px;font-weight:900;color:var(--warn);margin:0 auto 14px}
#tt .nextcard{background:var(--panel);border:1px solid var(--line);border-radius:18px;padding:16px;text-align:left;width:100%;margin:6px 0 12px}
#tt .lbl{font-size:10px;letter-spacing:1.5px;color:var(--mut);text-transform:uppercase}
#tt .cls{font-size:19px;font-weight:800;margin:6px 0 2px}
#tt .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px}
#tt .chip{font-size:11px;font-weight:700;padding:5px 10px;border-radius:8px}
#tt .chip.lift{background:rgba(91,141,239,.15);color:#9cbcff}
#tt .chip.run{background:rgba(34,197,94,.15);color:#86efac}
#tt .chip.hibrido{background:rgba(217,70,239,.15);color:#f0abfc}
#tt .chip.time{background:#1c1c28;color:#cfcfe0}
#tt .origem{display:flex;align-items:center;gap:9px;margin-top:12px;padding-top:12px;border-top:1px solid var(--line);font-size:13px;color:#cfcfe0}
#tt .origem .oico{width:28px;height:28px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:15px}
#tt .origem b{color:#fff}
#tt .status{width:100%;border-radius:14px;padding:13px 14px;font-size:12.5px;font-weight:600;line-height:1.45;margin-bottom:12px;display:flex;gap:10px;align-items:flex-start;text-align:left}
#tt .status .si{font-size:17px;flex:0 0 auto}
#tt .status.ok{background:rgba(34,197,94,.1);border:1px solid rgba(34,197,94,.4);color:#86efac}
#tt .status.pend{background:rgba(245,158,11,.1);border:1px solid rgba(245,158,11,.4);color:#fcd34d}
#tt .bigmsg{font-size:30px;font-weight:900;margin:8px 0 4px}
#tt .posbox{background:rgba(34,197,94,.12);border:1px solid rgba(34,197,94,.4);border-radius:18px;padding:18px;margin:12px 0;width:100%}
#tt .posbox .n{font-size:56px;font-weight:900;color:#86efac;line-height:1}
#tt .posbox .l{font-size:12px;color:var(--mut);text-transform:uppercase;letter-spacing:1.5px}
#tt .posbox .pt{font-size:17px;font-weight:800;color:#86efac;margin-top:4px}
#tt .posbox .posnote-in{margin-top:14px;padding-top:12px;border-top:1px solid rgba(255,255,255,.14);font-size:14px;font-weight:800;color:#fde68a}
#tt .idpill{display:flex;align-items:center;gap:9px;background:rgba(91,141,239,.12);border:1px solid rgba(91,141,239,.35);border-radius:12px;padding:11px 13px;font-size:13px;color:#cfe0ff;margin-bottom:12px}
#tt .idpill b{color:#fff}
#tt .idpill .idico{font-size:16px}
#tt .consent{background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:16px;text-align:left;max-height:250px;overflow:auto}
#tt .consent p{font-size:12.5px;color:#c7c7d6;line-height:1.55;margin:8px 0 0}
#tt .check{display:flex;align-items:center;gap:12px;margin-top:14px;font-size:14px;font-weight:600;cursor:pointer;padding:13px;border:1px solid var(--line);border-radius:14px}
#tt .check .box{width:24px;height:24px;border-radius:7px;border:2px solid var(--mut);flex:0 0 auto;display:flex;align-items:center;justify-content:center;font-size:15px;color:#fff}
#tt .check .box.on{background:var(--ok);border-color:var(--ok)}
#tt .cam-big{position:relative;width:220px;height:260px;border-radius:24px;margin:6px auto;overflow:hidden;background:linear-gradient(160deg,#14141f,#0c0c14);border:1px solid var(--line);display:flex;align-items:center;justify-content:center}
#tt .cam-big .face{font-size:96px;opacity:.6;position:absolute}
#tt .cam-big video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;transform:scaleX(-1)}
#tt .back{background:none;border:none;color:var(--mut);font-size:13px;cursor:pointer;padding:6px 0;text-align:left;align-self:flex-start}
#tt .coachlist{display:flex;flex-direction:column;gap:10px}
#tt .coachpick{display:flex;align-items:center;gap:12px;padding:14px;border-radius:16px;background:var(--panel2);border:1px solid var(--line);color:var(--txt);cursor:pointer;text-align:left;width:100%}
#tt .coachpick:active{transform:scale(.98)}
#tt .coachpick.sel{border-color:var(--pink);background:rgba(255,45,142,.1)}
#tt .coachpick .ci{width:42px;height:42px;border-radius:50%;background:var(--panel);display:flex;align-items:center;justify-content:center;font-weight:800;font-size:14px;color:var(--pink2);flex:0 0 auto}
#tt .coachpick .cn{flex:1;font-size:17px;font-weight:700}
#tt .coachpick .ck{color:var(--pink2);font-size:20px;font-weight:900}
#tt .feed{flex:1 1 auto;overflow-y:auto;display:flex;flex-direction:column;gap:10px;margin-bottom:12px}
#tt .feed-lbl{font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:var(--mut);text-align:center;margin-bottom:2px}
#tt .feed-empty{color:var(--mut);font-size:14px;text-align:center;padding:26px 14px;line-height:1.5}
#tt .feedcard{position:relative;overflow:hidden;flex:0 0 auto;text-align:center;background:rgba(34,197,94,.1);border:2px solid rgba(34,197,94,.55);border-radius:20px;padding:18px 16px 20px;animation:pop .4s ease}
#tt .feedcard .fc-nome{font-size:28px;font-weight:900;line-height:1.15;word-break:break-word}
#tt .feedcard .fc-lib{display:flex;align-items:center;justify-content:center;gap:10px;font-size:24px;font-weight:900;letter-spacing:.5px;color:#86efac;margin-top:8px}
#tt .feedcard .fc-ck{width:34px;height:34px;border-radius:50%;background:var(--ok);color:#fff;display:flex;align-items:center;justify-content:center;font-size:20px;flex:0 0 auto}
#tt .feedcard .fc-org{font-size:13px;color:var(--mut);margin-top:6px}
#tt .feedcard .fc-bar{position:absolute;left:0;bottom:0;height:4px;width:100%;background:var(--ok);transform-origin:left;animation:fcbar linear forwards}
@keyframes fcbar{from{transform:scaleX(1)}to{transform:scaleX(0)}}
#tt .clubidle{justify-content:flex-start;gap:16px;padding-top:6px}
#tt .clubidle .express-hdr{display:flex;flex-direction:column;flex:0 0 auto}
#tt .clubidle .ex-title{font-size:38px;white-space:nowrap}
#tt .clubidle .ex-sub.ct{display:flex;align-items:center;justify-content:center;margin-top:14px;font-weight:400;font-size:20px;line-height:1.4;padding:16px 14px}
#tt .clubidle .tile.coachcard{padding:24px 14px}
#tt .clubidle .tile.coachcard .tlab{font-size:22px;font-weight:400}
#tt .clubidle.vazio,#tt .clubidle.medio{padding-top:38px}
#tt .clubidle.vazio .express-hdr{display:contents}
#tt .clubidle.vazio .ex-title{text-align:center;margin-bottom:auto}
#tt .clubidle.vazio .ex-sub.ct{font-size:31px;line-height:1.35;padding:20px 18px;margin-top:0}
#tt .clubidle.vazio .tile.coachcard{padding:24px 18px;margin-bottom:auto}
#tt .clubidle.vazio .tile.coachcard .tlab{font-size:33px;line-height:1.35}
#tt .clubidle.medio .tile.coachcard,#tt .clubidle.cheio .tile.coachcard{margin-top:auto}
#tt .clubidle.cheio{gap:12px}
#tt .clubidle.cheio .ex-sub.ct{font-size:17px;padding:11px 12px;margin-top:10px;border-radius:16px}
#tt .clubidle.cheio .tile.coachcard{padding:17px 14px;border-radius:16px}
#tt .clubidle.cheio .tile.coachcard .tlab{font-size:20px}
#tt .clubidle .ex-sub.apps{flex-direction:column;background:#7b3ff2;border:2px solid #b9a4ff;color:#fff;font-weight:400;font-size:22px;line-height:1.35;padding:22px 8px;text-wrap:initial}
#tt .clubidle .ex-sub.apps .ln{display:block;white-space:nowrap}
#tt .clubidle.vazio .ex-sub.apps{font-size:25px;padding:30px 8px}
#tt .clubidle.cheio .ex-sub.apps{font-size:17px;padding:12px 8px}
#tt .tile.cpfsoft{background:#3a2c66;border:1px solid #a87fa6;color:#f3dcec;box-shadow:none}
#tt .tile.cpfsoft .tlab b{color:#fff;font-weight:400}
#tt .clubidle .tile.cpfsoft{padding:16px 14px}
#tt .clubidle .tile.cpfsoft .tlab{font-size:19px}
#tt .clubidle.vazio .tile.cpfsoft{padding:18px 14px}
#tt .clubidle.vazio .tile.cpfsoft .tlab{font-size:21px}
#tt .clubidle.cheio .tile.cpfsoft{padding:13px 14px}
#tt .clubidle.cheio .tile.cpfsoft .tlab{font-size:17px}
#tt .clubcard .chip{font-size:12px;padding:5px 8px}
#tt .clubcard .cc-main{overflow:hidden}
#tt .clubcard .cc-pos{min-width:80px;padding:9px 8px}
#tt .clubidle .feed{flex:0 1 auto;margin:0;overflow:hidden;min-height:0}
#tt .clubcard{position:relative;overflow:hidden;flex:0 0 auto;display:flex;align-items:center;gap:14px;text-align:left;background:rgba(34,197,94,.1);border:2px solid rgba(34,197,94,.55);border-radius:20px;padding:16px 16px 18px;animation:pop .4s ease}
#tt .clubcard .cc-main{flex:1 1 auto;min-width:0}
#tt .clubcard .cc-nome{font-size:25px;font-weight:900;line-height:1.15;word-break:break-word}
#tt .clubcard .cc-lib{display:flex;align-items:center;gap:8px;font-size:15px;font-weight:900;letter-spacing:.5px;color:#86efac;margin-top:7px}
#tt .clubcard .cc-ck{width:22px;height:22px;border-radius:50%;background:var(--ok);color:#fff;display:flex;align-items:center;justify-content:center;font-size:13px;flex:0 0 auto}
#tt .clubcard .row{margin-top:9px;gap:6px;flex-wrap:nowrap}
#tt .clubcard .chip{white-space:nowrap}
#tt .clubcard .cc-pos{flex:0 0 auto;text-align:center;background:rgba(34,197,94,.14);border:1px solid rgba(34,197,94,.45);border-radius:14px;padding:9px 12px;min-width:86px}
#tt .clubcard .cc-pos .l{font-size:9px;letter-spacing:1.2px;text-transform:uppercase;color:var(--mut)}
#tt .clubcard .cc-pos .n{font-size:34px;font-weight:900;color:#86efac;line-height:1.05}
#tt .clubcard .cc-pos .pt{font-size:11px;font-weight:800;color:#86efac}
#tt .clubcard .fc-bar{position:absolute;left:0;bottom:0;height:4px;width:100%;background:var(--ok);transform-origin:left;animation:fcbar linear forwards}
#tt .feed.compact{gap:8px}
#tt .feed.compact .clubcard{padding:7px 14px 10px;border-radius:14px}
#tt .feed.compact .cc-nome{font-size:21px}
#tt .feed.compact .cc-lib{display:none}
#tt .feed.compact .row{margin-top:4px}
#tt .feed.compact .chip{font-size:11.5px;padding:4px 7px}
#tt .feed.compact .cc-pos{padding:5px 10px;min-width:70px;display:flex;align-items:baseline;gap:5px;justify-content:center}
#tt .feed.compact .cc-pos .l{display:none}
#tt .feed.compact .cc-pos .n{font-size:25px}
#tt .feed.compact .cc-pos .pt{font-size:10px}
#tt .ex-sub2{font-size:18px;font-weight:700;color:#fcd34d;text-align:center;margin:2px 0 12px}
#tt .modoerro{font-size:16px;font-weight:700;line-height:1.5;color:#fca5a5;background:rgba(239,68,68,.12);border:1px solid rgba(239,68,68,.45);border-radius:16px;padding:14px 18px;max-width:360px;margin:0 0 16px}
#tt .modoerro b{color:#fecaca}
#tt .help{flex:0 0 auto;padding:8px 22px 14px;text-align:center;color:var(--mut);font-size:12px}
`
