'use client'
import { useEffect, useState, useRef, Suspense } from 'react'
import { createClient } from '@/lib/supabase'
import { filtroBuscaClientes } from '@/lib/busca-clientes'
import { gradeExtraDoDia, coachesComFixaSubstituida } from '@/lib/grade'
import { coachesFdsPorHora } from '@/lib/fds-ct'
import { escalaFdsValida } from '@/lib/escala-fds-valida'
import { clienteTemPro, coachesLivresNoHorario } from '@/lib/coach-pro'
import { useAuth } from '@/hooks/useAuth'
import { useUnidade } from '@/hooks/useUnidade'
import { useRouter, useSearchParams } from 'next/navigation'
import { Search, Plus, ChevronRight, X, Check, Calendar, Lock, Unlock, AlertCircle, ShoppingCart, Package, DollarSign, Building2, Trash2, Zap, Gift, CalendarClock, Edit2, Mail, Copy, Clock, Link as LinkIcon, UserPlus, KeyRound, Camera, Upload, Trash, Wifi, WifiOff, Dumbbell, CheckCircle2, Users, GitMerge, Eye, EyeOff } from 'lucide-react'
import UnidadeSelector from '@/components/UnidadeSelector'
import { numerarTreinosDoMes, PLANOS_SEM_TETO, poolReservaClub } from '@/lib/treinos-numero'
import { CAMPANHA_SUMMER, ERRO_LIMITE_POR_CLIENTE } from '@/lib/summer'
import { CLUB_EXTRA_PRODUTO_ID } from '@/lib/clubExtra'

const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

const IDFACE_IP = '192.168.15.129'
const IDFACE_USER = 'admin'
const IDFACE_PASS = 'admin'

function dataLocalStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
}

const statusConfig: Record<string, { label: string; color: string }> = {
  agendado:   { label: 'Agendado',   color: 'bg-blue-100 text-blue-700' },
  confirmado: { label: 'Confirmado', color: 'bg-green-100 text-green-700' },
  realizado:  { label: 'Realizado',  color: 'bg-gray-100 text-gray-600' },
  cancelado:  { label: 'Cancelado',  color: 'bg-red-100 text-red-600' },
  falta:      { label: 'Falta',      color: 'bg-orange-100 text-orange-700' },
  reservado:  { label: 'Reservado',  color: 'bg-blue-100 text-blue-700' },
  presente:   { label: 'Presente',   color: 'bg-green-100 text-green-700' },
}

function origemReserva(via?: string | null): { label: string; cls: string } | null {
  if (!via) return null
  const map: Record<string, { label: string; cls: string }> = {
    cliente:   { label: 'Cliente',   cls: 'bg-gray-100 text-gray-600' },
    recepcao:  { label: 'Recepção',  cls: 'bg-blue-100 text-blue-700' },
    admin:     { label: 'Admin',     cls: 'bg-primary-100 text-primary-700' },
    whatsapp:  { label: 'WhatsApp',  cls: 'bg-green-100 text-green-700' },
    wellhub:   { label: 'Wellhub',   cls: 'bg-purple-100 text-purple-700' },
    totalpass: { label: 'TotalPass', cls: 'bg-orange-100 text-orange-700' },
  }
  return map[via] || { label: via, cls: 'bg-gray-100 text-gray-600' }
}
function reservadoEm(ts?: string | null): string | null {
  if (!ts) return null
  const d = new Date(ts)
  return `${d.toLocaleDateString('pt-BR')} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
}
// Chip do e-mail de confirmação da reserva (emails_enviados + webhook do Resend).
function EmailReservaChip({ e }: { e?: any }) {
  if (!e) return null
  const map: Record<string, { label: string; cls: string }> = {
    enviado:   { label: 'e-mail enviado',   cls: 'bg-gray-100 text-gray-600' },
    entregue:  { label: 'e-mail entregue',  cls: 'bg-green-100 text-green-700' },
    atrasado:  { label: 'e-mail atrasado',  cls: 'bg-amber-100 text-amber-700' },
    devolvido: { label: 'e-mail devolvido', cls: 'bg-red-100 text-red-600' },
    spam:      { label: 'e-mail como spam', cls: 'bg-red-100 text-red-600' },
    erro:      { label: 'e-mail falhou',    cls: 'bg-red-100 text-red-600' },
  }
  const m = map[e.status] || { label: `e-mail ${e.status}`, cls: 'bg-gray-100 text-gray-600' }
  const quando = reservadoEm(e.entregue_em || e.enviado_em)
  return (
    <span title={`${e.email}${quando ? ` · ${quando}` : ''}${e.erro ? ` · ${e.erro}` : ''}`} className={`px-1.5 py-0.5 rounded-full ${m.cls}`}>
      ✉ {m.label}{quando ? ` ${quando}` : ''}
    </span>
  )
}
function tipoAulaLabel(t?: string | null): string {
  if (t === 'lift')              return 'Lift'
  if (t === 'lift_for_girls')    return 'Lift for Girls'
  if (t === 'running_funcional') return 'Running + Funcional'
  if (t === 'treino_hibrido')    return 'Running & Hybrid'
  return t || ''
}

function creditoLabel(key?: string | null): { label: string; icon: string } {
  const k = key || ''
  const lower = k.toLowerCase()
  if (!k) return { label: '', icon: '' }
  if (lower === 'avulso_importado') return { label: 'Crédito Avulso · Club e CT', icon: '🎟️' }
  let tipo = '', icon = '🏋️', slug = ''
  if (lower.startsWith('coach_ct_pro'))      { tipo = 'Coach CT Pro'; icon = '🏆'; slug = k.substring('coach_ct_pro_'.length) }
  else if (lower.startsWith('wellhub'))      { tipo = 'Wellhub';   icon = '💜'; slug = k.split('_').slice(1).join('_') }
  else if (lower.startsWith('totalpass'))    { tipo = 'TotalPass'; icon = '🔵'; slug = k.split('_').slice(1).join('_') }
  else if (lower.startsWith('avulso') || lower.startsWith('credito')) { tipo = 'Crédito Avulso'; icon = '🎟️'; slug = k.split('_').slice(1).join('_') }
  else return { label: k, icon: '🏋️' }
  const nomeUnidade: Record<string, string> = { just_ct: 'Just CT', just_club_vila_olimpia: 'Vila Olímpia', just_club_pinheiros: 'Pinheiros' }
  const u = nomeUnidade[slug] || slug.replace(/_/g, ' ')
  return { label: u ? `${tipo} — ${u}` : tipo, icon }
}

const FORMAS_PAGAMENTO = [
  { key: 'pix', label: 'PIX' },
  { key: 'cartao_credito', label: 'Cartão de crédito' },
  { key: 'cartao_debito', label: 'Cartão de débito' },
  { key: 'dinheiro', label: 'Dinheiro' },
  { key: 'cortesia', label: 'Cortesia' },
]

function formatarBR(data: string | Date) {
  const d = typeof data === 'string' ? new Date(data + 'T12:00:00') : data
  return d.toLocaleDateString('pt-BR')
}

function validarEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
}

async function idfaceLogin(): Promise<string | null> {
  try {
    const res = await fetch(`http://${IDFACE_IP}/login.fcgi`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ login: IDFACE_USER, password: IDFACE_PASS }),
    })
    const data = await res.json()
    return data?.session || null
  } catch (e) { console.error('iDFace login error:', e); return null }
}

async function idfaceBuscarUserId(session: string, cpf: string): Promise<number | null> {
  try {
    const res = await fetch(`http://${IDFACE_IP}/load_objects.fcgi?session=${session}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ object: 'users', where: { users: { registration: cpf } } }),
    })
    const data = await res.json()
    if (data?.users && data.users.length > 0) return data.users[0].id as number
    return null
  } catch (e) { console.error('iDFace buscar user error:', e); return null }
}

async function idfaceCriarUser(session: string, cpf: string, nome: string): Promise<number | null> {
  try {
    const res = await fetch(`http://${IDFACE_IP}/create_objects.fcgi?session=${session}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ object: 'users', values: [{ registration: cpf, name: nome }] }),
    })
    const data = await res.json()
    if (data?.ids && data.ids.length > 0) return data.ids[0] as number
    return null
  } catch (e) { console.error('iDFace criar user error:', e); return null }
}

async function idfaceAtualizarUser(session: string, userId: number, nome: string): Promise<boolean> {
  try {
    const res = await fetch(`http://${IDFACE_IP}/modify_objects.fcgi?session=${session}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ object: 'users', values: { name: nome }, where: { users: { id: userId } } }),
    })
    const data = await res.json()
    return data?.changes >= 0
  } catch (e) { console.error('iDFace atualizar user error:', e); return false }
}

async function idfaceUploadFoto(session: string, userId: number, fotoBlob: Blob): Promise<{ ok: boolean; erro?: string }> {
  try {
    const timestamp = Math.floor(Date.now() / 1000)
    const url = `http://${IDFACE_IP}/user_set_image.fcgi?user_id=${userId}&timestamp=${timestamp}&match=0&session=${session}`
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: fotoBlob })
    const data = await res.json()
    if (data?.success === true) return { ok: true }
    return { ok: false, erro: data?.errors?.[0]?.message || 'Erro desconhecido' }
  } catch (e: any) { return { ok: false, erro: e?.message || 'Erro de conexão' } }
}

async function idfaceRemoverUser(session: string, cpf: string): Promise<boolean> {
  try {
    const res = await fetch(`http://${IDFACE_IP}/destroy_objects.fcgi?session=${session}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ object: 'users', where: { users: { registration: cpf } } }),
    })
    const data = await res.json()
    return data?.changes >= 0
  } catch (e) { console.error('iDFace remove user error:', e); return false }
}

async function sincronizarIdFace(cpf: string, nome: string, fotoBlob: Blob): Promise<{ ok: boolean; erro?: string }> {
  const session = await idfaceLogin()
  if (!session) return { ok: false, erro: 'Não foi possível conectar ao iDFace.' }
  let userId = await idfaceBuscarUserId(session, cpf)
  if (!userId) {
    userId = await idfaceCriarUser(session, cpf, nome)
    if (!userId) return { ok: false, erro: 'Erro ao criar usuário no iDFace.' }
  } else {
    await idfaceAtualizarUser(session, userId, nome)
  }
  return await idfaceUploadFoto(session, userId, fotoBlob)
}

function AdminClientesPageInner() {
  const { perfil, loading } = useAuth()
  const { unidadeAtiva, unidadesPermitidas, temMultiplasUnidades, loading: loadingUnidade } = useUnidade()
  const router = useRouter()
  const searchParams = useSearchParams()
  const supabase = createClient()

  const [busca, setBusca] = useState('')
  const [clientes, setClientes] = useState<any[]>([])
  const [loadingClientes, setLoadingClientes] = useState(false)
  const [clienteSel, setClienteSel] = useState<any>(null)
  const [aba, setAba] = useState<'dados' | 'planos' | 'agendamentos' | 'historico' | 'vendas' | 'agendar'>('dados')

  const [editando, setEditando] = useState(false)
  const [form, setForm] = useState<any>({})
  const [erroEdicao, setErroEdicao] = useState('')
  const [dupCliente, setDupCliente] = useState<any>(null)
  const [modalUnificar, setModalUnificar] = useState(false)
  const [unificando, setUnificando] = useState(false)
  const [erroUnificar, setErroUnificar] = useState('')
  const [resultadoUnificar, setResultadoUnificar] = useState<any>(null)
  const [salvando, setSalvando] = useState(false)

  const [historico, setHistorico] = useState<any[]>([])
  const [clubReservas, setClubReservas] = useState<any[]>([])
  const [acessosWalkin, setAcessosWalkin] = useState<any[]>([])
  const [emailsReserva, setEmailsReserva] = useState<Record<string, any>>({})
  const [saldoMes, setSaldoMes] = useState<Record<string, any>>({})
  const [vendas, setVendas] = useState<any[]>([])
  const [planosCliente, setPlanosCliente] = useState<any[]>([])
  const [usoPro, setUsoPro] = useState<Record<string, number>>({})
  // Reservas feitas com cada plano de app (Wellhub/TotalPass/PRO), carregadas ao abrir o card.
  const [reservasPlano, setReservasPlano] = useState<Record<string, any[] | 'carregando'>>({})
  const [reservasPlanoAberto, setReservasPlanoAberto] = useState<Record<string, boolean>>({})
  const [planosDisponiveis, setPlanosDisponiveis] = useState<any[]>([])
  const [todasUnidades, setTodasUnidades] = useState<any[]>([])

  const [diaSel, setDiaSel] = useState(0)
  const [semanaOffset, setSemanaOffset] = useState(0)
  const [horariosSel, setHorariosSel] = useState<any[]>([])

  const [modalSlot, setModalSlot] = useState<{ hora: string; data: string } | null>(null)
  const [tipoCredito, setTipoCredito] = useState('')
  // Cliente PRO (Coach CT Pro / App PRO): escolhe o coach depois do dia e horário.
  const [modalPro, setModalPro] = useState(false)
  const [coachesModal, setCoachesModal] = useState<{ id: string; nome: string }[]>([])
  const [coachEscolhido, setCoachEscolhido] = useState('')
  const [agendando, setAgendando] = useState(false)
  const [erroModal, setErroModal] = useState('')

  const [novoCliente, setNovoCliente] = useState(false)
  const [formNovo, setFormNovo] = useState({ nome: '', email: '', telefone: '', cpf: '' })
  const [criando, setCriando] = useState(false)
  const [erroCriar, setErroCriar] = useState('')
  const [modalAcessoCriado, setModalAcessoCriado] = useState<{ email: string; senha?: string; sucessoEmail: boolean } | null>(null)

  const [criandoAcesso, setCriandoAcesso] = useState(false)
  const [erroCriarAcesso, setErroCriarAcesso] = useState('')

  // ── Gerar senha provisória ──
  const [modalSenhaProvisoria, setModalSenhaProvisoria] = useState<{ nome: string; email: string | null; senha: string; acao: string } | null>(null)
  const [gerandoSenha, setGerandoSenha] = useState(false)
  const [erroGerarSenha, setErroGerarSenha] = useState('')
  const [senhaCopiada, setSenhaCopiada] = useState(false)

  const [modalVenda, setModalVenda] = useState(false)
  const [produtosDisp, setProdutosDisp] = useState<any[]>([])
  const [formVenda, setFormVenda] = useState({
    produto_id: '', quantidade: 1, valor_unitario: 0,
    desconto_percentual: 0, forma_pagamento: 'pix', observacao: '',
    unidade_faturamento_id: '',
  })
  const [vendendo, setVendendo] = useState(false)
  const [erroVenda, setErroVenda] = useState('')
  // ── Tela de venda finalizada + atalho walk-in (só credito_treino no CT) ──
  const [vendaSucesso, setVendaSucesso] = useState<{ cliente_id: string; cliente_nome: string; nome_produto: string | null; walkin: boolean } | null>(null)
  const [entradaStatus, setEntradaStatus] = useState<'idle' | 'registrando' | 'ok' | 'erro'>('idle')
  const [entradaErro, setEntradaErro] = useState('')

  const [modalAtivarPlano, setModalAtivarPlano] = useState<any>(null)
  const [salvandoPlano, setSalvandoPlano] = useState(false)
  const [erroAtivacao, setErroAtivacao] = useState('')

  const [modalLinkAceite, setModalLinkAceite] = useState<{ link: string; plano: any; cpId: string } | null>(null)
  const [copiado, setCopiado] = useState(false)
  const [enviandoEmail, setEnviandoEmail] = useState(false)
  const [emailEnviado, setEmailEnviado] = useState(false)
  const [erroEmail, setErroEmail] = useState('')

  const [cancelandoId, setCancelandoId] = useState<string | null>(null)

  const [modalVencimento, setModalVencimento] = useState<any>(null)
  const [novoVencimento, setNovoVencimento] = useState('')
  const [ajustandoVencimento, setAjustandoVencimento] = useState(false)
  const [erroVencimento, setErroVencimento] = useState('')

  const [avulsosPacotes, setAvulsosPacotes] = useState<any[]>([])
  const [modalValidadeAvulso, setModalValidadeAvulso] = useState<any>(null)
  const [novaValidadeAvulso, setNovaValidadeAvulso] = useState('')
  const [salvandoAvulso, setSalvandoAvulso] = useState(false)
  const [cancelandoAvulso, setCancelandoAvulso] = useState(false)
  const [erroAvulso, setErroAvulso] = useState('')
  const [mostrarAtivar, setMostrarAtivar] = useState(false)

  const [fotoUrl, setFotoUrl] = useState<string | null>(null)

  const [acessoBloqueado, setAcessoBloqueado] = useState(false)
  const [salvandoBloqueio, setSalvandoBloqueio] = useState(false)
  const [salvandoAcompanhar, setSalvandoAcompanhar] = useState(false)
  const [salvandoAgendamentoCt, setSalvandoAgendamentoCt] = useState(false)
  const [modalFoto, setModalFoto] = useState(false)
  const [streamCam, setStreamCam] = useState<MediaStream | null>(null)
  const [fotoCapturada, setFotoCapturada] = useState<string | null>(null)
  const [salvandoFoto, setSalvandoFoto] = useState(false)
  const [erroFoto, setErroFoto] = useState('')
  const [statusSync, setStatusSync] = useState<'idle' | 'syncing' | 'success' | 'error'>('idle')
  const [erroSync, setErroSync] = useState('')
  const [resincronizando, setResincronizando] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (loading) return
    if (!perfil) { router.push('/'); return }
    if ((perfil.role as any) !== 'admin') { router.push('/'); return }
  }, [loading, perfil])

  useEffect(() => {
    if (!perfil) return
    if (busca.trim().length >= 2) buscarClientes()
    else setClientes([])
  }, [busca])

  useEffect(() => { if (perfil) carregarUnidadesEPlanos() }, [perfil])

  // Abre um cliente direto pela URL (?id=...) — usado pelos links de nome nas listas de reserva
  useEffect(() => {
    const id = searchParams.get('id')
    if (perfil && id && id !== clienteSel?.id) abrirClientePorId(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [perfil, searchParams])

  async function abrirClientePorId(id: string) {
    const { data } = await supabase.from('clientes').select('*').eq('id', id).maybeSingle()
    if (data) { setBusca(data.nome || ''); await abrirCliente(data) }
  }

  async function carregarUnidadesEPlanos() {
    const [{ data: unidades }, { data: planos }] = await Promise.all([
      supabase.from('unidades').select('*').eq('ativo', true).order('nome'),
      supabase.from('planos_disponiveis').select('*').eq('ativo', true),
    ])
    setTodasUnidades(unidades || [])
    setPlanosDisponiveis(planos || [])
  }

  async function buscarClientes() {
    setLoadingClientes(true)
    const { data } = await supabase.from('clientes').select('*')
      .or(filtroBuscaClientes(busca))
      .order('nome').limit(20)
    setClientes(data || [])
    setLoadingClientes(false)
  }

  async function abrirCliente(cliente: any) {
    // Fixa o cliente na URL (?id=...) para que o F5 dentro do perfil recarregue
    // a mesma pessoa em vez de voltar pra busca vazia. replace = não polui o
    // histórico do navegador. Só troca se mudou, pra não disparar o efeito à toa.
    if (cliente?.id && searchParams.get('id') !== cliente.id) {
      router.replace(`/admin/clientes?id=${cliente.id}`, { scroll: false })
    }
    setClienteSel(cliente); setForm({ ...cliente }); setEditando(false); setAba('dados')
    setErroEdicao(''); setDupCliente(null)
    setHistorico([]); setClubReservas([]); setAcessosWalkin([]); setEmailsReserva({}); setVendas([]); setModalSlot(null); setTipoCredito('')
    setErroCriarAcesso(''); setFotoUrl(null); setStatusSync('idle'); setErroSync(''); setAcessoBloqueado(false)
    await Promise.all([
      carregarSaldo(cliente.id), carregarHistorico(cliente.id), carregarClubReservas(cliente.id),
      carregarAcessosWalkin(cliente.id), carregarEmailsReserva(cliente.id),
      carregarVendas(cliente.id), carregarPlanosCliente(cliente.id), carregarFotoUrl(cliente),
      carregarAvulsos(cliente.id), carregarBloqueioAcesso(cliente),
    ])
  }

  async function carregarBloqueioAcesso(cliente: any) {
    if (!cliente?.user_id) { setAcessoBloqueado(false); return }
    const { data } = await supabase.from('perfis').select('bloqueado').eq('id', cliente.user_id).maybeSingle()
    setAcessoBloqueado(!!data?.bloqueado)
  }

  async function toggleBloqueioAcesso() {
    if (!clienteSel?.user_id) return
    const novo = !acessoBloqueado
    if (novo && !confirm(`Bloquear o acesso de ${clienteSel.nome}? O cliente não conseguirá entrar no sistema.`)) return
    setSalvandoBloqueio(true)
    const { error } = await supabase.from('perfis').update({ bloqueado: novo }).eq('id', clienteSel.user_id)
    setSalvandoBloqueio(false)
    if (error) { alert('Erro ao atualizar o bloqueio: ' + error.message); return }
    setAcessoBloqueado(novo)
  }

  async function carregarFotoUrl(cliente: any) {
    if (!cliente?.foto_url) { setFotoUrl(null); return }
    try {
      const { data, error } = await supabase.storage.from('fotos-clientes').createSignedUrl(cliente.foto_url, 3600)
      if (error || !data?.signedUrl) { setFotoUrl(null); return }
      setFotoUrl(data.signedUrl)
    } catch { setFotoUrl(null) }
  }

  async function carregarSaldo(clienteId: string) {
    const agora = new Date()
    const { data } = await supabase.rpc('saldo_creditos_cliente', {
      p_cliente_id: clienteId, p_mes: agora.getMonth() + 1, p_ano: agora.getFullYear(), p_unidade_id: null,
    })
    setSaldoMes(data || {})
  }

  async function carregarHistorico(clienteId: string) {
    const { data } = await supabase.from('agendamentos').select('*, unidades(nome)')
      .eq('cliente_id', clienteId).order('data', { ascending: false }).limit(50)
    setHistorico(data || [])
  }

  async function carregarClubReservas(clienteId: string) {
    const { data } = await supabase.from('club_reservas')
      .select('*, creditos_avulsos(observacao), club_ocorrencias(id, data, club_aulas(tipo, horario, unidade_id, unidades(nome)))')
      .eq('cliente_id', clienteId)
      .order('created_at', { ascending: false })
      .limit(50)
    setClubReservas(data || [])
  }

  async function carregarEmailsReserva(clienteId: string) {
    // Último e-mail de confirmação por agendamento (CT) / reserva (Club).
    const { data } = await supabase.from('emails_enviados')
      .select('agendamento_id, club_reserva_id, email, status, erro, enviado_em, entregue_em')
      .eq('cliente_id', clienteId).eq('tipo', 'reserva_confirmada')
      .order('enviado_em', { ascending: true }).limit(200)
    const mapa: Record<string, any> = {}
    for (const e of data || []) {
      const ref = e.agendamento_id || e.club_reserva_id
      if (ref) mapa[ref] = e
    }
    setEmailsReserva(mapa)
  }

  async function carregarAcessosWalkin(clienteId: string) {
    // Walk-ins de musculação livre no CT. Não geram agendamento nem reserva de
    // Club — vivem só aqui — então precisam ser lidos à parte pro histórico.
    const { data } = await supabase.from('acessos_livres_ct')
      .select('id, data, unidade_id, criado_em, creditos_avulsos(observacao)')
      .eq('cliente_id', clienteId)
      .is('cancelado_em', null)
      .order('data', { ascending: false })
      .limit(50)
    setAcessosWalkin(data || [])
  }

  async function carregarVendas(clienteId: string) {
    const { data } = await supabase.from('vendas')
      .select('*, produtos(nome, tipo, subtipo), perfis:vendido_por(nome), unidades(nome)')
      .eq('cliente_id', clienteId).order('vendido_em', { ascending: false }).limit(50)
    setVendas(data || [])
  }

  async function carregarPlanosCliente(clienteId: string) {
    const { data } = await supabase.from('cliente_planos').select(`
      id, ativo, contrato_aceito_em, inicio, fim, contar_desde, produto_id, venda_id,
      aceite_pendente, token_aceite, token_expira_em,
      planos_disponiveis(id, nome, tipo, creditos_mes, total_creditos, unidade_id, unidades(id, nome, tipo)),
      produtos(id, nome, subtipo, unidade_id, unidades(id, nome, tipo), dias_validade)
    `).eq('cliente_id', clienteId).order('contrato_aceito_em', { ascending: false })
    setPlanosCliente(data || [])
    setReservasPlano({})
    setReservasPlanoAberto({})

    // Uso do PRO: mesma conta da RPC app_pro_oferta — reservas coach_ct_pro_* da unidade
    // entre início e fim, menos canceladas (falta conta), a partir de contar_desde.
    const uso: Record<string, number> = {}
    for (const cp of (data || []) as any[]) {
      const pd = cp.planos_disponiveis
      if (!cp.ativo || pd?.tipo !== 'coach_ct_pro' || !pd.total_creditos || !cp.inicio || !cp.fim) continue
      let q = supabase.from('agendamentos').select('id', { count: 'exact', head: true })
        .eq('cliente_id', clienteId).eq('unidade_id', pd.unidade_id).like('tipo_credito', 'coach_ct_pro_%')
        .gte('data', cp.inicio).lte('data', cp.fim).neq('status', 'cancelado')
      if (cp.contar_desde) q = q.gte('criado_em', cp.contar_desde)
      const { count } = await q
      uso[cp.id] = count || 0
    }
    setUsoPro(uso)
  }

  // A reserva grava tipo_credito = "<tipo do plano>_<slug da unidade>" (ou "<tipo>_app"
  // quando veio do app do parceiro), então o plano casa pelo prefixo + unidade.
  // CT vive em agendamentos, Club em club_reservas. Canceladas ficam de fora; falta conta.
  async function alternarReservasPlano(cp: any) {
    const aberto = !reservasPlanoAberto[cp.id]
    setReservasPlanoAberto(prev => ({ ...prev, [cp.id]: aberto }))
    if (!aberto || reservasPlano[cp.id] || !clienteSel) return
    const pd = cp.planos_disponiveis
    const unidade = pd?.unidades
    if (!pd?.tipo || !pd.unidade_id) { setReservasPlano(prev => ({ ...prev, [cp.id]: [] })); return }
    setReservasPlano(prev => ({ ...prev, [cp.id]: 'carregando' }))
    const prefixo = `${pd.tipo}_%`
    const desde = pd.tipo === 'coach_ct_pro' ? cp.inicio : null
    const ate = pd.tipo === 'coach_ct_pro' ? cp.fim : null
    let lista: any[] = []
    if (unidade?.tipo === 'ct') {
      let q = supabase.from('agendamentos').select('id, data, horario, status, coaches(nome)')
        .eq('cliente_id', clienteSel.id).eq('unidade_id', pd.unidade_id).like('tipo_credito', prefixo)
        .neq('status', 'cancelado').order('data', { ascending: false }).order('horario', { ascending: false }).limit(300)
      if (desde) q = q.gte('data', desde)
      if (ate) q = q.lte('data', ate)
      const { data } = await q
      lista = (data || []).map((a: any) => ({ id: a.id, data: a.data, horario: a.horario, status: a.status, detalhe: a.coaches?.nome || null }))
    } else {
      const { data } = await supabase.from('club_reservas')
        .select('id, status, club_ocorrencias!inner(data, club_aulas!inner(tipo, horario, unidade_id))')
        .eq('cliente_id', clienteSel.id).eq('club_ocorrencias.club_aulas.unidade_id', pd.unidade_id).like('tipo_credito', prefixo)
        .neq('status', 'cancelado').order('created_at', { ascending: false }).limit(300)
      lista = (data || []).map((r: any) => ({
        id: r.id, data: r.club_ocorrencias?.data, horario: r.club_ocorrencias?.club_aulas?.horario,
        status: r.status, detalhe: r.club_ocorrencias?.club_aulas?.tipo || null,
      }))
      if (desde) lista = lista.filter(r => (r.data || '') >= desde)
      if (ate) lista = lista.filter(r => (r.data || '') <= ate)
      lista.sort((a, b) => `${b.data} ${b.horario}`.localeCompare(`${a.data} ${a.horario}`))
    }
    setReservasPlano(prev => ({ ...prev, [cp.id]: lista }))
  }

  async function carregarAvulsos(clienteId: string) {
    const { data } = await supabase.from('creditos_avulsos')
      .select('id, tipo, unidade_id, usado, validade, observacao, unidades(nome, tipo)')
      .eq('cliente_id', clienteId)
    const linhas = data || []

    // Reservas ativas que consumiram esses créditos (vínculo display-only credito_avulso_id).
    // O abatimento do saldo continua sendo o do RPC; aqui só refletimos o consumo por pacote.
    const ids = linhas.map((c: any) => c.id)
    const reservasPorCredito: Record<string, any[]> = {}
    if (ids.length > 0) {
      const { data: rs } = await supabase.from('club_reservas')
        .select('id, credito_avulso_id, status, club_ocorrencias(data, club_aulas(tipo, horario, unidades(nome)))')
        .in('credito_avulso_id', ids)
        .neq('status', 'cancelado')
      for (const r of (rs || [])) {
        const cid = (r as any).credito_avulso_id
        if (!cid) continue
        ;(reservasPorCredito[cid] ||= []).push(r)
      }
    }

    const hoje = dataLocalStr(new Date())
    const grupos: Record<string, any> = {}
    for (const c of linhas) {
      const chave = `${c.observacao || ''}|${c.validade || ''}|${c.unidade_id || 'global'}|${c.tipo || ''}`
      if (!grupos[chave]) {
        grupos[chave] = {
          chave,
          observacao: c.observacao ?? null,
          validade: c.validade ?? null,
          unidade_id: c.unidade_id ?? null,
          tipo: c.tipo ?? null,
          unidade_nome: (c.unidades as any)?.nome ?? null,
          unidade_tipo: (c.unidades as any)?.tipo ?? null,
          total: 0, usados: 0, disponiveis: 0, reservas: [] as any[],
        }
      }
      grupos[chave].total++
      // A fonte de verdade do débito é a coluna `usado` — setada por qualquer
      // consumo (reserva de Club OU walk-in do CT em acessos_livres_ct). O vínculo
      // de club_reservas é só para exibir QUAL reserva consumiu; se contarmos
      // usados por ele, walk-ins do CT somem e o pacote aparece cheio (bug).
      const links = reservasPorCredito[c.id]
      if (links && links.length > 0) grupos[chave].reservas.push(...links)
      if (c.usado) {
        grupos[chave].usados++
      } else if ((c.validade || '') >= hoje) {
        grupos[chave].disponiveis++
      }
      // crédito vencido e não consumido: não conta como disponível nem usado
    }
    const lista = Object.values(grupos).sort((a: any, b: any) => (a.validade || '').localeCompare(b.validade || ''))
    setAvulsosPacotes(lista)
  }

  async function recarregarClienteSel() {
    if (!clienteSel) return
    const { data } = await supabase.from('clientes').select('*').eq('id', clienteSel.id).maybeSingle()
    if (data) { setClienteSel(data); await carregarFotoUrl(data) }
  }

  const CAMPOS_DUP = 'id, nome, email, telefone, cpf, criado_em, user_id, wellhub_id, totalpass_id'

  async function salvarEdicao() { await salvarCliente(form) }

  async function salvarCliente(valores: any) {
    setSalvando(true); setErroEdicao(''); setDupCliente(null)
    const cpfLimpo = (valores.cpf || '').replace(/\D/g, '')
    const emailLimpo = (valores.email || '').trim().toLowerCase()

    if (cpfLimpo && cpfLimpo.length !== 11) {
      setErroEdicao('CPF inválido. Digite os 11 dígitos.'); setSalvando(false); return
    }
    if (cpfLimpo) {
      const { data: donoCpf } = await supabase.from('clientes').select(CAMPOS_DUP)
        .eq('cpf', cpfLimpo).neq('id', clienteSel.id).maybeSingle()
      if (donoCpf) {
        setErroEdicao(`Este CPF já está no cadastro de ${donoCpf.nome} — é um cadastro duplicado.`)
        setDupCliente({ ...donoCpf, motivo: 'CPF' })
        setSalvando(false); return
      }
    }
    if (emailLimpo) {
      const { data: donoEmail } = await supabase.from('clientes').select(CAMPOS_DUP)
        .ilike('email', emailLimpo).neq('id', clienteSel.id).maybeSingle()
      if (donoEmail) {
        setErroEdicao(`Este email já está no cadastro de ${donoEmail.nome} — é um cadastro duplicado.`)
        setDupCliente({ ...donoEmail, motivo: 'email' })
        setSalvando(false); return
      }
    }

    const { data, error } = await supabase.from('clientes').update({
      nome: valores.nome, email: emailLimpo || null, telefone: valores.telefone, cpf: cpfLimpo || null,
    }).eq('id', clienteSel.id).select().maybeSingle()

    if (error) {
      setErroEdicao('Não foi possível salvar: ' + error.message); setSalvando(false); return
    }
    if (!data) {
      setErroEdicao('Nada foi salvo — o cadastro não foi encontrado ou seu acesso não permite alterá-lo. Avise o suporte.')
      setSalvando(false); return
    }
    setClienteSel(data); setForm({ ...data }); setEditando(false)
    await carregarSaldo(data.id); buscarClientes()
    setSalvando(false)
  }

  // Une o cadastro duplicado ao que está aberto: move todo o histórico, apaga o
  // duplicado e já salva a edição que estava travada pelo conflito.
  async function unificarCadastros() {
    if (!dupCliente || !clienteSel) return
    setUnificando(true); setErroUnificar('')
    try {
      const { data: sessao } = await supabase.auth.getSession()
      const token = sessao?.session?.access_token
      if (!token) { setErroUnificar('Sessão expirada. Recarregue a página e entre novamente.'); return }

      const res = await fetch('/api/admin/unificar-clientes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ manter_id: clienteSel.id, remover_id: dupCliente.id }),
      })
      const result = await res.json()
      if (!res.ok) { setErroUnificar(result.error || 'Não foi possível unificar os cadastros.'); return }

      // O que o usuário digitou continua valendo; o resto vem do cadastro já unificado
      const unificado = result.cliente || clienteSel
      const valores = { ...unificado }
      for (const k of ['nome', 'email', 'telefone', 'cpf']) {
        if ((form[k] || '').toString().trim()) valores[k] = form[k]
      }
      setClienteSel(unificado); setForm(valores)
      setDupCliente(null); setModalUnificar(false)
      setResultadoUnificar(result)
      await salvarCliente(valores)
    } catch (e: any) {
      setErroUnificar('Erro: ' + (e?.message || 'desconhecido'))
    } finally {
      setUnificando(false)
    }
  }

  async function desbloquear() {
    if (!confirm('Desbloquear este cliente?')) return
    // Marca faltas como dispensadas — impede o cron de re-bloquear
    await supabase.from('agendamentos').update({ dispensado: true }).eq('cliente_id', clienteSel.id).eq('status', 'falta')
    await supabase.from('club_reservas').update({ dispensado: true }).eq('cliente_id', clienteSel.id).eq('status', 'falta')
    // Cancela cobranças pendentes
    await supabase.from('cobrancas_pendentes').update({ status: 'cancelado' }).eq('cliente_id', clienteSel.id).eq('status', 'pendente')
    // Desbloqueia o cliente
    await supabase.from('clientes').update({ bloqueado: false, motivo_bloqueio: null }).eq('id', clienteSel.id)
    setClienteSel({ ...clienteSel, bloqueado: false, motivo_bloqueio: null })
  }

  // Liga/desliga o acompanhamento do cliente. Só marca uma flag — o card
  // "Clientes em acompanhamento" do dashboard lê isso e mostra a próxima aula.
  async function toggleAcompanhar() {
    if (!clienteSel) return
    const ligar = !clienteSel.acompanhar
    let nota = clienteSel.acompanhar_nota || null
    if (ligar) {
      const digitada = prompt('Motivo do acompanhamento (opcional):', nota || '')
      if (digitada === null) return // cancelou
      nota = digitada.trim() || null
    }
    setSalvandoAcompanhar(true)
    const patch = ligar
      ? { acompanhar: true, acompanhar_nota: nota, acompanhar_desde: new Date().toISOString() }
      : { acompanhar: false, acompanhar_nota: null, acompanhar_desde: null }
    const { error } = await supabase.from('clientes').update(patch).eq('id', clienteSel.id)
    setSalvandoAcompanhar(false)
    if (error) { alert('Erro ao salvar: ' + error.message); return }
    setClienteSel({ ...clienteSel, ...patch })
  }

  // Bloqueio de agendamento do Coach CT (só admin — esta página já é só admin).
  // Não é o bloqueio de acesso: o cliente continua entrando, treinando no Club e
  // comprando. Ao ligar, as reservas FUTURAS do CT são canceladas (a vaga volta
  // pro quadro e a fila é promovida pelo trigger de sempre).
  async function toggleAgendamentoCt() {
    if (!clienteSel) return
    const ligar = !clienteSel.agendamento_ct_bloqueado
    if (ligar && !confirm('Bloquear os agendamentos do Coach CT e cancelar as reservas futuras deste cliente?')) return
    setSalvandoAgendamentoCt(true)
    const patch = ligar
      ? { agendamento_ct_bloqueado: true, agendamento_ct_bloqueado_em: new Date().toISOString(), agendamento_ct_bloqueado_por: perfil?.id || null }
      : { agendamento_ct_bloqueado: false, agendamento_ct_bloqueado_em: null, agendamento_ct_bloqueado_por: null }
    const { error } = await supabase.from('clientes').update(patch).eq('id', clienteSel.id)
    if (error) { setSalvandoAgendamentoCt(false); alert('Erro ao salvar: ' + error.message); return }
    if (ligar) {
      const hoje = new Date().toISOString().slice(0, 10)
      await supabase.from('agendamentos')
        .update({ status: 'cancelado', cancelado_em: new Date().toISOString(), motivo_cancelamento: 'Agendamentos bloqueados pelo admin' })
        .eq('cliente_id', clienteSel.id).gte('data', hoje).in('status', ['agendado', 'confirmado'])
    }
    setSalvandoAgendamentoCt(false)
    setClienteSel({ ...clienteSel, ...patch })
  }

  async function abrirModalFoto() {
    setErroFoto(''); setFotoCapturada(null); setModalFoto(true)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false })
      setStreamCam(stream)
      setTimeout(() => { if (videoRef.current) { videoRef.current.srcObject = stream; videoRef.current.play().catch(() => {}) } }, 100)
    } catch (e: any) { setErroFoto('Não foi possível acessar a webcam: ' + (e?.message || 'permissão negada')) }
  }

  function fecharModalFoto() {
    if (streamCam) { streamCam.getTracks().forEach(t => t.stop()); setStreamCam(null) }
    setModalFoto(false); setFotoCapturada(null); setErroFoto('')
  }

  function capturarFoto() {
    if (!videoRef.current || !canvasRef.current) return
    const video = videoRef.current; const canvas = canvasRef.current
    canvas.width = video.videoWidth; canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d'); if (!ctx) return
    ctx.drawImage(video, 0, 0)
    setFotoCapturada(canvas.toDataURL('image/jpeg', 0.85))
  }

  function descartarCaptura() { setFotoCapturada(null) }
  function clicarUpload() { fileInputRef.current?.click() }

  async function processarArquivoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; if (!file) return
    if (!['image/jpeg', 'image/png'].includes(file.type)) { setErroFoto('Apenas imagens JPEG ou PNG são aceitas.'); return }
    if (file.size > 2 * 1024 * 1024) { setErroFoto('Imagem muito grande. Tamanho máximo: 2 MB.'); return }
    const reader = new FileReader()
    reader.onload = (ev) => setFotoCapturada(ev.target?.result as string)
    reader.readAsDataURL(file)
  }

  async function salvarFoto() {
    if (!fotoCapturada || !clienteSel?.cpf) return
    setSalvandoFoto(true); setErroFoto('')
    try {
      const res = await fetch(fotoCapturada); const blob = await res.blob()
      const cpfLimpo = clienteSel.cpf.replace(/\D/g, ''); const fileName = `${cpfLimpo}.jpg`
      const { error: errUpload } = await supabase.storage.from('fotos-clientes').upload(fileName, blob, { contentType: 'image/jpeg', upsert: true })
      if (errUpload) { setErroFoto('Erro ao enviar foto: ' + errUpload.message); setSalvandoFoto(false); return }
      const { error: errUpdate } = await supabase.from('clientes').update({ foto_url: fileName }).eq('id', clienteSel.id)
      if (errUpdate) { setErroFoto('Erro ao salvar referência: ' + errUpdate.message); setSalvandoFoto(false); return }
      await recarregarClienteSel(); fecharModalFoto()
      setStatusSync('syncing'); setErroSync('')
      const sync = await sincronizarIdFace(cpfLimpo, clienteSel.nome, blob)
      if (sync.ok) setStatusSync('success')
      else { setStatusSync('error'); setErroSync(sync.erro || 'Erro desconhecido na sincronização.') }
    } catch (e: any) { setErroFoto('Erro inesperado: ' + (e?.message || 'desconhecido')) }
    finally { setSalvandoFoto(false) }
  }

  async function ressincronizar() {
    if (!clienteSel?.cpf || !clienteSel?.foto_url) return
    setResincronizando(true); setStatusSync('syncing'); setErroSync('')
    try {
      const { data, error } = await supabase.storage.from('fotos-clientes').download(clienteSel.foto_url)
      if (error || !data) { setStatusSync('error'); setErroSync('Erro ao baixar foto do storage.'); setResincronizando(false); return }
      const cpfLimpo = clienteSel.cpf.replace(/\D/g, '')
      const sync = await sincronizarIdFace(cpfLimpo, clienteSel.nome, data)
      if (sync.ok) setStatusSync('success')
      else { setStatusSync('error'); setErroSync(sync.erro || 'Erro desconhecido.') }
    } catch (e: any) { setStatusSync('error'); setErroSync('Erro: ' + (e?.message || 'desconhecido')) }
    finally { setResincronizando(false) }
  }

  async function removerFoto() {
    if (!clienteSel?.foto_url) return
    if (!confirm('Remover a foto deste cliente? Ela também será removida do iDFace.')) return
    setSalvandoFoto(true); setErroFoto('')
    try {
      await supabase.storage.from('fotos-clientes').remove([clienteSel.foto_url])
      if (clienteSel.cpf) {
        const cpfLimpo = clienteSel.cpf.replace(/\D/g, '')
        const session = await idfaceLogin()
        if (session) await idfaceRemoverUser(session, cpfLimpo)
      }
      const { error } = await supabase.from('clientes').update({ foto_url: null }).eq('id', clienteSel.id)
      if (error) { setErroFoto('Erro ao remover: ' + error.message); setSalvandoFoto(false); return }
      setStatusSync('idle'); setErroSync(''); await recarregarClienteSel()
    } catch (e: any) { setErroFoto('Erro: ' + (e?.message || 'desconhecido')) }
    finally { setSalvandoFoto(false) }
  }

  async function criarCliente() {
    setCriando(true); setErroCriar('')
    if (!formNovo.nome.trim() || formNovo.nome.trim().split(' ').length < 2) { setErroCriar('Nome completo é obrigatório (nome e sobrenome).'); setCriando(false); return }
    if (!formNovo.email.trim()) { setErroCriar('Email é obrigatório para criar o acesso ao sistema.'); setCriando(false); return }
    if (!validarEmail(formNovo.email)) { setErroCriar('Email inválido. Verifique o formato.'); setCriando(false); return }
    if (!formNovo.cpf.trim() || formNovo.cpf.replace(/\D/g, '').length !== 11) { setErroCriar('CPF inválido. Digite os 11 dígitos.'); setCriando(false); return }
    const cpfLimpo = formNovo.cpf.replace(/\D/g, ''); const emailLimpo = formNovo.email.trim().toLowerCase()
    const { data: cpfExistente } = await supabase.from('clientes').select('id, nome').eq('cpf', cpfLimpo).maybeSingle()
    if (cpfExistente) { setErroCriar(`Já existe um cliente cadastrado com este CPF: ${cpfExistente.nome}`); setCriando(false); return }
    const { data: emailExistente } = await supabase.from('clientes').select('id, nome').eq('email', emailLimpo).maybeSingle()
    if (emailExistente) { setErroCriar(`Já existe um cliente cadastrado com este email: ${emailExistente.nome}`); setCriando(false); return }
    const { data: novoClienteData, error: errCli } = await supabase.from('clientes').insert({
      nome: formNovo.nome.trim(), email: emailLimpo, telefone: formNovo.telefone.trim(), cpf: cpfLimpo, bloqueado: false,
    }).select().single()
    if (errCli || !novoClienteData) { setErroCriar('Erro ao cadastrar: ' + (errCli?.message || 'desconhecido')); setCriando(false); return }
    try {
      const res = await fetch('/api/criar-acesso-cliente', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cliente_id: novoClienteData.id }),
      })
      const result = await res.json()
      if (!res.ok) {
        setErroCriar('Cliente cadastrado, mas houve um erro ao criar o acesso: ' + (result.error || 'desconhecido') + '. Acesse o cliente e tente criar o acesso novamente.')
        setCriando(false); setNovoCliente(false); setFormNovo({ nome: '', email: '', telefone: '', cpf: '' }); setBusca(''); setClientes([])
        await abrirCliente(novoClienteData)
        return
      }
      setNovoCliente(false); setFormNovo({ nome: '', email: '', telefone: '', cpf: '' }); setBusca(''); setClientes([])
      await abrirCliente(novoClienteData)
      setModalAcessoCriado({ email: emailLimpo, senha: result.sucesso_parcial ? result.senha_provisoria : undefined, sucessoEmail: !!result.email_enviado })
    } catch (e: any) { setErroCriar('Cliente criado, mas falha ao criar acesso: ' + (e.message || 'desconhecido')) }
    finally { setCriando(false) }
  }

  async function criarAcessoClienteExistente() {
    if (!clienteSel) return
    if (!clienteSel.email) { setErroCriarAcesso('Cadastre o email do cliente antes de criar o acesso.'); return }
    setCriandoAcesso(true); setErroCriarAcesso('')
    try {
      const res = await fetch('/api/criar-acesso-cliente', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cliente_id: clienteSel.id }),
      })
      const result = await res.json()
      if (!res.ok) { setErroCriarAcesso(result.error || 'Erro ao criar acesso'); setCriandoAcesso(false); return }
      await recarregarClienteSel()
      setModalAcessoCriado({ email: clienteSel.email, senha: result.sucesso_parcial ? result.senha_provisoria : undefined, sucessoEmail: !!result.email_enviado })
    } catch (e: any) { setErroCriarAcesso('Erro: ' + (e.message || 'desconhecido')) }
    finally { setCriandoAcesso(false) }
  }

  async function gerarSenhaProvisoria() {
    if (!clienteSel) return
    setGerandoSenha(true); setErroGerarSenha('')
    try {
      const { data: sessao } = await supabase.auth.getSession()
      const token = sessao?.session?.access_token
      if (!token) { setErroGerarSenha('Sessão expirada. Recarregue a página e entre novamente.'); setGerandoSenha(false); return }
      const res = await fetch('/api/gerar-senha-provisoria', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ cliente_id: clienteSel.id }),
      })
      const result = await res.json()
      if (!res.ok) { setErroGerarSenha(result.error || 'Erro ao gerar senha provisória.'); setGerandoSenha(false); return }
      await recarregarClienteSel()
      setSenhaCopiada(false)
      setModalSenhaProvisoria({ nome: result.nome, email: result.email ?? null, senha: result.senha_provisoria, acao: result.acao })
    } catch (e: any) { setErroGerarSenha('Erro: ' + (e.message || 'desconhecido')) }
    finally { setGerandoSenha(false) }
  }

  async function copiarSenhaProvisoria() {
    if (!modalSenhaProvisoria) return
    try { await navigator.clipboard.writeText(modalSenhaProvisoria.senha); setSenhaCopiada(true); setTimeout(() => setSenhaCopiada(false), 3000) }
    catch (e) { alert('Não foi possível copiar. Selecione e copie manualmente.') }
  }

  // ✅ PATCH: filtrar multas + inclui produtos globais
  async function abrirVenda() {
    if (!unidadeAtiva) return
    // Check ins Extra for Clubs é vendido só pelo perfil do cliente, nunca no balcão.
    const { data } = await supabase.from('produtos').select('*').eq('ativo', true)
      .not('subtipo', 'eq', 'multa').neq('id', CLUB_EXTRA_PRODUTO_ID)
      .or(`unidade_id.eq.${unidadeAtiva.id},unidade_id.is.null`).order('nome')
    setProdutosDisp(data || [])
    setFormVenda({
      produto_id: data && data[0] ? data[0].id : '',
      quantidade: 1, valor_unitario: data && data[0] ? Number(data[0].valor) : 0,
      desconto_percentual: 0, forma_pagamento: 'pix', observacao: '',
      unidade_faturamento_id: unidadeAtiva.id,
    })
    setVendaSucesso(null); setEntradaStatus('idle'); setEntradaErro('')
    setErroVenda(''); setModalVenda(true)
  }

  // Fecha o modal de venda e volta pra aba de vendas (X e "Fechar" da tela de sucesso)
  function fecharModalVenda() {
    setModalVenda(false)
    if (vendaSucesso) { setAba('vendas'); setVendaSucesso(null) }
  }

  // Atalho da tela de sucesso: registra a entrada na Musculação Livre agora,
  // descontando 1 crédito avulso (credito_treino). Reaproveita a RPC do walk-in.
  async function registrarEntradaWalkin() {
    if (!vendaSucesso) return
    setEntradaStatus('registrando'); setEntradaErro('')
    const { error } = await supabase.rpc('registrar_acesso_livre_ct', { p_cliente_id: vendaSucesso.cliente_id })
    if (error) {
      const msg = error.message || ''
      if (msg.includes('SEM_CREDITO')) setEntradaErro('Cliente está sem saldo avulso disponível.')
      else if (msg.includes('NAO_AUTORIZADO')) setEntradaErro('Você não tem permissão para registrar.')
      else setEntradaErro('Erro ao registrar: ' + msg)
      setEntradaStatus('erro')
      return
    }
    setEntradaStatus('ok')
    await carregarSaldo(vendaSucesso.cliente_id)
  }

  function selecionarProduto(produtoId: string) {
    const p = produtosDisp.find(x => x.id === produtoId)
    if (p) setFormVenda({ ...formVenda, produto_id: produtoId, valor_unitario: Number(p.valor) })
  }

  function aplicarCortesia() { setFormVenda({ ...formVenda, desconto_percentual: 100, forma_pagamento: 'cortesia' }) }
  function limparDesconto() {
    setFormVenda({ ...formVenda, desconto_percentual: 0, forma_pagamento: formVenda.forma_pagamento === 'cortesia' ? 'pix' : formVenda.forma_pagamento })
  }

  async function confirmarVenda() {
    if (!unidadeAtiva) return
    if (!formVenda.produto_id) { setErroVenda('Selecione um produto.'); return }
    if (formVenda.quantidade < 1 || formVenda.quantidade > 20) { setErroVenda('Quantidade deve ser entre 1 e 20.'); return }
    if (formVenda.valor_unitario <= 0) { setErroVenda('Informe um valor válido.'); return }
    if (formVenda.desconto_percentual < 0 || formVenda.desconto_percentual > 100) { setErroVenda('Desconto inválido (0 a 100%).'); return }
    setVendendo(true); setErroVenda('')

    // Produto de campanha com limite por CPF (Summer Mode: um de cada por pessoa).
    // O registrar_venda também barra — aqui é só pra mensagem clara na tela.
    const prodLimite = produtosDisp.find(p => p.id === formVenda.produto_id)
    const limitePorCliente = Number(prodLimite?.limite_por_cliente) || 0
    if (limitePorCliente > 0) {
      const { count } = await supabase.from('vendas')
        .select('id', { count: 'exact', head: true })
        .eq('cliente_id', clienteSel.id).eq('produto_id', formVenda.produto_id)
        .is('excluido_em', null)
      if ((count || 0) >= limitePorCliente) {
        setVendendo(false)
        setErroVenda(prodLimite?.campanha === CAMPANHA_SUMMER
          ? ERRO_LIMITE_POR_CLIENTE
          : `Este cliente já comprou este produto. O limite é de ${limitePorCliente} por pessoa.`)
        return
      }
    }

    const { data, error } = await supabase.rpc('registrar_venda', {
      p_produto_id: formVenda.produto_id, p_cliente_id: clienteSel.id, p_quantidade: formVenda.quantidade,
      p_valor_unitario: formVenda.valor_unitario, p_forma_pagamento: formVenda.forma_pagamento,
      p_vendido_por: perfil?.id, p_unidade_id: unidadeFaturamento,
      p_observacao: formVenda.observacao.trim() || null, p_desconto_percentual: formVenda.desconto_percentual,
    })
    setVendendo(false)
    if (error) { setErroVenda('Erro ao registrar venda: ' + error.message); return }
    if (data && !data.sucesso) {
      const MOTIVOS: Record<string, string> = {
        limite_por_cliente: ERRO_LIMITE_POR_CLIENTE,
        produto_sem_validade: 'Produto sem validade configurada (nem validade fixa, nem dias). Ajuste o cadastro do produto.',
      }
      setErroVenda(MOTIVOS[data.motivo] || ('Erro: ' + (data.motivo || 'desconhecido'))); return
    }
    const prod = produtosDisp.find(p => p.id === formVenda.produto_id)
    await Promise.all([carregarSaldo(clienteSel.id), carregarVendas(clienteSel.id), carregarPlanosCliente(clienteSel.id)])
    setVendaSucesso({
      cliente_id: clienteSel.id,
      cliente_nome: clienteSel.nome,
      nome_produto: prod?.nome ?? null,
      // Atalho walk-in só faz sentido para crédito de treino vendido no CT
      // (musculação livre é exclusiva da unidade Just CT).
      walkin: prod?.tipo === 'credito_treino' && unidadeAtiva.tipo === 'ct',
    })
    setEntradaStatus('idle'); setEntradaErro('')
  }

  async function ativarPlano(planoId: string) {
    if (!clienteSel) return
    if (!clienteSel.email) { setErroAtivacao('Cliente sem email cadastrado. Cadastre o email antes de ativar o plano.'); return }
    if (!clienteSel.user_id) { setErroAtivacao('Cliente sem acesso ao sistema. Crie o acesso primeiro na aba Dados.'); return }
    setSalvandoPlano(true); setErroAtivacao('')
    try {
      const { data: tokenData, error: errToken } = await supabase.rpc('gerar_token_aceite')
      if (errToken || !tokenData) throw new Error('Erro ao gerar token de aceite')
      const token = tokenData as string
      const expiraEm = new Date(); expiraEm.setDate(expiraEm.getDate() + 7)
      const { data: existente } = await supabase.from('cliente_planos').select('id, ativo').eq('cliente_id', clienteSel.id).eq('plano_id', planoId).maybeSingle()
      let cliPlanoId: string | null = null
      if (existente) {
        const { error } = await supabase.from('cliente_planos').update({
          ativo: true, inicio: new Date().toISOString().split('T')[0], fim: null,
          aceite_pendente: true, token_aceite: token, token_expira_em: expiraEm.toISOString(), contrato_aceito_em: null,
        }).eq('id', existente.id)
        if (error) throw error; cliPlanoId = existente.id
      } else {
        const { data: novo, error } = await supabase.from('cliente_planos').insert({
          cliente_id: clienteSel.id, plano_id: planoId, ativo: true,
          inicio: new Date().toISOString().split('T')[0],
          aceite_pendente: true, token_aceite: token, token_expira_em: expiraEm.toISOString(),
        }).select('id').single()
        if (error) throw error; cliPlanoId = novo?.id || null
      }
      const linkAceite = `${window.location.origin}/aceite-termo?token=${token}`
      await carregarPlanosCliente(clienteSel.id)
      const planoInfo = planosDisponiveis.find(p => p.id === planoId)
      setModalAtivarPlano(null)
      setModalLinkAceite({ link: linkAceite, plano: planoInfo, cpId: cliPlanoId! })
      setCopiado(false); setEmailEnviado(false); setErroEmail('')
    } catch (e: any) { console.error(e); setErroAtivacao('Erro ao ativar plano: ' + (e.message || 'desconhecido')) }
    finally { setSalvandoPlano(false) }
  }

  async function copiarLink() {
    if (!modalLinkAceite) return
    try { await navigator.clipboard.writeText(modalLinkAceite.link); setCopiado(true); setTimeout(() => setCopiado(false), 3000) }
    catch (e) { alert('Não foi possível copiar. Selecione e copie manualmente.') }
  }

  async function enviarEmailAceite() {
    if (!modalLinkAceite || !clienteSel) return
    setEnviandoEmail(true); setErroEmail('')
    try {
      const res = await fetch('/api/enviar-aceite', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cliente_plano_id: modalLinkAceite.cpId }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error || 'Erro ao enviar email')
      setEmailEnviado(true)
    } catch (e: any) { console.error(e); setErroEmail(e.message || 'Erro ao enviar email. Tente novamente ou envie o link manualmente.') }
    finally { setEnviandoEmail(false) }
  }

  async function reenviarLinkAceite(cp: any) {
    if (!clienteSel) return
    if (!cp.token_aceite) { alert('Este plano não tem token de aceite. Desative e ative novamente.'); return }
    const linkAceite = `${window.location.origin}/aceite-termo?token=${cp.token_aceite}`
    setModalLinkAceite({ link: linkAceite, plano: cp.planos_disponiveis, cpId: cp.id })
    setCopiado(false); setEmailEnviado(false); setErroEmail('')
  }

  async function desativarPlano(cpId: string) {
    if (!confirm('Desativar este plano? O cliente perderá acesso a partir de hoje.')) return
    await supabase.from('cliente_planos').update({
      ativo: false, fim: new Date().toISOString().split('T')[0],
      aceite_pendente: false, token_aceite: null, token_expira_em: null,
    }).eq('id', cpId)
    await carregarPlanosCliente(clienteSel.id); await carregarSaldo(clienteSel.id)
  }

  function abrirAjusteVencimento(cp: any) { setModalVencimento(cp); setNovoVencimento(cp.fim || ''); setErroVencimento('') }

  async function salvarNovoVencimento() {
    if (!modalVencimento) return
    if (!novoVencimento) { setErroVencimento('Informe uma data válida.'); return }
    setAjustandoVencimento(true); setErroVencimento('')
    const { error } = await supabase.from('cliente_planos').update({ fim: novoVencimento }).eq('id', modalVencimento.id)
    setAjustandoVencimento(false)
    if (error) { setErroVencimento('Erro ao salvar: ' + error.message); return }
    setModalVencimento(null); await carregarPlanosCliente(clienteSel.id)
  }

  function abrirValidadeAvulso(pac: any) { setModalValidadeAvulso(pac); setNovaValidadeAvulso(pac.validade || ''); setErroAvulso('') }

  function filtroPacoteAvulso(query: any, pac: any) {
    let q = query.eq('cliente_id', clienteSel.id).eq('tipo', pac.tipo)
    q = pac.observacao === null ? q.is('observacao', null) : q.eq('observacao', pac.observacao)
    q = pac.validade === null ? q.is('validade', null) : q.eq('validade', pac.validade)
    q = pac.unidade_id === null ? q.is('unidade_id', null) : q.eq('unidade_id', pac.unidade_id)
    return q
  }

  async function salvarValidadeAvulso() {
    if (!modalValidadeAvulso) return
    if (!novaValidadeAvulso) { setErroAvulso('Informe uma data válida.'); return }
    setSalvandoAvulso(true); setErroAvulso('')
    const { error } = await filtroPacoteAvulso(
      supabase.from('creditos_avulsos').update({ validade: novaValidadeAvulso }),
      modalValidadeAvulso
    )
    setSalvandoAvulso(false)
    if (error) { setErroAvulso('Erro ao salvar: ' + error.message); return }
    setModalValidadeAvulso(null)
    await Promise.all([carregarAvulsos(clienteSel.id), carregarSaldo(clienteSel.id)])
  }

  async function cancelarCreditosNaoUsados() {
    if (!modalValidadeAvulso) return
    const ontem = new Date(); ontem.setDate(ontem.getDate() - 1)
    setCancelandoAvulso(true); setErroAvulso('')
    const { error } = await filtroPacoteAvulso(
      supabase.from('creditos_avulsos').update({ validade: dataLocalStr(ontem) }).eq('usado', false),
      modalValidadeAvulso
    )
    setCancelandoAvulso(false)
    if (error) { setErroAvulso('Erro ao cancelar: ' + error.message); return }
    setModalValidadeAvulso(null)
    await Promise.all([carregarAvulsos(clienteSel.id), carregarSaldo(clienteSel.id)])
  }

  async function cancelarAgendamento(agId: string, pergunta = 'Cancelar este agendamento? O crédito será devolvido ao cliente.') {
    if (!confirm(pergunta)) return
    setCancelandoId(agId)
    const { error } = await supabase.from('agendamentos').update({
      status: 'cancelado', cancelado_em: new Date().toISOString(), motivo_cancelamento: 'Cancelado pelo admin',
    }).eq('id', agId)
    setCancelandoId(null)
    if (error) { alert('Erro ao cancelar: ' + error.message); return }
    await Promise.all([carregarSaldo(clienteSel.id), carregarHistorico(clienteSel.id)])
  }

  async function cancelarReservaClub(crId: string) {
    if (!confirm('Cancelar esta reserva? O crédito será devolvido ao cliente.')) return
    setCancelandoId(crId)
    const { error } = await supabase.from('club_reservas').update({
      status: 'cancelado', cancelado_em: new Date().toISOString(), cancelado_via: 'admin',
    }).eq('id', crId)
    setCancelandoId(null)
    if (error) { alert('Erro ao cancelar: ' + error.message); return }
    await Promise.all([carregarSaldo(clienteSel.id), carregarClubReservas(clienteSel.id)])
  }

  function planosDisponiveisParaAtivar() {
    if (!unidadeAtiva) return []
    const planosAtivos = planosCliente.filter(p => p.ativo).map(p => p.planos_disponiveis?.id).filter(Boolean)
    return planosDisponiveis.filter(p => p.unidade_id === unidadeAtiva.id && !planosAtivos.includes(p.id))
  }

  const diasSemana = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(); d.setHours(12, 0, 0, 0)
    d.setDate(d.getDate() + semanaOffset * 7 + i)
    return d
  })

  useEffect(() => {
    if (aba === 'agendar' && unidadeAtiva) carregarHorariosAgendar()
  }, [aba, diaSel, semanaOffset, unidadeAtiva?.id])

  async function carregarHorariosAgendar() {
    if (!unidadeAtiva) return
    const dataSel = diasSemana[diaSel]
    const diaSemNum = dataSel.getDay()
    const dataStr = dataLocalStr(dataSel)
    // No CT, feriado roda como fim de semana: escala vem de escala_fds e a grade sai de src/lib/fds-ct.ts.
    const { data: feriado } = await supabase.from('feriados')
      .select('id').eq('unidade_id', unidadeAtiva.id).eq('data', dataStr).eq('ativo', true).maybeSingle()
    const ehFds = diaSemNum === 0 || diaSemNum === 6 || !!feriado
    const porHora: Record<string, number> = {}
    if (ehFds) {
      // Só coach ativo e fora de férias (src/lib/escala-fds-valida.ts).
      const escala = await escalaFdsValida(supabase, unidadeAtiva.id, dataStr)
      Object.assign(porHora, coachesFdsPorHora(dataStr, !!feriado, escala))
    } else {
      const { data: hors } = await supabase.from('coach_horarios').select('hora, coach_id').eq('dia_semana', diaSemNum).eq('unidade_id', unidadeAtiva.id).eq('ativo', true)
      // Grade extra do período: só ACRESCENTA coach novo naquela hora (dedup por coach).
      // Extra marcada "substitui a grade fixa" tira a fixa desse coach do dia.
      const extra = await gradeExtraDoDia(supabase, { unidadeId: unidadeAtiva.id, dataStr, diaSemana: diaSemNum })
      const substituidos = coachesComFixaSubstituida(extra)
      const coachPorHora: Record<string, Set<string>> = {}
      for (const h of (hors || [])) {
        if (substituidos.has(h.coach_id)) continue
        const hora = (h.hora || '').slice(0, 5)
        porHora[hora] = (porHora[hora] || 0) + 1
        if (!coachPorHora[hora]) coachPorHora[hora] = new Set()
        coachPorHora[hora].add(h.coach_id)
      }
      for (const s of extra) {
        if (!coachPorHora[s.hora]) coachPorHora[s.hora] = new Set()
        if (coachPorHora[s.hora].has(s.coach_id)) continue
        coachPorHora[s.hora].add(s.coach_id)
        porHora[s.hora] = (porHora[s.hora] || 0) + 1
      }
    }
    const [{ data: ags }, { data: bloqueadas }] = await Promise.all([
      supabase.from('agendamentos').select('horario').eq('data', dataStr).eq('unidade_id', unidadeAtiva.id).neq('status', 'cancelado'),
      supabase.from('vagas_bloqueadas').select('horario, quantidade').eq('data', dataStr).eq('unidade_id', unidadeAtiva.id).eq('ativo', true),
    ])
    const ocupados: Record<string, number> = {}
    for (const a of (ags || [])) { const hora = (a.horario || '').slice(0, 5); ocupados[hora] = (ocupados[hora] || 0) + 1 }
    const bloqueadasMap: Record<string, number> = {}
    for (const b of (bloqueadas || [])) { const hora = (b.horario || '').slice(0, 5); bloqueadasMap[hora] = (bloqueadasMap[hora] || 0) + (b.quantidade || 1) }
    const resultado = Object.entries(porHora).map(([hora, total]) => {
      const bloq = bloqueadasMap[hora] || 0; const ocup = ocupados[hora] || 0
      return { hora, total, ocupados: ocup, bloqueadas: bloq, livres: Math.max(0, total - ocup - bloq) }
    }).sort((a, b) => a.hora.localeCompare(b.hora))
    setHorariosSel(resultado)
  }

  async function abrirModal(hora: string) {
    if (!unidadeAtiva) return
    const dataStr = dataLocalStr(diasSemana[diaSel])
    const dataObj = diasSemana[diaSel]
    const [{ data: saldoData }, ehPro] = await Promise.all([
      supabase.rpc('saldo_creditos_cliente', {
        p_cliente_id: clienteSel.id, p_mes: dataObj.getMonth() + 1, p_ano: dataObj.getFullYear(), p_unidade_id: unidadeAtiva.id,
      }),
      clienteTemPro(supabase, clienteSel.id, unidadeAtiva.id),
    ])
    setSaldoMes(saldoData || {})
    setModalPro(ehPro); setCoachEscolhido(''); setCoachesModal([])
    setModalSlot({ hora, data: dataStr }); setTipoCredito(''); setErroModal('')
    if (ehPro) setCoachesModal(await coachesLivresNoHorario(supabase, unidadeAtiva.id, dataStr, hora))
  }

  async function confirmarAgendamento() {
    if (!tipoCredito) { setErroModal('Selecione o tipo de crédito.'); return }
    if (!modalSlot || !clienteSel || !unidadeAtiva) return
    setAgendando(true); setErroModal('')
    const payload: any = {
      cliente_id: clienteSel.id, data: modalSlot.data, horario: modalSlot.hora + ':00',
      status: 'agendado', tipo_credito: tipoCredito, unidade_id: unidadeAtiva.id,
      criado_via: 'admin', criado_por: perfil?.id || null,
    }
    if (modalPro && coachEscolhido) { payload.coach_id = coachEscolhido; payload.alocado_por = perfil?.id || null; payload.alocado_em = new Date().toISOString() }
    const { error } = await supabase.from('agendamentos').insert(payload)
    if (error) { setErroModal('Erro ao agendar. Tente novamente.'); setAgendando(false); return }
    setModalSlot(null); setAgendando(false)
    await Promise.all([carregarSaldo(clienteSel.id), carregarHistorico(clienteSel.id)])
    setAba('agendamentos')
  }

  const hoje = dataLocalStr(new Date())
  const agendamentosFuturos = historico.filter(a => a.data >= hoje && ['agendado','confirmado'].includes(a.status)).sort((a, b) => a.data.localeCompare(b.data))
  const agendamentosPassados = historico.filter(a => a.data < hoje || ['realizado','falta','cancelado'].includes(a.status)).sort((a, b) => b.data.localeCompare(a.data))

  // Numeração "X/N" dos treinos no mês — Coach CT (agendamentos) e Club
  // (club_reservas), cada pool de crédito contado separadamente (só planos com
  // teto — avulso/pacote não recebem). Só temos saldo do mês atual, então só os
  // treinos deste mês ganham rótulo. N = total do pool; X = ordem cronológica.
  const anoMesAtual = hoje.slice(0, 7)
  const numeroTreino = numerarTreinosDoMes(
    [
      ...historico.map((a:any) => ({ id: a.id, data: a.data, horario: a.horario, status: a.status, tipo_credito: a.tipo_credito })),
      ...clubReservas.map((cr:any) => ({
        id: cr.id,
        data: cr.club_ocorrencias?.data,
        horario: cr.club_ocorrencias?.club_aulas?.horario,
        status: cr.status,
        tipo_credito: poolReservaClub(cr.tipo_credito, cr.club_ocorrencias?.club_aulas?.unidade_id, saldoMes),
      })),
    ],
    (tipo, ym) => {
      if (ym !== anoMesAtual) return null
      const info = saldoMes?.[tipo]
      if (!info || PLANOS_SEM_TETO.has(info.tipo_plano)) return null
      return typeof info.total === 'number' ? info.total : null
    },
  )

  const clubReservasFuturas = clubReservas.filter(cr => {
    const data = cr.club_ocorrencias?.data
    return data && data >= hoje && ['reservado','confirmado'].includes(cr.status)
  }).sort((a, b) => (a.club_ocorrencias?.data || '').localeCompare(b.club_ocorrencias?.data || ''))

  const clubReservasPassadas = clubReservas.filter(cr => {
    const data = cr.club_ocorrencias?.data
    return (data && data < hoje) || ['presente','falta','realizado','cancelado'].includes(cr.status)
  }).sort((a, b) => (b.club_ocorrencias?.data || '').localeCompare(a.club_ocorrencias?.data || ''))

  // Coach CT e Club numa lista só, ordenada por dia (chave = data+horário) —
  // futuros do mais próximo em diante, passados do mais recente pro mais antigo.
  const chaveCt = (a: any) => `${a.data || ''}T${(a.horario || '').slice(0,5)}`
  const chaveClub = (cr: any) => `${cr.club_ocorrencias?.data || ''}T${(cr.club_ocorrencias?.club_aulas?.horario || '').slice(0,5)}`
  const itensFuturos = [
    ...agendamentosFuturos.map(a => ({ kind: 'ct' as const, chave: chaveCt(a), item: a })),
    ...clubReservasFuturas.map(cr => ({ kind: 'club' as const, chave: chaveClub(cr), item: cr })),
  ].sort((a, b) => a.chave.localeCompare(b.chave))
  const itensPassados = [
    ...agendamentosPassados.map(a => ({ kind: 'ct' as const, chave: chaveCt(a), item: a })),
    ...clubReservasPassadas.map(cr => ({ kind: 'club' as const, chave: chaveClub(cr), item: cr })),
    ...acessosWalkin.map(w => ({ kind: 'walkin' as const, chave: `${w.data || ''}T00:00`, item: w })),
  ].sort((a, b) => b.chave.localeCompare(a.chave))

  const totalFuturos = agendamentosFuturos.length + clubReservasFuturas.length

  const abas = [
    { key: 'dados', label: 'Dados' },
    { key: 'planos', label: 'Planos' },
    { key: 'vendas', label: `Vendas${vendas.length > 0 ? ` (${vendas.length})` : ''}` },
    { key: 'agendamentos', label: `Agenda${totalFuturos > 0 ? ` (${totalFuturos})` : ''}` },
    { key: 'historico', label: 'Histórico' },
    { key: 'agendar', label: '+ Agendar' },
  ]

  const saldosUnidadeAtiva = Object.entries(saldoMes).filter(([_, info]: [string, any]) => info.unidade_id === unidadeAtiva?.id)
  const planosAppsParceiros = planosCliente.filter(p => p.ativo && p.planos_disponiveis)
  const planosJustCT = planosCliente.filter(p => p.ativo && p.produtos && p.produtos.subtipo === 'acesso')

  const appsPorUnidade: Record<string, any[]> = {}
  for (const cp of planosAppsParceiros) {
    const u = cp.planos_disponiveis?.unidades; if (!u) continue
    if (!appsPorUnidade[u.id]) appsPorUnidade[u.id] = []
    appsPorUnidade[u.id].push(cp)
  }

  const saldosPorUnidade: Record<string, any[]> = {}
  const saldosGlobais: any[] = []
  for (const [key, info] of Object.entries(saldoMes)) {
    const i = info as any
    // Pacote avulso sem saldo (ex.: migração vencida com 0 disponível) não entra
    // no card — só polui. Plano mensal continua aparecendo mesmo zerado no mês.
    if (i.tipo_plano === 'avulso' && (i.disponivel || 0) <= 0) continue
    const uid = i.unidade_id
    if (!uid) { saldosGlobais.push({ key, ...i }); continue }
    if (!saldosPorUnidade[uid]) saldosPorUnidade[uid] = []
    saldosPorUnidade[uid].push({ key, ...i })
  }

  // Walk-in do CT (credito_treino) é omitido de propósito pelo RPC de saldo: ele
  // é saldo de AGENDAMENTO e walk-in nunca agenda Coach CT. Mas este card é sobre
  // o que o cliente TEM disponível — então injetamos aqui, só para exibição, os
  // pacotes de walk-in do CT com saldo. Não toca no RPC nem no saldoMes usado
  // para agendar, então o crédito não vaza para o Coach CT.
  for (const pac of avulsosPacotes) {
    if (pac.unidade_tipo !== 'ct' || pac.tipo !== 'credito_treino') continue
    if (!pac.unidade_id || (pac.disponiveis || 0) <= 0) continue
    ;(saldosPorUnidade[pac.unidade_id] ||= []).push({
      key: 'avulso_walkin:' + pac.chave,
      tipo_plano: 'avulso',
      disponivel: pac.disponiveis,
      total: pac.total,
      unidade_id: pac.unidade_id,
      unidade_nome: pac.unidade_nome,
      nome_pacote: pac.observacao,
    })
  }

  // Nome do pacote de origem por escopo do pool avulso (display-only, via vínculo credito_avulso_id).
  // Deixa o card "Créditos disponíveis" mostrar "Pacote 5 Treinos" em vez do genérico "Avulso".
  const nomesAvulsoPorScope: Record<string, string[]> = {}
  for (const pac of avulsosPacotes) {
    if (!pac.observacao || String(pac.observacao).startsWith('Migração')) continue
    const scope = pac.unidade_id ? 'unit:' + pac.unidade_id : 'global'
    if (!nomesAvulsoPorScope[scope]) nomesAvulsoPorScope[scope] = []
    if (!nomesAvulsoPorScope[scope].includes(pac.observacao)) nomesAvulsoPorScope[scope].push(pac.observacao)
  }
  function labelSaldo(s: any): string {
    const k = String(s.key || '').toLowerCase()
    if (k.startsWith('avulso_walkin')) return s.nome_pacote || 'Walk-in CT'
    if ((k.startsWith('avulso') || k.startsWith('credito')) && k !== 'avulso_importado') {
      const scope = s.unidade_id ? 'unit:' + s.unidade_id : 'global'
      const nomes = nomesAvulsoPorScope[scope]
      if (nomes && nomes.length > 0) return nomes.join(' + ')
    }
    return s.tipo_plano
  }

  function isPlanoVigente(cp: any): boolean { if (!cp.fim) return true; return cp.fim >= hoje }
  function diasRestantesPlano(cp: any): number | null {
    if (!cp.fim) return null
    return Math.ceil((new Date(cp.fim + 'T12:00:00').getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24))
  }

  const produtoSelecionado = produtosDisp.find(p => p.id === formVenda.produto_id)
  // Produto amarrado a uma unidade (ex: Coach CT) fatura sempre na unidade dele.
  // Produto de pool global (pacote de treino, unidade_id null) pode faturar em
  // qualquer unidade — a escolha é só de receita, não muda onde o crédito vale.
  const produtoAmarrado = !!produtoSelecionado?.unidade_id
  const unidadeFaturamento = produtoSelecionado?.unidade_id || formVenda.unidade_faturamento_id || unidadeAtiva?.id
  const valorOriginal = formVenda.quantidade * formVenda.valor_unitario
  const valorTotalComDesconto = valorOriginal * (1 - formVenda.desconto_percentual / 100)
  const ehCortesia = formVenda.desconto_percentual === 100
  const ehAcesso = produtoSelecionado?.subtipo === 'acesso'

  const clienteTemAcesso = !!clienteSel?.user_id
  const clienteSemEmailSemAcesso = !clienteTemAcesso && !clienteSel?.email
  const clienteTemCpf = !!clienteSel?.cpf && clienteSel.cpf.replace(/\D/g, '').length === 11
  const clienteTemFoto = !!clienteSel?.foto_url

  if (loading || loadingUnidade || !perfil) return (
    <div className="flex items-center justify-center h-screen">
      <div className="w-8 h-8 border-4 border-primary-400 border-t-transparent rounded-full animate-spin" />
    </div>
  )

  if (!unidadeAtiva) return (
    <div className="flex items-center justify-center h-screen p-6 text-center">
      <div>
        <AlertCircle size={32} className="text-orange-500 mx-auto mb-3" />
        <h2 className="text-lg font-semibold text-gray-900">Sem acesso a unidades</h2>
        <p className="text-sm text-gray-500 mt-2">Configure suas permissões em /admin/permissoes.</p>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="bg-white border-b border-gray-200 px-0 md:px-6 py-4 flex flex-wrap md:flex-nowrap items-center justify-between gap-2 md:gap-0 sticky top-0 z-10">
        <div className="flex items-center gap-3 min-w-0 md:min-w-min">
          {clienteSel && (
            <button onClick={() => { setClienteSel(null); setBusca(''); setClientes([]); if (searchParams.get('id')) router.replace('/admin/clientes', { scroll: false }) }} className="text-gray-400 hover:text-gray-600 flex-shrink-0">
              <X size={18} />
            </button>
          )}
          <div className="min-w-0 md:min-w-min">
            <div className="text-base font-semibold text-gray-900 truncate md:overflow-visible md:whitespace-normal">{clienteSel ? clienteSel.nome : 'Clientes'}</div>
            {!clienteSel && <div className="text-xs text-gray-400">Digite para buscar</div>}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <UnidadeSelector />
          {!clienteSel && (
            <button onClick={() => setNovoCliente(true)} className="btn btn-sm gap-1 bg-primary-600 text-white hover:bg-primary-700">
              <Plus size={14} /> Novo
            </button>
          )}
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-0 md:px-6 py-5">
        {!clienteSel && (
          <>
            <div className="relative mb-4">
              <Search size={14} className="absolute left-3 top-3 text-gray-400" />
              <input className="input pl-9 w-full" placeholder="Buscar por nome, CPF ou email..."
                value={busca} onChange={e => setBusca(e.target.value)} autoFocus />
            </div>
            {busca.trim().length < 2 ? (
              <div className="text-center py-16">
                <Search size={32} className="mx-auto text-gray-200 mb-3" />
                <div className="text-sm text-gray-400">Digite ao menos 2 caracteres para buscar</div>
              </div>
            ) : loadingClientes ? (
              <div className="flex justify-center py-12">
                <div className="w-8 h-8 border-4 border-primary-400 border-t-transparent rounded-full animate-spin" />
              </div>
            ) : clientes.length === 0 ? (
              <div className="card text-center py-12 text-gray-400 text-sm">
                Nenhum cliente encontrado para "{busca}".
                <br />
                <button onClick={() => setNovoCliente(true)} className="mt-3 text-primary-600 text-sm font-medium">+ Cadastrar novo cliente</button>
              </div>
            ) : (
              <div className="space-y-2">
                {clientes.map(c => (
                  <div key={c.id} onClick={() => abrirCliente(c)} className="card flex items-center gap-3 cursor-pointer hover:border-primary-200 transition-all">
                    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-primary-400 to-primary-700 text-white text-sm font-bold flex items-center justify-center flex-shrink-0">
                      {c.nome?.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-gray-900">{c.nome}</span>
                        {c.bloqueado && <span className="text-xs px-1.5 py-0.5 rounded-full bg-red-100 text-red-700">Bloqueado</span>}
                        {!c.user_id && <span className="text-xs px-1.5 py-0.5 rounded-full bg-orange-100 text-orange-700">Sem acesso</span>}
                      </div>
                      <div className="text-xs text-gray-500 mt-0.5">
                        {c.cpf && <span className="font-mono">{c.cpf}</span>}
                        {c.email && <span> · {c.email}</span>}
                      </div>
                    </div>
                    <ChevronRight size={14} className="text-gray-300 flex-shrink-0" />
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {clienteSel && (
          <>
            {clienteSel.bloqueado && (
              <div className="bg-red-50 border border-red-200 rounded-xl p-3 mb-4 flex items-start gap-2">
                <AlertCircle size={16} className="text-red-500 flex-shrink-0 mt-0.5" />
                <div className="flex-1">
                  <div className="text-sm font-medium text-red-700">Cliente bloqueado</div>
                  <div className="text-xs text-red-500">{clienteSel.motivo_bloqueio}</div>
                </div>
                <button onClick={desbloquear} className="btn btn-sm gap-1 text-green-600 hover:bg-green-50">
                  <Unlock size={12} /> Desbloquear
                </button>
              </div>
            )}

            {/* ✅ PATCH 1: botão "Venda" */}
            <button onClick={abrirVenda} className="w-full mb-4 btn gap-2 bg-gradient-to-r from-green-500 to-emerald-600 text-white hover:from-green-600 hover:to-emerald-700 py-3 font-semibold shadow-sm">
              <ShoppingCart size={16} /> Venda
            </button>

            <div className="flex gap-2 mb-5 overflow-x-auto pb-1">
              {abas.map(a => (
                <button key={a.key} onClick={() => setAba(a.key as any)}
                  className={`px-4 py-2 rounded-xl text-sm font-medium whitespace-nowrap transition-all flex-shrink-0 ${aba === a.key ? 'bg-primary-600 text-white' : 'bg-white border border-gray-200 text-gray-600 hover:border-primary-300'}`}>
                  {a.label}
                </button>
              ))}
            </div>

            {aba === 'dados' && (
              <div className="space-y-4">
                {/* Cabeçalho enxuto: foto + nome + email */}
                <div className="bg-gradient-to-br from-primary-600 to-primary-800 rounded-2xl px-4 py-3 text-white flex items-center gap-3">
                  <div className="relative flex-shrink-0">
                    {fotoUrl ? (
                      <img src={fotoUrl} alt={clienteSel.nome} className="w-11 h-11 rounded-full object-cover border-2 border-white/30" />
                    ) : (
                      <div className="w-11 h-11 rounded-full bg-white/20 text-white text-base font-bold flex items-center justify-center">
                        {clienteSel.nome?.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-base leading-tight truncate">{clienteSel.nome}</div>
                    <div className="text-primary-200 text-xs mt-0.5 truncate">{clienteSel.email || 'Sem email cadastrado'}</div>
                  </div>
                </div>

                {/* Quatro cards num bloco só: foto, acesso, acompanhar, agendamento CT.
                    Celular 2x2 (sem as descrições), desktop 4 lado a lado. */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  {/* 1. Foto facial */}
                  <div className={`card border-l-4 flex flex-col ${clienteTemFoto ? 'border-l-green-400 bg-green-50' : 'border-l-blue-400 bg-blue-50'}`}>
                    <div className="flex items-center gap-2 mb-2">
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${clienteTemFoto ? 'bg-green-200 text-green-700' : 'bg-blue-200 text-blue-700'}`}>
                        <Camera size={16} />
                      </div>
                      <div className={`text-sm font-semibold leading-tight ${clienteTemFoto ? 'text-green-900' : 'text-blue-900'}`}>
                        {clienteTemFoto ? 'Foto facial cadastrada' : 'Foto facial'}
                      </div>
                    </div>
                    {!clienteTemCpf ? (
                      <>
                        <div className="hidden md:block text-xs text-blue-700 mb-3">Cadastre o <strong>CPF</strong> do cliente primeiro.</div>
                        <button disabled className="btn btn-sm bg-gray-200 text-gray-400 cursor-not-allowed gap-1 mt-auto w-full"><Camera size={12} /> Cadastre o CPF</button>
                      </>
                    ) : clienteTemFoto ? (
                      <>
                        {statusSync === 'syncing' && <div className="text-xs text-blue-700 mb-2 flex items-center gap-1"><div className="w-3 h-3 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" /> Sincronizando...</div>}
                        {statusSync === 'success' && <div className="text-xs text-green-700 mb-2 flex items-center gap-1"><Wifi size={12} /> Sincronizado com iDFace</div>}
                        {statusSync === 'error' && (
                          <div className="bg-orange-100 border border-orange-300 rounded-lg p-2 mb-2 text-xs text-orange-800 flex items-start gap-1">
                            <WifiOff size={12} className="mt-0.5 flex-shrink-0" />
                            <div><div className="font-semibold">Não sincronizada com iDFace</div><div className="opacity-80 mt-0.5">{erroSync}</div></div>
                          </div>
                        )}
                        <div className="flex flex-wrap gap-2 mt-auto">
                          <button onClick={abrirModalFoto} className="btn btn-sm gap-1 bg-primary-600 text-white hover:bg-primary-700"><Camera size={12} /> Trocar</button>
                          {statusSync === 'error' && <button onClick={ressincronizar} disabled={resincronizando} className="btn btn-sm gap-1 bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-50"><Wifi size={12} /> {resincronizando ? '...' : 'Sincronizar'}</button>}
                          <button onClick={removerFoto} disabled={salvandoFoto} className="btn btn-sm gap-1 text-red-600 border border-red-200 hover:bg-red-50"><Trash size={12} /> Remover</button>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="hidden md:block text-xs text-blue-700 mb-3">Sincroniza com o iDFace para reconhecimento na entrada.</div>
                        <button onClick={abrirModalFoto} className="btn btn-sm gap-1 bg-primary-600 text-white hover:bg-primary-700 mt-auto w-full"><Camera size={12} /> Cadastrar foto</button>
                      </>
                    )}
                  </div>

                  {/* 2. Acesso: status + bloquear / desbloquear, ou criar acesso */}
                  {clienteTemAcesso ? (
                    <div className={`card border-l-4 flex flex-col ${acessoBloqueado ? 'border-l-red-400 bg-red-50' : 'border-l-green-400 bg-green-50'}`}>
                      <div className="flex items-center gap-2 mb-2">
                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${acessoBloqueado ? 'bg-red-200 text-red-700' : 'bg-green-200 text-green-700'}`}>
                          {acessoBloqueado ? <Lock size={16} /> : <Check size={16} />}
                        </div>
                        <div className={`text-sm font-semibold leading-tight ${acessoBloqueado ? 'text-red-900' : 'text-green-900'}`}>{acessoBloqueado ? 'Acesso bloqueado' : 'Acesso ativo'}</div>
                      </div>
                      <div className={`hidden md:block text-xs mb-3 ${acessoBloqueado ? 'text-red-600' : 'text-green-700'}`}>{acessoBloqueado ? 'Este cliente não consegue entrar no sistema.' : 'Este cliente entra no sistema normalmente.'}</div>
                      <button onClick={toggleBloqueioAcesso} disabled={salvandoBloqueio}
                        className={`btn btn-sm gap-1 mt-auto w-full ${acessoBloqueado ? 'bg-green-600 text-white hover:bg-green-700' : 'bg-red-500 text-white hover:bg-red-600'} disabled:opacity-50`}>
                        {acessoBloqueado ? <><Unlock size={14} /> Desbloquear</> : <><Lock size={14} /> Bloquear</>}
                      </button>
                    </div>
                  ) : (
                    <div className="card border-l-4 border-l-orange-400 bg-orange-50 flex flex-col">
                      <div className="flex items-center gap-2 mb-2">
                        <div className="w-8 h-8 rounded-lg bg-orange-200 text-orange-700 flex items-center justify-center flex-shrink-0"><KeyRound size={16} /></div>
                        <div className="text-sm font-semibold text-orange-900 leading-tight">Criar acesso</div>
                      </div>
                      {clienteSemEmailSemAcesso ? (
                        <>
                          <div className="hidden md:block text-xs text-orange-700 mb-3">Cadastre o email do cliente primeiro.</div>
                          <button disabled className="btn btn-sm bg-gray-200 text-gray-400 cursor-not-allowed gap-1 mt-auto w-full"><KeyRound size={12} /> Cadastre o email</button>
                        </>
                      ) : (
                        <>
                          <div className="hidden md:block text-xs text-orange-700 mb-2">Gera senha provisória e envia boas-vindas para <strong>{clienteSel.email}</strong>.</div>
                          {erroCriarAcesso && <div className="bg-red-50 border border-red-200 rounded-lg p-2 mb-2 text-xs text-red-700">{erroCriarAcesso}</div>}
                          <button onClick={criarAcessoClienteExistente} disabled={criandoAcesso} className="btn btn-sm gap-1 bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-50 mt-auto w-full">
                            <KeyRound size={12} />{criandoAcesso ? 'Criando...' : 'Criar acesso'}
                          </button>
                        </>
                      )}
                    </div>
                  )}

                  {/* 3. Acompanhamento — coloca o cliente no card do dashboard com a próxima aula dele */}
                  <div className={`card border-l-4 flex flex-col ${clienteSel.acompanhar ? 'border-l-amber-400 bg-amber-50' : 'border-l-gray-200'}`}>
                    <div className="flex items-center gap-2 mb-2">
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${clienteSel.acompanhar ? 'bg-amber-200 text-amber-700' : 'bg-gray-100 text-gray-500'}`}>
                        {clienteSel.acompanhar ? <Eye size={16} /> : <EyeOff size={16} />}
                      </div>
                      <div className={`text-sm font-semibold leading-tight ${clienteSel.acompanhar ? 'text-amber-900' : 'text-gray-800'}`}>
                        {clienteSel.acompanhar ? 'Em acompanhamento' : 'Acompanhar cliente'}
                      </div>
                    </div>
                    <div className={`hidden md:block text-xs mb-3 ${clienteSel.acompanhar ? 'text-amber-700' : 'text-gray-500'}`}>
                      {clienteSel.acompanhar
                        ? (clienteSel.acompanhar_nota || 'Aparece no dashboard com a próxima aula dele.')
                        : 'Mostra este cliente no dashboard com a data da próxima aula.'}
                    </div>
                    <button
                      onClick={toggleAcompanhar}
                      disabled={salvandoAcompanhar}
                      className={`btn btn-sm gap-1 mt-auto w-full disabled:opacity-50 ${clienteSel.acompanhar ? 'text-amber-700 border border-amber-300 hover:bg-amber-100' : 'bg-amber-500 text-white hover:bg-amber-600'}`}
                    >
                      {clienteSel.acompanhar ? <><EyeOff size={14} /> Parar</> : <><Eye size={14} /> Acompanhar</>}
                    </button>
                  </div>

                  {/* 4. Agendamento do Coach CT — trava só a reserva do CT (não é o bloqueio de acesso) */}
                  <div className={`card border-l-4 flex flex-col ${clienteSel.agendamento_ct_bloqueado ? 'border-l-red-400 bg-red-50' : 'border-l-gray-200'}`}>
                    <div className="flex items-center gap-2 mb-2">
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${clienteSel.agendamento_ct_bloqueado ? 'bg-red-200 text-red-700' : 'bg-gray-100 text-gray-500'}`}>
                        {clienteSel.agendamento_ct_bloqueado ? <Lock size={16} /> : <Dumbbell size={16} />}
                      </div>
                      <div className={`text-sm font-semibold leading-tight ${clienteSel.agendamento_ct_bloqueado ? 'text-red-900' : 'text-gray-800'}`}>
                        {clienteSel.agendamento_ct_bloqueado ? 'Agendamento CT bloqueado' : 'Agendamento Coach CT'}
                      </div>
                    </div>
                    <div className={`hidden md:block text-xs mb-3 ${clienteSel.agendamento_ct_bloqueado ? 'text-red-700' : 'text-gray-500'}`}>
                      {clienteSel.agendamento_ct_bloqueado
                        ? 'Não reserva o Coach CT e vê o aviso pedindo contato pelo WhatsApp. Entra, treina no Club e compra normal.'
                        : 'Impede este cliente de reservar o Coach CT e cancela as reservas futuras dele.'}
                    </div>
                    <button
                      onClick={toggleAgendamentoCt}
                      disabled={salvandoAgendamentoCt}
                      className={`btn btn-sm gap-1 mt-auto w-full disabled:opacity-50 ${clienteSel.agendamento_ct_bloqueado ? 'bg-green-600 text-white hover:bg-green-700' : 'text-red-600 border border-red-300 hover:bg-red-50'}`}
                    >
                      {clienteSel.agendamento_ct_bloqueado ? <><Unlock size={14} /> Liberar agendamentos</> : <><Lock size={14} /> Bloquear agendamentos</>}
                    </button>
                  </div>
                </div>

                {planosJustCT.filter(isPlanoVigente).length > 0 && (
                  <div className="card border-l-4 border-l-amber-400">
                    <div className="flex items-center gap-2 mb-3"><CalendarClock size={16} className="text-amber-600" /><div className="text-sm font-semibold text-gray-900">Plano Just CT ativo</div></div>
                    <div className="space-y-2">
                      {planosJustCT.filter(isPlanoVigente).map(cp => {
                        const dias = diasRestantesPlano(cp)
                        return (
                          <div key={cp.id} className="bg-amber-50 border border-amber-200 rounded-xl p-3">
                            <div className="text-sm font-semibold text-amber-900">{cp.produtos?.nome}</div>
                            <div className="text-xs text-amber-700 mt-1">Válido até <strong>{cp.fim ? formatarBR(cp.fim) : '—'}</strong>{dias !== null && dias >= 0 && <span className="ml-1">({dias} dias restantes)</span>}</div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}

                {(Object.keys(saldosPorUnidade).length > 0 || saldosGlobais.length > 0) && (
                  <div className="card">
                    <div className="flex items-center gap-2 mb-3"><Zap size={16} className="text-primary-600" /><div className="text-sm font-semibold text-gray-900">Créditos disponíveis</div><span className="text-xs text-gray-400">· este mês</span></div>
                    {/* Um card por saldo, lado a lado; a unidade vai no topo de cada card */}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                      {[
                        ...todasUnidades.flatMap(u => (saldosPorUnidade[u.id] || []).map((s: any) => ({ s, tipo: u.tipo, nome: u.nome }))),
                        ...saldosGlobais.map((s: any) => ({ s, tipo: 'club', nome: saldosGlobais[0]?.unidade_nome || 'Todas as unidades' })),
                      ].map(({ s, tipo, nome }) => (
                        <div key={`${nome}-${s.key}`} className="border border-gray-100 rounded-xl p-3 bg-gray-50 text-center">
                          <div className="flex items-center justify-center gap-1.5 mb-1 min-w-0">
                            <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium flex-shrink-0 ${tipo === 'ct' ? 'bg-primary-100 text-primary-700' : 'bg-blue-100 text-blue-700'}`}>{tipo === 'ct' ? 'CT' : 'Club'}</span>
                            <span className="text-xs font-semibold text-gray-700 truncate" title={nome}>{nome}</span>
                          </div>
                          <div className={`text-2xl font-bold ${s.disponivel === 0 ? 'text-gray-300' : s.disponivel <= 2 ? 'text-orange-500' : 'text-primary-600'}`}>{s.disponivel}</div>
                          <div className="text-xs text-gray-500 capitalize mt-0.5 truncate">{labelSaldo(s)}</div>
                          <div className="text-xs text-gray-400 mt-0.5">de {s.total}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="card">
                  <div className="flex items-center justify-between mb-4">
                    <div className="text-sm font-semibold text-gray-900">Informações</div>
                    {!editando ? (
                      <button onClick={() => { setErroEdicao(''); setEditando(true) }} className="btn btn-sm text-primary-600">Editar</button>
                    ) : (
                      <div className="flex gap-2">
                        <button onClick={() => { setEditando(false); setErroEdicao(''); setDupCliente(null); setForm(clienteSel) }} className="btn btn-sm text-gray-500">Cancelar</button>
                        <button onClick={salvarEdicao} disabled={salvando} className="btn btn-sm gap-1 bg-primary-600 text-white"><Check size={12} /> {salvando ? 'Salvando...' : 'Salvar'}</button>
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    {[
                      { label: 'Nome', key: 'nome', type: 'text', full: true },
                      { label: 'Email', key: 'email', type: 'email', full: true },
                      { label: 'Telefone', key: 'telefone', type: 'text', full: false },
                      { label: 'CPF', key: 'cpf', type: 'text', full: false },
                    ].map(f => (
                      <div key={f.key} className={f.full ? 'col-span-2' : ''}>
                        <div className="text-xs text-gray-400 mb-1">{f.label}</div>
                        {editando ? (
                          <input type={f.type} className="input w-full" value={form[f.key] || ''} onChange={e => setForm({ ...form, [f.key]: e.target.value })} />
                        ) : (
                          <div className="text-sm font-medium text-gray-900">{clienteSel[f.key] || '—'}</div>
                        )}
                      </div>
                    ))}
                  </div>

                  {erroEdicao && (
                    <div className="bg-red-50 border border-red-200 rounded-lg p-2 mt-3 text-xs text-red-700">
                      {erroEdicao}
                      {dupCliente && (
                        <button
                          onClick={() => { setErroUnificar(''); setModalUnificar(true) }}
                          className="btn btn-sm gap-1 bg-red-600 text-white hover:bg-red-700 mt-2">
                          <Users size={12} /> Unificar os dois cadastros
                        </button>
                      )}
                    </div>
                  )}

                  <div className="mt-4 pt-4 border-t border-gray-100">
                    <button onClick={gerarSenhaProvisoria} disabled={gerandoSenha} className="btn btn-sm gap-1 bg-primary-600 text-white hover:bg-primary-700 disabled:opacity-50">
                      <KeyRound size={12} /> {gerandoSenha ? 'Gerando...' : 'Gerar senha provisória'}
                    </button>
                    <div className="text-xs text-gray-400 mt-2 leading-relaxed">
                      Gera uma senha na hora para passar ao cliente (quando o email não chega). {clienteTemAcesso ? 'Redefine a senha atual do cliente.' : 'Cria o acesso — precisa de email cadastrado.'}
                    </div>
                    {erroGerarSenha && <div className="bg-red-50 border border-red-200 rounded-lg p-2 mt-2 text-xs text-red-700">{erroGerarSenha}</div>}
                  </div>
                </div>
              </div>
            )}

            {aba === 'planos' && (
              <div className="space-y-4">
                {planosJustCT.length > 0 && (
                <div>
                  <div className="text-xs font-semibold text-amber-700 uppercase tracking-wide mb-2 flex items-center gap-2"><CalendarClock size={12} /> Planos Just CT</div>
                    <div className="space-y-2">
                      {planosJustCT.map(cp => {
                        const vigente = isPlanoVigente(cp); const dias = diasRestantesPlano(cp)
                        return (
                          <div key={cp.id} className={`card border-l-4 ${vigente ? 'border-l-amber-400' : 'border-l-gray-300 opacity-60'}`}>
                            <div className="flex items-start gap-3">
                              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center flex-shrink-0"><CalendarClock size={18} /></div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-sm font-semibold text-gray-900">{cp.produtos?.nome}</span>
                                  {!vigente && <span className="text-xs px-1.5 py-0.5 rounded-full bg-red-100 text-red-700">Vencido</span>}
                                </div>
                                <div className="text-xs text-gray-500 mt-1 space-y-0.5">
                                  <div>Início: <strong>{cp.inicio ? formatarBR(cp.inicio) : '—'}</strong></div>
                                  <div>Vencimento: <strong className={vigente ? 'text-amber-700' : 'text-red-600'}>{cp.fim ? formatarBR(cp.fim) : '—'}</strong>{vigente && dias !== null && <span className="text-gray-400 ml-1">({dias} dias restantes)</span>}</div>
                                  {cp.produtos?.unidades?.nome && <div>Unidade: {cp.produtos.unidades.nome}</div>}
                                </div>
                              </div>
                              <div className="flex flex-col gap-1">
                                <button onClick={() => abrirAjusteVencimento(cp)} className="btn btn-sm gap-1 text-amber-700 hover:bg-amber-50"><Edit2 size={11} /> Ajustar</button>
                                <button onClick={() => desativarPlano(cp.id)} className="btn btn-sm gap-1 text-red-500 hover:bg-red-50 text-xs"><Trash2 size={11} /> Cancelar</button>
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                </div>
                )}

                {Object.keys(appsPorUnidade).length > 0 && (
                <div>
                  <div className="text-xs font-semibold text-primary-700 uppercase tracking-wide mb-2 flex items-center gap-2"><Zap size={12} /> Apps Parceiros (Wellhub / TotalPass)</div>
                    {todasUnidades.map(u => {
                      const planosU = appsPorUnidade[u.id] || []; if (planosU.length === 0) return null
                      return (
                        <div key={u.id} className="card mb-2">
                          <div className="flex items-center gap-2 mb-3">
                            <Building2 size={14} className="text-gray-400" />
                            <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${u.tipo === 'ct' ? 'bg-primary-100 text-primary-700' : 'bg-blue-100 text-blue-700'}`}>{u.tipo === 'ct' ? 'CT' : 'Club'}</span>
                            <span className="text-sm font-semibold text-gray-900">{u.nome}</span>
                          </div>
                          <div className="space-y-2">
                            {planosU.map(cp => {
                              const pd = cp.planos_disponiveis
                              const saldoKey = Object.keys(saldoMes).find(k => saldoMes[k]?.unidade_id === u.id && saldoMes[k]?.tipo_plano === pd?.tipo)
                              const saldo = saldoKey ? saldoMes[saldoKey] : null
                              const pendente = cp.aceite_pendente
                              return (
                                <div key={cp.id} className={`border rounded-xl p-3 ${pendente ? 'border-orange-300 bg-orange-50' : 'border-gray-200'}`}>
                                  <div className="flex items-center gap-3">
                                    <div className="flex-1 min-w-0">
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <span className="text-sm font-medium text-gray-900">{pd?.nome}</span>
                                        {pendente && <span className="text-xs px-2 py-0.5 rounded-full bg-orange-200 text-orange-800 font-semibold flex items-center gap-1"><Clock size={10} /> Aguardando aceite</span>}
                                      </div>
                                      {pd?.tipo === 'coach_ct_pro' && pd.total_creditos
                                        ? <div className="text-xs text-gray-500 mt-0.5"><span className="font-bold text-primary-600">{Math.max(0, pd.total_creditos - (usoPro[cp.id] || 0))}</span> de {pd.total_creditos} disponíveis</div>
                                        : <div className="text-xs text-gray-500 mt-0.5">{pd?.creditos_mes} sessões/mês{!pendente && saldo && <> · <span className="font-bold text-primary-600">{saldo.disponivel}</span> disponível este mês</>}</div>}
                                      {pd?.tipo === 'coach_ct_pro' && <div className="text-xs text-gray-500 mt-0.5">Vencimento: <strong className={cp.fim && cp.fim < dataLocalStr(new Date()) ? 'text-red-600' : 'text-amber-700'}>{cp.fim ? formatarBR(cp.fim) : '—'}</strong></div>}
                                      {cp.contrato_aceito_em && !pendente && <div className="text-xs text-gray-400 mt-0.5">Termo aceito em {new Date(cp.contrato_aceito_em).toLocaleDateString('pt-BR')}</div>}
                                      {pendente && cp.token_expira_em && <div className="text-xs text-orange-700 mt-1">Link válido até {new Date(cp.token_expira_em).toLocaleDateString('pt-BR')}</div>}
                                    </div>
                                    <div className="flex flex-col gap-1 flex-shrink-0">
                                      {pendente && <button onClick={() => reenviarLinkAceite(cp)} className="btn btn-sm gap-1 bg-orange-500 text-white hover:bg-orange-600"><LinkIcon size={11} /> Ver link</button>}
                                      {pd?.tipo === 'coach_ct_pro' && <button onClick={() => abrirAjusteVencimento(cp)} className="btn btn-sm gap-1 text-amber-700 hover:bg-amber-50"><Edit2 size={11} /> Ajustar</button>}
                                      {!pendente && <button onClick={() => alternarReservasPlano(cp)} className="btn btn-sm gap-1 text-primary-700 hover:bg-primary-50"><Calendar size={11} /> {reservasPlanoAberto[cp.id] ? 'Ocultar reservas' : 'Ver reservas'}</button>}
                                      <button onClick={() => desativarPlano(cp.id)} className="btn btn-sm gap-1 text-red-500 hover:bg-red-50"><Trash2 size={12} /> Desativar</button>
                                    </div>
                                  </div>
                                  {reservasPlanoAberto[cp.id] && (() => {
                                    const rs = reservasPlano[cp.id]
                                    if (!rs || rs === 'carregando') return <div className="mt-3 pt-3 border-t border-gray-100 text-xs text-gray-400">Carregando reservas...</div>
                                    if (rs.length === 0) return <div className="mt-3 pt-3 border-t border-gray-100 text-xs text-gray-400">Nenhuma reserva feita com este plano.</div>
                                    const porMes: Record<string, any[]> = {}
                                    for (const r of rs) (porMes[(r.data || '').slice(0, 7)] ||= []).push(r)
                                    return (
                                      <div className="mt-3 pt-3 border-t border-gray-100 space-y-3 max-h-80 overflow-y-auto">
                                        {Object.entries(porMes).map(([ym, itens]) => {
                                          const [ano, mes] = ym.split('-')
                                          const presentes = itens.filter(r => r.status === 'realizado' || r.status === 'presente').length
                                          const faltas = itens.filter(r => r.status === 'falta').length
                                          return (
                                            <div key={ym}>
                                              <div className="text-xs font-semibold text-gray-700 mb-1">
                                                {mes}/{ano} <span className="font-normal text-gray-400">· {itens.length} reserva{itens.length === 1 ? '' : 's'} · {presentes} presença{presentes === 1 ? '' : 's'}{faltas > 0 ? ` · ${faltas} falta${faltas === 1 ? '' : 's'}` : ''}</span>
                                              </div>
                                              <div className="pl-2 border-l-2 border-primary-100 space-y-0.5">
                                                {itens.map(r => {
                                                  const st = r.status === 'realizado' || r.status === 'presente' ? { t: 'Presente', c: 'text-green-700' }
                                                    : r.status === 'falta' ? { t: 'Falta', c: 'text-red-600' }
                                                    : { t: 'Agendado', c: 'text-blue-600' }
                                                  return (
                                                    <div key={r.id} className="text-[11px] text-gray-600">
                                                      {r.data ? formatarBR(r.data) : '—'}
                                                      {r.horario ? ` · ${String(r.horario).slice(0, 5)}` : ''}
                                                      {r.detalhe ? ` · ${r.detalhe}` : ''}
                                                      {' · '}<span className={`font-medium ${st.c}`}>{st.t}</span>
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
                            })}
                          </div>
                        </div>
                      )
                    })}
                </div>
                )}

                {avulsosPacotes.length > 0 && (
                <div>
                  <div className="text-xs font-semibold text-blue-700 uppercase tracking-wide mb-2 flex items-center gap-2"><Package size={12} /> Créditos avulsos / Pacotes</div>
                    <div className="space-y-2">
                      {avulsosPacotes.map(pac => {
                        const venc = pac.validade ? new Date(pac.validade + 'T12:00:00') : null
                        const vigente = venc ? venc >= new Date(new Date().toDateString()) : true
                        return (
                          <div key={pac.chave} className={`card border-l-4 ${pac.disponiveis > 0 && vigente ? 'border-l-blue-400' : 'border-l-gray-300 opacity-70'}`}>
                            <div className="flex items-start gap-3">
                              <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center flex-shrink-0"><Package size={18} /></div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-sm font-semibold text-gray-900">{pac.observacao || 'Créditos avulsos'}</span>
                                  {!vigente && <span className="text-xs px-1.5 py-0.5 rounded-full bg-red-100 text-red-700">Vencido</span>}
                                  {pac.unidade_nome
                                    ? <span className="text-xs px-2 py-0.5 rounded-full bg-blue-50 text-blue-700">{pac.unidade_nome}</span>
                                    : <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">Todas as unidades</span>}
                                </div>
                                <div className="text-xs text-gray-500 mt-1 space-y-0.5">
                                  <div>Validade: <strong className={vigente ? 'text-blue-700' : 'text-red-600'}>{pac.validade ? formatarBR(pac.validade) : '—'}</strong></div>
                                  <div><span className="font-bold text-blue-600">{pac.disponiveis}</span> disponíveis<span className="text-gray-400"> · {pac.usados} usados · {pac.total} no total</span></div>
                                  {pac.reservas && pac.reservas.length > 0 && (
                                    <div className="mt-1 pl-2 border-l-2 border-blue-100 space-y-0.5">
                                      {pac.reservas
                                        .slice()
                                        .sort((a: any, b: any) => (a.club_ocorrencias?.data || '').localeCompare(b.club_ocorrencias?.data || ''))
                                        .map((r: any) => (
                                          <div key={r.id} className="text-[11px] text-gray-500">
                                            {r.club_ocorrencias?.data ? formatarBR(r.club_ocorrencias.data) : '—'}
                                            {r.club_ocorrencias?.club_aulas?.horario ? ` · ${r.club_ocorrencias.club_aulas.horario}` : ''}
                                            {r.club_ocorrencias?.club_aulas?.tipo ? ` · ${r.club_ocorrencias.club_aulas.tipo}` : ''}
                                            {r.club_ocorrencias?.club_aulas?.unidades?.nome ? ` · ${r.club_ocorrencias.club_aulas.unidades.nome}` : ''}
                                          </div>
                                        ))}
                                    </div>
                                  )}
                                </div>
                              </div>
                              <div className="flex flex-col gap-1">
                                <button onClick={() => abrirValidadeAvulso(pac)} className="btn btn-sm gap-1 text-blue-700 hover:bg-blue-50"><Edit2 size={11} /> Validade</button>
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                </div>
                )}

                {planosJustCT.length === 0 && Object.keys(appsPorUnidade).length === 0 && avulsosPacotes.length === 0 && (
                  <div className="card text-center py-6 text-gray-400 text-sm">Nenhum plano, app ou pacote ativo.</div>
                )}

                {planosDisponiveisParaAtivar().length > 0 && (
                  mostrarAtivar ? (
                    <div className="card border-2 border-dashed border-primary-200 bg-primary-50">
                      <div className="flex items-center justify-between mb-3">
                        <div className="text-sm font-semibold text-primary-800 flex items-center gap-2"><Plus size={14} /> Ativar app parceiro em {unidadeAtiva.nome}</div>
                        <button onClick={() => setMostrarAtivar(false)} className="text-gray-400 hover:text-gray-600"><X size={16} /></button>
                      </div>
                      {!clienteTemAcesso && (
                        <div className="bg-orange-100 border border-orange-200 rounded-lg p-3 mb-3 text-xs text-orange-800 flex items-start gap-2">
                          <AlertCircle size={14} className="mt-0.5 flex-shrink-0" />
                          <div><strong>Atenção:</strong> Cliente sem acesso ao sistema. Vá para a aba <strong>Dados</strong> e crie o acesso antes de ativar planos.</div>
                        </div>
                      )}
                      <div className="space-y-2">
                        {planosDisponiveisParaAtivar().map(p => (
                          <button key={p.id} onClick={() => { setModalAtivarPlano(p); setErroAtivacao('') }} disabled={!clienteTemAcesso}
                            className={`w-full bg-white border border-gray-200 rounded-xl p-3 flex items-center justify-between transition-all text-left ${clienteTemAcesso ? 'hover:border-primary-400 cursor-pointer' : 'opacity-50 cursor-not-allowed'}`}>
                            <div>
                              <div className="text-sm font-medium text-gray-900">{p.nome}</div>
                              <div className="text-xs text-gray-500">{p.creditos_mes} sessões/mês</div>
                            </div>
                            <Plus size={16} className="text-primary-600" />
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <button onClick={() => setMostrarAtivar(true)} className="btn btn-sm gap-1 text-primary-700 hover:bg-primary-50 border border-dashed border-primary-200 w-full justify-center py-2">
                      <Plus size={14} /> Ativar plano / app parceiro
                    </button>
                  )
                )}
              </div>
            )}

            {aba === 'vendas' && (
              <div>
                <div className="flex items-center justify-between mb-4">
                  <div className="text-sm font-semibold text-gray-900">Histórico de vendas</div>
                  <button onClick={abrirVenda} className="btn btn-sm gap-1 bg-green-600 text-white hover:bg-green-700"><ShoppingCart size={12} /> Nova venda</button>
                </div>
                {vendas.length === 0 ? (
                  <div className="card text-center py-12 text-gray-400 text-sm">Nenhuma venda registrada.</div>
                ) : (
                  <div className="space-y-2">
                    {vendas.map(v => {
                      const teveDesconto = v.desconto_percentual && v.desconto_percentual > 0
                      const ehCortesiaV = v.desconto_percentual === 100
                      return (
                        <div key={v.id} className="card">
                          <div className="flex items-start gap-3">
                            <div className={`w-10 h-10 rounded-xl ${ehCortesiaV ? 'bg-amber-100 text-amber-700' : 'bg-green-50 text-green-700'} flex items-center justify-center flex-shrink-0`}>
                              {ehCortesiaV ? <Gift size={18} /> : <Package size={18} />}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-semibold text-gray-900">{v.produtos?.nome || 'Produto removido'}</span>
                                <span className="text-xs px-2 py-0.5 rounded-full bg-green-100 text-green-700 font-medium">{v.quantidade}x</span>
                                {v.produtos?.subtipo === 'acesso' && <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 font-medium">Acesso</span>}
                                {v.produtos?.subtipo === 'pacote' && <span className="text-xs px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 font-medium">Pacote</span>}
                                {v.produtos?.subtipo === 'ilimitado_club' && <span className="text-xs px-2 py-0.5 rounded-full bg-green-100 text-green-700 font-medium">Ilimitado Club</span>}
                                {ehCortesiaV && <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 font-medium">🎁 Cortesia</span>}
                                {v.unidades?.nome && <span className="text-xs px-2 py-0.5 rounded-full bg-blue-50 text-blue-700">{v.unidades.nome}</span>}
                              </div>
                              <div className="flex items-center gap-3 mt-1 text-xs text-gray-500 flex-wrap">
                                {teveDesconto && !ehCortesiaV && v.valor_original && <span className="line-through text-gray-400">R$ {Number(v.valor_original).toFixed(2).replace('.', ',')}</span>}
                                <span className={`font-mono font-bold ${ehCortesiaV ? 'text-amber-700' : 'text-green-700'}`}>R$ {Number(v.valor_total).toFixed(2).replace('.', ',')}</span>
                                {teveDesconto && !ehCortesiaV && <span className="text-orange-600 font-medium">-{v.desconto_percentual}%</span>}
                                <span>{FORMAS_PAGAMENTO.find(f => f.key === v.forma_pagamento)?.label || v.forma_pagamento}</span>
                                <span>{new Date(v.vendido_em).toLocaleDateString('pt-BR')} {new Date(v.vendido_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
                              </div>
                              {v.perfis?.nome && <div className="text-xs text-gray-400 mt-0.5">Vendido por {v.perfis.nome}</div>}
                              {v.observacao && <div className="text-xs text-gray-500 mt-1 italic">{v.observacao}</div>}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {aba === 'agendamentos' && (
              <div>
                <div className="flex items-center justify-between mb-4">
                  <div className="text-sm font-semibold text-gray-900">Próximos agendamentos</div>
                  <button onClick={() => setAba('agendar')} className="btn btn-sm gap-1 bg-primary-600 text-white"><Plus size={12} /> Agendar CT</button>
                </div>
                {totalFuturos === 0 ? (
                  <div className="card text-center py-12 text-gray-400 text-sm">Nenhum agendamento futuro.</div>
                ) : (
                  <div className="space-y-2">
                    {itensFuturos.map(it => {
                      if (it.kind === 'ct') {
                      const ag = it.item
                      const cred = creditoLabel(ag.tipo_credito)
                      return (
                      <div key={ag.id} className="card border-l-4 border-l-blue-400">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-blue-50 flex flex-col items-center justify-center flex-shrink-0">
                            <div className="text-sm font-bold text-blue-700 leading-none">{new Date(ag.data + 'T12:00:00').getDate()}</div>
                            <div className="text-xs text-blue-500 uppercase">{new Date(ag.data + 'T12:00:00').toLocaleDateString('pt-BR', { month: 'short' })}</div>
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-base font-bold text-gray-900">Coach CT</span>
                              <span className="text-xs px-2 py-0.5 rounded-full bg-primary-100 text-primary-700 font-medium">Coach CT</span>
                              {numeroTreino.get(ag.id) && <span title="treino do mês" className="text-xs px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-bold font-mono">{numeroTreino.get(ag.id)}</span>}
                            </div>
                            <div className="flex items-center gap-1.5 flex-wrap text-xs text-gray-500 mt-0.5">
                              <span className="capitalize">{new Date(ag.data + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long' })}</span>
                              <span className="text-gray-300">·</span>
                              <span className="font-mono">{(ag.horario || '').slice(0,5)}</span>
                              {ag.unidades?.nome && <><span className="text-gray-300">·</span><span>{ag.unidades.nome}</span></>}
                            </div>
                            {cred.label && <div className="text-xs text-gray-500 mt-1">{cred.icon} {cred.label}</div>}
                            {(() => { const o = origemReserva((ag as any).criado_via); const q = reservadoEm((ag as any).created_at); if (!o && !q) return null; return (
                              <div className="flex items-center gap-1.5 flex-wrap text-xs text-gray-400 mt-0.5">
                                {o && <span className={`px-1.5 py-0.5 rounded-full ${o.cls}`}>{o.label}</span>}
                                {q && <span>agendado em {q}</span>}
                                <EmailReservaChip e={emailsReserva[ag.id]} />
                              </div>
                            )})()}
                          </div>
                          <button onClick={() => cancelarAgendamento(ag.id)} disabled={cancelandoId === ag.id} className="btn btn-sm gap-1 text-red-500 hover:bg-red-50 flex-shrink-0">
                            <X size={12} /> {cancelandoId === ag.id ? 'Cancelando...' : 'Cancelar'}
                          </button>
                        </div>
                      </div>
                      )
                      }
                      const cr = it.item
                      const oc = cr.club_ocorrencias
                      const aula = oc?.club_aulas
                      const data = oc?.data || ''
                      const cred = creditoLabel(cr.tipo_credito)
                      return (
                        <div key={cr.id} className="card border-l-4 border-l-purple-400">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-xl bg-purple-50 flex flex-col items-center justify-center flex-shrink-0">
                              <div className="text-sm font-bold text-purple-700 leading-none">{data ? new Date(data + 'T12:00:00').getDate() : '—'}</div>
                              <div className="text-xs text-purple-500 uppercase">{data ? new Date(data + 'T12:00:00').toLocaleDateString('pt-BR', { month: 'short' }) : ''}</div>
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-base font-bold text-gray-900">{tipoAulaLabel(aula?.tipo) || 'Club'}</span>
                                <span className="text-xs px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 font-medium">Club</span>
                                {cr.posicao && <span title="posição na aula" className="text-xs px-2 py-0.5 rounded-full bg-sky-100 text-sky-700 font-bold font-mono">{cr.posicao}</span>}
                                {numeroTreino.get(cr.id) && <span title="treino do mês" className="text-xs px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-bold font-mono">{numeroTreino.get(cr.id)}</span>}
                              </div>
                              <div className="flex items-center gap-1.5 flex-wrap text-xs text-gray-500 mt-0.5">
                                <span className="capitalize">{data ? new Date(data + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long' }) : '—'}</span>
                                <span className="text-gray-300">·</span>
                                <span className="font-mono">{(aula?.horario || '').slice(0,5)}</span>
                                {aula?.unidades?.nome && <><span className="text-gray-300">·</span><span>{aula.unidades.nome}</span></>}
                              </div>
                              {cred.label && <div className="text-xs text-gray-500 mt-1">{cred.icon} {(cr as any).creditos_avulsos?.observacao || cred.label}</div>}
                              {(() => { const o = origemReserva((cr as any).criado_via); const q = reservadoEm((cr as any).created_at); if (!o && !q) return null; return (
                                <div className="flex items-center gap-1.5 flex-wrap text-xs text-gray-400 mt-0.5">
                                  {o && <span className={`px-1.5 py-0.5 rounded-full ${o.cls}`}>{o.label}</span>}
                                  {q && <span>reservado em {q}</span>}
                                  <EmailReservaChip e={emailsReserva[cr.id]} />
                                </div>
                              )})()}
                            </div>
                            <button onClick={() => cancelarReservaClub(cr.id)} disabled={cancelandoId === cr.id} className="btn btn-sm gap-1 text-red-500 hover:bg-red-50 flex-shrink-0">
                              <X size={12} /> {cancelandoId === cr.id ? 'Cancelando...' : 'Cancelar'}
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {aba === 'historico' && (
              <div>
                <div className="text-sm font-semibold text-gray-900 mb-4">Histórico de treinos</div>
                {itensPassados.length === 0 ? (
                  <div className="card text-center py-12 text-gray-400 text-sm">Nenhum histórico encontrado.</div>
                ) : (
                  <div className="space-y-2">
                    {itensPassados.map(it => {
                      if (it.kind === 'walkin') {
                      const w = it.item
                      const uNome = todasUnidades.find((u: any) => u.id === w.unidade_id)?.nome
                      const pacote = (w as any).creditos_avulsos?.observacao
                      return (
                      <div key={w.id} className="card flex items-center gap-3 border-l-4 border-l-green-400">
                        <div className="w-10 h-10 rounded-xl flex flex-col items-center justify-center flex-shrink-0 bg-green-50">
                          <div className="text-sm font-bold leading-none text-green-700">{w.data ? new Date(w.data + 'T12:00:00').getDate() : '—'}</div>
                          <div className="text-xs uppercase text-green-500">{w.data ? new Date(w.data + 'T12:00:00').toLocaleDateString('pt-BR', { month: 'short' }) : ''}</div>
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-base font-bold text-gray-900">Musculação Livre</span>
                            <span className="text-xs px-2 py-0.5 rounded-full bg-teal-100 text-teal-700 font-medium">Walk-in CT</span>
                            <span className="text-xs px-2 py-0.5 rounded-full bg-green-100 text-green-700">Realizado</span>
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap text-xs text-gray-500 mt-0.5">
                            <span className="capitalize">{w.data ? new Date(w.data + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long' }) : '—'}</span>
                            {uNome && <><span className="text-gray-300">·</span><span>{uNome}</span></>}
                          </div>
                          {pacote && <div className="text-xs text-gray-500 mt-1">📦 {pacote}</div>}
                        </div>
                      </div>
                      )
                      }
                      if (it.kind === 'ct') {
                      const ag = it.item
                      const cred = creditoLabel(ag.tipo_credito)
                      return (
                      <div key={ag.id} className={`card flex items-center gap-3 border-l-4 ${ag.status === 'realizado' ? 'border-l-green-400' : ag.status === 'falta' ? 'border-l-orange-400' : 'border-l-gray-200'}`}>
                        <div className={`w-10 h-10 rounded-xl flex flex-col items-center justify-center flex-shrink-0 ${ag.status === 'realizado' ? 'bg-green-50' : ag.status === 'falta' ? 'bg-orange-50' : 'bg-gray-50'}`}>
                          <div className={`text-sm font-bold leading-none ${ag.status === 'realizado' ? 'text-green-700' : ag.status === 'falta' ? 'text-orange-700' : 'text-gray-500'}`}>{new Date(ag.data + 'T12:00:00').getDate()}</div>
                          <div className={`text-xs uppercase ${ag.status === 'realizado' ? 'text-green-500' : ag.status === 'falta' ? 'text-orange-500' : 'text-gray-400'}`}>{new Date(ag.data + 'T12:00:00').toLocaleDateString('pt-BR', { month: 'short' })}</div>
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-base font-bold text-gray-900">Coach CT</span>
                            <span className={`text-xs px-2 py-0.5 rounded-full ${statusConfig[ag.status]?.color}`}>{statusConfig[ag.status]?.label}</span>
                            {numeroTreino.get(ag.id) && <span title="treino do mês" className="text-xs px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-bold font-mono">{numeroTreino.get(ag.id)}</span>}
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap text-xs text-gray-500 mt-0.5">
                            <span className="capitalize">{new Date(ag.data + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long' })}</span>
                            <span className="text-gray-300">·</span>
                            <span className="font-mono">{(ag.horario || '').slice(0,5)}</span>
                            {ag.unidades?.nome && <><span className="text-gray-300">·</span><span>{ag.unidades.nome}</span></>}
                          </div>
                          {cred.label && <div className="text-xs text-gray-500 mt-1">{cred.icon} {cred.label}</div>}
                          {(() => { const o = origemReserva((ag as any).criado_via); const q = reservadoEm((ag as any).created_at); const c = ag.status === 'cancelado' ? reservadoEm((ag as any).cancelado_em) : null; if (!o && !q && !c) return null; return (
                            <div className="flex items-center gap-1.5 flex-wrap text-xs text-gray-400 mt-0.5">
                              {o && <span className={`px-1.5 py-0.5 rounded-full ${o.cls}`}>{o.label}</span>}
                              {q && <span>agendado em {q}</span>}
                              <EmailReservaChip e={emailsReserva[ag.id]} />
                              {c && <span className="text-red-500">· cancelado em {c}</span>}
                            </div>
                          )})()}
                        </div>
                        {/* Treino que já passou também pode ser cancelado pelo admin (ex.: coach faltou):
                            o crédito volta e, se estava como realizado, sai do pagamento do coach. */}
                        {ag.status !== 'cancelado' && (
                          <button
                            onClick={() => cancelarAgendamento(ag.id, ag.status === 'realizado'
                              ? 'Cancelar este treino já marcado como realizado? O crédito volta ao cliente e o treino sai do pagamento do coach.'
                              : 'Cancelar este treino que já passou? O crédito será devolvido ao cliente.')}
                            disabled={cancelandoId === ag.id} className="btn btn-sm gap-1 text-red-500 hover:bg-red-50 flex-shrink-0">
                            <X size={12} /> {cancelandoId === ag.id ? 'Cancelando...' : 'Cancelar'}
                          </button>
                        )}
                      </div>
                      )
                      }
                      const cr = it.item
                      const oc = cr.club_ocorrencias
                      const aula = oc?.club_aulas
                      const data = oc?.data || ''
                      const cred = creditoLabel(cr.tipo_credito)
                      return (
                        <div key={cr.id} className={`card flex items-center gap-3 border-l-4 ${cr.status === 'presente' ? 'border-l-green-400' : cr.status === 'falta' ? 'border-l-orange-400' : 'border-l-purple-200'}`}>
                          <div className={`w-10 h-10 rounded-xl flex flex-col items-center justify-center flex-shrink-0 ${cr.status === 'presente' ? 'bg-green-50' : cr.status === 'falta' ? 'bg-orange-50' : 'bg-purple-50'}`}>
                            <div className={`text-sm font-bold leading-none ${cr.status === 'presente' ? 'text-green-700' : cr.status === 'falta' ? 'text-orange-700' : 'text-purple-700'}`}>{data ? new Date(data + 'T12:00:00').getDate() : '—'}</div>
                            <div className={`text-xs uppercase ${cr.status === 'presente' ? 'text-green-500' : cr.status === 'falta' ? 'text-orange-500' : 'text-purple-500'}`}>{data ? new Date(data + 'T12:00:00').toLocaleDateString('pt-BR', { month: 'short' }) : ''}</div>
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-base font-bold text-gray-900">{tipoAulaLabel(aula?.tipo) || 'Club'}</span>
                              <span className="text-xs px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 font-medium">Club</span>
                              {cr.posicao && <span title="posição na aula" className="text-xs px-2 py-0.5 rounded-full bg-sky-100 text-sky-700 font-bold font-mono">{cr.posicao}</span>}
                              <span className={`text-xs px-2 py-0.5 rounded-full ${statusConfig[cr.status]?.color || 'bg-gray-100 text-gray-600'}`}>{statusConfig[cr.status]?.label || cr.status}</span>
                              {numeroTreino.get(cr.id) && <span title="treino do mês" className="text-xs px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-bold font-mono">{numeroTreino.get(cr.id)}</span>}
                            </div>
                            <div className="flex items-center gap-1.5 flex-wrap text-xs text-gray-500 mt-0.5">
                              <span className="capitalize">{data ? new Date(data + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long' }) : '—'}</span>
                              <span className="text-gray-300">·</span>
                              <span className="font-mono">{(aula?.horario || '').slice(0,5)}</span>
                              {aula?.unidades?.nome && <><span className="text-gray-300">·</span><span>{aula.unidades.nome}</span></>}
                            </div>
                            {cred.label && <div className="text-xs text-gray-500 mt-1">{cred.icon} {(cr as any).creditos_avulsos?.observacao || cred.label}</div>}
                            {(() => { const o = origemReserva((cr as any).criado_via); const q = reservadoEm((cr as any).created_at); const c = cr.status === 'cancelado' ? reservadoEm((cr as any).cancelado_em) : null; if (!o && !q && !c) return null; return (
                              <div className="flex items-center gap-1.5 flex-wrap text-xs text-gray-400 mt-0.5">
                                {o && <span className={`px-1.5 py-0.5 rounded-full ${o.cls}`}>{o.label}</span>}
                                {q && <span>reservado em {q}</span>}
                                <EmailReservaChip e={emailsReserva[cr.id]} />
                                {c && <span className="text-red-500">· cancelado em {c}</span>}
                              </div>
                            )})()}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {aba === 'agendar' && (
              <div>
                <div className="text-sm font-semibold text-gray-900 mb-4">Agendar em {unidadeAtiva.nome}</div>
                <div className="card">
                  <div className="flex items-center gap-2 mb-3">
                    <button onClick={() => { setSemanaOffset(o => Math.max(0, o - 1)); setDiaSel(0) }} disabled={semanaOffset === 0}
                      className="w-8 h-8 rounded-full border border-gray-200 flex items-center justify-center text-gray-500 disabled:opacity-30 flex-shrink-0">‹</button>
                    {/* mobile: os 7 dias rolam na horizontal dentro da faixa */}
                    <div className="flex gap-1 flex-1 min-w-0 overflow-x-auto md:overflow-visible">
                      {diasSemana.map((d, i) => (
                        <button key={i} onClick={() => setDiaSel(i)}
                          className={`flex-1 min-w-[44px] md:min-w-min py-2 rounded-lg text-center transition-all ${i === diaSel ? 'bg-primary-600 text-white' : 'bg-gray-50 border border-gray-200 text-gray-600 hover:border-primary-300'}`}>
                          <div className="text-xs font-medium">{DIAS_SEMANA[d.getDay()]}</div>
                          <div className="text-sm font-bold">{d.getDate()}</div>
                        </button>
                      ))}
                    </div>
                    <button onClick={() => { setSemanaOffset(o => Math.min(3, o + 1)); setDiaSel(0) }} disabled={semanaOffset === 3}
                      className="w-8 h-8 rounded-full border border-gray-200 flex items-center justify-center text-gray-500 disabled:opacity-30 flex-shrink-0">›</button>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {horariosSel.length === 0 && <div className="col-span-3 text-center py-6 text-gray-400 text-sm">Nenhum horário disponível.</div>}
                    {horariosSel.map(h => (
                      <button key={h.hora} onClick={() => h.livres > 0 && abrirModal(h.hora)} disabled={h.livres === 0}
                        className={`py-3 px-3 rounded-xl text-sm font-medium border transition-all ${h.livres === 0 ? 'bg-gray-50 text-gray-300 border-gray-100 cursor-not-allowed' : 'bg-white border-gray-200 text-gray-700 hover:border-primary-400 hover:bg-primary-50 active:scale-95'}`}>
                        <div className="font-bold">{h.hora}</div>
                        <div className="text-xs opacity-70 mt-0.5">{h.livres === 0 ? 'Lotado' : `${h.livres} vaga${h.livres !== 1 ? 's' : ''}`}</div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {modalFoto && (
        <div className="fixed inset-0 bg-black/70 z-[70] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <div>
                <div className="font-bold text-gray-900 flex items-center gap-2"><Camera size={18} className="text-primary-600" /> Foto facial</div>
                <div className="text-xs text-gray-400 mt-0.5">{clienteSel?.nome} · CPF {clienteSel?.cpf}</div>
              </div>
              <button onClick={fecharModalFoto} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
            </div>
            <input type="file" accept="image/jpeg,image/png" ref={fileInputRef} onChange={processarArquivoUpload} style={{ display: 'none' }} />
            {!fotoCapturada ? (
              <>
                <div className="bg-black rounded-xl overflow-hidden mb-3 aspect-[4/3] relative">
                  <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
                  {!streamCam && <div className="absolute inset-0 flex items-center justify-center text-white text-sm">Carregando câmera...</div>}
                </div>
                <canvas ref={canvasRef} style={{ display: 'none' }} />
                <div className="flex gap-2">
                  <button onClick={capturarFoto} disabled={!streamCam} className="btn flex-1 bg-primary-600 text-white hover:bg-primary-700 gap-1 disabled:opacity-50"><Camera size={14} /> Tirar foto</button>
                  <button onClick={clicarUpload} className="btn gap-1 border border-gray-200 text-gray-700 hover:bg-gray-50"><Upload size={14} /> Enviar arquivo</button>
                </div>
              </>
            ) : (
              <>
                <div className="bg-gray-100 rounded-xl overflow-hidden mb-3 aspect-[4/3]">
                  <img src={fotoCapturada} alt="Captura" className="w-full h-full object-cover" />
                </div>
                <div className="flex gap-2">
                  <button onClick={descartarCaptura} className="btn flex-1 border border-gray-200 text-gray-700 hover:bg-gray-50 gap-1"><X size={14} /> Tirar outra</button>
                  <button onClick={salvarFoto} disabled={salvandoFoto} className="btn flex-1 bg-green-600 text-white hover:bg-green-700 gap-1 disabled:opacity-50"><Check size={14} /> {salvandoFoto ? 'Salvando...' : 'Confirmar e salvar'}</button>
                </div>
              </>
            )}
            {erroFoto && <div className="bg-red-50 border border-red-200 rounded-lg p-3 mt-3 text-sm text-red-600 flex items-start gap-2"><AlertCircle size={14} className="mt-0.5 flex-shrink-0" />{erroFoto}</div>}
            <div className="text-xs text-gray-400 text-center mt-4">📸 Tire a foto com boa iluminação, rosto centralizado e sem óculos escuros ou bonés.</div>
          </div>
        </div>
      )}

      {modalSlot && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-end sm:items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-sm p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <div className="font-bold text-gray-900">Confirmar agendamento</div>
                <div className="text-sm text-gray-400 mt-0.5 capitalize">{new Date(modalSlot.data + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })} · {modalSlot.hora}</div>
                <div className="text-xs text-gray-400">{unidadeAtiva.nome}</div>
              </div>
              <button onClick={() => setModalSlot(null)} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
            </div>
            <div className="mb-4">
              <div className="text-xs text-gray-400 mb-2 uppercase tracking-wide font-semibold">Usar crédito de</div>
              <div className="space-y-2">
                {saldosUnidadeAtiva.length === 0 ? (
                  <div className="bg-orange-50 border border-orange-200 rounded-xl p-3 text-sm text-orange-700">Cliente sem créditos disponíveis nesta unidade.</div>
                ) : (
                  saldosUnidadeAtiva.map(([key, info]: [string, any]) => {
                    const restante = info.disponivel; const semSaldo = restante <= 0
                    // Grava a CHAVE do saldo ('avulso_just_ct'), nunca o tipo_plano ('avulso'):
                    // a trigger que baixa o crédito e a contagem do saldo casam por tipo+unidade.
                    return (
                      <div key={key} onClick={() => !semSaldo && setTipoCredito(key)}
                        className={`border rounded-xl p-3 flex items-center gap-3 transition-all ${semSaldo ? 'opacity-40 cursor-not-allowed border-gray-100 bg-gray-50' : tipoCredito === key ? 'bg-primary-50 border-primary-400 cursor-pointer' : 'border-gray-200 hover:border-primary-200 cursor-pointer bg-white'}`}>
                        <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${tipoCredito === key ? 'border-primary-600 bg-primary-600' : 'border-gray-300'}`}>
                          {tipoCredito === key && <div className="w-2 h-2 rounded-full bg-white" />}
                        </div>
                        <div className="flex-1">
                          <div className="text-sm font-semibold text-gray-900 capitalize">{info.tipo_plano}</div>
                          <div className="text-xs text-gray-400">{restante} sessão{restante !== 1 ? 'ões' : ''} restante{restante !== 1 ? 's' : ''}</div>
                        </div>
                        {semSaldo && <span className="text-xs text-red-400 font-medium">Sem saldo</span>}
                      </div>
                    )
                  })
                )}
              </div>
            </div>
            {modalPro && (
              <div className="mb-4">
                <div className="text-xs text-gray-400 mb-2 uppercase tracking-wide font-semibold">Coach (cliente PRO)</div>
                <select value={coachEscolhido} onChange={e => setCoachEscolhido(e.target.value)} className="input w-full">
                  <option value="">Qualquer coach disponível</option>
                  {coachesModal.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
                </select>
                {coachesModal.length === 0 && <div className="text-xs text-gray-400 mt-1.5">Sem coaches disponíveis pra escolha neste horário.</div>}
              </div>
            )}
            {erroModal && <div className="bg-red-50 border border-red-200 rounded-lg p-3 mb-4 text-sm text-red-600">{erroModal}</div>}
            <div className="flex gap-2">
              <button onClick={() => setModalSlot(null)} className="btn flex-1 text-gray-500 border border-gray-200">Cancelar</button>
              <button onClick={confirmarAgendamento} disabled={agendando || !tipoCredito}
                className={`btn flex-1 font-medium transition-all ${tipoCredito ? 'bg-primary-600 text-white hover:bg-primary-700' : 'bg-gray-100 text-gray-400 cursor-not-allowed'}`}>
                <Calendar size={14} className="mr-1.5" />{agendando ? 'Confirmando...' : 'Confirmar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {modalVenda && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
            {vendaSucesso ? (
            <div>
              <div className="flex items-center justify-between mb-4">
                <div className="font-bold text-gray-900 flex items-center gap-2"><CheckCircle2 size={18} className="text-green-600"/> Venda registrada</div>
                <button onClick={fecharModalVenda} className="text-gray-400 hover:text-gray-600"><X size={18}/></button>
              </div>

              <div className="bg-green-50 border border-green-200 rounded-xl p-4 mb-4 flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-green-100 text-green-600 flex items-center justify-center flex-shrink-0"><Check size={18}/></div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-gray-900 truncate">{vendaSucesso.nome_produto || 'Produto'}</div>
                  <div className="text-xs text-gray-500 mt-0.5">para {vendaSucesso.cliente_nome}</div>
                </div>
              </div>

              {vendaSucesso.walkin && (
                entradaStatus === 'ok' ? (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 mb-4 flex items-center gap-3">
                    <CheckCircle2 size={20} className="text-emerald-600 flex-shrink-0"/>
                    <div className="text-sm text-emerald-800"><strong>Entrada registrada</strong> na Musculação Livre — 1 crédito descontado.</div>
                  </div>
                ) : (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 mb-4">
                    <div className="flex items-start gap-3 mb-3">
                      <Dumbbell size={18} className="text-emerald-600 mt-0.5 flex-shrink-0"/>
                      <div className="text-sm text-emerald-900">Vai treinar agora? Registre a entrada na <strong>Musculação Livre</strong> sem sair daqui — desconta 1 crédito avulso.</div>
                    </div>
                    {entradaErro && (
                      <div className="bg-red-50 border border-red-200 rounded-lg p-2.5 mb-3 text-sm text-red-600 flex items-start gap-2">
                        <AlertCircle size={14} className="mt-0.5 flex-shrink-0"/>{entradaErro}
                      </div>
                    )}
                    <button onClick={registrarEntradaWalkin} disabled={entradaStatus==='registrando'}
                      className="btn w-full gap-2 bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60 font-semibold">
                      <Dumbbell size={16}/> {entradaStatus==='registrando' ? 'Registrando...' : 'Registrar entrada na musculação agora'}
                    </button>
                  </div>
                )
              )}

              <button onClick={fecharModalVenda} className="btn w-full text-gray-600 border border-gray-200">
                {entradaStatus === 'ok' ? 'Concluir' : 'Fechar'}
              </button>
            </div>
            ) : (
            <>
            <div className="flex items-center justify-between mb-5">
              <div>
                {/* ✅ PATCH: título do modal também atualizado */}
                <div className="font-bold text-gray-900 flex items-center gap-2"><ShoppingCart size={18} className="text-green-600" /> Venda</div>
                <div className="text-xs text-gray-400 mt-0.5">para {clienteSel?.nome} · {unidadeAtiva.nome}</div>
              </div>
              <button onClick={() => setModalVenda(false)} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
            </div>
            {produtosDisp.length === 0 ? (
              <div className="bg-orange-50 border border-orange-200 rounded-xl p-4 text-sm text-orange-700">Nenhum produto ativo disponível para esta unidade.</div>
            ) : (
              <div className="space-y-4">
                <div>
                  <label className="text-xs text-gray-500 mb-2 block font-medium uppercase tracking-wide">Produto</label>
                  <div className="space-y-2">
                    {produtosDisp.map(p => (
                      <label key={p.id} className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all ${formVenda.produto_id === p.id ? 'border-green-400 bg-green-50' : 'border-gray-200'}`}>
                        <input type="radio" checked={formVenda.produto_id === p.id} onChange={() => selecionarProduto(p.id)} className="mt-1 accent-green-600" />
                        <div className="flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-medium text-gray-900">{p.nome}</span>
                            {/* ✅ PATCH 3: badges por subtipo */}
                            {p.subtipo === 'acesso' && <span className="text-xs px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 font-medium">Acesso</span>}
                            {p.subtipo === 'pacote' && <span className="text-xs px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700 font-medium">Pacote</span>}
                            {p.subtipo === 'ilimitado_club' && <span className="text-xs px-1.5 py-0.5 rounded-full bg-green-100 text-green-700 font-medium">Ilimitado Club</span>}
                          </div>
                          <div className="text-xs text-gray-500 mt-0.5">R$ {Number(p.valor).toFixed(2).replace('.', ',')}{p.subtipo === 'acesso' ? ` · ${p.dias_validade} dias de acesso` : (p.creditos_por_venda > 1 ? ` · ${p.creditos_por_venda} créditos` : '')}{p.subtipo !== 'acesso' && p.dias_validade && ` · validade ${p.dias_validade} dias`}</div>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-gray-500 mb-1 block font-medium">Quantidade</label>
                    <input type="number" min={1} max={20} className="input w-full" value={formVenda.quantidade} onChange={e => setFormVenda({ ...formVenda, quantidade: parseInt(e.target.value) || 1 })} />
                    {ehAcesso && formVenda.quantidade > 1 && <div className="text-xs text-amber-600 mt-1">⚠️ Vai somar a vigência</div>}
                  </div>
                  <div>
                    <label className="text-xs text-gray-500 mb-1 block font-medium">Valor unitário (R$)</label>
                    <input type="number" min={0} step="0.01" className="input w-full" value={formVenda.valor_unitario} onChange={e => setFormVenda({ ...formVenda, valor_unitario: parseFloat(e.target.value) || 0 })} />
                  </div>
                </div>
                {temMultiplasUnidades && (
                  <div className="bg-blue-50 border border-blue-200 rounded-xl p-3">
                    <label className="text-xs font-semibold uppercase tracking-wide text-blue-800 mb-1 block">Faturamento</label>
                    {produtoAmarrado ? (
                      <div className="text-sm text-blue-900">
                        {produtoSelecionado?.unidades?.nome || unidadesPermitidas.find(u => u.id === produtoSelecionado?.unidade_id)?.nome || 'Unidade do produto'}
                        <span className="text-xs text-blue-600 block mt-0.5">Produto exclusivo desta unidade — receita fixa aqui.</span>
                      </div>
                    ) : (
                      <>
                        <select className="input w-full" value={formVenda.unidade_faturamento_id}
                          onChange={e => setFormVenda({ ...formVenda, unidade_faturamento_id: e.target.value })}>
                          {unidadesPermitidas.map(u => (
                            <option key={u.id} value={u.id}>{u.nome}</option>
                          ))}
                        </select>
                        <span className="text-xs text-blue-600 block mt-1">Onde a receita será contabilizada. Não muda onde os créditos valem.</span>
                      </>
                    )}
                  </div>
                )}
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wide text-amber-800">Desconto</span>
                    {ehCortesia ? (
                      <button onClick={limparDesconto} className="text-xs text-red-600 hover:underline">Remover cortesia</button>
                    ) : (
                      <button onClick={aplicarCortesia} className="btn btn-sm gap-1 bg-amber-500 text-white hover:bg-amber-600 text-xs"><Gift size={12} /> Cortesia 100%</button>
                    )}
                  </div>
                  {!ehCortesia && (
                    <div className="flex items-center gap-2">
                      <input type="number" min={0} max={100} step={1} className="input flex-1" placeholder="0"
                        value={formVenda.desconto_percentual || ''} onChange={e => setFormVenda({ ...formVenda, desconto_percentual: parseFloat(e.target.value) || 0 })} />
                      <span className="text-sm text-amber-800 font-medium">%</span>
                    </div>
                  )}
                </div>
                <div className={`rounded-xl p-3 ${ehCortesia ? 'bg-amber-50 border border-amber-300' : 'bg-green-50 border border-green-200'}`}>
                  {formVenda.desconto_percentual > 0 && !ehCortesia && (
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs text-gray-500">Valor original</span>
                      <span className="text-sm text-gray-500 line-through font-mono">R$ {valorOriginal.toFixed(2).replace('.', ',')}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <span className={`text-sm font-medium ${ehCortesia ? 'text-amber-800' : 'text-green-800'}`}>{ehCortesia ? '🎁 Cortesia (sem cobrança)' : 'Total da venda'}</span>
                    <span className={`font-mono text-xl font-bold ${ehCortesia ? 'text-amber-700' : 'text-green-700'}`}>R$ {valorTotalComDesconto.toFixed(2).replace('.', ',')}</span>
                  </div>
                  {ehAcesso && produtoSelecionado && <div className="mt-2 pt-2 border-t border-green-200 text-xs text-amber-700">📅 Vigência: {produtoSelecionado.dias_validade * formVenda.quantidade} dias a partir de hoje</div>}
                </div>
                {!ehCortesia && (
                  <div>
                    <label className="text-xs text-gray-500 mb-2 block font-medium uppercase tracking-wide">Forma de pagamento</label>
                    <div className="grid grid-cols-2 gap-2">
                      {FORMAS_PAGAMENTO.filter(f => f.key !== 'cortesia').map(f => (
                        <button key={f.key} onClick={() => setFormVenda({ ...formVenda, forma_pagamento: f.key })}
                          className={`p-3 rounded-xl border text-sm font-medium transition-all ${formVenda.forma_pagamento === f.key ? 'border-green-400 bg-green-50 text-green-700' : 'border-gray-200 text-gray-600 hover:border-gray-300'}`}>
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div>
                  <label className="text-xs text-gray-500 mb-1 block font-medium">Observação (opcional)</label>
                  <textarea className="input w-full resize-none" rows={2} value={formVenda.observacao}
                    onChange={e => setFormVenda({ ...formVenda, observacao: e.target.value })}
                    placeholder={ehCortesia ? "Ex: cortesia primeiro cliente go-live" : "Ex: cliente pagou parcelado..."} />
                </div>
                {erroVenda && <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-600 flex items-start gap-2"><AlertCircle size={14} className="mt-0.5 flex-shrink-0" />{erroVenda}</div>}
                <div className="flex gap-2">
                  <button onClick={() => setModalVenda(false)} className="btn flex-1 text-gray-500 border border-gray-200">Cancelar</button>
                  <button onClick={confirmarVenda} disabled={vendendo} className={`btn flex-1 text-white gap-1 ${ehCortesia ? 'bg-amber-500 hover:bg-amber-600' : 'bg-green-600 hover:bg-green-700'}`}>
                    {ehCortesia ? <Gift size={14} /> : <DollarSign size={14} />}{vendendo ? 'Registrando...' : ehCortesia ? 'Confirmar cortesia' : 'Confirmar venda'}
                  </button>
                </div>
              </div>
            )}
            </>
            )}
          </div>
        </div>
      )}

      {modalAtivarPlano && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <div className="font-bold text-gray-900">Ativar plano</div>
              <button onClick={() => setModalAtivarPlano(null)} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
            </div>
            <div className="bg-primary-50 border border-primary-200 rounded-xl p-4 mb-4">
              <div className="font-semibold text-primary-900">{modalAtivarPlano.nome}</div>
              <div className="text-xs text-primary-700 mt-1">{modalAtivarPlano.creditos_mes} sessões/mês em {unidadeAtiva.nome}</div>
            </div>
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 mb-4 text-xs text-blue-800 space-y-2">
              <div className="font-semibold flex items-center gap-1"><Mail size={12} /> Como funciona</div>
              <div className="leading-relaxed">Será gerado um link único para o cliente <strong>{clienteSel?.nome}</strong> aceitar o Termo de Adesão. Após a ativação, você pode <strong>enviar por email</strong> ou <strong>copiar o link</strong> para mandar via WhatsApp.</div>
              <div className="leading-relaxed pt-1 border-t border-blue-200">⚠️ Os créditos só serão liberados após o cliente aceitar o termo.</div>
            </div>
            {erroAtivacao && <div className="bg-red-50 border border-red-200 rounded-lg p-3 mb-4 text-sm text-red-600">{erroAtivacao}</div>}
            <div className="flex gap-2">
              <button onClick={() => setModalAtivarPlano(null)} className="btn flex-1 text-gray-500 border border-gray-200">Cancelar</button>
              <button onClick={() => ativarPlano(modalAtivarPlano.id)} disabled={salvandoPlano} className="btn flex-1 bg-primary-600 text-white hover:bg-primary-700 disabled:opacity-50">
                {salvandoPlano ? 'Gerando link...' : 'Gerar link de aceite'}
              </button>
            </div>
          </div>
        </div>
      )}

      {modalLinkAceite && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <div>
                <div className="font-bold text-gray-900 flex items-center gap-2"><Check size={18} className="text-green-600" /> Link de aceite gerado</div>
                <div className="text-xs text-gray-400 mt-0.5">{modalLinkAceite.plano?.nome}</div>
              </div>
              <button onClick={() => setModalLinkAceite(null)} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
            </div>
            <div className="bg-orange-50 border border-orange-200 rounded-xl p-3 mb-4 text-xs text-orange-800">
              <div className="font-semibold mb-1 flex items-center gap-1"><Clock size={12} /> Aguardando aceite do cliente</div>
              <div className="leading-relaxed">O cliente precisa acessar o link e confirmar o aceite digitalmente. Os créditos só serão liberados após o aceite.</div>
            </div>
            <div className="mb-4">
              <div className="text-xs text-gray-500 mb-2 font-semibold uppercase tracking-wide">Link de aceite</div>
              <div className="bg-gray-50 border border-gray-200 rounded-xl p-3 break-all text-xs text-gray-700 font-mono mb-2">{modalLinkAceite.link}</div>
              <button onClick={copiarLink} className={`w-full btn gap-1 ${copiado ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
                {copiado ? <><Check size={14} /> Copiado!</> : <><Copy size={14} /> Copiar link</>}
              </button>
            </div>
            <div className="border-t border-gray-200 pt-4">
              <div className="text-xs text-gray-500 mb-2 font-semibold uppercase tracking-wide">Enviar por email</div>
              <div className="text-xs text-gray-500 mb-3">Email do cliente: <strong className="text-gray-700">{clienteSel?.email}</strong></div>
              {emailEnviado ? (
                <div className="bg-green-50 border border-green-200 rounded-xl p-3 text-sm text-green-700 flex items-center gap-2"><Check size={14} /> Email enviado com sucesso!</div>
              ) : (
                <button onClick={enviarEmailAceite} disabled={enviandoEmail} className="w-full btn gap-1 bg-primary-600 text-white hover:bg-primary-700 disabled:opacity-50">
                  <Mail size={14} /> {enviandoEmail ? 'Enviando...' : 'Enviar email com o link'}
                </button>
              )}
              {erroEmail && <div className="bg-red-50 border border-red-200 rounded-lg p-3 mt-3 text-xs text-red-600 flex items-start gap-2"><AlertCircle size={12} className="mt-0.5 flex-shrink-0" />{erroEmail}</div>}
            </div>
            <button onClick={() => setModalLinkAceite(null)} className="w-full mt-4 btn text-gray-500 border border-gray-200">Fechar</button>
          </div>
        </div>
      )}

      {modalVencimento && (
        <div className="fixed inset-0 bg-black/60 z-[60] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <div className="font-bold text-gray-900 flex items-center gap-2"><CalendarClock size={18} className="text-amber-600" /> Ajustar vencimento</div>
                <div className="text-xs text-gray-400 mt-0.5">{modalVencimento.produtos?.nome || modalVencimento.planos_disponiveis?.nome}</div>
              </div>
              <button onClick={() => setModalVencimento(null)} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
            </div>
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 mb-4 text-xs text-amber-800">💡 Use este ajuste quando o cliente comprou o plano fora do sistema e você precisa ajustar o vencimento.</div>
            <div className="space-y-3">
              <div>
                <div className="text-xs text-gray-500 mb-1">Início do plano</div>
                <div className="text-sm font-medium text-gray-900">{modalVencimento.inicio ? formatarBR(modalVencimento.inicio) : '—'}</div>
              </div>
              <div>
                <label className="text-xs text-gray-500 mb-1 block font-medium">Nova data de vencimento</label>
                <input type="date" className="input w-full" value={novoVencimento} onChange={e => setNovoVencimento(e.target.value)} />
                <div className="text-xs text-gray-400 mt-1">Vencimento atual: {modalVencimento.fim ? formatarBR(modalVencimento.fim) : '—'}</div>
              </div>
            </div>
            {erroVencimento && <div className="bg-red-50 border border-red-200 rounded-lg p-3 mt-3 text-sm text-red-600 flex items-start gap-2"><AlertCircle size={14} className="mt-0.5 flex-shrink-0" />{erroVencimento}</div>}
            <div className="flex gap-2 mt-6">
              <button onClick={() => setModalVencimento(null)} className="btn flex-1 text-gray-500 border border-gray-200">Cancelar</button>
              <button onClick={salvarNovoVencimento} disabled={ajustandoVencimento} className="btn flex-1 bg-amber-500 text-white hover:bg-amber-600 gap-1">
                <Check size={12} /> {ajustandoVencimento ? 'Salvando...' : 'Salvar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {modalValidadeAvulso && (
        <div className="fixed inset-0 bg-black/60 z-[60] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <div className="font-bold text-gray-900 flex items-center gap-2"><Package size={18} className="text-blue-600" /> Validade do pacote</div>
                <div className="text-xs text-gray-400 mt-0.5">{modalValidadeAvulso.observacao || 'Créditos avulsos'}{modalValidadeAvulso.unidade_nome ? ` · ${modalValidadeAvulso.unidade_nome}` : ' · todas as unidades'}</div>
              </div>
              <button onClick={() => setModalValidadeAvulso(null)} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
            </div>
            <div className="grid grid-cols-3 gap-2 mb-4">
              <div className="bg-blue-50 rounded-lg p-2 text-center border border-blue-100">
                <div className="text-2xl font-bold text-blue-600">{modalValidadeAvulso.disponiveis}</div>
                <div className="text-xs text-gray-500 mt-0.5">disponíveis</div>
              </div>
              <div className="bg-gray-50 rounded-lg p-2 text-center border border-gray-100">
                <div className="text-2xl font-bold text-gray-400">{modalValidadeAvulso.usados}</div>
                <div className="text-xs text-gray-500 mt-0.5">usados</div>
              </div>
              <div className="bg-gray-50 rounded-lg p-2 text-center border border-gray-100">
                <div className="text-2xl font-bold text-gray-700">{modalValidadeAvulso.total}</div>
                <div className="text-xs text-gray-500 mt-0.5">total</div>
              </div>
            </div>
            <div>
              <label className="text-xs text-gray-500 mb-1 block font-medium">Nova data de validade</label>
              <input type="date" className="input w-full" value={novaValidadeAvulso} onChange={e => setNovaValidadeAvulso(e.target.value)} />
              <div className="text-xs text-gray-400 mt-1">Validade atual: {modalValidadeAvulso.validade ? formatarBR(modalValidadeAvulso.validade) : '—'}</div>
              <div className="text-xs text-gray-400 mt-0.5">Aplica a todos os {modalValidadeAvulso.total} créditos do pacote (usados e não usados).</div>
            </div>
            {erroAvulso && <div className="bg-red-50 border border-red-200 rounded-lg p-3 mt-3 text-sm text-red-600 flex items-start gap-2"><AlertCircle size={14} className="mt-0.5 flex-shrink-0" />{erroAvulso}</div>}
            <div className="flex gap-2 mt-6">
              <button onClick={() => setModalValidadeAvulso(null)} className="btn flex-1 text-gray-500 border border-gray-200">Fechar</button>
              <button onClick={salvarValidadeAvulso} disabled={salvandoAvulso || cancelandoAvulso} className="btn flex-1 bg-blue-500 text-white hover:bg-blue-600 gap-1 disabled:opacity-50">
                <Check size={12} /> {salvandoAvulso ? 'Salvando...' : 'Salvar validade'}
              </button>
            </div>
            {modalValidadeAvulso.disponiveis > 0 && (
              <div className="mt-3 pt-3 border-t border-gray-100">
                <button onClick={cancelarCreditosNaoUsados} disabled={salvandoAvulso || cancelandoAvulso} className="btn btn-sm gap-1 text-red-500 hover:bg-red-50 w-full justify-center disabled:opacity-50">
                  <Trash2 size={12} /> {cancelandoAvulso ? 'Cancelando...' : `Cancelar ${modalValidadeAvulso.disponiveis} créditos não usados`}
                </button>
                <div className="text-xs text-gray-400 mt-1 text-center leading-relaxed">Marca só os não usados como vencidos (validade = ontem). Reaparecem como pacote vencido — reversível ajustando a validade de novo.</div>
              </div>
            )}
          </div>
        </div>
      )}

      {novoCliente && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-2">
              <div className="font-semibold text-gray-900 text-lg flex items-center gap-2"><UserPlus size={20} className="text-primary-600" /> Novo cliente</div>
              <button onClick={() => setNovoCliente(false)} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
            </div>
            <div className="text-xs text-gray-500 mb-4">Após cadastrar, o sistema criará automaticamente o acesso e enviará as boas-vindas por email.</div>
            <div className="space-y-3">
              {[
                { label: 'Nome completo', key: 'nome', type: 'text', placeholder: 'Ex: Maria Silva', required: true },
                { label: 'Email', key: 'email', type: 'email', placeholder: 'cliente@email.com', required: true, hint: 'Será usado para acesso ao sistema' },
                { label: 'Telefone', key: 'telefone', type: 'text', placeholder: '(11) 99999-9999', required: false },
                { label: 'CPF', key: 'cpf', type: 'text', placeholder: '00000000000', required: true },
              ].map(f => (
                <div key={f.key}>
                  <label className="text-xs text-gray-500 mb-1 block font-medium">{f.label} {f.required && <span className="text-red-500">*</span>}</label>
                  <input type={f.type} className="input w-full" placeholder={f.placeholder}
                    value={(formNovo as any)[f.key]} onChange={e => setFormNovo({ ...formNovo, [f.key]: e.target.value })} />
                  {(f as any).hint && <div className="text-xs text-gray-400 mt-1">{(f as any).hint}</div>}
                </div>
              ))}
            </div>
            {erroCriar && <div className="bg-red-50 border border-red-200 rounded-lg p-3 mt-3 text-sm text-red-600 flex items-start gap-2"><AlertCircle size={14} className="mt-0.5 flex-shrink-0" />{erroCriar}</div>}
            <div className="flex gap-2 mt-6">
              <button onClick={() => setNovoCliente(false)} className="btn flex-1 text-gray-500 border border-gray-200">Cancelar</button>
              <button onClick={criarCliente} disabled={criando} className="btn flex-1 bg-primary-600 text-white font-medium gap-1">
                <UserPlus size={14} />{criando ? 'Cadastrando...' : 'Cadastrar e criar acesso'}
              </button>
            </div>
          </div>
        </div>
      )}

      {modalAcessoCriado && (
        <div className="fixed inset-0 bg-black/60 z-[60] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <div className="font-bold text-gray-900 flex items-center gap-2"><Check size={18} className="text-green-600" />{modalAcessoCriado.sucessoEmail ? 'Acesso criado com sucesso' : 'Acesso criado'}</div>
              <button onClick={() => setModalAcessoCriado(null)} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
            </div>
            {modalAcessoCriado.sucessoEmail ? (
              <div className="bg-green-50 border border-green-200 rounded-xl p-4 mb-4">
                <div className="flex items-start gap-3">
                  <Mail size={20} className="text-green-600 flex-shrink-0 mt-0.5" />
                  <div>
                    <div className="text-sm font-semibold text-green-900 mb-1">Email de boas-vindas enviado</div>
                    <div className="text-xs text-green-700 leading-relaxed">O cliente recebeu em <strong>{modalAcessoCriado.email}</strong> um email com os dados de acesso e a senha provisória.</div>
                  </div>
                </div>
              </div>
            ) : (
              <>
                <div className="bg-orange-50 border border-orange-200 rounded-xl p-3 mb-4 text-xs text-orange-800">
                  <div className="font-semibold mb-1">⚠️ Email não foi enviado</div>
                  <div className="leading-relaxed">O acesso foi criado, mas o email falhou. Anote a senha provisória.</div>
                </div>
                <div className="bg-gray-900 rounded-xl p-4 mb-4">
                  <div className="text-xs text-gray-400 uppercase tracking-wide font-semibold mb-2">Senha provisória</div>
                  <div className="font-mono text-2xl text-primary-300 font-bold tracking-wider mb-2">{modalAcessoCriado.senha}</div>
                  <div className="text-xs text-gray-400">Email: <span className="text-white font-mono">{modalAcessoCriado.email}</span></div>
                </div>
              </>
            )}
            <button onClick={() => setModalAcessoCriado(null)} className="w-full btn bg-primary-600 text-white hover:bg-primary-700">Entendi</button>
          </div>
        </div>
      )}

      {modalSenhaProvisoria && (
        <div className="fixed inset-0 bg-black/60 z-[70] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <div className="font-bold text-gray-900 flex items-center gap-2"><KeyRound size={18} className="text-primary-600" /> {modalSenhaProvisoria.acao === 'senha_redefinida' ? 'Senha redefinida' : 'Acesso criado'}</div>
              <button onClick={() => setModalSenhaProvisoria(null)} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
            </div>
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 mb-4 text-xs text-blue-800 leading-relaxed">
              Passe esta senha provisória para <strong>{modalSenhaProvisoria.nome}</strong>. O cliente entra com ela e depois troca em <strong>Minha Conta &rarr; Alterar senha</strong>.
            </div>
            <div className="bg-gray-900 rounded-xl p-4 mb-3">
              <div className="text-xs text-gray-400 uppercase tracking-wide font-semibold mb-2">Senha provisória</div>
              <div className="font-mono text-2xl text-primary-300 font-bold tracking-wider mb-2 break-all">{modalSenhaProvisoria.senha}</div>
              {modalSenhaProvisoria.email && <div className="text-xs text-gray-400">Email: <span className="text-white font-mono">{modalSenhaProvisoria.email}</span></div>}
            </div>
            <button onClick={copiarSenhaProvisoria} className={`w-full btn gap-1 mb-2 ${senhaCopiada ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
              {senhaCopiada ? <><Check size={14} /> Copiada!</> : <><Copy size={14} /> Copiar senha</>}
            </button>
            <button onClick={() => setModalSenhaProvisoria(null)} className="w-full btn bg-primary-600 text-white hover:bg-primary-700">Entendi</button>
          </div>
        </div>
      )}

      {/* ── Unificar cadastros duplicados ─────────────────────────────────── */}
      {modalUnificar && dupCliente && clienteSel && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl p-5 max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <div className="flex items-center gap-2 mb-1">
              <GitMerge size={18} className="text-red-600" />
              <div className="text-base font-semibold text-gray-900">Unificar cadastros duplicados</div>
            </div>
            <div className="text-xs text-gray-500 mb-4">
              Mesmo {dupCliente.motivo} em dois cadastros. Todo o histórico do duplicado (aulas, reservas,
              vendas, créditos, planos, cobranças, avaliações…) passa para o cadastro que fica, e o duplicado é apagado.
            </div>

            <div className="grid grid-cols-2 gap-3 mb-4">
              {[
                { titulo: 'FICA (cadastro aberto)', cor: 'border-green-300 bg-green-50', c: clienteSel },
                { titulo: 'SERÁ ABSORVIDO E APAGADO', cor: 'border-red-300 bg-red-50', c: dupCliente },
              ].map((box, i) => (
                <div key={i} className={`border rounded-xl p-3 ${box.cor}`}>
                  <div className="text-[10px] font-bold uppercase tracking-wide text-gray-500 mb-2">{box.titulo}</div>
                  <div className="text-sm font-semibold text-gray-900 mb-1">{box.c.nome}</div>
                  <div className="text-xs text-gray-600 space-y-0.5">
                    <div>CPF: <span className="font-mono">{box.c.cpf || '—'}</span></div>
                    <div className="break-all">Email: {box.c.email || '—'}</div>
                    <div>Telefone: {box.c.telefone || '—'}</div>
                    <div>Criado: {box.c.criado_em ? formatarBR(box.c.criado_em.slice(0, 10)) : '—'}</div>
                    <div>Acesso ao site: {box.c.user_id ? 'sim' : 'não'}</div>
                    {(box.c.wellhub_id || box.c.totalpass_id) && (
                      <div>App: {box.c.wellhub_id ? 'Wellhub ' : ''}{box.c.totalpass_id ? 'TotalPass' : ''}</div>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="bg-amber-50 border border-amber-200 rounded-lg p-2 text-xs text-amber-800 mb-3">
              Campos vazios no cadastro que fica são preenchidos com os do duplicado (telefone, CPF, foto,
              vínculo de Wellhub/TotalPass, cartão). Nada é sobrescrito. Uma cópia completa do cadastro
              apagado fica guardada para auditoria.
            </div>

            {erroUnificar && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-2 text-xs text-red-700 mb-3">{erroUnificar}</div>
            )}

            <div className="flex gap-2">
              <button onClick={() => { setModalUnificar(false); setErroUnificar('') }} disabled={unificando}
                className="btn flex-1 bg-gray-100 text-gray-700 hover:bg-gray-200">Cancelar</button>
              <button onClick={unificarCadastros} disabled={unificando}
                className="btn flex-1 gap-1 bg-red-600 text-white hover:bg-red-700 disabled:opacity-50">
                <GitMerge size={14} /> {unificando ? 'Unificando...' : 'Unificar agora'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Resultado da unificação ───────────────────────────────────────── */}
      {resultadoUnificar && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl p-5 max-w-md w-full">
            <div className="flex items-center gap-2 mb-2">
              <CheckCircle2 size={18} className="text-green-600" />
              <div className="text-base font-semibold text-gray-900">Cadastros unificados</div>
            </div>
            <div className="text-xs text-gray-600 mb-3">
              <strong>{resultadoUnificar.total_registros || 0}</strong> registro(s) do cadastro duplicado
              {resultadoUnificar.removido?.nome ? ` de ${resultadoUnificar.removido.nome}` : ''} passaram para este cliente,
              e o duplicado foi apagado.
            </div>
            {!!resultadoUnificar.consolidados && (
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-2 mb-3 text-xs text-amber-800">
                {resultadoUnificar.consolidados} registro(s) que existiam nos dois cadastros foram
                consolidados em um só (plano repetido, pote de créditos do mesmo mês, reserva na mesma aula).
                A cópia completa ficou guardada na auditoria.
              </div>
            )}
            {resultadoUnificar.movidos && Object.keys(resultadoUnificar.movidos).length > 0 && (
              <div className="bg-gray-50 border border-gray-200 rounded-lg p-2 mb-3 text-xs text-gray-600 max-h-40 overflow-y-auto">
                {Object.entries(resultadoUnificar.movidos).map(([tabela, n]: any) => (
                  <div key={tabela} className="flex justify-between"><span>{tabela.replace(/_/g, ' ')}</span><strong>{n}</strong></div>
                ))}
              </div>
            )}
            <button onClick={() => setResultadoUnificar(null)}
              className="w-full btn bg-primary-600 text-white hover:bg-primary-700">Entendi</button>
          </div>
        </div>
      )}
    </div>
  )
}

export default function AdminClientesPage() {
  return (
    <Suspense fallback={<div className="p-8 text-gray-400">Carregando…</div>}>
      <AdminClientesPageInner />
    </Suspense>
  )
}
