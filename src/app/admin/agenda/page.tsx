'use client'
import { useEffect, useState, useRef } from 'react'
import { createClient } from '@/lib/supabase'
import { gradeExtraDoDia, coachesComFixaSubstituida } from '@/lib/grade'
import { horariosFdsDia, horariosFdsCoach } from '@/lib/fds-ct'
import { useAuth } from '@/hooks/useAuth'
import { useUnidade } from '@/hooks/useUnidade'
import { useRouter } from 'next/navigation'
import { Clock, CheckCircle, XCircle, Search, Users, Calendar, ChevronLeft, ChevronRight, Lock, Unlock, X, AlertCircle, Tv } from 'lucide-react'
import UnidadeSelector from '@/components/UnidadeSelector'

const HORARIOS = [
  '05:30','06:00','06:30','07:00','07:30','08:00','08:30',
  '09:00','09:30','10:00','10:30','11:00','11:30','12:00',
  '12:30','13:00','13:30','14:00','14:30','15:00','15:30',
  '16:00','16:30','17:00','17:30','18:00','18:30','19:00',
  '19:30','20:00'
]


function parsePlanoKey(key: string): { label: string; icon: string } {
  const lower = (key || '').toLowerCase()
  let tipo = ''
  let icon = '🏋️'
  let slugUnidade = ''
  if (lower.startsWith('coach_ct_pro')) { tipo = 'Coach CT Pro'; icon = '🏆'; slugUnidade = key.substring('coach_ct_pro_'.length) }
  else if (lower.startsWith('wellhub')) { tipo = 'Wellhub Diamond'; icon = '💜'; slugUnidade = key.split('_').slice(1).join('_') }
  else if (lower.startsWith('totalpass')) { tipo = 'TotalPass TP6'; icon = '🔵'; slugUnidade = key.split('_').slice(1).join('_') }
  else if (lower.startsWith('avulso') || lower.startsWith('credito')) { tipo = 'Crédito Avulso'; icon = '🎟️'; slugUnidade = key.split('_').slice(1).join('_') }
  else { tipo = key }
  const nomeUnidade: Record<string, string> = { just_ct: 'Just CT', just_club_vila_olimpia: 'Vila Olímpia', just_club_pinheiros: 'Pinheiros' }
  return { label: `${tipo} — ${nomeUnidade[slugUnidade] || slugUnidade.replace(/_/g, ' ')}`, icon }
}

function hojeStr(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
}

function addDias(dataStr: string, dias: number) {
  const d = new Date(dataStr + 'T12:00:00')
  d.setDate(d.getDate() + dias)
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
}

export default function AdminAgendaPage() {
  const { perfil, loading } = useAuth()
  const { unidadeAtiva, loading: loadingUnidade } = useUnidade()
  const router = useRouter()
  const supabase = createClient()

  const [data, setData] = useState(() => hojeStr())
  const [agendamentos, setAgendamentos] = useState<any[]>([])
  const [coaches, setCoaches] = useState<any[]>([])
  const [bloqueios, setBloqueios] = useState<any[]>([])
  // 🔧 Dia roda com a grade de FDS (sábado, domingo ou feriado): horários em src/lib/fds-ct.ts
  const [usaEscalaFds, setUsaEscalaFds] = useState(false)
  const [horariosFds, setHorariosFds] = useState<string[]>([])
  const [loadingData, setLoadingData] = useState(true)
  const [alocandoId, setAlocandoId] = useState<string | null>(null)
  const [busca, setBusca] = useState('')
  const [abaAtiva, setAbaAtiva] = useState<'agendamentos' | 'grade' | 'recepcao'>('recepcao')
  // 🔧 Relógio interno da aba Recepção: dispara a regra de "sumir 15 min após o horário"
  const [agora, setAgora] = useState<Date>(() => new Date())
  // 🔧 id do agendamento → momento em que a presença foi marcada à mão nesta tela (faixa fixa)
  const [presencaManualEm, setPresencaManualEm] = useState<Record<string, number>>({})
  // 🔧 Mapa user_id → { id: coaches.id, nome } — igual à tela de Escala
  const [coachMap, setCoachMap] = useState<Record<string, { id: string; nome: string }>>({})
  // 🔧 Mapa coaches.id → nome (TODOS os coaches, inclusive inativos) — fonte do nome exibido no card
  const [coachNomeMap, setCoachNomeMap] = useState<Record<string, string>>({})

  const [modalBloqueio, setModalBloqueio] = useState<{ horario: string; vagasLivres: number; bloqueiosAtivos: any[] } | null>(null)
  const [qtdBloquear, setQtdBloquear] = useState(1)
  const [motivoBloqueio, setMotivoBloqueio] = useState('')
  const [salvandoBloqueio, setSalvandoBloqueio] = useState(false)
  const [erroBloqueio, setErroBloqueio] = useState('')

  const [modalDesbloquear, setModalDesbloquear] = useState<any>(null)
  const [qtdLiberar, setQtdLiberar] = useState(1)
  const [desbloqueando, setDesbloqueando] = useState(false)

  // 🔧 Correção emergencial de coach (admin): aloca qualquer coach ativo da unidade, ignorando a grade.
  const [coachesUnidade, setCoachesUnidade] = useState<{ id: string; nome: string }[]>([])
  const [modalCorrecao, setModalCorrecao] = useState<any | null>(null)
  const [coachCorrecaoSel, setCoachCorrecaoSel] = useState('')
  const [salvandoCorrecao, setSalvandoCorrecao] = useState(false)

  // 🔧 Modal de confirmação de presença/falta. Abre tanto para marcar (evita clique
  // por engano) quanto para AJUSTAR um agendamento já marcado (só admin).
  const [modalConfirmar, setModalConfirmar] = useState<{ ag: any; acao: 'presenca' | 'falta' } | null>(null)
  const [salvandoStatus, setSalvandoStatus] = useState(false)

  // 🔧 "Treinou em outro horário": move o treino para o horário em que ele realmente
  // aconteceu (ex.: check-in às 05:31 numa reserva de 19:00) — libera a vaga reservada
  // sem perder o treino na contagem do mês nem o crédito do coach que atendeu.
  const [modalHorarioReal, setModalHorarioReal] = useState<any | null>(null)
  const [horarioRealSel, setHorarioRealSel] = useState('')
  const [coachRealSel, setCoachRealSel] = useState('')
  const [salvandoHorarioReal, setSalvandoHorarioReal] = useState(false)
  // 🔧 Troca de horário no dia (admin): move o agendamento sem cancelar/reagendar.
  const [modalTroca, setModalTroca] = useState<any | null>(null)
  const [trocaSel, setTrocaSel] = useState('')
  const [salvandoTroca, setSalvandoTroca] = useState(false)

  // 🔧 Coach CT AVULSO paga só o coach: precisa de ACESSO ao CT no dia (walk-in lançado
  // ou check-in Wellhub/TotalPass). agendamento_id → acesso encontrado (null = sem acesso).
  // null no estado inteiro = conferência não carregou → não trava nada (à prova de falha).
  const [acessoAvulso, setAcessoAvulso] = useState<Record<string, string | null> | null>(null)
  const [conferindoAcesso, setConferindoAcesso] = useState(false)

  const scrollRef = useRef<number>(0)
  const dateInputRef = useRef<HTMLInputElement>(null)
  const hoje = hojeStr()

  const diaSemana = new Date(data + 'T12:00:00').toLocaleDateString('pt-BR', {
    weekday: 'long', day: 'numeric', month: 'long'
  })

  useEffect(() => {
    if (!loading && perfil && perfil.role !== 'admin' && perfil.role !== 'coordenadora') router.push('/')
  }, [perfil, loading])

  // 🔧 Carrega coaches indexados por user_id (igual à tela de Escala)
  useEffect(() => {
    async function carregarCoaches() {
      const { data: lista } = await supabase.from('coaches').select('id, nome, user_id, ativo')
      const mapa: Record<string, { id: string; nome: string }> = {}
      const mapaNome: Record<string, string> = {}
      for (const c of (lista || [])) {
        if (c.id) mapaNome[c.id] = c.nome
        if (c.ativo && c.user_id) mapa[c.user_id] = { id: c.id, nome: c.nome }
      }
      setCoachMap(mapa)
      setCoachNomeMap(mapaNome)
    }
    if (perfil) carregarCoaches()
  }, [perfil])

  useEffect(() => {
    if (perfil && unidadeAtiva) loadData()
  }, [data, perfil, unidadeAtiva?.id])

  // 🔧 Aba Recepção: a cada 1 min, avança o relógio e recarrega os dados (mantém scroll).
  // Assim os horários "vencidos" somem sozinhos e presenças marcadas em outra tela aparecem.
  useEffect(() => {
    if (abaAtiva !== 'recepcao') return
    setAgora(new Date())
    const id = setInterval(() => {
      setAgora(new Date())
      if (data === hoje && perfil && unidadeAtiva) loadData(true)
    }, 60000)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abaAtiva, data, perfil, unidadeAtiva?.id])

  // 🔧 Realtime: presença marcada pelo check-in do parceiro (RPC) aparece NA HORA
  // na tela da recepção, sem esperar o refresh de 1 min. Só recarrega quando está
  // vendo o dia de hoje. (Requer a tabela agendamentos na publicação supabase_realtime.)
  useEffect(() => {
    if (!perfil || !unidadeAtiva) return
    const ch = supabase
      .channel(`agenda-ct-${unidadeAtiva.id}`)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'agendamentos', filter: `unidade_id=eq.${unidadeAtiva.id}` },
        () => { if (data === hoje) loadData(true) })
      .subscribe()
    return () => { supabase.removeChannel(ch) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [perfil, unidadeAtiva?.id, data])

  async function loadData(manter_scroll = false) {
    if (!unidadeAtiva) return
    if (manter_scroll) scrollRef.current = window.scrollY
    const diaSem = new Date(data + 'T12:00:00').getDay()
    const ehFds = diaSem === 0 || diaSem === 6

    const [{ data: ags }, { data: bloqs }, { data: feriado }] = await Promise.all([
      supabase.from('agendamentos')
        .select('*, clientes(nome, cpf, telefone)')
        .eq('data', data)
        .eq('unidade_id', unidadeAtiva.id)
        .order('horario'),
      supabase.from('vagas_bloqueadas')
        .select('*, perfis:bloqueado_por(nome)')
        .eq('data', data)
        .eq('unidade_id', unidadeAtiva.id)
        .eq('ativo', true),
      supabase.from('feriados')
        .select('id')
        .eq('unidade_id', unidadeAtiva.id)
        .eq('data', data)
        .eq('ativo', true)
        .maybeSingle(),
    ])

    // No CT, feriado se comporta como fim de semana: escala vem de escala_fds
    // e os horários são os de FDS (sábado por turno), não os de coach_horarios.
    const usaFds = ehFds || !!feriado
    setUsaEscalaFds(usaFds)
    setHorariosFds(horariosFdsDia(data, !!feriado))

    // Coaches de férias/ausência nesta data — não sobem na grade CT (coach_ferias.coach_id = coaches.id).
    const { data: feriasRows } = await supabase.from('coach_ferias').select('coach_id').lte('data_inicio', data).gte('data_fim', data)
    const feriasSet = new Set((feriasRows || []).map((f: any) => f.coach_id))

    let coachsFinal: any[] = []

    if (usaFds) {
      // escala_fds.coach_id guarda user_id — resolve nome e coaches.id buscando em coaches
      // por user_id aqui mesmo (igual à Recepção). Não depender do coachMap do state:
      // ele carrega em paralelo e, se ainda estiver vazio, a grade fica com "?".
      const { data: escala } = await supabase
        .from('escala_fds')
        .select('coach_id, turno')
        .eq('data', data)
        .eq('unidade_id', unidadeAtiva.id)

      const userIdsEscala = Array.from(new Set(((escala || []) as any[]).map(e => e.coach_id).filter(Boolean)))
      const infoPorUser: Record<string, { id: string; nome: string }> = {}
      if (userIdsEscala.length > 0) {
        const { data: csEscala } = await supabase.from('coaches').select('id, nome, user_id').in('user_id', userIdsEscala)
        for (const c of (csEscala || []) as any[]) if (c.user_id) infoPorUser[c.user_id] = { id: c.id, nome: c.nome }
      }

      for (const e of (escala || []) as any[]) {
        const info = infoPorUser[e.coach_id] || coachMap[e.coach_id]
        if (feriasSet.has(info?.id || e.coach_id)) continue
        // Sábado: só os horários do turno do coach; domingo/feriado: todos.
        for (const hora of horariosFdsCoach(data, !!feriado, e.turno)) {
          coachsFinal.push({
            id: `${e.coach_id}-${hora}`,
            hora: hora + ':00',
            coach_id: info?.id || e.coach_id,
            coaches: { id: info?.id || e.coach_id, nome: info?.nome || '?' },
          })
        }
      }
    } else {
      const { data: coachs } = await supabase
        .from('coach_horarios')
        .select('*, coaches(id, nome)')
        .eq('dia_semana', diaSem)
        .eq('unidade_id', unidadeAtiva.id)
        .eq('ativo', true)
      // Grade extra do período (aditivo, à prova de falha, atrás do kill switch):
      // só ACRESCENTA coach/horário nesta data — só tira da grade base o coach
      // cuja extra está marcada "substitui a grade fixa".
      const extra = await gradeExtraDoDia(supabase, { unidadeId: unidadeAtiva.id, dataStr: data, diaSemana: diaSem })
      const substituidos = coachesComFixaSubstituida(extra)
      coachsFinal = (coachs || []).filter((c: any) => !feriasSet.has(c.coach_id) && !substituidos.has(c.coach_id))

      if (extra.length) {
        const jaTem = new Set(coachsFinal.map((c: any) => `${c.coach_id}-${norm(c.hora)}`))
        for (const s of extra) {
          if (feriasSet.has(s.coach_id)) continue
          const key = `${s.coach_id}-${s.hora}`
          if (jaTem.has(key)) continue
          jaTem.add(key)
          coachsFinal.push({ id: `extra-${key}`, hora: s.hora + ':00', coach_id: s.coach_id, coaches: { id: s.coach_id, nome: s.nome } })
        }
      }
    }

    // 🔧 Coaches ativos habilitados nesta unidade (via coach_unidades) — fonte da correção emergencial.
    const { data: cuRows } = await supabase.from('coach_unidades').select('coach_id').eq('unidade_id', unidadeAtiva.id).eq('ativo', true)
    const coachUniIds = (cuRows || []).map((c: any) => c.coach_id)
    let coachesUni: { id: string; nome: string }[] = []
    if (coachUniIds.length) {
      const { data: cs } = await supabase.from('coaches').select('id, nome').eq('ativo', true).in('id', coachUniIds).order('nome')
      coachesUni = (cs || []) as any
    }
    setCoachesUnidade(coachesUni)

    setAgendamentos(ags || [])
    await carregarAcessoAvulso(ags || [])
    setCoaches(coachsFinal)
    setBloqueios(bloqs || [])
    setLoadingData(false)

    if (manter_scroll) setTimeout(() => window.scrollTo({ top: scrollRef.current }), 50)
  }

  async function carregarAcessoAvulso(ags: any[]) {
    if (!unidadeAtiva) return
    if (!ags.some(a => ehAvulso(a))) { setAcessoAvulso({}); return }
    try {
      const { data: rows, error } = await supabase.rpc('coach_ct_avulso_acesso_do_dia', { p_data: data, p_unidade: unidadeAtiva.id })
      if (error) { setAcessoAvulso(null); return }
      const mapa: Record<string, string | null> = {}
      for (const r of (rows || []) as any[]) mapa[r.agendamento_id] = r.acesso
      setAcessoAvulso(mapa)
    } catch { setAcessoAvulso(null) }
  }
  function ehAvulso(ag: any) { return (ag?.tipo_credito || '').startsWith('avulso') }
  // Avulso, ainda não marcado como presente, e a conferência carregou sem achar acesso.
  function semAcesso(ag: any) {
    return ehAvulso(ag) && ag.status !== 'cancelado' && acessoAvulso !== null && ag.id in acessoAvulso && !acessoAvulso[ag.id]
  }
  async function conferirAcessoDeNovo() {
    setConferindoAcesso(true)
    await carregarAcessoAvulso(agendamentos)
    setConferindoAcesso(false)
  }
  // Selo exibido no card do aluno avulso.
  function seloAcesso(ag: any) {
    if (!ehAvulso(ag) || acessoAvulso === null || !(ag.id in acessoAvulso)) return null
    const acesso = acessoAvulso[ag.id]
    if (acesso) return (
      <div className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-700">
        <CheckCircle size={12} /> Acesso ao CT: {acesso}
      </div>
    )
    return (
      <div className="mt-1.5 flex items-start gap-1.5 rounded-lg bg-red-100/80 px-2 py-1 text-xs font-medium text-red-800">
        <AlertCircle size={13} className="mt-0.5 flex-shrink-0" />
        <span><strong>Sem acesso ao CT.</strong> Coach CT avulso paga só o coach — lance o walk-in (Musculação Livre) ou peça o check-in do app antes da presença.</span>
      </div>
    )
  }

  function norm(hora: string) { return (hora || '').slice(0, 5) }
  // Hora local (SP) de um timestamp do banco — usada nos avisos de check-in.
  function horaDe(ts: string | null | undefined) {
    if (!ts) return ''
    return new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  }
  function coachesPorHorario(horario: string) { return coaches.filter(c => norm(c.hora) === horario) }
  function agendamentosPorHorario(horario: string) { return agendamentos.filter(a => norm(a.horario) === horario) }
  function bloqueiosPorHorario(horario: string) { return bloqueios.filter(b => norm(b.horario) === horario) }

  function bloqueadasNoHorario(horario: string) {
    return bloqueiosPorHorario(horario).reduce((acc, b) => acc + (b.quantidade || 0), 0)
  }

  function vagasDisponiveis(horario: string) {
    const total = coachesPorHorario(horario).length
    const ocupadas = agendamentosPorHorario(horario).filter(a => a.status !== 'cancelado').length
    const bloqueadas = bloqueadasNoHorario(horario)
    return Math.max(0, total - ocupadas - bloqueadas)
  }

  async function alocarCoach(agendamentoId: string, coachId: string) {
    setAlocandoId(agendamentoId)
    const { data: agAtual } = await supabase.from('agendamentos').select('status').eq('id', agendamentoId).maybeSingle()
    if (!coachId) {
      // 🔧 Desalocar — deixar sem coach (mantém status)
      await supabase.from('agendamentos').update({
        coach_id: null, alocado_em: null, alocado_por: null
      }).eq('id', agendamentoId)
    } else {
      // Preserva a presença: alocar coach num aluno já presente (check-in) NÃO pode
      // reverter pra 'confirmado'. O aviso ao coach sai pelo trigger do banco.
      await supabase.from('agendamentos').update({
        coach_id: coachId, alocado_em: new Date().toISOString(), alocado_por: perfil?.id,
        status: agAtual?.status === 'realizado' ? 'realizado' : 'confirmado'
      }).eq('id', agendamentoId)
    }
    await loadData(true)
    setAlocandoId(null)
  }

  // 🔧 Correção emergencial: grava o coach ignorando a grade; marca coach_correcao_manual=true.
  // NÃO altera o status — funciona em realizado/falta (correção retroativa de quem atendeu).
  async function corrigirCoach(agendamentoId: string, coachId: string) {
    if (!coachId) return
    setSalvandoCorrecao(true)
    await supabase.from('agendamentos').update({
      coach_id: coachId,
      alocado_em: new Date().toISOString(),
      alocado_por: perfil?.id,
      coach_correcao_manual: true,
    }).eq('id', agendamentoId)
    setSalvandoCorrecao(false)
    setModalCorrecao(null)
    setCoachCorrecaoSel('')
    await loadData(true)
  }

  async function marcarPresenca(agendamentoId: string) {
    // Aviso ao coach sai pelo trigger do banco (aluno presente + com coach).
    const { error } = await supabase.from('agendamentos').update({ status: 'realizado' }).eq('id', agendamentoId)
    if (error) {
      // Trava do banco: Coach CT avulso sem acesso ao CT no dia.
      alert(String(error.message || '').includes('COACH_CT_AVULSO_SEM_ACESSO')
        ? 'Sem acesso ao CT hoje. Coach CT avulso paga só o coach: lance o walk-in na Musculação Livre ou peça o check-in do app antes da presença.'
        : 'Não foi possível marcar a presença: ' + error.message)
      await loadData(true)
      return
    }
    setPresencaManualEm(m => ({ ...m, [agendamentoId]: Date.now() }))
    setAgora(new Date())
    await loadData(true)
  }

  async function marcarFalta(agendamentoId: string) {
    // Marcar falta NÃO bloqueia o cliente. O bloqueio só nasce de FALHA DE COBRANÇA
    // da multa (ver /api/admin/cobrar-cartao-salvo e /api/admin/cobrar-noshow-club).
    await supabase.from('agendamentos').update({ status: 'falta' }).eq('id', agendamentoId)
    await loadData(true)
  }

  // 🔧 Confirma a ação do modal (marcar OU ajustar presença/falta). Só altera o status,
  // igual às funções acima — não mexe em crédito, cobrança nem check-in.
  async function confirmarStatus(forcar = false) {
    if (!modalConfirmar || salvandoStatus) return
    // Trava: presença de Coach CT avulso sem acesso ao CT só passa forçada pelo admin.
    if (modalConfirmar.acao === 'presenca' && semAcesso(modalConfirmar.ag) && !(forcar && perfil?.role === 'admin')) return
    setSalvandoStatus(true)
    if (modalConfirmar.acao === 'presenca') await marcarPresenca(modalConfirmar.ag.id)
    else await marcarFalta(modalConfirmar.ag.id)
    setSalvandoStatus(false)
    setModalConfirmar(null)
  }

  async function cancelarAgendamento(agendamentoId: string) {
    if (!confirm('Cancelar este agendamento?')) return
    await supabase.from('agendamentos').update({
      status: 'cancelado', cancelado_em: new Date().toISOString(), motivo_cancelamento: 'Cancelado pelo admin'
    }).eq('id', agendamentoId)
    await loadData(true)
  }

  // 🔧 Abre o modal já sugerindo o horário da grade mais próximo do check-in que
  // caiu fora da janela (é quase sempre o horário em que a pessoa treinou).
  function abrirModalHorarioReal(ag: any) {
    const ref = ag.checkin_fora_janela_em || ag.presenca_checkin_em
    const lista = usaEscalaFds ? horariosFds : HORARIOS
    let sugerido = norm(ag.horario)
    if (ref) {
      const d = new Date(ref)
      const min = d.getHours() * 60 + d.getMinutes()
      sugerido = lista.reduce((best, h) => Math.abs(horaParaMin(h) - min) < Math.abs(horaParaMin(best) - min) ? h : best, lista[0])
    }
    setModalHorarioReal(ag)
    setHorarioRealSel(sugerido)
    setCoachRealSel(ag.coach_id || '')
  }

  // Move o treino para o horário real: libera a vaga do horário reservado, mantém o
  // treino como 'realizado' (conta no mês) e permite gravar o coach que deu a aula.
  // NÃO mexe em crédito (consumido na reserva) nem em cobrança.
  async function salvarHorarioReal() {
    if (!modalHorarioReal || !horarioRealSel || salvandoHorarioReal) return
    setSalvandoHorarioReal(true)
    const patch: Record<string, any> = {
      horario: horarioRealSel + ':00',
      status: 'realizado',
      checkin_fora_janela: false,
      movido_horario_real_em: new Date().toISOString(),
      movido_horario_real_de: norm(modalHorarioReal.horario) + ':00',
      movido_horario_real_por: perfil?.id,
    }
    if (coachRealSel) {
      patch.coach_id = coachRealSel
      patch.alocado_em = new Date().toISOString()
      patch.alocado_por = perfil?.id
      patch.coach_correcao_manual = true
    }
    const { error } = await supabase.from('agendamentos').update(patch).eq('id', modalHorarioReal.id)
    setSalvandoHorarioReal(false)
    if (error) { alert('Erro ao mover o treino: ' + error.message); return }
    setModalHorarioReal(null)
    await loadData(true)
  }

  // Horários do mesmo dia com vaga (grade + extra + fds já calculadas nesta tela),
  // sem o horário atual e, se for hoje, só os que ainda não começaram.
  function opcoesTroca(ag: any): { horario: string; vagas: number }[] {
    const atual = norm(ag.horario)
    const lista = usaEscalaFds ? horariosFds : HORARIOS
    const agoraMinLocal = agora.getHours() * 60 + agora.getMinutes()
    return lista
      .filter(h => h !== atual && coachesPorHorario(h).length > 0)
      .filter(h => data !== hoje || horaParaMin(h) > agoraMinLocal)
      .map(h => ({ horario: h, vagas: vagasDisponiveis(h) }))
      .filter(o => o.vagas >= 1)
  }

  // Move o agendamento pro novo horário do mesmo dia. Só muda horário e limpa o
  // coach (o do horário antigo não vale no novo). NÃO mexe em status, crédito,
  // fila nem multa — os triggers de UPDATE só reagem a mudança de status.
  async function salvarTroca() {
    if (!modalTroca || !trocaSel || salvandoTroca || !unidadeAtiva) return
    setSalvandoTroca(true)
    // Reconfere a vaga no banco na hora de salvar (outra tela pode ter ocupado).
    const { count } = await supabase.from('agendamentos')
      .select('id', { count: 'exact', head: true })
      .eq('data', data).eq('unidade_id', unidadeAtiva.id)
      .eq('horario', trocaSel + ':00').neq('status', 'cancelado')
    const livres = coachesPorHorario(trocaSel).length - (count || 0) - bloqueadasNoHorario(trocaSel)
    if (livres < 1) {
      setSalvandoTroca(false)
      alert(`O horário ${trocaSel} acabou de lotar. Escolha outro.`)
      await loadData(true)
      return
    }
    const { error } = await supabase.from('agendamentos').update({
      horario: trocaSel + ':00',
      coach_id: null,
      alocado_em: null,
      alocado_por: null,
      coach_correcao_manual: false,
      trocado_admin_em: new Date().toISOString(),
      trocado_admin_de: norm(modalTroca.horario),
      trocado_admin_por: perfil?.id,
    }).eq('id', modalTroca.id)
    setSalvandoTroca(false)
    if (error) { alert('Erro ao trocar o horário: ' + error.message); return }
    setModalTroca(null)
    setTrocaSel('')
    await loadData(true)
  }

  function abrirModalBloqueio(horario: string) {
    setModalBloqueio({ horario, vagasLivres: vagasDisponiveis(horario), bloqueiosAtivos: bloqueiosPorHorario(horario) })
    setQtdBloquear(1); setMotivoBloqueio(''); setErroBloqueio('')
  }

  async function salvarBloqueio() {
    if (!modalBloqueio || !unidadeAtiva) return
    if (qtdBloquear < 1 || qtdBloquear > modalBloqueio.vagasLivres) {
      setErroBloqueio(`Quantidade inválida. Há ${modalBloqueio.vagasLivres} vaga(s) disponível(eis).`); return
    }
    setSalvandoBloqueio(true); setErroBloqueio('')
    const { error } = await supabase.from('vagas_bloqueadas').insert({
      data, horario: modalBloqueio.horario + ':00', quantidade: qtdBloquear,
      motivo: motivoBloqueio.trim() || null, bloqueado_por: perfil?.id,
      bloqueado_por_role: perfil?.role, unidade_id: unidadeAtiva.id, ativo: true,
    })
    if (error) { setErroBloqueio('Erro ao bloquear. Tente novamente.'); setSalvandoBloqueio(false); return }
    setModalBloqueio(null); setSalvandoBloqueio(false)
    await loadData(true)
  }

  function abrirModalDesbloquear(bloqueio: any) { setModalDesbloquear(bloqueio); setQtdLiberar(1) }

  async function confirmarDesbloqueio() {
    if (!modalDesbloquear) return
    if (qtdLiberar < 1 || qtdLiberar > modalDesbloquear.quantidade) return
    setDesbloqueando(true)
    const { error } = await supabase.rpc('desbloquear_vagas_parcial', {
      p_bloqueio_id: modalDesbloquear.id, p_quantidade_liberar: qtdLiberar, p_desbloqueado_por: perfil?.id,
    })
    setDesbloqueando(false)
    if (error) { alert('Erro ao desbloquear: ' + error.message); return }
    setModalDesbloquear(null)
    await loadData(true)
    if (modalBloqueio) {
      const novosBloqueios = bloqueiosPorHorario(modalBloqueio.horario)
      if (novosBloqueios.length === 0) setModalBloqueio(null)
      else setModalBloqueio({ ...modalBloqueio, bloqueiosAtivos: novosBloqueios, vagasLivres: vagasDisponiveis(modalBloqueio.horario) })
    }
  }

  const statusConfig: Record<string, { label: string; color: string }> = {
    agendado:   { label: 'Agendado',   color: 'bg-blue-100 text-blue-700' },
    confirmado: { label: 'Confirmado', color: 'bg-green-100 text-green-700' },
    realizado:  { label: 'Realizado',  color: 'bg-gray-100 text-gray-600' },
    cancelado:  { label: 'Cancelado',  color: 'bg-red-100 text-red-600' },
    falta:      { label: 'Falta',      color: 'bg-orange-100 text-orange-700' },
  }

  // Em FDS/feriado a grade do dia é só horariosFds — a grade de dia útil não
  // aparece nem quando sobrou agendamento fora dela (ele continua na aba Agendamentos).
  const horariosAtivos = (usaEscalaFds ? horariosFds : HORARIOS).filter(h =>
    coachesPorHorario(h).length > 0 || agendamentosPorHorario(h).length > 0
  )
  const agendamentosAtivos = agendamentos.filter(a => a.status !== 'cancelado').sort((a, b) => a.horario.localeCompare(b.horario))

  // 🔧 ---- Aba Recepção (visão rolante) ----
  // Regra: um horário fica visível até 15 min depois de começar (05:30 some às 05:45).
  const JANELA_MIN = 15
  function horaParaMin(h: string) { const [hh, mm] = h.split(':').map(Number); return hh * 60 + mm }
  const ehHoje = data === hoje
  const agoraMin = agora.getHours() * 60 + agora.getMinutes()
  // horários (HH:MM) que têm pelo menos 1 agendamento não cancelado, ordenados
  const horariosComAgendamento = Array.from(new Set(agendamentosAtivos.map(a => norm(a.horario)))).sort()
  // treino resolvido: presença já marcada (manual ou check-in) E coach alocado → some da tela
  const treinoResolvido = (a: any) => a.status === 'realizado' && !!a.coach_id
  // 🔧 Faixa fixa no topo: presença (check-in do app ou manual) fica FIXADO_MIN minutos
  // antes de sumir, pra dar tempo de ver o aluno e alocar/corrigir o coach.
  // Check-in usa presenca_checkin_em; manual usa o horário do clique nesta tela.
  const FIXADO_MIN = 5
  const momentoPresenca = (a: any): number | null => {
    if (a.status !== 'realizado') return null
    if (a.presenca_checkin && a.presenca_checkin_em) return new Date(a.presenca_checkin_em).getTime()
    return presencaManualEm[a.id] ?? null
  }
  const fixadosRecepcao = ehHoje
    ? agendamentosAtivos
        .filter(a => { const t = momentoPresenca(a); return t !== null && agora.getTime() - t < FIXADO_MIN * 60000 })
        .sort((a, b) => (momentoPresenca(b) || 0) - (momentoPresenca(a) || 0))
    : []
  const fixadoIds = new Set(fixadosRecepcao.map(a => a.id))
  // próximos treinos: hoje aplica a janela; em outros dias mostra tudo
  const horariosRecepcao = horariosComAgendamento
    .filter(h => !ehHoje || agoraMin < horaParaMin(h) + JANELA_MIN)
    .filter(h => agendamentosPorHorario(h).some(a => a.status !== 'cancelado' && !treinoResolvido(a) && !fixadoIds.has(a.id)))
  // pendentes: horários já vencidos (hoje) com treino ainda sem presença/falta
  const pendentesRecepcao = ehHoje
    ? agendamentosAtivos.filter(a =>
        agoraMin >= horaParaMin(norm(a.horario)) + JANELA_MIN &&
        a.status !== 'realizado' && a.status !== 'falta'
      )
    : []
  const agendamentosFiltrados = busca
    ? agendamentos.filter(a => a.clientes?.nome?.toLowerCase().includes(busca.toLowerCase()) || a.clientes?.cpf?.includes(busca))
    : null

  // 🔧 Card de um aluno na aba Próximos Treinos (usado na lista por horário e na faixa fixa de check-in)
  function cardRecepcao(ag: any) {
    const h = norm(ag.horario)
    const { label: planoLabel, icon: planoIcon } = parsePlanoKey(ag.tipo_credito || '')
    const feito = ag.status === 'realizado'
    const faltou = ag.status === 'falta'
    const viaCheckin = feito && ag.presenca_checkin
    const modoErrado = !feito && !faltou && ag.checkin_modo_errado
    const coachesHorario = coachesPorHorario(h)
    const agsH = agendamentosPorHorario(h).filter(a => a.status !== 'cancelado')
    const coachesLivres = coachesHorario.filter(c => !agsH.some(a => a.id !== ag.id && a.coach_id === c.coaches?.id))
    return (
      <div key={ag.id} className={`flex flex-col gap-3 md:flex-row md:items-start md:gap-4 rounded-2xl border p-4 shadow-sm border-l-4 ${viaCheckin ? 'border-emerald-200 bg-emerald-50 border-l-emerald-500' : modoErrado ? 'border-amber-200 bg-amber-50 border-l-amber-500' : feito ? 'border-gray-100 bg-white border-l-gray-300 opacity-70' : faltou ? 'border-gray-100 bg-white border-l-orange-400' : ag.coach_id ? 'border-gray-100 bg-white border-l-green-400' : 'border-gray-100 bg-white border-l-primary-400'}`}>
        {/* mobile: avatar+dados numa linha e ações embaixo; desktop: md:contents mantém o layout original */}
        <div className="flex min-w-0 items-start gap-3 md:contents">
        <div className="flex h-10 w-10 md:h-12 md:w-12 flex-shrink-0 items-center justify-center rounded-full bg-primary-100 text-sm font-bold text-primary-800">
          {ag.clientes?.nome?.slice(0, 2).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          {ag.cliente_id ? (
            <a href={`/admin/clientes?id=${ag.cliente_id}`} className="block truncate text-lg font-bold text-primary-700 hover:underline">{ag.clientes?.nome || '—'}</a>
          ) : (
            <div className="truncate text-lg font-bold text-gray-900">{ag.clientes?.nome || '—'}</div>
          )}
          <div className="mt-0.5 text-sm text-gray-500">{planoIcon} {planoLabel}</div>
          {!feito && !faltou && seloAcesso(ag)}
          {modoErrado && (
            <div className="mt-1.5 flex items-start gap-1.5 rounded-lg bg-amber-100/70 px-2 py-1 text-xs font-medium text-amber-800">
              <AlertCircle size={13} className="mt-0.5 flex-shrink-0" />
              <span>Check-in feito no modo <strong>Musculação Livre</strong> — o certo é <strong>Personal</strong>. Peça pra refazer no app ou marque a presença manual.</span>
            </div>
          )}
          {ag.checkin_fora_janela && (
            <div className="mt-1.5 flex items-start gap-1.5 rounded-lg bg-sky-100/70 px-2 py-1 text-xs font-medium text-sky-800">
              <AlertCircle size={13} className="mt-0.5 flex-shrink-0" />
              <span>Check-in às <strong>{horaDe(ag.checkin_fora_janela_em)}</strong> — treinou fora do horário reservado ({h}). Registre o treino no horário real (libera esta vaga) ou cancele a reserva.</span>
            </div>
          )}
          {ag.movido_horario_real_de && (
            <div className="mt-1 text-xs text-gray-400">Treino movido de {norm(ag.movido_horario_real_de)}</div>
          )}
          <div className="mt-2">
            {!ag.coach_id && coachesLivres.length > 0 && (
              <select className="input input-sm text-base md:text-xs max-w-full md:max-w-[230px]" defaultValue=""
                onChange={e => { if (e.target.value) alocarCoach(ag.id, e.target.value) }}
                disabled={alocandoId === ag.id}>
                <option value="">Alocar coach...</option>
                {coachesLivres.map(c => <option key={c.coaches?.id} value={c.coaches?.id}>{c.coaches?.nome}</option>)}
              </select>
            )}
            {ag.coach_id && (
              <select className="input input-sm text-base md:text-xs max-w-full md:max-w-[230px]" value={ag.coach_id}
                onChange={e => alocarCoach(ag.id, e.target.value)} disabled={alocandoId === ag.id}>
                {coachesHorario.map(c => <option key={c.coaches?.id} value={c.coaches?.id}>{c.coaches?.nome}</option>)}
                <option value="">— Sem coach —</option>
              </select>
            )}
            {!ag.coach_id && coachesLivres.length === 0 && (
              <span className="text-xs text-gray-400">Nenhum coach livre neste horário</span>
            )}
            <button onClick={() => { setModalCorrecao(ag); setCoachCorrecaoSel(ag.coach_id || '') }} className="ml-2 text-xs font-medium text-amber-600 hover:text-amber-700 hover:underline">Corrigir coach</button>
            {!feito && !faltou && (
              <button onClick={() => { setModalTroca(ag); setTrocaSel('') }} className="ml-3 text-xs font-medium text-primary-600 hover:text-primary-700 hover:underline">Trocar horário</button>
            )}
          </div>
          {ag.trocado_admin_de && (
            <div className="mt-1 text-xs text-gray-400">Horário trocado de {norm(ag.trocado_admin_de)}</div>
          )}
        </div>
        </div>
        {feito || faltou ? (
          <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 md:flex-shrink-0 md:flex-col md:flex-nowrap md:items-end md:gap-1">
            {viaCheckin ? (
              <span className="flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-700" title={`Presença confirmada pelo check-in ${ag.presenca_checkin_origem === 'totalpass' ? 'TotalPass' : 'Wellhub'}`}>
                <CheckCircle size={13} /> Check-in confirmado
              </span>
            ) : (
              <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${statusConfig[ag.status]?.color}`}>
                {statusConfig[ag.status]?.label}
              </span>
            )}
            <button onClick={() => setModalConfirmar({ ag, acao: feito ? 'falta' : 'presenca' })} className="text-xs font-medium text-gray-500 hover:text-primary-700 hover:underline">
              Ajustar
            </button>
            <button onClick={() => abrirModalHorarioReal(ag)} className="text-xs font-medium text-sky-600 hover:text-sky-700 hover:underline">
              Treinou em outro horário
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-end gap-2 md:flex-shrink-0 md:flex-col md:flex-nowrap md:items-end">
            <div className="flex flex-row gap-2">
              <button onClick={() => setModalConfirmar({ ag, acao: 'presenca' })} className="btn btn-sm gap-1 text-green-600 hover:bg-green-50">
                <CheckCircle size={14} /> Presença
              </button>
              <button onClick={() => setModalConfirmar({ ag, acao: 'falta' })} className="btn btn-sm gap-1 text-orange-600 hover:bg-orange-50">
                <XCircle size={14} /> Falta
              </button>
            </div>
            {ag.checkin_fora_janela && (
              <button onClick={() => abrirModalHorarioReal(ag)} className="text-xs font-medium text-sky-600 hover:text-sky-700 hover:underline">
                Treinou em outro horário
              </button>
            )}
          </div>
        )}
      </div>
    )
  }

  if (loading || loadingUnidade) return (
    <div className="flex items-center justify-center h-screen">
      <div className="w-8 h-8 border-4 border-primary-400 border-t-transparent rounded-full animate-spin" />
    </div>
  )

  if (!unidadeAtiva) return (
    <div className="flex items-center justify-center h-screen p-6 text-center">
      <div>
        <AlertCircle size={32} className="text-orange-500 mx-auto mb-3" />
        <h2 className="text-lg font-semibold text-gray-900">Sem acesso a unidades</h2>
        <p className="text-sm text-gray-500 mt-2">Você não tem permissão para acessar nenhuma unidade.<br />Configure suas permissões em /admin/permissoes.</p>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen bg-gray-50">

      <div className="bg-white border-b border-gray-200 px-0 md:px-6 py-4 sticky top-0 z-10">
        <div className="flex items-center justify-between gap-3 mb-1">
          <h1 className="text-lg font-semibold text-gray-900 capitalize">{diaSemana}</h1>
          <UnidadeSelector />
        </div>
        <div className="flex gap-4 mt-1 text-sm text-gray-500 flex-wrap">
          <span>📅 {agendamentosAtivos.length} agendamentos</span>
          <span>✅ {agendamentos.filter(a => a.status === 'realizado').length} realizados</span>
          <span>❌ {agendamentos.filter(a => a.status === 'falta').length} faltas</span>
          {bloqueios.length > 0 && <span>🔒 {bloqueios.reduce((acc, b) => acc + b.quantidade, 0)} bloqueada(s)</span>}
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-0 md:px-6 py-5">

        <div className="card mb-4 flex items-center gap-3">
          <button onClick={() => { setData(addDias(data, -1)); setLoadingData(true) }}
            className="w-8 h-8 rounded-full border border-gray-200 flex items-center justify-center text-gray-500 hover:border-primary-400 hover:text-primary-600 transition-all flex-shrink-0">
            <ChevronLeft size={16} />
          </button>
          <div className="flex-1 text-center">
            <div className="text-sm font-semibold text-gray-900 capitalize">{diaSemana}</div>
            {data !== hoje && (
              <button onClick={() => { setData(hoje); setLoadingData(true) }} className="text-xs text-primary-600 hover:underline mt-0.5">
                Voltar para hoje
              </button>
            )}
          </div>
          <div className="relative flex-shrink-0">
            <button onClick={() => dateInputRef.current?.showPicker()}
              className="w-8 h-8 rounded-full border border-gray-200 flex items-center justify-center text-gray-500 hover:border-primary-400 hover:text-primary-600 transition-all">
              <Calendar size={15} />
            </button>
            <input ref={dateInputRef} type="date" value={data}
              onChange={e => { setData(e.target.value); setLoadingData(true) }}
              className="absolute opacity-0 w-0 h-0 top-0 left-0 pointer-events-none" />
          </div>
          <button onClick={() => { setData(addDias(data, 1)); setLoadingData(true) }}
            className="w-8 h-8 rounded-full border border-gray-200 flex items-center justify-center text-gray-500 hover:border-primary-400 hover:text-primary-600 transition-all flex-shrink-0">
            <ChevronRight size={16} />
          </button>
        </div>

        <div className="flex flex-wrap md:flex-nowrap gap-2 mb-5">
          <button onClick={() => setAbaAtiva('recepcao')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all ${abaAtiva === 'recepcao' ? 'bg-primary-600 text-white' : 'bg-white border border-gray-200 text-gray-600 hover:border-primary-300'}`}>
            <Tv size={14} />
            Próximos Treinos
            {ehHoje && pendentesRecepcao.length > 0 && (
              <span className={`text-xs px-1.5 py-0.5 rounded-full font-bold ${abaAtiva === 'recepcao' ? 'bg-white text-orange-600' : 'bg-orange-100 text-orange-700'}`}>
                {pendentesRecepcao.length}
              </span>
            )}
          </button>
          <button onClick={() => setAbaAtiva('agendamentos')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all ${abaAtiva === 'agendamentos' ? 'bg-primary-600 text-white' : 'bg-white border border-gray-200 text-gray-600 hover:border-primary-300'}`}>
            <Users size={14} />
            Clientes do dia
            {agendamentosAtivos.length > 0 && (
              <span className={`text-xs px-1.5 py-0.5 rounded-full font-bold ${abaAtiva === 'agendamentos' ? 'bg-white text-primary-600' : 'bg-primary-100 text-primary-700'}`}>
                {agendamentosAtivos.length}
              </span>
            )}
          </button>
          <button onClick={() => setAbaAtiva('grade')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all ${abaAtiva === 'grade' ? 'bg-primary-600 text-white' : 'bg-white border border-gray-200 text-gray-600 hover:border-primary-300'}`}>
            <Calendar size={14} />
            Grade do dia
          </button>
        </div>

        {loadingData ? (
          <div className="flex items-center justify-center py-16">
            <div className="w-8 h-8 border-4 border-primary-400 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <>
            {abaAtiva === 'agendamentos' && (
              <div>
                <div className="card mb-4">
                  <div className="relative">
                    <Search size={14} className="absolute left-3 top-3 text-gray-400" />
                    <input className="input pl-9" placeholder="Buscar por nome ou CPF..." value={busca} onChange={e => setBusca(e.target.value)} />
                  </div>
                  {agendamentosFiltrados && agendamentosFiltrados.length === 0 && (
                    <div className="text-sm text-gray-400 text-center mt-3">Nenhum cliente encontrado.</div>
                  )}
                </div>
                {agendamentosAtivos.length === 0 ? (
                  <div className="card text-center py-12 text-gray-400 text-sm">Nenhum agendamento para este dia.</div>
                ) : (
                  <div className="space-y-3">
                    {(agendamentosFiltrados || agendamentosAtivos).map(ag => {
                      const horario = norm(ag.horario)
                      const coachesHorario = coachesPorHorario(horario)
                      const ags = agendamentosPorHorario(horario).filter(a => a.status !== 'cancelado')
                      const coachesLivres = coachesHorario.filter(c => !ags.some(a => a.id !== ag.id && a.coach_id === c.coaches?.id))
                      const coachNome = ag.coach_id ? (coachNomeMap[ag.coach_id] || null) : null
                      const { label: planoLabel, icon: planoIcon } = parsePlanoKey(ag.tipo_credito || '')
                      return (
                        <div key={ag.id} className={`card border-l-4 ${ag.status === 'realizado' ? 'border-l-gray-300' : ag.status === 'falta' ? 'border-l-orange-400' : ag.coach_id ? 'border-l-green-400' : 'border-l-blue-400'}`}>
                          <div className="flex items-start gap-3">
                            <div className="w-9 h-9 rounded-full bg-primary-100 text-primary-800 text-xs font-bold flex items-center justify-center flex-shrink-0">
                              {ag.clientes?.nome?.slice(0, 2).toUpperCase()}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                {ag.cliente_id ? (
                                  <a href={`/admin/clientes?id=${ag.cliente_id}`} className="text-sm font-semibold text-primary-700 hover:underline">{ag.clientes?.nome}</a>
                                ) : (
                                  <span className="text-sm font-semibold text-gray-900">{ag.clientes?.nome}</span>
                                )}
                                <span className={`text-xs px-2 py-0.5 rounded-full ${statusConfig[ag.status]?.color}`}>{statusConfig[ag.status]?.label}</span>
                              </div>
                              <div className="flex items-center gap-3 mt-1 text-xs text-gray-500">
                                <span className="font-mono font-medium text-gray-700">{horario}</span>
                                <span>{planoIcon} {planoLabel}</span>
                                {ag.clientes?.telefone && <span>{ag.clientes.telefone}</span>}
                              </div>
                              {ag.status !== 'realizado' && ag.status !== 'falta' && seloAcesso(ag)}
                              {coachNome && <div className="text-xs text-green-700 mt-1 font-medium">Coach: {coachNome}{ag.coach_correcao_manual && <span className="ml-1 text-[10px] font-semibold uppercase tracking-wide text-amber-600">corrigido</span>}</div>}
                              <button onClick={() => { setModalCorrecao(ag); setCoachCorrecaoSel(ag.coach_id || '') }} className="mt-1 text-xs font-medium text-amber-600 hover:text-amber-700 hover:underline">Corrigir coach</button>
                              {ag.status !== 'realizado' && ag.status !== 'falta' && (
                                <button onClick={() => { setModalTroca(ag); setTrocaSel('') }} className="mt-1 ml-3 text-xs font-medium text-primary-600 hover:text-primary-700 hover:underline">Trocar horário</button>
                              )}
                              {ag.trocado_admin_de && (
                                <div className="mt-1 text-xs text-gray-400">Horário trocado de {norm(ag.trocado_admin_de)}</div>
                              )}
                              {ag.checkin_fora_janela && (
                                <div className="mt-1.5 flex items-start gap-1.5 rounded-lg bg-sky-50 px-2 py-1 text-xs font-medium text-sky-800">
                                  <AlertCircle size={13} className="mt-0.5 flex-shrink-0" />
                                  <span>Check-in às <strong>{horaDe(ag.checkin_fora_janela_em)}</strong> — treinou fora do horário reservado ({horario}). A vaga segue reservada.</span>
                                </div>
                              )}
                              {ag.movido_horario_real_de && (
                                <div className="mt-1 text-xs text-gray-400">Treino movido de {norm(ag.movido_horario_real_de)}</div>
                              )}
                            </div>
                          </div>
                          {ag.status !== 'realizado' && ag.status !== 'falta' && (
                            <div className="mt-3 flex flex-wrap gap-2">
                              {!ag.coach_id && coachesLivres.length > 0 && (
                                <select className="input input-sm text-xs flex-1" defaultValue=""
                                  onChange={e => { if (e.target.value) alocarCoach(ag.id, e.target.value) }}
                                  disabled={alocandoId === ag.id}>
                                  <option value="">Alocar coach...</option>
                                  {coachesLivres.map(c => <option key={c.coaches?.id} value={c.coaches?.id}>{c.coaches?.nome}</option>)}
                                </select>
                              )}
                              {ag.coach_id && (
                                <select className="input input-sm text-xs flex-1" value={ag.coach_id}
                                  onChange={e => alocarCoach(ag.id, e.target.value)} disabled={alocandoId === ag.id}>
                                  {coachesHorario.map(c => <option key={c.coaches?.id} value={c.coaches?.id}>{c.coaches?.nome}</option>)}
                                  <option value="">— Sem coach —</option>
                                </select>
                              )}
                              <button onClick={() => setModalConfirmar({ ag, acao: 'presenca' })} className="btn btn-sm gap-1 text-green-600 hover:bg-green-50">
                                <CheckCircle size={12} /> Presença
                              </button>
                              <button onClick={() => setModalConfirmar({ ag, acao: 'falta' })} className="btn btn-sm gap-1 text-orange-600 hover:bg-orange-50">
                                <XCircle size={12} /> Falta
                              </button>
                              <button onClick={() => cancelarAgendamento(ag.id)} className="btn btn-sm text-red-400 hover:bg-red-50">Cancelar</button>
                              <button onClick={() => abrirModalHorarioReal(ag)} className="btn btn-sm gap-1 border border-sky-200 text-sky-700 hover:bg-sky-50">
                                <Clock size={12} /> Treinou em outro horário
                              </button>
                            </div>
                          )}
                          {(ag.status === 'realizado' || ag.status === 'falta') && (
                            <div className="mt-3 flex flex-wrap gap-2">
                              <button onClick={() => setModalConfirmar({ ag, acao: ag.status === 'realizado' ? 'falta' : 'presenca' })}
                                className="btn btn-sm gap-1 border border-gray-200 text-gray-600 hover:border-primary-400 hover:text-primary-700">
                                {ag.status === 'realizado' ? <><XCircle size={12} /> Ajustar para falta</> : <><CheckCircle size={12} /> Ajustar para presença</>}
                              </button>
                              <button onClick={() => abrirModalHorarioReal(ag)} className="btn btn-sm gap-1 border border-sky-200 text-sky-700 hover:bg-sky-50">
                                <Clock size={12} /> Treinou em outro horário
                              </button>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {abaAtiva === 'grade' && (
              <div>
                {horariosAtivos.length === 0 ? (
                  <div className="card text-center py-12 text-gray-400 text-sm">Nenhum coach disponível neste dia.</div>
                ) : (
                  <div className="space-y-3">
                    {horariosAtivos.map(horario => {
                      const coachesHorario = coachesPorHorario(horario)
                      const vagas = vagasDisponiveis(horario)
                      const ags = agendamentosPorHorario(horario).filter(a => a.status !== 'cancelado')
                      const bloqueiosHorario = bloqueiosPorHorario(horario)
                      const totalBloqueadas = bloqueadasNoHorario(horario)
                      return (
                        <div key={horario} className="card">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <Clock size={14} className="text-primary-600" />
                              <span className="font-bold text-gray-900">{horario}</span>
                              <span className="text-xs text-gray-400">{coachesHorario.length} coach{coachesHorario.length !== 1 ? 'es' : ''}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${vagas === 0 ? 'bg-red-100 text-red-700' : vagas <= 2 ? 'bg-orange-100 text-orange-700' : 'bg-green-100 text-green-700'}`}>
                                {vagas === 0 ? 'Lotado' : `${vagas} vaga${vagas !== 1 ? 's' : ''}`}
                              </span>
                              {totalBloqueadas > 0 && (
                                <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-red-50 text-red-600 border border-red-200">🔒 {totalBloqueadas}</span>
                              )}
                              <button onClick={() => abrirModalBloqueio(horario)}
                                className="text-xs px-2 py-0.5 rounded-full border border-gray-200 text-gray-500 hover:border-primary-400 hover:text-primary-600 transition-all flex items-center gap-1">
                                <Lock size={10} />{totalBloqueadas > 0 ? 'Gerenciar' : 'Bloquear'}
                              </button>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-1.5 mt-2">
                            {coachesHorario.map(c => {
                              const alocado = ags.some(a => a.coach_id === c.coaches?.id)
                              return (
                                <span key={c.id} className={`text-xs px-2.5 py-1 rounded-full ${alocado ? 'bg-primary-100 text-primary-800 line-through opacity-60' : 'bg-gray-100 text-gray-700'}`}>
                                  {c.coaches?.nome?.split(' ')[0]}
                                </span>
                              )
                            })}
                          </div>
                          {ags.length > 0 && <div className="mt-2 text-xs text-gray-500">{ags.length} cliente{ags.length !== 1 ? 's' : ''} agendado{ags.length !== 1 ? 's' : ''}</div>}
                          {bloqueiosHorario.length > 0 && (
                            <div className="mt-2 pt-2 border-t border-gray-100 space-y-1">
                              {bloqueiosHorario.map(b => (
                                <div key={b.id} className="flex items-start gap-2 text-xs">
                                  <Lock size={11} className="text-red-500 mt-0.5 flex-shrink-0" />
                                  <div className="flex-1">
                                    <span className="font-medium text-red-700">{b.quantidade} vaga(s)</span>
                                    <span className="text-gray-500"> — {b.motivo || 'Sem motivo'}</span>
                                    {b.perfis?.nome && <span className="text-gray-400"> · por {b.perfis.nome.split(' ')[0]}</span>}
                                  </div>
                                  <button onClick={() => abrirModalDesbloquear(b)} className="text-green-600 hover:bg-green-50 rounded px-1.5 py-0.5 flex items-center gap-1">
                                    <Unlock size={10} /> Liberar
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}
            {abaAtiva === 'recepcao' && (
              <div>
                {/* Faixa de aviso: treinos já vencidos ainda sem presença/falta */}
                {ehHoje && pendentesRecepcao.length > 0 && (
                  <div className="card mb-5 border-2 border-orange-300 bg-orange-50">
                    <div className="flex items-center gap-2 font-semibold text-orange-800">
                      <AlertCircle size={18} className="flex-shrink-0" />
                      {pendentesRecepcao.length} treino{pendentesRecepcao.length !== 1 ? 's' : ''} sem presença/falta — ajustar
                    </div>
                    <div className="mt-3 space-y-2">
                      {pendentesRecepcao.map(ag => (
                        <div key={ag.id} className="flex flex-col gap-2 md:flex-row md:items-center md:gap-3 rounded-xl border border-orange-100 bg-white px-3 py-2">
                          {/* mobile: horário+nome numa linha, botões embaixo; desktop: md:contents mantém a linha única */}
                          <div className="flex min-w-0 items-center gap-3 md:contents">
                            <span className="font-mono font-bold text-gray-700">{norm(ag.horario)}</span>
                            {ag.cliente_id ? (
                              <a href={`/admin/clientes?id=${ag.cliente_id}`} className="min-w-0 flex-1 truncate text-sm font-medium text-primary-700 hover:underline">{ag.clientes?.nome}</a>
                            ) : (
                              <span className="min-w-0 flex-1 truncate text-sm font-medium text-gray-900">{ag.clientes?.nome}</span>
                            )}
                          </div>
                          <div className="flex justify-end gap-2 md:contents">
                            <button onClick={() => setModalConfirmar({ ag, acao: 'presenca' })} className="btn btn-sm gap-1 text-green-600 hover:bg-green-50">
                              <CheckCircle size={12} /> Presença
                            </button>
                            <button onClick={() => setModalConfirmar({ ag, acao: 'falta' })} className="btn btn-sm gap-1 text-orange-600 hover:bg-orange-50">
                              <XCircle size={12} /> Falta
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Faixa fixa: presença recém-marcada (check-in ou manual) fica FIXADO_MIN min no topo */}
                {fixadosRecepcao.length > 0 && (
                  <div className="mb-7 rounded-2xl border-2 border-emerald-300 bg-emerald-50/50 p-3 md:p-4">
                    <div className="mb-3 flex items-center gap-2 font-semibold text-emerald-800">
                      <CheckCircle size={18} className="flex-shrink-0" />
                      Check-in realizado
                      <span className="text-xs font-normal text-emerald-700/70">fica aqui por {FIXADO_MIN} min</span>
                    </div>
                    <div className="space-y-4">
                      {fixadosRecepcao.map(ag => (
                        <div key={ag.id}>
                          <div className="mb-1.5 flex items-baseline gap-2 text-sm text-emerald-900">
                            <span className="font-mono text-lg font-extrabold text-primary-700">{norm(ag.horario)}</span>
                            <span>presença às <strong>{new Date(momentoPresenca(ag) || 0).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</strong></span>
                          </div>
                          {cardRecepcao(ag)}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {horariosRecepcao.length === 0 ? (
                  <div className="card py-12 text-center text-sm text-gray-400">
                    {ehHoje ? 'Nenhum próximo treino no momento. 🎉' : 'Nenhum agendamento para este dia.'}
                  </div>
                ) : (
                  <div className="space-y-7">
                    {horariosRecepcao.map(h => {
                      const todosDoHorario = agendamentosPorHorario(h).filter(a => a.status !== 'cancelado')
                      const cards = todosDoHorario.filter(a => !treinoResolvido(a) && !fixadoIds.has(a.id))
                      const resolvidos = todosDoHorario.filter(a => treinoResolvido(a)).length
                      if (cards.length === 0) return null
                      return (
                        <div key={h}>
                          <div className="mb-3 flex items-baseline gap-3">
                            <span className="font-mono text-3xl font-extrabold text-primary-700">{h}</span>
                            <span className="text-sm font-medium text-gray-400">{cards.length} aluno{cards.length !== 1 ? 's' : ''}</span>
                            {resolvidos > 0 && (
                              <span className="text-xs text-gray-300">{resolvidos} já resolvido{resolvidos !== 1 ? 's' : ''}</span>
                            )}
                          </div>
                          <div className="space-y-3">
                            {cards.map(ag => cardRecepcao(ag))}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {modalBloqueio && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <div className="font-bold text-gray-900 flex items-center gap-2"><Lock size={18} className="text-red-500" /> Bloquear vagas — {modalBloqueio.horario}</div>
                <div className="text-sm text-gray-400 mt-0.5 capitalize">{new Date(data + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
              </div>
              <button onClick={() => setModalBloqueio(null)} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
            </div>
            {modalBloqueio.bloqueiosAtivos.length > 0 && (
              <div className="mb-4">
                <div className="text-xs text-gray-500 uppercase tracking-wide font-semibold mb-2">Bloqueios ativos</div>
                <div className="space-y-2">
                  {modalBloqueio.bloqueiosAtivos.map(b => (
                    <div key={b.id} className="bg-red-50 border border-red-100 rounded-lg p-3 flex items-start gap-2">
                      <Lock size={14} className="text-red-500 mt-0.5 flex-shrink-0" />
                      <div className="flex-1 text-sm">
                        <div className="font-medium text-red-700">{b.quantidade} vaga(s)</div>
                        <div className="text-xs text-gray-600 mt-0.5">{b.motivo || 'Sem motivo registrado'}</div>
                        {b.perfis?.nome && <div className="text-xs text-gray-400 mt-0.5">por {b.perfis.nome}</div>}
                      </div>
                      <button onClick={() => abrirModalDesbloquear(b)} className="btn btn-sm gap-1 text-green-600 hover:bg-green-50"><Unlock size={12} /> Liberar</button>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {modalBloqueio.vagasLivres > 0 ? (
              <>
                <div className="text-xs text-gray-500 uppercase tracking-wide font-semibold mb-2">Bloquear novas vagas</div>
                <div className="bg-gray-50 rounded-lg p-3 mb-3 text-xs text-gray-600 flex items-start gap-2">
                  <AlertCircle size={13} className="text-gray-400 mt-0.5 flex-shrink-0" />
                  <span>Há {modalBloqueio.vagasLivres} vaga(s) livre(s) neste horário. Bloqueios impedem que clientes reservem essas vagas.</span>
                </div>
                <div className="mb-3">
                  <label className="text-xs text-gray-500 mb-1 block font-medium">Quantidade</label>
                  <input type="number" min={1} max={modalBloqueio.vagasLivres} value={qtdBloquear} onChange={e => setQtdBloquear(parseInt(e.target.value) || 1)} className="input w-24" />
                </div>
                <div className="mb-3">
                  <label className="text-xs text-gray-500 mb-1 block font-medium">Motivo (opcional)</label>
                  <textarea value={motivoBloqueio} onChange={e => setMotivoBloqueio(e.target.value)} placeholder="Ex: equipamento em manutenção, evento, limpeza..." rows={2} className="input w-full resize-none" />
                </div>
                {erroBloqueio && <div className="bg-red-50 border border-red-200 rounded-lg p-2.5 mb-3 text-sm text-red-600">{erroBloqueio}</div>}
                <div className="flex gap-2">
                  <button onClick={() => setModalBloqueio(null)} className="btn flex-1 text-gray-500 border border-gray-200">Cancelar</button>
                  <button onClick={salvarBloqueio} disabled={salvandoBloqueio} className="btn flex-1 bg-red-500 text-white hover:bg-red-600 gap-1">
                    <Lock size={12} /> {salvandoBloqueio ? 'Bloqueando...' : 'Bloquear'}
                  </button>
                </div>
              </>
            ) : (
              <div className="text-center py-4 text-sm text-gray-400">Sem vagas livres para bloquear neste horário.</div>
            )}
          </div>
        </div>
      )}

      {modalDesbloquear && (
        <div className="fixed inset-0 bg-black/60 z-[60] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-sm p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <div className="font-bold text-gray-900 flex items-center gap-2"><Unlock size={18} className="text-green-600" /> Liberar vagas</div>
                <div className="text-sm text-gray-400 mt-0.5">{norm(modalDesbloquear.horario)} · {modalDesbloquear.quantidade} vaga(s) bloqueada(s)</div>
              </div>
              <button onClick={() => setModalDesbloquear(null)} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
            </div>
            {modalDesbloquear.motivo && (
              <div className="bg-gray-50 rounded-lg p-3 mb-4 text-xs text-gray-600"><span className="font-medium">Motivo do bloqueio:</span> {modalDesbloquear.motivo}</div>
            )}
            {modalDesbloquear.quantidade === 1 ? (
              <div className="bg-green-50 border border-green-100 rounded-lg p-3 mb-4 text-sm text-green-700">Confirma a liberação desta vaga? Se houver clientes na fila, o próximo será confirmado automaticamente.</div>
            ) : (
              <>
                <div className="bg-blue-50 border border-blue-100 rounded-lg p-3 mb-3 text-xs text-blue-700 flex items-start gap-2">
                  <AlertCircle size={13} className="mt-0.5 flex-shrink-0" />
                  <span>Você pode liberar parte ou todas as vagas. Para cada vaga liberada, se houver fila, o próximo cliente é confirmado automaticamente.</span>
                </div>
                <div className="mb-4">
                  <label className="text-xs text-gray-500 mb-1 block font-medium">Quantas vagas liberar?</label>
                  <div className="flex items-center gap-3">
                    <input type="number" min={1} max={modalDesbloquear.quantidade} value={qtdLiberar}
                      onChange={e => setQtdLiberar(Math.min(modalDesbloquear.quantidade, Math.max(1, parseInt(e.target.value) || 1)))}
                      className="input w-20" />
                    <span className="text-sm text-gray-500">de {modalDesbloquear.quantidade}</span>
                    <button onClick={() => setQtdLiberar(modalDesbloquear.quantidade)} className="btn btn-sm text-primary-600 ml-auto">Liberar todas</button>
                  </div>
                </div>
              </>
            )}
            <div className="flex gap-2">
              <button onClick={() => setModalDesbloquear(null)} className="btn flex-1 text-gray-500 border border-gray-200">Cancelar</button>
              <button onClick={confirmarDesbloqueio} disabled={desbloqueando} className="btn flex-1 bg-green-500 text-white hover:bg-green-600 gap-1">
                <Unlock size={12} /> {desbloqueando ? 'Liberando...' : `Liberar ${qtdLiberar > 1 ? `${qtdLiberar} vagas` : '1 vaga'}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {modalCorrecao && (
        <div className="fixed inset-0 bg-black/60 z-[60] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-sm p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <div className="font-bold text-gray-900 flex items-center gap-2"><AlertCircle size={18} className="text-amber-500" /> Corrigir coach</div>
                <div className="text-sm text-gray-400 mt-0.5">{modalCorrecao.clientes?.nome} · {norm(modalCorrecao.horario)}</div>
              </div>
              <button onClick={() => { setModalCorrecao(null); setCoachCorrecaoSel('') }} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
            </div>
            <div className="bg-amber-50 border border-amber-100 rounded-lg p-3 mb-4 text-xs text-amber-700 flex items-start gap-2">
              <AlertCircle size={13} className="mt-0.5 flex-shrink-0" />
              <span>Correção emergencial: escolha qualquer coach ativo da unidade, mesmo sem grade neste horário. Conta para o pagamento do coach.</span>
            </div>
            <label className="text-xs text-gray-500 mb-1 block font-medium">Coach que atendeu</label>
            <select value={coachCorrecaoSel} onChange={e => setCoachCorrecaoSel(e.target.value)} className="input w-full mb-4">
              <option value="">Selecione...</option>
              {coachesUnidade.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
            <div className="flex gap-2">
              <button onClick={() => { setModalCorrecao(null); setCoachCorrecaoSel('') }} className="btn flex-1 text-gray-500 border border-gray-200">Cancelar</button>
              <button onClick={() => corrigirCoach(modalCorrecao.id, coachCorrecaoSel)} disabled={!coachCorrecaoSel || salvandoCorrecao} className="btn flex-1 bg-amber-500 text-white hover:bg-amber-600">
                {salvandoCorrecao ? 'Salvando...' : 'Salvar correção'}
              </button>
            </div>
          </div>
        </div>
      )}

      {modalTroca && (() => {
        const opcoes = opcoesTroca(modalTroca)
        return (
          <div className="fixed inset-0 bg-black/60 z-[60] flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl w-full max-w-sm p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <div className="font-bold text-gray-900">Trocar horário</div>
                  <div className="text-sm text-gray-400 mt-0.5">{modalTroca.clientes?.nome} · agendado às {norm(modalTroca.horario)}</div>
                </div>
                <button onClick={() => { setModalTroca(null); setTrocaSel('') }} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
              </div>
              <div className="bg-primary-50 border border-primary-100 rounded-lg p-3 mb-4 text-xs text-primary-800 flex items-start gap-2">
                <AlertCircle size={13} className="mt-0.5 flex-shrink-0" />
                <span>Move o agendamento para outro horário do mesmo dia. Não cancela, não devolve crédito e não mexe na fila. O coach é desalocado — aloque de novo no horário novo.</span>
              </div>
              {opcoes.length === 0 ? (
                <div className="text-sm text-gray-500 mb-4">Nenhum outro horário com vaga neste dia.</div>
              ) : (
                <div className="grid grid-cols-3 gap-2 mb-4 max-h-64 overflow-y-auto">
                  {opcoes.map(o => (
                    <button key={o.horario} onClick={() => setTrocaSel(o.horario)}
                      className={`rounded-lg border px-2 py-2 text-center ${trocaSel === o.horario ? 'border-primary-500 bg-primary-50 text-primary-800' : 'border-gray-200 hover:border-primary-300'}`}>
                      <div className="font-mono text-sm font-semibold">{o.horario}</div>
                      <div className="text-[11px] text-gray-500">{o.vagas} vaga{o.vagas > 1 ? 's' : ''}</div>
                    </button>
                  ))}
                </div>
              )}
              <div className="flex gap-2">
                <button onClick={() => { setModalTroca(null); setTrocaSel('') }} className="btn flex-1 text-gray-500 border border-gray-200">Cancelar</button>
                <button onClick={salvarTroca} disabled={!trocaSel || salvandoTroca} className="btn btn-primary flex-1">
                  {salvandoTroca ? 'Salvando...' : trocaSel ? `Mover para ${trocaSel}` : 'Escolha o horário'}
                </button>
              </div>
            </div>
          </div>
        )
      })()}

      {modalConfirmar && (() => {
        const ehPresenca = modalConfirmar.acao === 'presenca'
        const jaMarcado = modalConfirmar.ag.status === 'realizado' || modalConfirmar.ag.status === 'falta'
        const travado = ehPresenca && semAcesso(modalConfirmar.ag)
        return (
          <div className="fixed inset-0 bg-black/60 z-[70] flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl w-full max-w-sm p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <div className="font-bold text-gray-900 flex items-center gap-2">
                    {ehPresenca ? <CheckCircle size={18} className="text-green-500" /> : <XCircle size={18} className="text-orange-500" />}
                    {jaMarcado ? 'Ajustar registro' : ehPresenca ? 'Confirmar presença' : 'Confirmar falta'}
                  </div>
                  <div className="text-sm text-gray-400 mt-0.5">{modalConfirmar.ag.clientes?.nome} · {norm(modalConfirmar.ag.horario)}</div>
                </div>
                <button onClick={() => setModalConfirmar(null)} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
              </div>
              <div className={`rounded-lg p-3 mb-4 text-sm ${ehPresenca ? 'bg-green-50 border border-green-100 text-green-700' : 'bg-orange-50 border border-orange-100 text-orange-700'}`}>
                {jaMarcado
                  ? <>Este aluno está marcado como <strong>{statusConfig[modalConfirmar.ag.status]?.label}</strong>. Alterar para <strong>{ehPresenca ? 'Presença' : 'Falta'}</strong>?</>
                  : <>Marcar <strong>{ehPresenca ? 'presença' : 'falta'}</strong> de <strong>{modalConfirmar.ag.clientes?.nome}</strong>?</>}
              </div>
              {travado && (
                <div className="rounded-lg p-3 mb-4 text-sm bg-red-50 border border-red-200 text-red-800">
                  <div className="font-semibold flex items-center gap-1.5"><AlertCircle size={14} /> Sem acesso ao CT hoje</div>
                  <div className="mt-1">Coach CT avulso paga só o coach. Antes da presença, lance o <strong>walk-in</strong> na Musculação Livre (Treino Avulso, Diária Personal ou pacote) ou peça o <strong>check-in do Wellhub/TotalPass</strong>.</div>
                  <button onClick={conferirAcessoDeNovo} disabled={conferindoAcesso} className="mt-2 text-xs font-semibold text-red-700 hover:underline">
                    {conferindoAcesso ? 'Conferindo...' : 'Já lancei — conferir de novo'}
                  </button>
                  {perfil?.role === 'admin' && (
                    <button onClick={() => confirmarStatus(true)} disabled={salvandoStatus} className="mt-3 w-full btn text-sm font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50">
                      Marcar mesmo assim (admin)
                    </button>
                  )}
                </div>
              )}
              <div className="flex gap-2">
                <button onClick={() => setModalConfirmar(null)} className="btn flex-1 text-gray-500 border border-gray-200">Cancelar</button>
                <button onClick={() => confirmarStatus()} disabled={salvandoStatus || travado}
                  className={`btn flex-1 gap-1 text-white ${ehPresenca ? 'bg-green-500 hover:bg-green-600' : 'bg-orange-500 hover:bg-orange-600'}`}>
                  {ehPresenca ? <CheckCircle size={12} /> : <XCircle size={12} />}
                  {salvandoStatus ? 'Salvando...' : ehPresenca ? 'Confirmar presença' : 'Confirmar falta'}
                </button>
              </div>
            </div>
          </div>
        )
      })()}

      {/* 🔧 Treinou em outro horário: registra o treino no horário em que ele
          aconteceu e LIBERA a vaga do horário reservado. Pode furar a capacidade
          da grade (é registro retroativo do que já aconteceu) — avisa antes. */}
      {modalHorarioReal && (() => {
        const de = norm(modalHorarioReal.horario)
        const lista = usaEscalaFds ? horariosFds : HORARIOS
        const coachesDestino = coachesPorHorario(horarioRealSel).map(c => c.coaches).filter(Boolean)
        const idsDestino = new Set(coachesDestino.map((c: any) => c.id))
        const outros = coachesUnidade.filter(c => !idsDestino.has(c.id))
        const vagasDestino = vagasDisponiveis(horarioRealSel)
        const mudouHorario = horarioRealSel !== de
        return (
          <div className="fixed inset-0 bg-black/60 z-[70] flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl w-full max-w-md p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <div className="font-bold text-gray-900 flex items-center gap-2"><Clock size={18} className="text-sky-500" /> Treinou em outro horário</div>
                  <div className="text-sm text-gray-400 mt-0.5">{modalHorarioReal.clientes?.nome} · reserva de {de}</div>
                </div>
                <button onClick={() => setModalHorarioReal(null)} className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
              </div>

              <div className="bg-sky-50 border border-sky-100 rounded-lg p-3 mb-4 text-xs text-sky-800 flex items-start gap-2">
                <AlertCircle size={13} className="mt-0.5 flex-shrink-0" />
                <span>
                  O treino passa para o horário escolhido e fica como <strong>realizado</strong> — continua contando na cota do mês e no pagamento do coach.
                  {mudouHorario && <> A vaga de <strong>{de}</strong> é liberada para outros alunos.</>}
                  {' '}Não mexe em crédito nem em cobrança.
                </span>
              </div>

              {modalHorarioReal.checkin_fora_janela_em && (
                <div className="mb-3 text-xs text-gray-500">Check-in do parceiro às <strong className="text-gray-700">{horaDe(modalHorarioReal.checkin_fora_janela_em)}</strong></div>
              )}

              <label className="text-xs text-gray-500 mb-1 block font-medium">Horário em que treinou</label>
              <select value={horarioRealSel} onChange={e => setHorarioRealSel(e.target.value)} className="input w-full mb-1">
                {lista.map(h => <option key={h} value={h}>{h}</option>)}
              </select>
              <div className="mb-4 text-xs">
                {vagasDestino === 0
                  ? <span className="text-amber-700">⚠️ {horarioRealSel} está lotado — vai ficar com um aluno acima da capacidade da grade.</span>
                  : <span className="text-gray-400">{vagasDestino} vaga(s) livre(s) às {horarioRealSel}</span>}
              </div>

              <label className="text-xs text-gray-500 mb-1 block font-medium">Coach que deu a aula <span className="text-gray-400">(opcional)</span></label>
              <select value={coachRealSel} onChange={e => setCoachRealSel(e.target.value)} className="input w-full mb-4">
                <option value="">Sem coach</option>
                {coachesDestino.length > 0 && (
                  <optgroup label={`Na grade das ${horarioRealSel}`}>
                    {coachesDestino.map((c: any) => <option key={c.id} value={c.id}>{c.nome}</option>)}
                  </optgroup>
                )}
                {outros.length > 0 && (
                  <optgroup label="Outros coaches da unidade">
                    {outros.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
                  </optgroup>
                )}
              </select>

              <div className="flex gap-2">
                <button onClick={() => setModalHorarioReal(null)} className="btn flex-1 text-gray-500 border border-gray-200">Cancelar</button>
                <button onClick={salvarHorarioReal} disabled={salvandoHorarioReal || !horarioRealSel} className="btn flex-1 gap-1 bg-sky-600 text-white hover:bg-sky-700">
                  <Clock size={12} /> {salvandoHorarioReal ? 'Salvando...' : 'Registrar treino'}
                </button>
              </div>
            </div>
          </div>
        )
      })()}
    </div>
  )
}
