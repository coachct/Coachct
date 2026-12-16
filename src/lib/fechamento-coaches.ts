// ─────────────────────────────────────────────────────────────────────────────
// Fechamento AUTOMÁTICO do pagamento dos coaches (decisão do Ricardo, 16/12/2026).
//
//  • Club: todo dia 16 fecha o ciclo 16→15 que acabou de terminar; vence dia 21.
//  • CT:   todo dia 1º fecha o mês anterior inteiro; vence dia 5 (junto do salário).
//  • Vencimento no sábado/domingo passa para a segunda seguinte.
//
// O cron só monta um RASCUNHO (coach_fechamentos + coach_fechamento_itens). Nada entra
// no Contas a Pagar até o Ricardo/Ju clicar em "Validar" na tela
// /admin/financeiro/fechamento-coaches. Validar = mesmo lançamento da tela manual:
// coach_pagamentos por unidade + UMA despesa por coach (origem 'coach').
//
// Regras de valor = as da tela Pagamento de Coaches (admin/relatorios/pagamentos-coaches):
//  • CT    → sessão de agendamento 'realizado' (data+horário únicos) × valor 'ct'
//            + horas de sala × valor_hora (professor) | + salário fixo (estagiário)
//  • Club  → ocorrência ativa do coach EFETIVO × valor do tipo da aula
//            (club_aulas SEM filtro de ativo: aula tirada da grade ainda foi dada)
// Coach×unidade que já tem pagamento lançado à mão para o mesmo período fica de fora.
// O envio ao banco (BTG) é outra etapa: tela Pagamentos do dia.
// ─────────────────────────────────────────────────────────────────────────────
import type { SupabaseClient } from '@supabase/supabase-js'
import { calcularHorasProfessor, formatarData } from '@/lib/pagamento-coach'

export type TipoFechamento = 'club' | 'ct'

export function hojeSP(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
}

const pad = (n: number) => String(n).padStart(2, '0')
const ymd = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
const dUTC = (a: number, m0: number, d: number) => new Date(Date.UTC(a, m0, d))

// Sábado/domingo → segunda seguinte
export function proximoDiaUtil(s: string): string {
  const [a, m, d] = s.split('-').map(Number)
  const dt = dUTC(a, m - 1, d)
  const dow = dt.getUTCDay()
  if (dow === 6) dt.setUTCDate(dt.getUTCDate() + 2)
  if (dow === 0) dt.setUTCDate(dt.getUTCDate() + 1)
  return ymd(dt)
}

// Último período FECHADO em `hoje` (o que o cron deve ter gerado)
export function periodoFechado(tipo: TipoFechamento, hoje: string) {
  const [a, m, d] = hoje.split('-').map(Number)
  if (tipo === 'club') {
    // Fim = dia 15 mais recente já passado (hoje ≥ 16 → 15 deste mês)
    const fim = d >= 16 ? dUTC(a, m - 1, 15) : dUTC(a, m - 2, 15)
    const ini = dUTC(fim.getUTCFullYear(), fim.getUTCMonth() - 1, 16)
    const fimS = ymd(fim)
    const venc = proximoDiaUtil(ymd(dUTC(fim.getUTCFullYear(), fim.getUTCMonth(), 21)))
    // competência = mês do início do período (igual à tela manual)
    return { inicio: ymd(ini), fim: fimS, competencia: ymd(dUTC(ini.getUTCFullYear(), ini.getUTCMonth(), 1)), vencimento: venc }
  }
  const ini = dUTC(a, m - 2, 1)
  const fim = dUTC(a, m - 1, 0)
  const venc = proximoDiaUtil(ymd(dUTC(a, m - 1, 5)))
  return { inicio: ymd(ini), fim: ymd(fim), competencia: ymd(ini), vencimento: venc }
}

type PorUnidade = {
  unidade_id: string
  unidade_nome: string
  aulas: number
  bonus: number
  horas: number
  valor_horas: number
  sem_valor: number      // aulas sem valor configurado
}

async function paginado(fn: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: any }>) {
  const PAGE = 1000
  const out: any[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await fn(from, from + PAGE - 1)
    if (error) throw new Error(error.message)
    if (!data || !data.length) break
    out.push(...data)
    if (data.length < PAGE) break
  }
  return out
}

// Calcula o rascunho: uma linha por coach com o detalhe por unidade.
export async function calcularFechamento(sb: SupabaseClient, tipo: TipoFechamento, inicio: string, fim: string) {
  // Todas as unidades do tipo, inclusive inativas (Pinheiros fechou em 28/11 e ainda
  // tem aulas a pagar dentro do ciclo).
  const uq = sb.from('unidades').select('id, nome, tipo')
  const { data: unidades, error: eu } = tipo === 'ct' ? await uq.eq('tipo', 'ct') : await uq.neq('tipo', 'ct')
  if (eu) throw new Error(eu.message)
  const idsUni = (unidades || []).map((u: any) => u.id)
  if (!idsUni.length) return []

  const { data: valores } = await sb.from('coach_valores')
    .select('coach_id, unidade_id, tipo_aula, valor_por_aula').in('unidade_id', idsUni)
  const valorMap = new Map<string, number>()
  for (const v of valores || []) valorMap.set(`${v.coach_id}|${v.unidade_id}|${v.tipo_aula}`, Number(v.valor_por_aula))

  // acc[coach][unidade]
  const acc = new Map<string, Map<string, PorUnidade>>()
  const cel = (coachId: string, u: any): PorUnidade => {
    if (!acc.has(coachId)) acc.set(coachId, new Map())
    const m = acc.get(coachId)!
    if (!m.has(u.id)) m.set(u.id, { unidade_id: u.id, unidade_nome: u.nome, aulas: 0, bonus: 0, horas: 0, valor_horas: 0, sem_valor: 0 })
    return m.get(u.id)!
  }
  const somarAula = (coachId: string, u: any, tipoAula: string) => {
    const c = cel(coachId, u)
    const v = valorMap.get(`${coachId}|${u.id}|${tipoAula}`) || 0
    c.aulas += 1
    c.bonus += v
    if (!v) c.sem_valor += 1
  }

  for (const u of unidades || []) {
    if (u.tipo === 'ct') {
      const ags = await paginado((a, b) => sb.from('agendamentos')
        .select('id, coach_id, data, horario').eq('unidade_id', u.id).eq('status', 'realizado')
        .gte('data', inicio).lte('data', fim).order('id').range(a, b))
      const sessoes = new Set<string>()
      for (const ag of ags) {
        if (!ag.coach_id) continue
        const k = `${ag.coach_id}-${ag.data}-${ag.horario}`
        if (sessoes.has(k)) continue
        sessoes.add(k)
        somarAula(ag.coach_id, u, 'ct')
      }
    } else {
      const { data: aulasU } = await sb.from('club_aulas').select('id, tipo, coach_id').eq('unidade_id', u.id)
      const ids = (aulasU || []).map((a: any) => a.id)
      if (!ids.length) continue
      const aulaMap = new Map<string, any>((aulasU || []).map((a: any) => [a.id, a]))
      const ocs = await paginado((a, b) => sb.from('club_ocorrencias')
        .select('id, data, aula_id, coach_id').in('aula_id', ids).eq('status', 'ativa')
        .gte('data', inicio).lte('data', fim).order('id').range(a, b))
      for (const oc of ocs) {
        const efetivo = oc.coach_id || aulaMap.get(oc.aula_id)?.coach_id || null
        if (!efetivo) continue
        somarAula(efetivo, u, aulaMap.get(oc.aula_id)?.tipo || '')
      }
    }
  }

  // Coaches: quem deu aula + (CT) professores/estagiários vinculados ativos
  let coachIds = Array.from(acc.keys())
  if (tipo === 'ct') {
    const { data: vinc } = await sb.from('coach_unidades').select('coach_id').in('unidade_id', idsUni).eq('ativo', true)
    coachIds = Array.from(new Set([...coachIds, ...(vinc || []).map((v: any) => v.coach_id)]))
  }
  if (!coachIds.length) return []
  const { data: coaches } = await sb.from('coaches')
    .select('id, nome, ativo, cargo, salario_fixo, valor_hora, user_id, data_inicio_horas').in('id', coachIds)
  const coachPor = new Map<string, any>((coaches || []).map((c: any) => [c.id, c]))

  // Horas de sala dos professores ATIVOS nas unidades CT
  if (tipo === 'ct') {
    for (const u of unidades || []) {
      const { data: vinc } = await sb.from('coach_unidades').select('coach_id').eq('unidade_id', u.id).eq('ativo', true)
      const profs = (vinc || []).map((v: any) => coachPor.get(v.coach_id))
        .filter((c: any) => c && c.ativo && c.cargo === 'professor')
      if (!profs.length) continue
      const pids = profs.map((p: any) => p.id)
      const [grade, fer, feriados, esc, extra] = await Promise.all([
        sb.from('coach_horarios').select('coach_id, dia_semana').eq('unidade_id', u.id).in('coach_id', pids).eq('ativo', true),
        sb.from('coach_ferias').select('coach_id, data_inicio, data_fim').in('coach_id', pids).lte('data_inicio', fim).gte('data_fim', inicio),
        sb.from('feriados').select('data').eq('unidade_id', u.id).eq('ativo', true).gte('data', inicio).lte('data', fim),
        // ATENÇÃO: escala_fds.coach_id guarda o user_id do coach
        sb.from('escala_fds').select('coach_id, data, turno').eq('unidade_id', u.id).gte('data', inicio).lte('data', fim),
        sb.from('coach_horarios_extra').select('coach_id, data_inicio, data_fim, dia_semana, substitui_fixa')
          .eq('unidade_id', u.id).in('coach_id', pids).lte('data_inicio', fim).gte('data_fim', inicio),
      ])
      const feriadoSet = new Set((feriados.data || []).map((f: any) => f.data))
      for (const p of profs) {
        const gradePorDia: Record<number, number> = {}
        for (const g of (grade.data || []).filter((g: any) => g.coach_id === p.id))
          gradePorDia[g.dia_semana] = (gradePorDia[g.dia_semana] || 0) + 1
        const hs = calcularHorasProfessor({
          inicio, fim, gradePorDia,
          ferias: (fer.data || []).filter((f: any) => f.coach_id === p.id),
          feriadoSet,
          escalaTurno: new Map<string, number | null>((esc.data || []).filter((e: any) => e.coach_id === p.user_id).map((e: any) => [e.data, e.turno ?? null])),
          extra: (extra.data || []).filter((e: any) => e.coach_id === p.id),
          inicioHoras: p.data_inicio_horas || null,
        })
        const h = hs.reduce((s: number, x: any) => s + x.horas, 0)
        if (h > 0) {
          const c = cel(p.id, u)
          c.horas += h
          c.valor_horas += h * Number(p.valor_hora || 0)
        }
      }
    }
  }

  // Já lançados à mão para o mesmo período (fora rescisão) → não entram
  const { data: jaPagos } = await sb.from('coach_pagamentos')
    .select('coach_id, unidade_id, periodo_inicio, periodo_fim, observacao')
    .in('unidade_id', idsUni).lte('periodo_inicio', fim).gte('periodo_fim', inicio)
  const lancado = new Set<string>()
  const rescisao = new Set<string>()
  for (const p of jaPagos || []) {
    if (String(p.observacao || '').startsWith('Rescisão')) rescisao.add(p.coach_id)
    else if (p.periodo_fim === fim) lancado.add(`${p.coach_id}|${p.unidade_id}`)
  }

  const itens: any[] = []
  for (const [coachId, porU] of Array.from(acc.entries())) {
    const coach = coachPor.get(coachId)
    if (!coach) continue
    const unidadesItem = Array.from(porU.values())
      .filter(x => !lancado.has(`${coachId}|${x.unidade_id}`))
      .filter(x => x.aulas > 0 || x.horas > 0)
    if (!unidadesItem.length) continue

    const aulas = unidadesItem.reduce((s, x) => s + x.aulas, 0)
    const horas = unidadesItem.reduce((s, x) => s + x.horas, 0)
    const bonus = unidadesItem.reduce((s, x) => s + x.bonus, 0)
    const valorHoras = unidadesItem.reduce((s, x) => s + x.valor_horas, 0)
    // Salário fixo: só CT, só estagiário ativo (professor recebe por hora) — prática de out e nov/2026
    const fixo = tipo === 'ct' && coach.ativo && coach.cargo !== 'professor' ? Number(coach.salario_fixo || 0) : 0
    const total = Math.round((bonus + valorHoras + fixo) * 100) / 100

    const alertas: string[] = []
    if (!coach.ativo) alertas.push('Coach inativo')
    if (rescisao.has(coachId)) alertas.push('Tem rescisão lançada neste período — confira para não pagar em dobro')
    const semValor = unidadesItem.reduce((s, x) => s + x.sem_valor, 0)
    if (semValor) alertas.push(`${semValor} aula(s) sem valor configurado`)

    itens.push({
      coach_id: coachId,
      coach_nome: coach.nome,
      unidades: unidadesItem,
      aulas, horas, bonus, valor_horas: valorHoras, fixo, valor_total: total,
      alerta: alertas.join(' · ') || null,
      // inativo ou com rescisão começa excluído (precisa de decisão)
      status: !coach.ativo || rescisao.has(coachId) ? 'excluido' : 'pendente',
    })
  }
  return itens.sort((a, b) => b.valor_total - a.valor_total)
}

// Gera o rascunho do período se ainda não existir. Idempotente.
export async function gerarFechamento(sb: SupabaseClient, tipo: TipoFechamento, hoje = hojeSP()) {
  const p = periodoFechado(tipo, hoje)
  const { data: existe } = await sb.from('coach_fechamentos').select('id, status')
    .eq('tipo', tipo).eq('periodo_fim', p.fim).maybeSingle()
  if (existe) return { tipo, ...p, criado: false, id: existe.id }

  const itens = await calcularFechamento(sb, tipo, p.inicio, p.fim)
  const { data: f, error } = await sb.from('coach_fechamentos').insert({
    tipo, periodo_inicio: p.inicio, periodo_fim: p.fim, competencia: p.competencia, vencimento: p.vencimento,
  }).select('id').single()
  if (error) {
    // corrida com outra execução: a unique (tipo, periodo_fim) segura
    if (error.code === '23505') return { tipo, ...p, criado: false }
    throw new Error(error.message)
  }
  if (itens.length) {
    const { error: ei } = await sb.from('coach_fechamento_itens').insert(itens.map(({ coach_nome, ...i }) => ({ ...i, fechamento_id: f.id })))
    if (ei) {
      await sb.from('coach_fechamentos').delete().eq('id', f.id)
      throw new Error(ei.message)
    }
  }
  return { tipo, ...p, criado: true, id: f.id, itens: itens.length, total: itens.reduce((s, i) => s + (i.status === 'pendente' ? i.valor_total : 0), 0) }
}

const brl = (n: number) => n.toFixed(2).replace('.', ',')

// Valida itens: coach_pagamentos por unidade + UMA despesa por coach.
export async function validarItens(sb: SupabaseClient, itemIds: string[], userId: string) {
  const { data: itens, error } = await sb.from('coach_fechamento_itens')
    .select('*, coach_fechamentos(*), coaches(nome)').in('id', itemIds).eq('status', 'pendente')
  if (error) throw new Error(error.message)

  const { data: cat } = await sb.from('categorias_despesa').select('id').eq('nome', 'Coaches').maybeSingle()
  const ok: string[] = []
  const falhas: string[] = []

  for (const it of itens || []) {
    const f = it.coach_fechamentos
    const nome = it.coaches?.nome || 'Coach'
    const periodo = `${formatarData(f.periodo_inicio)} a ${formatarData(f.periodo_fim)}`
    // Trava o item antes de lançar (evita duplo clique / duas abas)
    const { data: trava } = await sb.from('coach_fechamento_itens')
      .update({ status: 'validado', validado_em: new Date().toISOString(), validado_por: userId })
      .eq('id', it.id).eq('status', 'pendente').select('id')
    if (!trava?.length) continue

    const pagIds: string[] = []
    try {
      const unidades: PorUnidade[] = it.unidades || []
      // o fixo vai na unidade de maior valor (CT tem uma unidade só)
      const principal = [...unidades].sort((a, b) => (b.bonus + b.valor_horas) - (a.bonus + a.valor_horas))[0]
      for (const u of unidades) {
        const fixoU = u === principal ? Number(it.fixo || 0) : 0
        const totalU = u.bonus + u.valor_horas + fixoU
        const { data: pag, error: ep } = await sb.from('coach_pagamentos').insert({
          coach_id: it.coach_id, unidade_id: u.unidade_id,
          periodo_inicio: f.periodo_inicio, periodo_fim: f.periodo_fim,
          total_aulas: u.aulas, valor_por_aula: u.aulas > 0 ? u.bonus / u.aulas : 0,
          valor_total: totalU, status: 'pendente',
          observacao: `${nome} — ${u.aulas} aulas em ${u.unidade_nome} (${periodo})${u.horas > 0 ? ` + ${u.horas}h R$ ${brl(u.valor_horas)}` : ''}${fixoU > 0 ? ` + fixo R$ ${brl(fixoU)}` : ''} [fechamento automático]`,
        }).select('id').single()
        if (ep) throw new Error(ep.message)
        pagIds.push(pag.id)
      }
      const idxPrincipal = unidades.indexOf(principal)
      const qtd = it.horas > 0 ? `${it.aulas} aulas + ${it.horas}h` : `${it.aulas} aulas`
      const { data: desp, error: ed } = await sb.from('despesas').insert({
        unidade_id: principal.unidade_id,
        categoria_id: cat?.id || null,
        descricao: `Pagamento ${nome} — ${qtd} (${periodo})${unidades.length > 1 ? ` · ${unidades.map(u => u.unidade_nome).join(' + ')}` : ''}`,
        valor: it.valor_total,
        competencia: f.competencia,
        vencimento: f.vencimento,
        pago: false,
        origem: 'coach',
        coach_pagamento_id: pagIds[idxPrincipal] || pagIds[0] || null,
        criado_por: userId,
      }).select('id').single()
      if (ed) throw new Error(ed.message)
      await sb.from('coach_fechamento_itens').update({ despesa_id: desp.id }).eq('id', it.id)
      ok.push(nome)
    } catch (e) {
      // desfaz o que já gravou e a trava, para poder tentar de novo sem duplicar
      if (pagIds.length) await sb.from('coach_pagamentos').delete().in('id', pagIds)
      await sb.from('coach_fechamento_itens').update({ status: 'pendente', validado_em: null, validado_por: null }).eq('id', it.id)
      falhas.push(`${nome}: ${e instanceof Error ? e.message : 'erro'}`)
    }
  }

  // Fecha o rascunho quando não sobra item pendente
  const fechIds = Array.from(new Set((itens || []).map((i: any) => i.fechamento_id)))
  for (const fid of fechIds) {
    const { count } = await sb.from('coach_fechamento_itens').select('id', { count: 'exact', head: true })
      .eq('fechamento_id', fid).eq('status', 'pendente')
    if (!count) await sb.from('coach_fechamentos').update({ status: 'validado', validado_em: new Date().toISOString(), validado_por: userId }).eq('id', fid)
  }
  return { ok, falhas }
}
