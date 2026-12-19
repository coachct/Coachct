'use client'
import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { Coach } from '@/types'
import { fmt, DIAS_SEMANA, HORARIOS } from '@/lib/utils'
import { periodoRescisao, totaisCoachPorUnidade, lancarPagamentoCoachUnidade, fixoProporcional, type TotalUnidade } from '@/lib/pagamento-coach'
import { PageHeader, Spinner, EmptyState } from '@/components/ui'
import { Plus, ChevronDown, ChevronUp, Save, Trash2, X, ClipboardList, KeyRound, Building2, CalendarOff, Settings2, DoorOpen, DollarSign } from 'lucide-react'

const EMPTY = {
  nome: '', cpf: '', email: '', senha: '',
  salario_fixo: 0,
  cargo: 'estagiario' as 'estagiario' | 'professor',
  valor_hora: 0,
}

const TIPOS_CT    = [{ key: 'ct', label: 'Coach CT' }]
const TIPOS_CLUB  = [
  { key: 'lift',              label: 'Lift' },
  { key: 'lift_for_girls',   label: 'Lift for Girls' },
  { key: 'running_funcional', label: 'Running + Funcional' },
  { key: 'treino_hibrido',    label: 'Running & Hybrid' },
]

function tiposParaUnidade(u: any) {
  return u.tipo === 'ct' ? TIPOS_CT : TIPOS_CLUB
}

export default function CoachesPage() {
  const [coaches, setCoaches] = useState<Coach[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState(EMPTY)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState('')

  // Painel único expansível por coach
  const [expandedCoach, setExpandedCoach] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState<Partial<Coach>>({})
  // Contato de emergência (tabela própria, porque coaches é legível por qualquer login).
  // Sem entrada no mapa = ainda não carregou: o campo fica travado e o salvar não mexe nele.
  const [contatoEmerg, setContatoEmerg] = useState<Record<string, { nome: string; telefone: string }>>({})

  // Grade
  const [horarios, setHorarios] = useState<Record<string, Set<string>>>({})

  // Unidades + valores
  const [unidades,        setUnidades]        = useState<any[]>([])
  const [coachUnidades,   setCoachUnidades]   = useState<Record<string, Set<string>>>({})
  const [salvandoUnidade, setSalvandoUnidade] = useState<string | null>(null)
  const [valoresLocais,  setValoresLocais]  = useState<Record<string, number>>({})
  const [salvandoValor,  setSalvandoValor]  = useState<string | null>(null)

  // Aulas (inline no painel)
  const [aulasLista,   setAulasLista]   = useState<any[]>([])
  const [loadingAulas, setLoadingAulas] = useState(false)
  const [excluindo,    setExcluindo]    = useState<string | null>(null)
  const [mesAulas,     setMesAulas]     = useState(new Date().getMonth() + 1)
  const [anoAulas,     setAnoAulas]     = useState(new Date().getFullYear())

  // Senha (pop-up acionado pelo rodapé do painel)
  const [senhaModal, setSenhaModal] = useState<Coach | null>(null)
  const [novaSenha, setNovaSenha] = useState('')
  const [salvandoSenha, setSalvandoSenha] = useState(false)
  const [msgSenha, setMsgSenha] = useState('')
  const [excluindoCoach, setExcluindoCoach] = useState<string | null>(null)

  // ─── Férias / Ausências (exclusivo CT) ───
  const [feriasPorCoach,  setFeriasPorCoach]  = useState<Record<string, any[]>>({})
  const [feriasForm,      setFeriasForm]      = useState<{ data_inicio: string; data_fim: string; motivo: string }>({ data_inicio: '', data_fim: '', motivo: '' })
  const [salvandoFerias,  setSalvandoFerias]  = useState<string | null>(null)
  const [removendoFerias, setRemovendoFerias] = useState<string | null>(null)
  const [avisoFerias,     setAvisoFerias]     = useState<{ data: string; horario: string }[] | null>(null)

  // ─── Grade extra por período (exclusivo professor CT — entra no cálculo de horas) ───
  const [extrasPorCoach,  setExtrasPorCoach]  = useState<Record<string, any[]>>({})
  const [extraGrade,      setExtraGrade]      = useState<Record<string, Set<string>>>({})
  const [extraForm,       setExtraForm]       = useState<{ data_inicio: string; data_fim: string; motivo: string; substitui_fixa: boolean }>({ data_inicio: '', data_fim: '', motivo: '', substitui_fixa: false })
  const [salvandoExtra,   setSalvandoExtra]   = useState<string | null>(null)
  const [removendoExtra,  setRemovendoExtra]  = useState<string | null>(null)

  // ─── Encerramento de contrato + rescisão ───
  const [saidaDraft,     setSaidaDraft]     = useState('')
  const [salvandoSaida,  setSalvandoSaida]  = useState(false)
  const [rescLinhas,     setRescLinhas]     = useState<TotalUnidade[]>([])
  const [rescUnidades,   setRescUnidades]   = useState<any[]>([])
  const [rescLoading,    setRescLoading]    = useState(false)
  const [rescGerando,    setRescGerando]    = useState(false)
  const [rescJaGerada,   setRescJaGerada]   = useState(false)
  const [rescPagamentos, setRescPagamentos] = useState(0)
  const [conflitosSaida, setConflitosSaida] = useState<{ ct: any[]; club: any[] }>({ ct: [], club: [] })

  // ─── Filtros da listagem ───
  const [filtroStatus,  setFiltroStatus]  = useState<'ativos' | 'inativos' | 'todos'>('ativos')
  const [filtroUnidade, setFiltroUnidade] = useState<string>('')

  const supabase = createClient()

  // As rotas de criar/desativar coach e trocar senha exigem o login de quem chama.
  async function cabecalhosApi() {
    const { data } = await supabase.auth.getSession()
    return { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token || ''}` }
  }

  const MESES = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro']

  useEffect(() => { loadCoaches(); carregarUnidades(); carregarVinculosUnidades() }, [])
  // Vindo de RH › Pessoas ("Novo professor ou estagiário"): já abre o formulário.
  useEffect(() => { if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('novo') === '1') setShowForm(true) }, [])

  // Vínculos coach↔unidade de todos os coaches (alimenta o filtro por unidade e o selo de unidades).
  async function carregarVinculosUnidades() {
    const { data } = await supabase.from('coach_unidades').select('coach_id, unidade_id').eq('ativo', true)
    const mapa: Record<string, Set<string>> = {}
    for (const r of (data || [])) {
      if (!mapa[r.coach_id]) mapa[r.coach_id] = new Set()
      mapa[r.coach_id].add(r.unidade_id)
    }
    setCoachUnidades(prev => ({ ...mapa, ...prev }))
  }

  async function loadCoaches() {
    const { data } = await supabase.from('coaches').select('*').order('nome')
    setCoaches(data || [])
    setLoading(false)
  }

  async function carregarUnidades() {
    const { data } = await supabase.from('unidades').select('id, nome, tipo').eq('ativo', true).order('tipo').order('nome')
    setUnidades(data || [])
  }

  // ─── Abrir / fechar painel do coach ───
  function toggleCoach(coach: Coach) {
    const abrindo = expandedCoach !== coach.id
    if (!abrindo) { setExpandedCoach(null); return }
    setExpandedCoach(coach.id)
    setEditDraft({ id: coach.id, nome: coach.nome, cpf: coach.cpf, salario_fixo: coach.salario_fixo, cargo: coach.cargo, valor_hora: coach.valor_hora, data_inicio_horas: coach.data_inicio_horas, data_inicio: coach.data_inicio })
    loadContatoEmerg(coach.id)
    loadCoachUnidades(coach.id)
    loadHorarios(coach.id)
    loadFerias(coach.id)
    setFeriasForm({ data_inicio: '', data_fim: '', motivo: '' })
    setAvisoFerias(null)
    setExtraForm({ data_inicio: '', data_fim: '', motivo: '', substitui_fixa: false })
    setExtraGrade(prev => ({ ...prev, [coach.id]: new Set() }))
    loadExtras(coach.id)
    setSaidaDraft(coach.data_saida || '')
    setRescLinhas([]); setRescJaGerada(false); setRescPagamentos(0)
    setConflitosSaida({ ct: [], club: [] })
    if (coach.data_saida) { carregarRescisao(coach, coach.data_saida); carregarConflitosSaida(coach, coach.data_saida) }
    setAulasLista([])
    buscarAulasCoach(coach, mesAulas, anoAulas)
  }

  // ─── Contato de emergência ───
  async function loadContatoEmerg(coachId: string) {
    setContatoEmerg(prev => { const { [coachId]: _antigo, ...resto } = prev; return resto })
    const { data, error } = await supabase.from('coach_contato_emergencia').select('nome, telefone').eq('coach_id', coachId).maybeSingle()
    if (error) { setMsg('Erro ao carregar o contato de emergência: ' + error.message); return }
    setContatoEmerg(prev => ({ ...prev, [coachId]: { nome: data?.nome || '', telefone: data?.telefone || '' } }))
  }

  // ─── Horários ───
  async function loadHorarios(coachId: string) {
    const { data } = await supabase.from('coach_horarios').select('*').eq('coach_id', coachId).eq('ativo', true)
    const set = new Set((data || []).map((h: any) => `${h.dia_semana}-${h.hora}`))
    setHorarios(prev => ({ ...prev, [coachId]: set }))
  }

  function toggleHorario(coachId: string, key: string) {
    setHorarios(prev => {
      const set = new Set(prev[coachId] || [])
      set.has(key) ? set.delete(key) : set.add(key)
      return { ...prev, [coachId]: set }
    })
  }

  async function saveHorarios(coachId: string) {
    const set = horarios[coachId] || new Set()
    const { error: delError } = await supabase.from('coach_horarios').delete().eq('coach_id', coachId)
    if (delError) { setMsg('Erro ao salvar: ' + delError.message); return }
    if (set.size > 0) {
      const { data: unidsCT } = await supabase.from('unidades').select('id').eq('tipo', 'ct').eq('ativo', true).limit(1)
      const unidadeId = unidsCT?.[0]?.id || null
      const rows = Array.from(set).map(key => {
        const idx = key.indexOf('-')
        return { coach_id: coachId, dia_semana: parseInt(key.substring(0, idx)), hora: key.substring(idx + 1), unidade_id: unidadeId, ativo: true }
      })
      const { error: insError } = await supabase.from('coach_horarios').insert(rows)
      if (insError) { setMsg('Erro ao salvar: ' + insError.message); return }
    }
    setMsg('Grade salva!')
    setTimeout(() => setMsg(''), 2000)
  }

  // ─── Unidades + valores ───
  async function loadCoachUnidades(coachId: string) {
    const [{ data: us }, { data: vs }] = await Promise.all([
      supabase.from('coach_unidades').select('unidade_id').eq('coach_id', coachId).eq('ativo', true),
      supabase.from('coach_valores').select('*').eq('coach_id', coachId),
    ])
    const set = new Set((us || []).map((u: any) => u.unidade_id))
    setCoachUnidades(prev => ({ ...prev, [coachId]: set }))

    const novoLocais: Record<string, number> = { ...valoresLocais }
    for (const v of (vs || [])) {
      novoLocais[`${coachId}-${v.unidade_id}-${v.tipo_aula}`] = Number(v.valor_por_aula)
    }
    setValoresLocais(novoLocais)
  }

  async function toggleCoachUnidade(coachId: string, unidadeId: string) {
    setSalvandoUnidade(unidadeId)
    const set = new Set(coachUnidades[coachId] || [])
    const removendo = set.has(unidadeId)
    if (removendo) {
      const { error } = await supabase.from('coach_unidades').delete().eq('coach_id', coachId).eq('unidade_id', unidadeId)
      if (error) { setMsg('Erro: ' + error.message); setSalvandoUnidade(null); return }
      set.delete(unidadeId)
    } else {
      const { error } = await supabase.from('coach_unidades').upsert({ coach_id: coachId, unidade_id: unidadeId, ativo: true }, { onConflict: 'coach_id,unidade_id' })
      if (error) { setMsg('Erro: ' + error.message); setSalvandoUnidade(null); return }
      set.add(unidadeId)
    }
    setCoachUnidades(prev => ({ ...prev, [coachId]: new Set(set) }))
    setSalvandoUnidade(null)
  }

  function getValorLocal(coachId: string, unidadeId: string, tipoAula: string): number {
    return valoresLocais[`${coachId}-${unidadeId}-${tipoAula}`] ?? 0
  }

  function setValorLocal(coachId: string, unidadeId: string, tipoAula: string, valor: number) {
    setValoresLocais(prev => ({ ...prev, [`${coachId}-${unidadeId}-${tipoAula}`]: valor }))
  }

  async function saveValor(coachId: string, unidadeId: string, tipoAula: string, valor: number) {
    const key = `${coachId}-${unidadeId}-${tipoAula}`
    setSalvandoValor(key)
    setValoresLocais(prev => ({ ...prev, [key]: valor }))
    const { error } = await supabase.from('coach_valores').upsert({
      coach_id: coachId, unidade_id: unidadeId, tipo_aula: tipoAula, valor_por_aula: valor,
    }, { onConflict: 'coach_id,unidade_id,tipo_aula' })
    if (error) setMsg('Erro ao salvar valor: ' + error.message)
    setSalvandoValor(null)
  }

  // ─── Aulas (CT lê de `aulas`; Club lê de `club_ocorrencias` pelo coach efetivo) ───
  async function buscarAulasCoach(coach: Coach, mes: number, ano: number) {
    setLoadingAulas(true)

    // Período em string YYYY-MM-DD (evita o bug de timezone do toISOString para datas Club).
    const mm        = String(mes).padStart(2, '0')
    const ultimoDia = new Date(ano, mes, 0).getDate()
    const inicioStr = `${ano}-${mm}-01`
    const fimStr    = `${ano}-${mm}-${String(ultimoDia).padStart(2, '0')}`

    // Unidades do coach buscadas direto no banco (não do estado, p/ evitar race no open).
    const { data: cu } = await supabase.from('coach_unidades')
      .select('unidade_id').eq('coach_id', coach.id).eq('ativo', true)
    const unidIds = (cu || []).map((x: any) => x.unidade_id)
    const unidadesCoach = unidades.filter(u => unidIds.includes(u.id))
    const temCT        = unidadesCoach.some(u => u.tipo === 'ct')
    const unidadesClub = unidadesCoach.filter(u => u.tipo === 'club')

    const linhas: any[] = []

    // CT — sessões de personal (tabela `aulas`, por coach)
    if (temCT) {
      const inicioTs = new Date(ano, mes - 1, 1).toISOString()
      const fimTs    = new Date(ano, mes, 0, 23, 59, 59).toISOString()
      const { data } = await supabase.from('aulas').select('*, clientes:cliente_id(nome), treinos(nome)')
        .eq('coach_id', coach.id).in('status', ['finalizada', 'em_andamento'])
        .gte('horario_agendado', inicioTs).lte('horario_agendado', fimTs)
        .order('horario_agendado', { ascending: false })
      for (const a of (data || [])) {
        linhas.push({
          key: `ct-${a.id}`,
          kind: 'ct',
          aulaId: a.id,
          dataOrd: a.horario_agendado,
          titulo: a.clientes?.nome || 'Aluno',
          sub: a.treinos?.nome || '—',
          status: a.status,
          unidadeNome: 'Coach CT',
          quando: new Date(a.horario_agendado).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }),
        })
      }
    }

    // Club — paga por OCORRÊNCIA, pelo coach EFETIVO daquele dia
    // (correção pontual em club_ocorrencias.coach_id; na ausência, o da grade em club_aulas.coach_id).
    for (const u of unidadesClub) {
      const { data: aulasUnidade } = await supabase.from('club_aulas')
        .select('id, tipo, horario, coach_id').eq('unidade_id', u.id)   // sem filtro de ativo: aula tirada da grade ainda tem ocorrências dadas a pagar
      const ids = (aulasUnidade || []).map((a: any) => a.id)
      if (!ids.length) continue
      const aulaMap: Record<string, any> = {}
      for (const a of (aulasUnidade || [])) aulaMap[a.id] = a

      const { data: ocs } = await supabase.from('club_ocorrencias')
        .select('id, data, aula_id, coach_id, status')
        .in('aula_id', ids).gte('data', inicioStr).lte('data', fimStr)
        .eq('status', 'ativa').order('data')

      const minhas = (ocs || []).filter((oc: any) => {
        const efetivo = oc.coach_id || aulaMap[oc.aula_id]?.coach_id || null
        return efetivo === coach.id
      })

      for (const oc of minhas) {
        const a = aulaMap[oc.aula_id] || {}
        const tipoLabel = (TIPOS_CLUB.find(t => t.key === a.tipo)?.label) || a.tipo || 'Aula'
        const corrigido = !!oc.coach_id && a.coach_id !== coach.id
        linhas.push({
          key: `club-${oc.id}`,
          kind: 'club',
          dataOrd: `${oc.data}T${a.horario || '00:00'}`,
          titulo: tipoLabel,
          sub: a.horario || '',
          unidadeNome: u.nome,
          corrigido,
          quando: `${fmtData(oc.data)}${a.horario ? ' às ' + a.horario : ''}`,
        })
      }
    }

    linhas.sort((a, b) => String(b.dataOrd || '').localeCompare(String(a.dataOrd || '')))
    setAulasLista(linhas)
    setLoadingAulas(false)
  }

  async function excluirAula(aulaId: string) {
    if (!confirm('Excluir esta aula permanentemente?')) return
    setExcluindo(aulaId)
    await supabase.from('registros_carga').delete().eq('aula_id', aulaId)
    await supabase.from('aulas').delete().eq('id', aulaId)
    setAulasLista(prev => prev.filter(a => a.aulaId !== aulaId))
    setExcluindo(null)
  }

  // ─── Senha ───
  async function salvarSenha() {
    if (!senhaModal || !novaSenha || novaSenha.length < 6) { setMsgSenha('A senha deve ter pelo menos 6 caracteres.'); return }
    setSalvandoSenha(true); setMsgSenha('')
    const res = await fetch('/api/admin/reset-senha', { method: 'POST', headers: await cabecalhosApi(), body: JSON.stringify({ user_id: senhaModal.user_id, nova_senha: novaSenha }) })
    const json = await res.json()
    setSalvandoSenha(false)
    if (json.ok) { setMsgSenha('✅ Senha alterada!'); setNovaSenha(''); setTimeout(() => { setSenhaModal(null); setMsgSenha('') }, 1500) }
    else setMsgSenha('Erro: ' + json.error)
  }

  // ─── Excluir coach ───
  async function excluirCoach(coach: Coach) {
    // Este caminho apaga coach_horarios — e a grade é o insumo do cálculo de horas da
    // rescisão. Por isso o aviso: encerrar por data (que não apaga) é o caminho normal.
    if (!confirm(`Desativar ${coach.nome}?\n\nO histórico será preservado. O acesso será bloqueado imediatamente.\n\nA grade de horários dele será apagada — se ainda faltar gerar a rescisão, gere ANTES de desativar.`)) return
    setExcluindoCoach(coach.id)
    const res = await fetch('/api/excluir-coach', { method: 'POST', headers: await cabecalhosApi(), body: JSON.stringify({ coach_id: coach.id, user_id: coach.user_id }) })
    const json = await res.json()
    setExcluindoCoach(null)
    if (json.ok) { setMsg(`${coach.nome} foi desativado.`); setExpandedCoach(null); loadCoaches() }
    else setMsg('Erro: ' + json.error)
    setTimeout(() => setMsg(''), 3000)
  }

  // ─── Férias / Ausências ───
  async function loadFerias(coachId: string) {
    // A linha origem='encerramento' é gerada pelo trigger da data de saída — ela é
    // gerenciada na seção Encerramento de contrato, não entra na lista de ausências.
    const { data } = await supabase.from('coach_ferias').select('*').eq('coach_id', coachId)
      .neq('origem', 'encerramento').order('data_inicio', { ascending: false })
    setFeriasPorCoach(prev => ({ ...prev, [coachId]: data || [] }))
  }

  async function addFerias(coachId: string) {
    if (!feriasForm.data_inicio || !feriasForm.data_fim) { setMsg('Preencha as datas de início e fim.'); return }
    if (feriasForm.data_fim < feriasForm.data_inicio) { setMsg('A data de fim deve ser igual ou posterior à data de início.'); return }
    setSalvandoFerias(coachId); setMsg(''); setAvisoFerias(null)

    // Rede de segurança: lista agendamentos existentes do coach no intervalo (não cancela nada).
    const { data: conflitos } = await supabase.from('agendamentos')
      .select('data, horario')
      .eq('coach_id', coachId)
      .gte('data', feriasForm.data_inicio)
      .lte('data', feriasForm.data_fim)
      .neq('status', 'cancelado')
      .order('data').order('horario')

    const { data: { user } } = await supabase.auth.getUser()
    const { error } = await supabase.from('coach_ferias').insert({
      coach_id: coachId,
      data_inicio: feriasForm.data_inicio,
      data_fim: feriasForm.data_fim,
      motivo: feriasForm.motivo.trim() || null,
      criado_por: user?.id || null,
    })
    setSalvandoFerias(null)
    if (error) { setMsg('Erro ao salvar período: ' + error.message); return }
    setFeriasForm({ data_inicio: '', data_fim: '', motivo: '' })
    if (conflitos && conflitos.length > 0) setAvisoFerias(conflitos)
    setMsg('Período de ausência salvo!')
    setTimeout(() => setMsg(''), 2500)
    loadFerias(coachId)
  }

  async function removeFerias(feriasId: string, coachId: string) {
    if (!confirm('Remover este período de ausência?')) return
    setRemovendoFerias(feriasId)
    const { error } = await supabase.from('coach_ferias').delete().eq('id', feriasId)
    setRemovendoFerias(null)
    if (error) { setMsg('Erro ao remover: ' + error.message); return }
    loadFerias(coachId)
  }

  // ─── Encerramento de contrato ───
  // A data de saída vive em coaches.data_saida. Um trigger no banco espelha isso
  // num período de ausência (coach_ferias, origem='encerramento') começando no dia
  // seguinte — é o mesmo mecanismo que as telas de grade já respeitam, então a partir
  // dali o coach não sobe mais na grade do CT nem conta horas no pagamento.
  async function salvarSaida(coach: Coach, valor?: string | null) {
    // `valor` explícito é usado por "Remover encerramento" (não depende do estado do input).
    const escolhido = valor === undefined ? saidaDraft : (valor || '')
    if (escolhido && coach.data_inicio_horas && escolhido < coach.data_inicio_horas) {
      setMsg('A data de encerramento não pode ser anterior ao início do pagamento por hora.'); return
    }
    setSalvandoSaida(true); setMsg('')
    const nova = escolhido || null
    const { error } = await supabase.from('coaches').update({ data_saida: nova }).eq('id', coach.id)
    setSalvandoSaida(false)
    if (error) { setMsg('Erro ao salvar encerramento: ' + error.message); return }

    // Data já vencida: bloqueia o acesso agora, sem esperar a virada do dia (o cron
    // diário /api/coaches/encerrar-vencidos cobre os casos com data futura).
    let bloqueou = false
    if (nova && nova < hojeStr) {
      try {
        const res  = await fetch('/api/coaches/encerrar-vencidos', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ coach_id: coach.id }),
        })
        const json = await res.json()
        bloqueou = !!json.ok && (json.bloqueados || []).length > 0
      } catch { /* o cron pega no dia seguinte */ }
    }

    setMsg(nova
      ? (bloqueou
          ? 'Encerramento salvo — a grade parou e o acesso dele já foi bloqueado.'
          : 'Encerramento salvo — a grade dele para no dia seguinte, e o acesso é bloqueado junto.')
      : 'Encerramento removido — a grade volta ao normal. Se o acesso já tinha sido bloqueado, reative o coach à parte.')
    setTimeout(() => setMsg(''), 5000)
    loadCoaches(); loadFerias(coach.id)
    setRescLinhas([]); setRescJaGerada(false); setRescPagamentos(0)
    setConflitosSaida({ ct: [], club: [] })
    if (nova) { carregarRescisao(coach, nova); carregarConflitosSaida(coach, nova) }
  }

  // Prévia da rescisão: mesmo cálculo da tela Pagamento de Coaches (horas de sala +
  // bônus por aula), do dia 1º do mês da saída até a data de saída, por unidade.
  async function carregarRescisao(coach: Coach, dataSaida: string) {
    setRescLoading(true); setRescLinhas([]); setRescJaGerada(false); setRescPagamentos(0)
    const p = periodoRescisao(dataSaida)

    const { data: cu } = await supabase.from('coach_unidades')
      .select('unidade_id').eq('coach_id', coach.id).eq('ativo', true)
    const ids = (cu || []).map((x: any) => x.unidade_id)
    const unids = unidades.filter(u => ids.includes(u.id))
    setRescUnidades(unids)

    const linhas = await totaisCoachPorUnidade(supabase, {
      coach: { ...coach, data_saida: dataSaida }, unidades: unids, inicio: p.inicio, fim: p.fim,
    })
    setRescLinhas(linhas)

    // Rescisão já gerada para esta data? E quantos pagamentos já cobrem o período?
    const { data: pags } = await supabase.from('coach_pagamentos')
      .select('id, observacao, periodo_inicio, periodo_fim')
      .eq('coach_id', coach.id)
      .lte('periodo_inicio', p.fim).gte('periodo_fim', p.inicio)
    setRescJaGerada((pags || []).some((x: any) => String(x.observacao || '').startsWith('Rescisão')))
    setRescPagamentos((pags || []).filter((x: any) => !String(x.observacao || '').startsWith('Rescisão')).length)
    setRescLoading(false)
  }

  // Rede de segurança: mostra o que continua marcado para ele DEPOIS da saída.
  // Não cancela nada — mesma postura do fluxo de férias/ausências.
  async function carregarConflitosSaida(coach: Coach, dataSaida: string) {
    const { data: ags } = await supabase.from('agendamentos')
      .select('data, horario').eq('coach_id', coach.id)
      .gt('data', dataSaida).neq('status', 'cancelado')
      .order('data').order('horario').limit(50)

    const { data: clubAulas } = await supabase.from('club_aulas')
      .select('id, horario').eq('coach_id', coach.id).eq('ativo', true)
    const idsAulas = (clubAulas || []).map((a: any) => a.id)
    let club: any[] = []
    if (idsAulas.length) {
      const horaMap: Record<string, string> = {}
      for (const a of (clubAulas || [])) horaMap[a.id] = a.horario
      const { data: ocs } = await supabase.from('club_ocorrencias')
        .select('data, aula_id, coach_id').in('aula_id', idsAulas)
        .gt('data', dataSaida).eq('status', 'ativa').order('data').limit(50)
      // Ocorrência com coach corrigido para outra pessoa já não é problema dele.
      club = (ocs || []).filter((oc: any) => !oc.coach_id || oc.coach_id === coach.id)
        .map((oc: any) => ({ data: oc.data, horario: horaMap[oc.aula_id] || '' }))
    }
    setConflitosSaida({ ct: ags || [], club })
  }

  // Lança a rescisão: uma despesa por unidade, vencendo 10 dias depois da saída.
  async function gerarRescisao(coach: Coach) {
    // Usa a data JÁ SALVA (não o rascunho do input): a prévia foi calculada com ela.
    if (!coach.data_saida) return
    const p  = periodoRescisao(coach.data_saida)
    const fx = fixoProporcional(coach, coach.data_saida)

    // Uma despesa por unidade. O salário fixo proporcional é do coach, não de uma
    // unidade: entra junto na unidade de maior valor (ou na primeira vinculada, se ele
    // não deu aula nem hora no período).
    const lancamentos = rescLinhas.filter(l => l.valor > 0).map(l => ({
      unidade: { id: l.unidade_id, nome: l.unidade_nome },
      aulas: l.aulas, bonus: l.bonus, horas: l.horas, vhoras: l.vhoras, fixo: 0,
    }))
    if (fx.valor > 0) {
      if (lancamentos.length) {
        [...lancamentos].sort((a, b) => (b.bonus + b.vhoras) - (a.bonus + a.vhoras))[0].fixo = fx.valor
      } else if (rescUnidades[0]) {
        lancamentos.push({
          unidade: { id: rescUnidades[0].id, nome: rescUnidades[0].nome },
          aulas: 0, bonus: 0, horas: 0, vhoras: 0, fixo: fx.valor,
        })
      }
    }
    if (!lancamentos.length) { setMsg('Nada a pagar no período — rescisão não lançada.'); return }

    const total = lancamentos.reduce((s, l) => s + l.bonus + l.vhoras + l.fixo, 0)
    if (!confirm(
      `Gerar rescisão de ${coach.nome}?\n\n` +
      `Período: ${fmtData(p.inicio)} a ${fmtData(p.fim)}\n` +
      `Valor: R$ ${total.toFixed(2).replace('.', ',')}${fx.valor > 0 ? ` (inclui fixo proporcional de ${fx.dias}/${fx.diasMes} dias)` : ''}\n` +
      `Vencimento: ${fmtData(p.vencimento)}\n\n` +
      `Sai ${lancamentos.length} despesa${lancamentos.length !== 1 ? 's' : ''} em contas a pagar (uma por unidade).`
    )) return

    setRescGerando(true)
    const ok: string[] = []
    const falhas: string[] = []
    for (const l of lancamentos) {
      const r = await lancarPagamentoCoachUnidade(supabase, {
        coach,
        unidade:     l.unidade,
        inicio:      p.inicio,
        fim:         p.fim,
        totalAulas:  l.aulas,
        bonus:       l.bonus,
        totalHoras:  l.horas,
        valorHoras:  l.vhoras,
        fixo:        l.fixo,
        competencia: p.competencia,
        vencimento:  p.vencimento,
        rotulo:      'Rescisão',
      })
      if (r.pagou && !r.erro) ok.push(l.unidade.nome)
      else falhas.push(`${l.unidade.nome}: ${r.erro}`)
    }
    setRescGerando(false)
    if (falhas.length) { setMsg(`⚠️ ${ok.length} despesa(s) lançada(s). Falhou em — ${falhas.join(' · ')}`); return }
    setRescJaGerada(true)
    setMsg(`✅ Rescisão lançada: R$ ${total.toFixed(2).replace('.', ',')} em ${ok.length} despesa(s), vencendo ${fmtData(p.vencimento)}.`)
    setTimeout(() => setMsg(''), 6000)
  }

  // ─── Grade extra por período (professor CT) ───
  async function loadExtras(coachId: string) {
    const { data } = await supabase.from('coach_horarios_extra')
      .select('*').eq('coach_id', coachId).order('data_inicio', { ascending: false })
    // Agrupa por grupo_id: cada lançamento em lote é um grupo (removível de uma vez).
    const grupos: Record<string, any> = {}
    for (const r of (data || [])) {
      if (!grupos[r.grupo_id]) grupos[r.grupo_id] = {
        grupo_id: r.grupo_id, data_inicio: r.data_inicio, data_fim: r.data_fim,
        motivo: r.motivo, substitui_fixa: r.substitui_fixa === true, slots: [] as any[],
      }
      grupos[r.grupo_id].slots.push({ dia_semana: r.dia_semana, hora: r.hora })
    }
    const lista = Object.values(grupos).sort((a: any, b: any) => b.data_inicio.localeCompare(a.data_inicio))
    setExtrasPorCoach(prev => ({ ...prev, [coachId]: lista }))
  }

  function toggleExtra(coachId: string, key: string) {
    setExtraGrade(prev => {
      const set = new Set(prev[coachId] || [])
      set.has(key) ? set.delete(key) : set.add(key)
      return { ...prev, [coachId]: set }
    })
  }

  async function addExtra(coachId: string) {
    const set = extraGrade[coachId] || new Set<string>()
    if (!extraForm.data_inicio || !extraForm.data_fim) { setMsg('Preencha as datas de início e fim da grade extra.'); return }
    if (extraForm.data_fim < extraForm.data_inicio) { setMsg('A data de fim deve ser igual ou posterior à de início.'); return }
    if (set.size === 0) { setMsg('Marque ao menos um horário extra no grid.'); return }
    setSalvandoExtra(coachId); setMsg('')

    const { data: unidsCT } = await supabase.from('unidades').select('id').eq('tipo', 'ct').eq('ativo', true).limit(1)
    const unidadeId = unidsCT?.[0]?.id
    if (!unidadeId) { setSalvandoExtra(null); setMsg('Nenhuma unidade CT ativa encontrada.'); return }

    const grupoId = crypto.randomUUID()
    const { data: { user } } = await supabase.auth.getUser()
    const rows = Array.from(set).map(key => {
      const idx = key.indexOf('-')
      return {
        grupo_id:    grupoId,
        coach_id:    coachId,
        unidade_id:  unidadeId,
        data_inicio: extraForm.data_inicio,
        data_fim:    extraForm.data_fim,
        dia_semana:  parseInt(key.substring(0, idx)),
        hora:        key.substring(idx + 1),
        motivo:      extraForm.motivo.trim() || null,
        substitui_fixa: extraForm.substitui_fixa,
        criado_por:  user?.id || null,
      }
    })
    const { error } = await supabase.from('coach_horarios_extra').insert(rows)
    setSalvandoExtra(null)
    if (error) { setMsg('Erro ao salvar grade extra: ' + error.message); return }
    setExtraForm({ data_inicio: '', data_fim: '', motivo: '', substitui_fixa: false })
    setExtraGrade(prev => ({ ...prev, [coachId]: new Set() }))
    setMsg('Grade extra adicionada!')
    setTimeout(() => setMsg(''), 2500)
    loadExtras(coachId)
  }

  // Liga/desliga "sobrepor a grade fixa" num lançamento já salvo (o grupo inteiro).
  async function toggleSubstituiExtra(grupoId: string, coachId: string, valor: boolean) {
    setRemovendoExtra(grupoId)
    const { data, error } = await supabase.from('coach_horarios_extra').update({ substitui_fixa: valor }).eq('grupo_id', grupoId).select('id')
    setRemovendoExtra(null)
    if (error) { setMsg('Erro ao atualizar: ' + error.message); return }
    // RLS bloqueando devolve 0 linhas sem erro — avisa em vez de falhar calado.
    if (!data?.length) { setMsg('Não foi possível atualizar (sem permissão).'); return }
    loadExtras(coachId)
  }

  async function removeExtra(grupoId: string, coachId: string) {
    if (!confirm('Remover este lançamento de grade extra?')) return
    setRemovendoExtra(grupoId)
    const { error } = await supabase.from('coach_horarios_extra').delete().eq('grupo_id', grupoId)
    setRemovendoExtra(null)
    if (error) { setMsg('Erro ao remover: ' + error.message); return }
    loadExtras(coachId)
  }

  function fmtData(s: string) {
    if (!s) return ''
    const [y, m, d] = s.split('T')[0].split('-')
    return `${d}/${m}/${y}`
  }

  const hoje    = new Date()
  const hojeStr = `${hoje.getFullYear()}-${String(hoje.getMonth()+1).padStart(2,'0')}-${String(hoje.getDate()).padStart(2,'0')}`

  // ─── Criar / editar ───
  async function handleCreate() {
    if (!form.nome || !form.email || !form.senha) { setMsg('Preencha nome, email e senha.'); return }
    setSaving(true); setMsg('')
    try {
      const res = await fetch('/api/criar-coach', { method: 'POST', headers: await cabecalhosApi(), body: JSON.stringify({ ...form, contrato: 'PJ', adicional_por_aula: 0, valor_cliente_aula: 0 }) })
      const data = await res.json()
      if (!res.ok) { setMsg('Erro: ' + data.error); setSaving(false); return }
      setMsg('Coach criado!'); setForm(EMPTY); setShowForm(false); loadCoaches()
    } catch (e: any) { setMsg('Erro: ' + e.message) }
    setSaving(false)
  }

  async function handleEdit() {
    if (!editDraft?.id) return
    setSaving(true)
    const { error } = await supabase.from('coaches').update({
      nome: editDraft.nome, cpf: editDraft.cpf,
      cargo: editDraft.cargo || 'estagiario',
      salario_fixo: editDraft.salario_fixo || 0,
      valor_hora: editDraft.valor_hora || 0,
      data_inicio_horas: editDraft.data_inicio_horas || null,
      data_inicio: editDraft.data_inicio || null,
    }).eq('id', editDraft.id)
    if (error) { setMsg('Erro: ' + error.message); setSaving(false); setTimeout(() => setMsg(''), 2000); return }
    loadCoaches()
    const contato = contatoEmerg[editDraft.id]
    if (contato) {
      const { data: sessao } = await supabase.auth.getSession()
      const { error: erroContato } = await supabase.from('coach_contato_emergencia').upsert({
        coach_id: editDraft.id,
        nome: contato.nome.trim() || null,
        telefone: contato.telefone.trim() || null,
        atualizado_por: sessao.session?.user.id || null,
        atualizado_em: new Date().toISOString(),
      }, { onConflict: 'coach_id' })
      if (erroContato) { setMsg('Erro: os dados foram salvos, mas o contato de emergência não. ' + erroContato.message); setSaving(false); return }
    }
    setMsg('Coach atualizado!')
    setSaving(false); setTimeout(() => setMsg(''), 2000)
  }

  function tipoUnidadeBadge(tipo: string) {
    return tipo === 'ct' ? 'bg-primary-100 text-primary-700' : tipo === 'club' ? 'bg-cyan-100 text-cyan-700' : 'bg-gray-100 text-gray-600'
  }
  function tipoUnidadeLabel(tipo: string) {
    return tipo === 'ct' ? 'Coach CT' : tipo === 'club' ? 'JustClub' : tipo
  }

  const coachesFiltrados = coaches.filter(c => {
    if (filtroStatus === 'ativos' && !c.ativo) return false
    if (filtroStatus === 'inativos' && c.ativo) return false
    if (filtroUnidade && !coachUnidades[c.id]?.has(filtroUnidade)) return false
    return true
  })

  if (loading) return <Spinner />

  return (
    <div>
      <PageHeader title="Coaches" subtitle="Cadastro, unidades, valores por tipo de aula e grade de horários" />

      {msg && <div className={`px-4 py-2 rounded-lg text-sm mb-4 ${msg.startsWith('Erro') ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-800'}`}>{msg}</div>}

      <button onClick={() => setShowForm(!showForm)} className="btn btn-primary mb-4 gap-2">
        <Plus size={14} /> Novo coach
      </button>

      {/* ── Formulário novo coach ── */}
      {showForm && (
        <div className="card border-primary-200 mb-6">
          <h2 className="text-sm font-semibold text-gray-900 mb-4">Novo coach</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-4">
            <div><label className="label">Nome completo *</label><input className="input" value={form.nome} onChange={e => setForm(f=>({...f,nome:e.target.value}))} /></div>
            <div><label className="label">CPF</label><input className="input" value={form.cpf} onChange={e => setForm(f=>({...f,cpf:e.target.value}))} placeholder="000.000.000-00 (opcional)" /></div>
            <div><label className="label">Email de acesso *</label><input className="input" type="email" value={form.email} onChange={e => setForm(f=>({...f,email:e.target.value}))} /></div>
            <div><label className="label">Senha inicial *</label><input className="input" type="password" value={form.senha} onChange={e => setForm(f=>({...f,senha:e.target.value}))} placeholder="Mínimo 6 caracteres" /></div>
          </div>
          <div className="bg-gray-50 rounded-xl p-4 mb-4">
            <div className="text-xs font-semibold text-gray-700 mb-1 uppercase tracking-wide">Cargo & remuneração</div>
            <p className="text-xs text-gray-400 mb-3">Estagiário: salário fixo/mês. Professor: valor por hora trabalhada (grade do CT).</p>
            <div className="flex gap-2 mb-3">
              {(['estagiario','professor'] as const).map(c => (
                <button key={c} type="button" onClick={() => setForm(f=>({...f,cargo:c}))}
                  className={`btn btn-sm ${form.cargo===c ? 'bg-primary-600 text-white' : 'bg-white border border-gray-200 text-gray-600'}`}>
                  {c === 'estagiario' ? 'Estagiário' : 'Professor'}
                </button>
              ))}
            </div>
            {form.cargo === 'estagiario' ? (
              <div className="max-w-xs">
                <label className="label">Salário fixo/mês (R$)</label>
                <input className="input" type="number" value={form.salario_fixo} onChange={e => setForm(f=>({...f,salario_fixo:+e.target.value}))} placeholder="0" />
              </div>
            ) : (
              <div className="max-w-xs">
                <label className="label">Valor por hora (R$)</label>
                <input className="input" type="number" value={form.valor_hora} onChange={e => setForm(f=>({...f,valor_hora:+e.target.value}))} placeholder="0" />
              </div>
            )}
            <p className="text-xs text-gray-400 mt-2">💡 O bônus por aula é configurado na seção <strong>Unidades</strong> de cada coach após o cadastro.</p>
          </div>
          <div className="flex gap-2">
            <button onClick={handleCreate} disabled={saving} className="btn btn-primary gap-2"><Save size={14}/>{saving?'Criando...':'Criar coach'}</button>
            <button onClick={() => setShowForm(false)} className="btn">Cancelar</button>
          </div>
        </div>
      )}

      {/* ── Filtros ── */}
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <div className="flex gap-1">
          {([['ativos', 'Ativos'], ['inativos', 'Inativos'], ['todos', 'Todos']] as const).map(([k, l]) => (
            <button key={k} type="button" onClick={() => setFiltroStatus(k)}
              className={`btn btn-sm ${filtroStatus === k ? 'bg-primary-600 text-white' : 'bg-white border border-gray-200 text-gray-600'}`}>
              {l}
            </button>
          ))}
        </div>
        <select className="input py-1 text-sm w-auto" value={filtroUnidade} onChange={e => setFiltroUnidade(e.target.value)}>
          <option value="">Todas as unidades</option>
          {unidades.map(u => <option key={u.id} value={u.id}>{u.nome}</option>)}
        </select>
        <span className="text-xs text-gray-400">{coachesFiltrados.length} coach{coachesFiltrados.length !== 1 ? 'es' : ''}</span>
      </div>

      {/* ── Lista coaches ── */}
      <div className="space-y-3">
        {coaches.length === 0 && <EmptyState message="Nenhum coach cadastrado ainda." />}
        {coaches.length > 0 && coachesFiltrados.length === 0 && <EmptyState message="Nenhum coach com esses filtros." />}
        {coachesFiltrados.map(coach => {
          const inativo  = !coach.ativo
          const qtdUnids = coachUnidades[coach.id]?.size || 0
          const aberto   = expandedCoach === coach.id

          return (
            <div key={coach.id} className={`card ${inativo?'opacity-60 border-dashed':''} ${aberto?'ring-1 ring-primary-200':''}`}>
              {/* ── Linha principal (sempre visível, limpa) ── */}
              <div className="flex items-center gap-3">
                <div className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-semibold flex-shrink-0 ${inativo?'bg-gray-100 text-gray-400':'bg-primary-100 text-primary-800'}`}>
                  {coach.nome.slice(0,2).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <div className="font-medium text-gray-900 text-sm">{coach.nome}</div>
                    <span className={`text-xs px-2 py-0.5 rounded-full ${coach.cargo === 'professor' ? 'bg-purple-50 text-purple-700 border border-purple-100' : 'bg-amber-50 text-amber-700 border border-amber-100'}`}>
                      {coach.cargo === 'professor' ? 'Professor' : 'Estagiário'}
                    </span>
                    {inativo && <span className="text-xs bg-gray-100 text-gray-500 px-2 py-0.5 rounded-full">Inativo</span>}
                    {coach.data_inicio && (
                      <span className="text-xs bg-green-50 text-green-700 border border-green-100 px-2 py-0.5 rounded-full">
                        Desde {fmtData(coach.data_inicio)}
                      </span>
                    )}
                    {coach.data_saida && (
                      <span className="text-xs bg-red-50 text-red-700 border border-red-100 px-2 py-0.5 rounded-full flex items-center gap-1">
                        <DoorOpen size={10}/>
                        {coach.data_saida < hojeStr ? 'Encerrado em' : 'Encerra em'} {fmtData(coach.data_saida)}
                      </span>
                    )}
                    {!inativo && qtdUnids > 0 && (
                      <span className="text-xs bg-cyan-50 text-cyan-700 border border-cyan-100 px-2 py-0.5 rounded-full flex items-center gap-1">
                        <Building2 size={10}/> {qtdUnids} unidade{qtdUnids!==1?'s':''}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-gray-400">
                    {coach.cargo === 'professor'
                      ? `Professor · ${fmt(coach.valor_hora)}/hora`
                      : (Number(coach.salario_fixo) > 0 ? `Estagiário · Fixo ${fmt(coach.salario_fixo)}/mês` : 'Estagiário · Sem fixo')}
                    {' · bônus por aula nas unidades'}
                  </div>
                </div>
                <button onClick={() => toggleCoach(coach)}
                  className={`btn btn-sm gap-1.5 flex-shrink-0 ${aberto?'bg-primary-50 text-primary-700 border border-primary-200':''}`}>
                  <Settings2 size={13}/> Gerenciar {aberto?<ChevronUp size={13}/>:<ChevronDown size={13}/>}
                </button>
              </div>

              {/* ── Painel expandido (seções empilhadas) ── */}
              {aberto && (
                <div className="mt-4 space-y-5">

                  {/* Seção: Dados */}
                  <section>
                    <div className="flex items-center gap-2 mb-3">
                      <span className="text-xs font-semibold text-gray-700 uppercase tracking-wide">Dados do coach</span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
                      <div><label className="label">Nome</label><input className="input" value={editDraft.nome||''} onChange={e => setEditDraft(f=>({...f,nome:e.target.value}))} /></div>
                      <div><label className="label">CPF</label><input className="input" value={editDraft.cpf||''} onChange={e => setEditDraft(f=>({...f,cpf:e.target.value}))} /></div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
                      <div><label className="label">Contato de emergência — nome</label><input className="input" disabled={!contatoEmerg[coach.id]} value={contatoEmerg[coach.id]?.nome||''} onChange={e => { const v = e.target.value; setContatoEmerg(p=>({...p,[coach.id]:{...p[coach.id],nome:v}})) }} /></div>
                      <div><label className="label">Contato de emergência — telefone</label><input className="input" type="tel" disabled={!contatoEmerg[coach.id]} value={contatoEmerg[coach.id]?.telefone||''} onChange={e => { const v = e.target.value; setContatoEmerg(p=>({...p,[coach.id]:{...p[coach.id],telefone:v}})) }} /></div>
                    </div>
                    <div className="max-w-xs mb-3">
                      <label className="label">Data de início do contrato</label>
                      <input className="input" type="date" value={editDraft.data_inicio||''} onChange={e => setEditDraft(f=>({...f,data_inicio:e.target.value}))} />
                    </div>
                    <div className="mb-3">
                      <label className="label">Cargo</label>
                      <div className="flex gap-2 mt-1">
                        {(['estagiario','professor'] as const).map(c => (
                          <button key={c} type="button" onClick={() => setEditDraft(f=>({...f,cargo:c}))}
                            className={`btn btn-sm ${(editDraft.cargo||'estagiario')===c ? 'bg-primary-600 text-white' : 'bg-white border border-gray-200 text-gray-600'}`}>
                            {c === 'estagiario' ? 'Estagiário' : 'Professor'}
                          </button>
                        ))}
                      </div>
                    </div>
                    {(editDraft.cargo||'estagiario') === 'estagiario' ? (
                      <div className="max-w-xs mb-3">
                        <label className="label">Salário fixo/mês (R$) <span className="text-gray-400 font-normal">— opcional</span></label>
                        <input className="input" type="number" value={editDraft.salario_fixo||0} onChange={e => setEditDraft(f=>({...f,salario_fixo:+e.target.value}))} placeholder="0" />
                      </div>
                    ) : (
                      <div className="mb-3 flex flex-wrap gap-3">
                        <div className="max-w-xs">
                          <label className="label">Valor por hora (R$)</label>
                          <input className="input" type="number" value={editDraft.valor_hora||0} onChange={e => setEditDraft(f=>({...f,valor_hora:+e.target.value}))} placeholder="0" />
                        </div>
                        <div className="max-w-xs">
                          <label className="label">Início do pagamento por hora <span className="text-gray-400 font-normal">— opcional</span></label>
                          <input className="input" type="date" value={editDraft.data_inicio_horas||''} onChange={e => setEditDraft(f=>({...f,data_inicio_horas:e.target.value}))} />
                          <p className="text-xs text-gray-400 mt-1">Vazio = conta o mês inteiro. Preenchido = conta as horas só a partir dessa data (útil para quem entrou no meio do mês).</p>
                        </div>
                      </div>
                    )}
                    <button onClick={handleEdit} disabled={saving} className="btn btn-primary btn-sm gap-2"><Save size={12}/>{saving?'Salvando...':'Salvar dados'}</button>
                  </section>

                  {/* Seção: Unidades + Valores */}
                  <section className="pt-5 border-t border-gray-100">
                    <div className="flex items-center gap-2 mb-3">
                      <Building2 size={14} className="text-cyan-600"/>
                      <span className="text-xs font-semibold text-gray-700 uppercase tracking-wide">Unidades e valores por tipo de aula</span>
                    </div>
                    <div className="space-y-3">
                      {unidades.map(u => {
                        const ativo      = coachUnidades[coach.id]?.has(u.id) || false
                        const carregando = salvandoUnidade === u.id
                        const tipos      = tiposParaUnidade(u)
                        return (
                          <div key={u.id} className={`rounded-xl border transition-all ${ativo?'bg-cyan-50 border-cyan-200':'bg-gray-50 border-gray-200'}`}>
                            <button onClick={() => toggleCoachUnidade(coach.id, u.id)} disabled={carregando}
                              className="w-full flex items-center gap-3 px-4 py-3 text-left disabled:opacity-60">
                              {carregando ? (
                                <div className="w-5 h-5 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin flex-shrink-0"/>
                              ) : (
                                <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 transition-colors ${ativo?'bg-cyan-500 border-cyan-500':'border-gray-300'}`}>
                                  {ativo && <div className="w-2 h-2 rounded-full bg-white"/>}
                                </div>
                              )}
                              <span className={`text-sm font-medium flex-1 ${ativo?'text-cyan-800':'text-gray-600'}`}>{u.nome}</span>
                              <span className={`text-xs px-2 py-0.5 rounded-full font-medium flex-shrink-0 ${tipoUnidadeBadge(u.tipo)}`}>
                                {tipoUnidadeLabel(u.tipo)}
                              </span>
                            </button>
                            {ativo && (
                              <div className="px-4 pb-3 border-t border-cyan-200">
                                <div className="text-xs text-cyan-700 font-semibold mt-2 mb-2 uppercase tracking-wide">Valor por aula (R$)</div>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                  {tipos.map(tipo => {
                                    const vkey = `${coach.id}-${u.id}-${tipo.key}`
                                    const salvando = salvandoValor === vkey
                                    return (
                                      <div key={tipo.key} className="bg-white rounded-lg border border-cyan-100 px-3 py-2">
                                        <div className="text-xs text-gray-500 mb-1">{tipo.label}</div>
                                        <div className="flex items-center gap-2">
                                          <span className="text-xs text-gray-400">R$</span>
                                          <input
                                            type="number" min={0} step="0.01"
                                            className="input py-1 text-sm flex-1 min-w-0"
                                            value={getValorLocal(coach.id, u.id, tipo.key) || ''}
                                            placeholder="0,00"
                                            onChange={e => setValorLocal(coach.id, u.id, tipo.key, parseFloat(e.target.value) || 0)}
                                            onBlur={(e) => saveValor(coach.id, u.id, tipo.key, parseFloat(e.target.value) || 0)}
                                          />
                                          {salvando && <div className="w-3 h-3 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin flex-shrink-0"/>}
                                        </div>
                                      </div>
                                    )
                                  })}
                                </div>
                                <p className="text-xs text-gray-400 mt-2">Salvo automaticamente ao sair do campo.</p>
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </section>

                  {/* Seção: Grade */}
                  <section className="pt-5 border-t border-gray-100">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-xs font-semibold text-gray-700 uppercase tracking-wide">Grade de horários — Coach CT</span>
                      <span className="text-xs text-gray-400">{horarios[coach.id]?.size || 0} slots/semana</span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="text-xs w-full">
                        <thead>
                          <tr>
                            <th className="text-gray-400 font-normal w-14 text-left pb-2 pr-2">Hora</th>
                            {DIAS_SEMANA.map(d => <th key={d} className="text-gray-400 font-normal text-center pb-2 px-0.5 min-w-[32px]">{d}</th>)}
                          </tr>
                        </thead>
                        <tbody>
                          {HORARIOS.map(hora => (
                            <tr key={hora}>
                              <td className="text-gray-400 py-0.5 pr-2 whitespace-nowrap">{hora}</td>
                              {[0,1,2,3,4,5,6].map(dia => {
                                const key = `${dia}-${hora}`
                                const on  = horarios[coach.id]?.has(key)
                                return (
                                  <td key={dia} className="px-0.5 py-0.5">
                                    <button onClick={() => toggleHorario(coach.id, key)}
                                      className={`w-full h-6 rounded text-xs transition-colors ${on?'bg-primary-100 text-primary-800 border border-primary-300':'bg-gray-50 border border-gray-100 hover:bg-gray-100'}`}>
                                      {on?'✓':''}
                                    </button>
                                  </td>
                                )
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="flex gap-2 mt-3 flex-wrap">
                      <button onClick={() => saveHorarios(coach.id)} className="btn btn-primary btn-sm gap-1"><Save size={12}/>Salvar grade</button>
                      <button onClick={() => { const all = new Set<string>(); HORARIOS.forEach(h => [0,1,2,3,4,5,6].forEach(d => all.add(`${d}-${h}`))); setHorarios(prev=>({...prev,[coach.id]:all})) }} className="btn btn-sm">Marcar todos</button>
                      <button onClick={() => setHorarios(prev=>({...prev,[coach.id]:new Set()}))} className="btn btn-sm">Limpar</button>
                    </div>
                  </section>

                  {/* Seção: Grade extra por período (escala o coach só no período; professor também conta horas) */}
                  <section className="pt-5 border-t border-gray-100">
                    <div className="flex items-center gap-2 mb-3">
                      <Settings2 size={14} className="text-blue-600"/>
                      <span className="text-xs font-semibold text-gray-700 uppercase tracking-wide">Grade extra por período — Coach CT</span>
                    </div>
                    <p className="text-xs text-gray-400 mb-3">Escala o coach na grade <strong>só dentro do período informado</strong> (ex.: cobertura, reforço) — soma à grade fixa, ou a substitui naqueles dias se marcar "Sobrepor a grade fixa". {coach.cargo === 'professor' ? 'Para professor, também conta como horas no Pagamento de Coaches.' : 'Não altera o pagamento (estagiário segue o salário fixo).'} Feriado/FDS e férias seguem as regras normais.</p>

                    {(extrasPorCoach[coach.id]?.length ?? 0) === 0 ? (
                      <p className="text-xs text-gray-400 italic mb-4">Nenhuma grade extra cadastrada.</p>
                    ) : (
                      <div className="space-y-2 mb-4">
                        {extrasPorCoach[coach.id]!.map(g => (
                          <div key={g.grupo_id} className="flex items-start gap-3 px-3 py-2 rounded-xl bg-blue-50 border border-blue-100">
                            <div className="flex-1 min-w-0">
                              <div className="text-sm font-medium text-gray-800">{fmtData(g.data_inicio)} → {fmtData(g.data_fim)}</div>
                              <div className="text-xs text-gray-500 mt-0.5">
                                {[...g.slots].sort((a:any,b:any)=>a.dia_semana-b.dia_semana||String(a.hora).localeCompare(String(b.hora))).map((s:any,i:number)=>(
                                  <span key={i} className="inline-block mr-1.5 whitespace-nowrap">{DIAS_SEMANA[s.dia_semana]} {String(s.hora).slice(0,5)}</span>
                                ))}
                              </div>
                              {g.motivo && <div className="text-xs text-gray-400 mt-0.5">{g.motivo}</div>}
                              <label className="flex items-center gap-1.5 mt-1.5 text-xs text-gray-600 cursor-pointer w-fit">
                                <input type="checkbox" checked={!!g.substitui_fixa} disabled={removendoExtra===g.grupo_id}
                                  onChange={e => toggleSubstituiExtra(g.grupo_id, coach.id, e.target.checked)}/>
                                Sobrepor a grade fixa {g.substitui_fixa && <span className="text-blue-700 font-medium">— nesses dias vale só esta grade</span>}
                              </label>
                            </div>
                            <button onClick={() => removeExtra(g.grupo_id, coach.id)} disabled={removendoExtra===g.grupo_id}
                              className="flex-shrink-0 p-1.5 rounded-lg text-red-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50">
                              {removendoExtra===g.grupo_id?<div className="w-4 h-4 border-2 border-red-400 border-t-transparent rounded-full animate-spin"/>:<Trash2 size={14}/>}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="bg-gray-50 rounded-xl p-4 border border-gray-100">
                      <div className="text-xs font-semibold text-gray-700 mb-3 uppercase tracking-wide">Adicionar grade extra</div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                        <div><label className="label">Início *</label><input type="date" className="input" value={extraForm.data_inicio} onChange={e=>setExtraForm(f=>({...f,data_inicio:e.target.value}))}/></div>
                        <div><label className="label">Fim *</label><input type="date" className="input" value={extraForm.data_fim} onChange={e=>setExtraForm(f=>({...f,data_fim:e.target.value}))}/></div>
                      </div>
                      <div className="mb-3">
                        <label className="label">Motivo <span className="text-gray-400 font-normal">— opcional</span></label>
                        <input className="input" value={extraForm.motivo} placeholder="Cobertura, reforço…" onChange={e=>setExtraForm(f=>({...f,motivo:e.target.value}))}/>
                      </div>
                      <label className="flex items-start gap-2 mb-3 text-sm text-gray-700 cursor-pointer">
                        <input type="checkbox" className="mt-0.5" checked={extraForm.substitui_fixa} onChange={e=>setExtraForm(f=>({...f,substitui_fixa:e.target.checked}))}/>
                        <span>Sobrepor a grade fixa <span className="block text-xs text-gray-400">Nos dias marcados, dentro do período, o coach fica só com os horários desta grade extra — a grade fixa dele sai desses dias.</span></span>
                      </label>
                      <label className="label">Horários extras <span className="text-gray-400 font-normal">— {extraGrade[coach.id]?.size || 0} marcados</span></label>
                      <div className="overflow-x-auto mb-3">
                        <table className="text-xs w-full">
                          <thead>
                            <tr>
                              <th className="text-gray-400 font-normal w-14 text-left pb-2 pr-2">Hora</th>
                              {DIAS_SEMANA.map(d => <th key={d} className="text-gray-400 font-normal text-center pb-2 px-0.5 min-w-[32px]">{d}</th>)}
                            </tr>
                          </thead>
                          <tbody>
                            {HORARIOS.map(hora => (
                              <tr key={hora}>
                                <td className="text-gray-400 py-0.5 pr-2 whitespace-nowrap">{hora}</td>
                                {[0,1,2,3,4,5,6].map(dia => {
                                  const key = `${dia}-${hora}`
                                  const on  = extraGrade[coach.id]?.has(key)
                                  return (
                                    <td key={dia} className="px-0.5 py-0.5">
                                      <button onClick={() => toggleExtra(coach.id, key)}
                                        className={`w-full h-6 rounded text-xs transition-colors ${on?'bg-blue-100 text-blue-800 border border-blue-300':'bg-gray-50 border border-gray-100 hover:bg-gray-100'}`}>
                                        {on?'✓':''}
                                      </button>
                                    </td>
                                  )
                                })}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div className="flex gap-2 flex-wrap">
                        <button onClick={() => addExtra(coach.id)} disabled={salvandoExtra===coach.id} className="btn btn-primary btn-sm gap-1">
                          {salvandoExtra===coach.id?<div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin"/>:<Save size={12}/>}
                          {salvandoExtra===coach.id?'Salvando...':'Adicionar grade extra'}
                        </button>
                        <button onClick={() => setExtraGrade(prev=>({...prev,[coach.id]:new Set()}))} className="btn btn-sm">Limpar seleção</button>
                      </div>
                    </div>
                  </section>

                  {/* Seção: Férias / Ausências */}
                  <section className="pt-5 border-t border-gray-100">
                    <div className="flex items-center gap-2 mb-3">
                      <CalendarOff size={14} className="text-amber-600"/>
                      <span className="text-xs font-semibold text-gray-700 uppercase tracking-wide">Férias / Ausências — Coach CT</span>
                    </div>
                    <p className="text-xs text-gray-400 mb-3">Enquanto o período estiver vigente, a grade deste coach não sobe no CT (não conta vaga, não aparece como selecionável). Volta sozinho quando o período passa.</p>

                    {(feriasPorCoach[coach.id]?.length ?? 0) === 0 ? (
                      <p className="text-xs text-gray-400 italic mb-4">Nenhum período cadastrado.</p>
                    ) : (
                      <div className="space-y-2 mb-4">
                        {feriasPorCoach[coach.id]!.map(f => (
                          <div key={f.id} className="flex items-center gap-3 px-3 py-2 rounded-xl bg-amber-50 border border-amber-100">
                            <div className="flex-1 min-w-0">
                              <div className="text-sm font-medium text-gray-800">{fmtData(f.data_inicio)} → {fmtData(f.data_fim)}</div>
                              {f.motivo && <div className="text-xs text-gray-500 mt-0.5">{f.motivo}</div>}
                            </div>
                            <button onClick={() => removeFerias(f.id, coach.id)} disabled={removendoFerias===f.id}
                              className="flex-shrink-0 p-1.5 rounded-lg text-red-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50">
                              {removendoFerias===f.id?<div className="w-4 h-4 border-2 border-red-400 border-t-transparent rounded-full animate-spin"/>:<Trash2 size={14}/>}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    {avisoFerias && avisoFerias.length > 0 && (
                      <div className="mb-4 rounded-xl border border-orange-200 bg-orange-50 px-4 py-3">
                        <div className="text-xs font-semibold text-orange-800 mb-1">⚠️ {avisoFerias.length} agendamento{avisoFerias.length!==1?'s':''} já existe{avisoFerias.length!==1?'m':''} neste intervalo</div>
                        <p className="text-xs text-orange-700 mb-2">Os agendamentos NÃO foram cancelados. Verifique e trate manualmente:</p>
                        <ul className="text-xs text-orange-800 space-y-0.5 max-h-32 overflow-y-auto">
                          {avisoFerias.map((a, i) => <li key={i}>• {fmtData(a.data)} às {a.horario}</li>)}
                        </ul>
                      </div>
                    )}

                    <div className="bg-gray-50 rounded-xl p-4 border border-gray-100">
                      <div className="text-xs font-semibold text-gray-700 mb-3 uppercase tracking-wide">Adicionar período</div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                        <div><label className="label">Início *</label><input type="date" className="input" value={feriasForm.data_inicio} onChange={e=>setFeriasForm(f=>({...f,data_inicio:e.target.value}))}/></div>
                        <div><label className="label">Fim *</label><input type="date" className="input" value={feriasForm.data_fim} onChange={e=>setFeriasForm(f=>({...f,data_fim:e.target.value}))}/></div>
                      </div>
                      <div className="mb-3">
                        <label className="label">Motivo <span className="text-gray-400 font-normal">— opcional</span></label>
                        <input className="input" value={feriasForm.motivo} placeholder="Férias, atestado, folga…" onChange={e=>setFeriasForm(f=>({...f,motivo:e.target.value}))}/>
                      </div>
                      <button onClick={() => addFerias(coach.id)} disabled={salvandoFerias===coach.id} className="btn btn-primary btn-sm gap-1">
                        {salvandoFerias===coach.id?<div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin"/>:<Save size={12}/>}
                        {salvandoFerias===coach.id?'Salvando...':'Adicionar período'}
                      </button>
                    </div>
                  </section>

                  {/* Seção: Encerramento de contrato + rescisão */}
                  <section className="pt-5 border-t border-gray-100">
                    <div className="flex items-center gap-2 mb-3">
                      <DoorOpen size={14} className="text-red-600"/>
                      <span className="text-xs font-semibold text-gray-700 uppercase tracking-wide">Encerramento de contrato</span>
                    </div>
                    <p className="text-xs text-gray-400 mb-3">
                      A partir do dia seguinte à data informada a grade dele <strong>não sobe mais</strong> (CT e Club), as <strong>horas de sala deixam de contar</strong> no Pagamento de Coaches e o <strong>acesso dele é bloqueado automaticamente</strong>. O histórico é preservado. Reservas e aulas já marcadas depois da data <strong>não são canceladas</strong>.
                    </p>

                    <div className="flex flex-wrap items-end gap-3 mb-4">
                      <div className="max-w-xs">
                        <label className="label">Data de encerramento</label>
                        <input type="date" className="input" value={saidaDraft} onChange={e => setSaidaDraft(e.target.value)}/>
                      </div>
                      <button onClick={() => salvarSaida(coach)} disabled={salvandoSaida}
                        className="btn btn-primary btn-sm gap-1">
                        {salvandoSaida?<div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin"/>:<Save size={12}/>}
                        {salvandoSaida?'Salvando...':'Salvar encerramento'}
                      </button>
                      {coach.data_saida && (
                        <button onClick={() => { if (confirm('Remover a data de encerramento? A grade dele volta a subir normalmente.')) { setSaidaDraft(''); salvarSaida(coach, null) } }}
                          className="btn btn-sm text-gray-500">Remover encerramento</button>
                      )}
                    </div>

                    {coach.data_saida && (conflitosSaida.ct.length > 0 || conflitosSaida.club.length > 0) && (
                      <div className="mb-4 rounded-xl border border-orange-200 bg-orange-50 px-4 py-3">
                        <div className="text-xs font-semibold text-orange-800 mb-1">
                          ⚠️ Ainda há compromissos marcados para ele depois de {fmtData(coach.data_saida)}
                        </div>
                        <p className="text-xs text-orange-700 mb-2">Nada foi cancelado. Trate manualmente (remarcar aluno / corrigir coach da aula):</p>
                        <ul className="text-xs text-orange-800 space-y-0.5 max-h-32 overflow-y-auto">
                          {conflitosSaida.ct.map((a, i) => <li key={`ct${i}`}>• CT — {fmtData(a.data)} às {String(a.horario).slice(0,5)}</li>)}
                          {conflitosSaida.club.map((a, i) => <li key={`cl${i}`}>• Club — {fmtData(a.data)}{a.horario ? ` às ${String(a.horario).slice(0,5)}` : ''}</li>)}
                        </ul>
                      </div>
                    )}

                    {coach.data_saida && (
                      <div className="rounded-xl border border-gray-200 bg-gray-50 p-4">
                        <div className="flex items-center gap-2 mb-1">
                          <DollarSign size={13} className="text-primary-600"/>
                          <span className="text-xs font-semibold text-gray-700 uppercase tracking-wide">Rescisão</span>
                        </div>
                        {(() => {
                          const p     = periodoRescisao(coach.data_saida!)
                          const fx    = fixoProporcional(coach, coach.data_saida!)
                          const total = rescLinhas.reduce((s, l) => s + l.valor, 0) + fx.valor
                          return (
                            <>
                              <p className="text-xs text-gray-400 mb-3">
                                Horas de sala + bônus por aula{fx.valor > 0 ? ' + salário fixo proporcional' : ''} de {fmtData(p.inicio)} a {fmtData(p.fim)} · vencimento {fmtData(p.vencimento)} (10 dias após a saída) · sai uma despesa por unidade.
                              </p>

                              {rescLoading ? (
                                <div className="flex items-center justify-center py-6"><div className="w-5 h-5 border-2 border-primary-400 border-t-transparent rounded-full animate-spin"/></div>
                              ) : (rescLinhas.length === 0 && fx.valor <= 0) ? (
                                <p className="text-xs text-gray-400 italic mb-3">Nada a pagar no período.</p>
                              ) : (
                                <div className="space-y-1 mb-3">
                                  {rescLinhas.map(l => (
                                    <div key={l.unidade_id} className="flex items-center justify-between text-sm border-b border-gray-100 pb-1">
                                      <div className="min-w-0">
                                        <div className="text-gray-700">{l.unidade_nome}</div>
                                        <div className="text-[11px] text-gray-400">
                                          {l.aulas > 0 ? `${l.aulas} aula${l.aulas!==1?'s':''}` : ''}
                                          {l.aulas > 0 && l.horas > 0 ? ' · ' : ''}
                                          {l.horas > 0 ? `${l.horas} h × ${fmt(coach.valor_hora)}` : ''}
                                        </div>
                                      </div>
                                      <span className="font-semibold text-gray-900">R$ {l.valor.toFixed(2).replace('.', ',')}</span>
                                    </div>
                                  ))}
                                  {fx.valor > 0 && (
                                    <div className="flex items-center justify-between text-sm border-b border-gray-100 pb-1">
                                      <div className="min-w-0">
                                        <div className="text-gray-700">Salário fixo proporcional</div>
                                        <div className="text-[11px] text-gray-400">
                                          {fmt(coach.salario_fixo)}/mês × {fx.dias}/{fx.diasMes} dias trabalhados
                                          {rescLinhas.length > 0 ? ' · entra na despesa da unidade de maior valor' : ''}
                                        </div>
                                      </div>
                                      <span className="font-semibold text-gray-900">R$ {fx.valor.toFixed(2).replace('.', ',')}</span>
                                    </div>
                                  )}
                                  <div className="flex items-center justify-between text-sm pt-1">
                                    <span className="font-semibold text-primary-800">Total da rescisão</span>
                                    <span className="font-bold text-primary-700">R$ {total.toFixed(2).replace('.', ',')}</span>
                                  </div>
                                </div>
                              )}

                              {rescPagamentos > 0 && (
                                <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2 mb-3">
                                  ⚠️ Já existe {rescPagamentos} pagamento{rescPagamentos!==1?'s':''} lançado{rescPagamentos!==1?'s':''} cobrindo parte deste período. Confira em Contas a Pagar antes de gerar, para não pagar duas vezes.
                                </p>
                              )}
                              {rescJaGerada && (
                                <p className="text-xs text-green-700 bg-green-50 border border-green-100 rounded-lg px-3 py-2 mb-3">
                                  ✅ Rescisão já lançada para esta data de saída.
                                </p>
                              )}

                              <button onClick={() => gerarRescisao(coach)} disabled={rescGerando || rescLoading || total <= 0}
                                className="btn btn-primary btn-sm gap-1 disabled:opacity-60">
                                {rescGerando?<div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin"/>:<DollarSign size={12}/>}
                                {rescGerando?'Lançando...':`Gerar rescisão — R$ ${total.toFixed(2).replace('.', ',')}`}
                              </button>
                            </>
                          )
                        })()}
                      </div>
                    )}
                  </section>

                  {/* Seção: Aulas do mês (CT + Club) */}
                  <section className="pt-5 border-t border-gray-100">
                    <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
                      <div className="flex items-center gap-2">
                        <ClipboardList size={14} className="text-primary-600"/>
                        <span className="text-xs font-semibold text-gray-700 uppercase tracking-wide">Aulas do mês</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <select className="input w-auto py-1 text-sm" value={mesAulas} onChange={e=>{const m=+e.target.value;setMesAulas(m);buscarAulasCoach(coach,m,anoAulas)}}>
                          {MESES.map((m,i)=><option key={i} value={i+1}>{m}</option>)}
                        </select>
                        <select className="input w-auto py-1 text-sm" value={anoAulas} onChange={e=>{const a=+e.target.value;setAnoAulas(a);buscarAulasCoach(coach,mesAulas,a)}}>
                          {[2025,2026,2027].map(a=><option key={a} value={a}>{a}</option>)}
                        </select>
                        <span className="text-xs text-gray-400">{aulasLista.length} aula{aulasLista.length!==1?'s':''}</span>
                      </div>
                    </div>
                    {loadingAulas ? (
                      <div className="flex items-center justify-center py-10"><div className="w-6 h-6 border-4 border-primary-400 border-t-transparent rounded-full animate-spin"/></div>
                    ) : aulasLista.length===0 ? (
                      <div className="text-center py-10 text-sm text-gray-400 italic">Nenhuma aula registrada neste mês.</div>
                    ) : (
                      <div className="space-y-2">
                        {aulasLista.map(aula => (
                          <div key={aula.key} className="flex items-center gap-3 px-3 py-2.5 rounded-xl bg-gray-50 border border-gray-100">
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-medium text-gray-900 truncate">{aula.titulo}</span>
                                {aula.kind==='ct' ? (
                                  <>
                                    <span className="text-xs text-gray-400">·</span>
                                    <span className="text-xs text-gray-500 truncate">{aula.sub}</span>
                                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${aula.status==='finalizada'?'bg-green-100 text-green-700':'bg-orange-100 text-orange-700'}`}>
                                      {aula.status==='finalizada'?'Finalizada':'Em andamento'}
                                    </span>
                                  </>
                                ) : (
                                  <>
                                    <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-cyan-100 text-cyan-700">{aula.unidadeNome}</span>
                                    {aula.corrigido && <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-amber-100 text-amber-700">correção pontual</span>}
                                  </>
                                )}
                              </div>
                              <div className="text-xs text-gray-400 mt-0.5">{aula.quando}</div>
                            </div>
                            {aula.kind==='ct' && (
                              <button onClick={()=>excluirAula(aula.aulaId)} disabled={excluindo===aula.aulaId}
                                className="flex-shrink-0 p-1.5 rounded-lg text-red-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50">
                                {excluindo===aula.aulaId?<div className="w-4 h-4 border-2 border-red-400 border-t-transparent rounded-full animate-spin"/>:<Trash2 size={14}/>}
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  {/* Rodapé: ações secundárias discretas */}
                  <div className="pt-4 border-t border-gray-100 flex items-center justify-between gap-2 flex-wrap">
                    <button onClick={() => { setSenhaModal(coach); setNovaSenha(''); setMsgSenha('') }}
                      className="text-xs text-gray-500 hover:text-gray-800 flex items-center gap-1.5">
                      <KeyRound size={13}/> Trocar senha
                    </button>
                    {!inativo && (
                      <button onClick={() => excluirCoach(coach)} disabled={excluindoCoach===coach.id}
                        className="text-xs text-red-500 hover:text-red-700 flex items-center gap-1.5 disabled:opacity-50">
                        {excluindoCoach===coach.id?<div className="w-3 h-3 border-2 border-red-400 border-t-transparent rounded-full animate-spin"/>:<Trash2 size={13}/>}
                        Desativar coach
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* ── Pop-up senha (acionado pelo rodapé do painel) ── */}
      {senhaModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
              <div><h2 className="font-semibold text-gray-900">Redefinir senha</h2><p className="text-xs text-gray-400 mt-0.5">{senhaModal.nome}</p></div>
              <button onClick={()=>setSenhaModal(null)} className="p-1.5 hover:bg-gray-100 rounded-lg"><X size={18} className="text-gray-500"/></button>
            </div>
            <div className="px-5 py-4 space-y-4">
              <div><label className="label">Nova senha</label><input className="input" type="password" placeholder="Mínimo 6 caracteres" value={novaSenha} onChange={e=>setNovaSenha(e.target.value)}/></div>
              {msgSenha && <p className={`text-xs px-3 py-2 rounded-lg ${msgSenha.startsWith('✅')?'bg-green-50 text-green-700':'bg-red-50 text-red-600'}`}>{msgSenha}</p>}
              <div className="flex gap-2">
                <button onClick={salvarSenha} disabled={salvandoSenha} className="btn btn-primary flex-1 gap-2"><KeyRound size={13}/>{salvandoSenha?'Salvando...':'Salvar senha'}</button>
                <button onClick={()=>setSenhaModal(null)} className="btn">Cancelar</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
