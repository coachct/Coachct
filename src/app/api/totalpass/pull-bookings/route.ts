// src/app/api/totalpass/pull-bookings/route.ts
//
// INBOUND das reservas TotalPass (Fase 3). A TotalPass não manda webhook de
// reserva — então puxamos por POLLING (cron): GET /partner/slot numa janela, e:
//   * slot novo (ativo) → grava club_reservas via_app=true + totalpass_slot_id,
//     consumindo a vaga do pool. Não coube (corrida) → cancela o slot deles.
//   * reserva nossa que sumiu dos slots → marca 'cancelado' (o membro cancelou).
//
// Sem janela de confirmar/rejeitar (a reserva já está feita no app deles). Mas o
// teto do mês (ex.: 12) é conferido aqui: a TotalPass não barra quem estourou o
// plano, então sem saldo no mês o slot é cancelado (ver parceiro-limite-mensal).
//
// Protegido pelo CRON_SECRET. Atrás do kill switch TOTALPASS_BOOKING_ATIVO.
//
// ⚠️ A confirmar no 1º teste real: o valor exato de `status` de um slot ATIVO
// (aqui trato como ativo tudo que não está num conjunto "morto"; logo os status
// vistos pra ajuste). O resto do shape (_id, userId, user.*, eventId) veio da doc.

import { NextRequest, NextResponse } from 'next/server'
import { usaPosicao } from '@/lib/club-formato'
import { createClient, SupabaseClient } from '@supabase/supabase-js'
import { listarSlots, cancelarSlot } from '@/lib/totalpass/booking-api'
import { placesAtivos } from '@/lib/totalpass/places'
import { parceiroSemSaldoNoMes } from '@/lib/parceiro-limite-mensal'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const CRON_SECRET = process.env.CRON_SECRET || ''
const JANELA_DIAS = 14

// Status que NÃO contam como reserva ativa (o resto tratamos como ativo).
// Vistos na API: confirmed, checked, canceled, expired, denied. `denied` = a
// própria TotalPass negou a reserva (quando NÓS cancelamos, vira `canceled`).
// Sem ele aqui, a reserva negada seguia "reservado" do nosso lado e a guarda de
// duplicidade derrubava cada nova tentativa do membro (23/09/2026).
const STATUS_MORTOS = new Set(['expired', 'cancelled', 'canceled', 'deleted', 'no_show', 'noshow', 'denied']);

function extrairSlot(s: any) {
  const u = s?.user ?? {}
  return {
    slotId: s?._id != null ? String(s._id) : (s?.id != null ? String(s.id) : null),
    status: (s?.status ?? '').toString().toLowerCase(),
    totalpassId: s?.userId != null ? String(s.userId) : (u?.id != null ? String(u.id) : null),
    cpf: u?.document_number ?? null,
    email: u?.email ?? null,
    nome: u?.name ?? null,
    eventId: s?.eventId != null ? String(s.eventId) : (s?.event?.id != null ? String(s.event.id) : null),
  }
}

export async function POST(req: NextRequest) {
  const auth = req.headers.get('authorization') || ''
  const secretQuery = new URL(req.url).searchParams.get('secret') || ''
  const autorizado = !CRON_SECRET || auth === `Bearer ${CRON_SECRET}` || secretQuery === CRON_SECRET
  if (!autorizado) {
    return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
  }

  // DIAGNÓSTICO ?raw=1: mostra o SHAPE cru dos slots que a TotalPass devolve
  // (nomes reais dos campos + valores mascarados), SEM gravar nada. Serve pra
  // descobrir sob quais chaves vêm nome/CPF/email. Ignora o kill switch.
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !serviceKey) {
    return NextResponse.json({ error: 'Variáveis de ambiente não configuradas' }, { status: 500 })
  }
  const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } })

  const t0 = Date.now()
  const agora = new Date()
  const fim = new Date(agora.getTime() + JANELA_DIAS * 24 * 60 * 60 * 1000)

  if (new URL(req.url).searchParams.get('raw')) {
    const mask = (v: any) => (typeof v === 'string' && v.length > 4 ? `${v.slice(0, 2)}***${v.slice(-2)}` : v)
    const maskObj = (o: any) => (o && typeof o === 'object'
      ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v && typeof v === 'object' ? '{...}' : mask(v)]))
      : o)
    const porUnidade: any[] = []
    for (const place of await placesAtivos(supabase)) {
      const sl = await listarSlots(place.apiKey!, { slotDateFrom: agora.toISOString(), slotDateTo: fim.toISOString() })
      const arr: any[] = Array.isArray(sl.body) ? sl.body : (sl.body?.data ?? [])
      porUnidade.push({
        unidade: place.nome, ok: sl.ok, status: sl.status, erro: sl.erro, total: arr.length,
        amostra: arr.slice(0, 3).map((s: any) => ({
          topKeys: Object.keys(s || {}), userKeys: Object.keys(s?.user || {}),
          user: maskObj(s?.user), slotMascarado: maskObj(s),
        })),
      })
    }
    return NextResponse.json({ raw: true, porUnidade })
  }

  // DIAGNÓSTICO ?latencia=1: mede quanto tempo a reserva levou entre nascer no app
  // da TotalPass (slot.createdAt) e existir aqui (club_reservas.created_at). Serve
  // pra separar a demora DELES (o slot demorou a aparecer no GET /partner/slot) da
  // NOSSA (janela do poll). Só leitura — não grava e não cancela nada. Sem PII: só
  // slotId, os dois carimbos e a diferença.
  if (new URL(req.url).searchParams.get('latencia')) {
    const linhas: any[] = []
    for (const place of await placesAtivos(supabase)) {
      const sl = await listarSlots(place.apiKey!, { slotDateFrom: agora.toISOString(), slotDateTo: fim.toISOString() })
      const arr: any[] = Array.isArray(sl.body) ? sl.body : (sl.body?.data ?? [])
      for (const raw of arr) {
        const s = extrairSlot(raw)
        if (!s.slotId || !raw?.createdAt) continue
        const { data: r } = await supabase
          .from('club_reservas').select('created_at, status')
          .eq('totalpass_slot_id', s.slotId).maybeSingle()
        if (!r) continue
        const nasceu = new Date(raw.createdAt).getTime()
        const gravou = new Date((r as any).created_at).getTime()
        linhas.push({
          unidade: place.nome, slotId: s.slotId, statusSlot: s.status,
          nasceuNaTotalpass: raw.createdAt, gravadoAqui: (r as any).created_at,
          atrasoSeg: Math.round((gravou - nasceu) / 1000),
        })
      }
    }
    linhas.sort((a, b) => b.nasceuNaTotalpass.localeCompare(a.nasceuNaTotalpass))
    const atrasos = linhas.map((l) => l.atrasoSeg).sort((a, b) => a - b)
    const p = (q: number) => (atrasos.length ? atrasos[Math.min(atrasos.length - 1, Math.floor(atrasos.length * q))] : null)
    return NextResponse.json({
      latencia: true, casados: linhas.length,
      atrasoMedianoSeg: p(0.5), atrasoP90Seg: p(0.9), atrasoMaxSeg: atrasos[atrasos.length - 1] ?? null,
      ultimas: linhas.slice(0, 20),
    })
  }

  // DIAGNÓSTICO ?historico=<slotId>: acha o membro dono desse slot e devolve TODOS
  // os slots dele na janela, com status e carimbos (createdAt/updatedAt…), pra
  // reconstruir a ordem dos fatos (quem cancelou/negou o quê, e quando). Só
  // leitura. Sem PII: o objeto `user` sai só com as chaves.
  const historico = new URL(req.url).searchParams.get('historico')
  if (historico) {
    const saida: any[] = []
    for (const place of await placesAtivos(supabase)) {
      const sl = await listarSlots(place.apiKey!, { slotDateFrom: agora.toISOString(), slotDateTo: fim.toISOString() })
      const arr: any[] = Array.isArray(sl.body) ? sl.body : (sl.body?.data ?? [])
      const alvo = arr.find((s: any) => extrairSlot(s).slotId === historico)
      if (!alvo) continue
      const userId = extrairSlot(alvo).totalpassId
      const doMembro = userId
        ? await listarSlots(place.apiKey!, { userId, slotDateFrom: new Date(agora.getTime() - 3 * 86400000).toISOString(), slotDateTo: fim.toISOString() })
        : null
      const lista: any[] = doMembro && Array.isArray(doMembro.body) ? doMembro.body : (doMembro?.body?.data ?? [alvo])
      const semPii = (s: any) => ({ ...s, user: Object.keys(s?.user || {}), userId: undefined })
      const ids = lista.map((s: any) => extrairSlot(s).slotId).filter(Boolean) as string[]
      const nossas = await carregarReservas(supabase, ids)
      saida.push({
        unidade: place.nome, filtroPorMembro: !!doMembro?.ok,
        slots: lista.map((s: any) => ({ ...semPii(s), nossaReserva: nossas.get(extrairSlot(s).slotId!) ?? null })),
      })
    }
    return NextResponse.json({ historico, saida })
  }

  if (process.env.TOTALPASS_BOOKING_ATIVO !== 'true') {
    return NextResponse.json({ ok: true, msg: 'kill switch OFF — pull pausado' })
  }

  // Mapa eventId → ocorrencia_id (cada ocorrência TotalPass tem seu próprio eventId).
  //
  // ⚠️ INCIDENTE 08/09/2026: isto era um SELECT solto na tabela inteira. O
  // PostgREST devolve no máximo 1000 linhas e TRUNCA SEM ERRO — a totalpass_slot_map
  // passou de 1000 linhas em 25/08 e o mapa ficou preso nas linhas mais antigas.
  // Resultado: todo evento publicado depois disso sumia do mapa, todo slot novo
  // caía em 'sem-mapa' e NENHUMA reserva feita no app da TotalPass entrava na
  // agenda (na manhã do dia 08 eram 84 reservas represadas; gente chegou pra aula
  // e o check-in deu "sem reserva"). Agora carrega só a janela do poll e PAGINA.
  const janelaDe  = new Date(agora.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  const janelaAte = new Date(fim.getTime()   + 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  const ocPorEvento = await carregarMapaEventos(supabase, janelaDe, janelaAte)

  const places = await placesAtivos(supabase)
  if (!places.length) {
    return NextResponse.json({ ok: true, msg: 'nenhuma unidade TotalPass ativa' })
  }

  const statusVistos = new Set<string>()
  const ativosIds = new Set<string>()
  let criadas = 0, reativadas = 0, rejeitadas = 0, jaTinha = 0, semMapa = 0, incompletas = 0, totalSlots = 0
  let duplicadas = 0
  const erros: any[] = []
  const errosApi: any[] = []
  const rejeitadasIds: any[] = [] // quem teve o slot cancelado no app deles — sai na resposta pra dar pra rastrear

  // Puxa os slots de CADA unidade ativa com a chave dela (o eventId→ocorrência
  // é global, então o resto do processamento não muda por unidade).
  const pendentes: { s: ReturnType<typeof extrairSlot>; apiKey: string }[] = []
  for (const place of places) {
    const slots = await listarSlots(place.apiKey!, { slotDateFrom: agora.toISOString(), slotDateTo: fim.toISOString() })
    if (!slots.ok) { errosApi.push({ unidade: place.nome, status: slots.status, erro: slots.erro }); continue }
    const lista: any[] = Array.isArray(slots.body) ? slots.body : (slots.body?.data ?? [])
    totalSlots += lista.length
    for (const raw of lista) {
      const s = extrairSlot(raw)
      if (s.status) statusVistos.add(s.status)
      if (!s.slotId || STATUS_MORTOS.has(s.status)) continue
      ativosIds.add(s.slotId)
      pendentes.push({ s, apiKey: place.apiKey! })
    }
  }

  // Cancelamentos: reservas nossas via TotalPass, ativas, cujo slot sumiu dos
  // ativos — SÓ dentro da janela consultada (senão cancelaria reservas futuras
  // fora da janela, cujos slots nem foram puxados). ativosIds junta todas as unidades.
  //
  // Roda ANTES de registrar os slots novos: se a TotalPass negou a reserva e o
  // membro reservou de novo no mesmo intervalo, a morta tem que sair primeiro —
  // senão a guarda de "uma posição por aula" enxerga a morta como ativa e
  // derruba a nova tentativa (caso 23/09: Nuria e Renata presas nesse ciclo).
  //
  // ⚠️ REDE DE SEGURANÇA: a API da TotalPass às vezes solta um poll vazio ou com
  // erro (timeout/glitch). Se a gente conciliar em cima disso, "nenhum slot veio"
  // é lido como "todo mundo cancelou" e cancela EM MASSA reservas que seguem
  // ativas no app (incidente 26/07: 18 reservas de 14 clientes canceladas de uma
  // vez). Poll vazio quase nunca é cancelamento real — é falha de comunicação.
  // Então só concilia se o poll for CONFIÁVEL: nenhuma unidade falhou na API E
  // pelo menos 1 slot ativo voltou. Senão, pula o cancelamento e espera o próximo
  // poll (o pior caso é uma reserva de fato cancelada persistir mais alguns minutos).
  const hojeStr = agora.toISOString().slice(0, 10)
  const fimStr = fim.toISOString().slice(0, 10)
  const pollConfiavel = errosApi.length === 0 && ativosIds.size > 0
  let canceladas = 0
  let cancelamentoPulado = false
  if (pollConfiavel) {
    canceladas = await conciliarCancelamentos(supabase, ativosIds, hojeStr, fimStr)
  } else {
    cancelamentoPulado = true
    console.warn('[totalpass/pull] conciliação de cancelamentos PULADA — poll não confiável',
      { errosApi: errosApi.length, ativos: ativosIds.size })
  }

  // PRÉ-CARGA (latência): antes cada slot custava 2-3 idas ao banco — com ~120
  // slots, quase todos JÁ registrados, o pull levava ~9s e a reserva do cliente
  // demorava mais pra aparecer. Agora as reservas conhecidas e os cadastros delas
  // vêm em 2 consultas, e só o slot realmente novo paga o caminho lento.
  const reservaPorSlot = await carregarReservas(supabase, pendentes.map((p) => p.s.slotId!))
  const clientePorId = await carregarClientes(
    supabase, [...reservaPorSlot.values()].map((r: any) => r.cliente_id)
  )
  // Passivo de duplicidade: reservas JÁ registradas do mesmo cliente na mesma
  // ocorrência (ver o comentário em registrarReserva). Fica a mais antiga.
  const slotsDuplicados = duplicadosJaRegistrados(reservaPorSlot)

  for (const { s, apiKey } of pendentes) {
    const r = await registrarReserva(
      supabase, s, ocPorEvento, apiKey, reservaPorSlot, clientePorId, rejeitadasIds, slotsDuplicados
    )
    if (r === 'criada') criadas++
    else if (r === 'reativada') reativadas++
    else if (r === 'rejeitada') rejeitadas++
    else if (r === 'duplicada') duplicadas++
    else if (r === 'ja') jaTinha++
    else if (r === 'sem-mapa') semMapa++
    else if (r === 'incompleto') incompletas++
    else if (r === 'duplicada-pendente') { /* DELETE recusado: sai em rejeitadasIds, o próximo poll tenta de novo */ }
    else erros.push(s.slotId)
  }

  // HISTÓRICO (ver supabase/totalpass-pull-log.sql). Antes deste registro, o único
  // lugar onde o placar do pull existia era o CORPO da resposta HTTP, e o corpo só
  // sobrevivia em net._http_response — que rotaciona em poucas horas. Foi por isso
  // que o incidente de 08/09 ficou 2 semanas invisível e depois foi difícil de datar.
  // Agora cada pull deixa uma linha, e o sentinela alerta em cima dela.
  //
  // Best-effort: se a gravação falhar, o pull segue normal. Registrar histórico
  // NÃO pode derrubar a entrada de reserva.
  await registrarPull(supabase, {
    slots: totalSlots, criadas, reativadas, rejeitadas, duplicadas, ja_tinha: jaTinha, sem_mapa: semMapa,
    incompletas, canceladas, cancelamento_pulado: cancelamentoPulado, erros: erros.length,
    erros_api: errosApi.length, duracao_ms: Date.now() - t0,
  })

  return NextResponse.json({
    ok: true, slots: totalSlots, criadas, reativadas, rejeitadas, duplicadas, jaTinha, semMapa, incompletas,
    canceladas, cancelamentoPulado, erros: erros.length, errosApi, rejeitadasIds,
    statusVistos: [...statusVistos],
  })
}

// Grava o placar deste pull. Nunca lança: qualquer falha aqui vira warn no log.
async function registrarPull(supabase: SupabaseClient, placar: Record<string, any>): Promise<void> {
  try {
    const { error } = await supabase.from('totalpass_pull_log').insert(placar)
    if (error) console.warn('[totalpass/pull] falha ao registrar o placar:', error.message)
  } catch (e: any) {
    console.warn('[totalpass/pull] falha ao registrar o placar:', e?.message ?? e)
  }
}

export async function GET(req: NextRequest) {
  return POST(req)
}

type ResReserva = 'criada' | 'reativada' | 'rejeitada' | 'duplicada' | 'duplicada-pendente' | 'ja' | 'sem-mapa' | 'erro' | 'incompleto'

// Mapa eventId → ocorrencia_id das ocorrências dentro da janela do poll (com 1 dia
// de folga em cada ponta, porque a janela é calculada em UTC e a aula é local).
// Pagina de 1000 em 1000: o PostgREST corta nesse número sem avisar, e a tabela
// só cresce (ver o incidente comentado no POST). O .order fixa a ordem, senão a
// paginação pode repetir/pular linha entre um bloco e outro.
async function carregarMapaEventos(
  supabase: SupabaseClient, de: string, ate: string
): Promise<Record<string, string>> {
  const BLOCO = 1000
  const mapa: Record<string, string> = {}
  for (let inicio = 0; ; inicio += BLOCO) {
    const { data, error } = await supabase
      .from('totalpass_slot_map')
      .select('ocorrencia_id, totalpass_event_id, club_ocorrencias!inner(data)')
      .gte('club_ocorrencias.data', de)
      .lte('club_ocorrencias.data', ate)
      .order('ocorrencia_id', { ascending: true })
      .range(inicio, inicio + BLOCO - 1)
    if (error) {
      console.error('[totalpass/pull] falha ao carregar o mapa de eventos:', error.message)
      break
    }
    for (const m of (data || [])) ocPorEventoSet(mapa, m)
    if (!data || data.length < BLOCO) break
  }
  return mapa
}

function ocPorEventoSet(mapa: Record<string, string>, m: any): void {
  if (m?.totalpass_event_id) mapa[m.totalpass_event_id] = m.ocorrencia_id
}

// Garante que há vaga real na ocorrência e resolve a posição (esteira/funcional
// nas aulas de Running). Usado tanto na criação quanto na reativação (self-heal),
// pra não duplicar a regra. Sem vaga ou sem posição livre → cancela o slot no app
// deles e devolve { ok:false }. Em Running devolve a posição escolhida; nas demais
// aulas devolve posicao:null.
async function garantirVaga(
  supabase: SupabaseClient, ocorrenciaId: string, apiKey: string, slotId: string
): Promise<{ ok: boolean; posicao?: string | null; motivo?: string }> {
  // Vaga: total_capacity (já desconta site+outros apps) − reservas próprias da TotalPass.
  const { data: numsRaw } = await supabase.rpc('totalpass_slot_numbers', { p_ocorrencia_id: ocorrenciaId })
  const nums = Array.isArray(numsRaw) ? numsRaw[0] : numsRaw
  const { count: tpAtuais } = await supabase
    .from('club_reservas')
    .select('id', { count: 'exact', head: true })
    .eq('ocorrencia_id', ocorrenciaId).eq('via_app', true).neq('status', 'cancelado')
    .not('totalpass_slot_id', 'is', null)
  const disponivel = (nums?.total_capacity ?? 0) - (tpAtuais ?? 0)
  if (disponivel <= 0) {
    await cancelarSlot(apiKey, slotId) // sem vaga → cancela a reserva no app deles
    return { ok: false, motivo: `sem-vaga (capacidade ${nums?.total_capacity ?? 0}, tp ${tpAtuais ?? 0})` }
  }

  // Posição: Running exige posição. Auto-atribui a primeira esteira livre, depois
  // funcional. Sem posição livre → sem vaga real → cancela o slot deles.
  const { data: ocInfo } = await supabase
    .from('club_ocorrencias')
    .select('club_aulas(tipo, sem_posicao, unidade_id)')
    .eq('id', ocorrenciaId).maybeSingle()
  const tipo = (ocInfo as any)?.club_aulas?.tipo
  const unidadeId = (ocInfo as any)?.club_aulas?.unidade_id
  if (usaPosicao((ocInfo as any)?.club_aulas)) {
    const posicao = await escolherPosicao(supabase, ocorrenciaId, unidadeId)
    if (!posicao) { await cancelarSlot(apiKey, slotId); return { ok: false, motivo: 'sem-posicao-livre' } }
    return { ok: true, posicao }
  }
  return { ok: true, posicao: null }
}

// Completa um cadastro com o que a TotalPass mandou no slot, SÓ nos campos que
// estão vazios (ou nome genérico "Cliente TotalPass"). CPF gravado só-dígitos.
// É o self-heal: conserta fantasmas criados de um payload cru assim que o dado
// real chega, sem sobrescrever nada que já esteja preenchido.
async function backfillCliente(
  supabase: SupabaseClient, clienteId: string | null | undefined,
  s: ReturnType<typeof extrairSlot>, cache?: Map<string, any>
): Promise<void> {
  if (!clienteId) return
  let c: any = cache?.get(clienteId) ?? null
  if (!c) {
    const { data } = await supabase
      .from('clientes').select('nome, cpf, email').eq('id', clienteId).maybeSingle()
    c = data
  }
  if (!c) return
  const patch: Record<string, string> = {}
  const cpfDigits = s.cpf ? s.cpf.replace(/\D/g, '') : ''
  const nomeGenerico = !(c as any).nome || /cliente totalpass/i.test((c as any).nome)
  if (nomeGenerico && s.nome) patch.nome = s.nome
  if (!(c as any).cpf && cpfDigits) patch.cpf = cpfDigits
  if (!(c as any).email && s.email) patch.email = s.email
  if (Object.keys(patch).length) {
    await supabase.from('clientes').update(patch).eq('id', clienteId)
    if (cache) cache.set(clienteId, { ...c, ...patch }) // não repete o backfill no próximo poll do mesmo processo
  }
}

// Reservas já registradas dos slots deste poll, numa consulta (em blocos de 100
// pra não estourar a URL). Substitui o SELECT por slot que rodava no loop.
async function carregarReservas(supabase: SupabaseClient, slotIds: string[]): Promise<Map<string, any>> {
  const mapa = new Map<string, any>()
  const ids = slotIds.filter(Boolean)
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await supabase
      .from('club_reservas')
      .select('id, cliente_id, status, ocorrencia_id, totalpass_slot_id, created_at')
      .in('totalpass_slot_id', ids.slice(i, i + 100))
    for (const r of (data || [])) mapa.set((r as any).totalpass_slot_id, r)
  }
  return mapa
}

// Duplicidade JÁ REGISTRADA: o mesmo cliente com duas reservas TotalPass ativas
// na MESMA ocorrência (o app deles deixa reservar de novo; ver registrarReserva).
// Devolve os slots que devem cair — todos menos a reserva mais antiga do cliente
// naquela aula, que é a que ele fez de verdade primeiro. Só olha o que já está
// no banco, em memória: nenhuma consulta a mais no poll.
function duplicadosJaRegistrados(reservaPorSlot: Map<string, any>): Set<string> {
  const porClienteNaAula = new Map<string, any[]>()
  for (const r of reservaPorSlot.values()) {
    if ((r as any).status === 'cancelado') continue
    const chave = `${(r as any).ocorrencia_id}|${(r as any).cliente_id}`
    const lista = porClienteNaAula.get(chave) ?? []
    lista.push(r)
    porClienteNaAula.set(chave, lista)
  }
  const fora = new Set<string>()
  for (const lista of porClienteNaAula.values()) {
    if (lista.length < 2) continue
    lista.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
    for (const r of lista.slice(1)) fora.add((r as any).totalpass_slot_id)
  }
  return fora
}

// Cadastros das reservas conhecidas, numa consulta — alimenta o backfill sem
// um SELECT por cliente.
async function carregarClientes(supabase: SupabaseClient, clienteIds: any[]): Promise<Map<string, any>> {
  const mapa = new Map<string, any>()
  const ids = [...new Set(clienteIds.filter(Boolean))] as string[]
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await supabase
      .from('clientes').select('id, nome, cpf, email').in('id', ids.slice(i, i + 100))
    for (const c of (data || [])) mapa.set((c as any).id, c)
  }
  return mapa
}

async function registrarReserva(
  supabase: SupabaseClient,
  s: ReturnType<typeof extrairSlot>,
  ocPorEvento: Record<string, string>,
  apiKey: string,
  reservaPorSlot: Map<string, any>,
  clientePorId: Map<string, any>,
  rejeitadas: any[],
  slotsDuplicados: Set<string>
): Promise<ResReserva> {
  // Já registrada? Mesmo assim faz backfill: o cliente pode ter sido criado
  // antes (payload cru) e agora os dados chegaram — self-heal do "fantasma".
  const existente = reservaPorSlot.get(s.slotId!) ?? null
  if (existente) {
    await backfillCliente(supabase, (existente as any).cliente_id, s, clientePorId)
    if ((existente as any).status !== 'cancelado') {
      // Duplicata que já entrou (caso 10/09: o mesmo cliente com R03 e R04 na
      // mesma aula, dois slots feitos com 10 min de diferença). Derruba a mais
      // nova: primeiro no app deles, só depois aqui — se cancelássemos só a
      // nossa, o slot continuaria ativo e o self-heal abaixo reativaria tudo no
      // poll seguinte. Se o DELETE falhar, deixa como está e tenta no próximo.
      if (slotsDuplicados.has(s.slotId!)) {
        const del = await cancelarSlot(apiKey, s.slotId!)
        if (!del.ok) {
          console.warn('[totalpass/pull] duplicada: falha ao cancelar o slot deles', s.slotId, del.erro)
          return 'ja'
        }
        const { error: errDup } = await supabase
          .from('club_reservas')
          .update({ status: 'cancelado', cancelado_em: new Date().toISOString(), cancelado_via: 'totalpass_duplicada' })
          .eq('id', (existente as any).id).neq('status', 'cancelado')
        if (errDup) {
          console.warn('[totalpass/pull] duplicada: falha ao cancelar a reserva', (errDup as any).message)
          return 'erro'
        }
        rejeitadas.push({
          slotId: s.slotId, eventId: s.eventId, ocorrenciaId: (existente as any).ocorrencia_id,
          motivo: 'duplicada-mesma-aula', etapa: 'limpeza',
        })
        return 'duplicada'
      }
      return 'ja'
    }

    // SELF-HEAL: o slot voltou ATIVO neste poll, mas nossa reserva está cancelada.
    // Como o slot_id é único por reserva na TotalPass, vê-lo ativo prova que a
    // reserva segue de pé no app deles → a nossa foi cancelada por engano (ver a
    // rede de segurança no POST). Reativamos honrando capacidade/posição atuais,
    // em vez de deixar a reserva morta pra sempre.
    const ocId = (existente as any).ocorrencia_id as string

    // ...a não ser que ele já tenha OUTRA reserva ativa nesta aula. Aí reativar
    // recriaria a duplicata que acabamos de derrubar (ou brigaria com a reserva
    // que ele fez pelo site). Mesma regra da criação: uma posição por aluno.
    const { count: outraNaAula } = await supabase
      .from('club_reservas')
      .select('id', { count: 'exact', head: true })
      .eq('ocorrencia_id', ocId)
      .eq('cliente_id', (existente as any).cliente_id)
      .neq('status', 'cancelado')
    if ((outraNaAula ?? 0) > 0) {
      const del = await cancelarSlot(apiKey, s.slotId!)
      rejeitadas.push({
        slotId: s.slotId, eventId: s.eventId, ocorrenciaId: ocId,
        motivo: del.ok ? 'duplicada-mesma-aula' : `duplicada-mesma-aula (DELETE falhou: ${del.erro})`, etapa: 'reativacao',
      })
      return del.ok ? 'duplicada' : 'duplicada-pendente'
    }

    const vaga = await garantirVaga(supabase, ocId, apiKey, s.slotId!)
    if (!vaga.ok) {
      rejeitadas.push({ slotId: s.slotId, eventId: s.eventId, ocorrenciaId: ocId, motivo: vaga.motivo, etapa: 'reativacao' })
      return 'rejeitada'
    }
    const { error: errReat } = await supabase
      .from('club_reservas')
      .update({ status: 'reservado', cancelado_em: null, posicao: vaga.posicao })
      .eq('id', (existente as any).id).eq('status', 'cancelado')
    if (errReat) {
      console.warn('[totalpass/pull] reativação recusada:', (errReat as any).code, (errReat as any).message)
      return 'erro'
    }
    return 'reativada'
  }

  // Payload "cru": a TotalPass às vezes devolve o slot ANTES de preencher os
  // dados do usuário (user vazio). Sem NENHUM identificador (cpf/email/nome),
  // NÃO criamos cadastro-fantasma — pulamos e tentamos no próximo poll, quando
  // o payload já vem completo. Evita "Cliente TotalPass" órfão.
  if (!s.cpf && !s.email && !s.nome) return 'incompleto'

  // Ocorrência pelo eventId.
  const ocorrenciaId = s.eventId ? ocPorEvento[s.eventId] : undefined
  if (!ocorrenciaId) return 'sem-mapa'

  // Cliente (match totalpass_id → CPF → email → shell).
  const { data: clienteId, error: errCli } = await supabase.rpc('totalpass_resolver_cliente', {
    p_totalpass_id: s.totalpassId, p_cpf: s.cpf, p_email: s.email, p_nome: s.nome,
  })
  if (errCli || !clienteId) {
    console.error('[totalpass/pull] erro ao resolver cliente:', errCli)
    return 'erro'
  }
  // Backfill: se casou por totalpass_id num cadastro sem CPF/nome/email (ou num
  // fantasma antigo), completa com o que a TotalPass mandou.
  await backfillCliente(supabase, clienteId as unknown as string, s, clientePorId)

  // UMA POSIÇÃO POR ALUNO NA AULA. O app da TotalPass deixa o mesmo membro
  // reservar duas vezes a mesma ocorrência, e a trava de 1 treino/dia por app
  // (validar_duplicidade_reserva_club) NÃO alcança isto: origem_sujeita_trava_app
  // dispensa de propósito tudo que vem com via_app/criado_via de parceiro. Sem
  // esta guarda, a 2ª reserva segurava mais uma esteira que ele nunca ia usar.
  // Vale contra QUALQUER reserva ativa dele na aula, inclusive a feita no site.
  const { count: jaNaAula } = await supabase
    .from('club_reservas')
    .select('id', { count: 'exact', head: true })
    .eq('ocorrencia_id', ocorrenciaId)
    .eq('cliente_id', clienteId as unknown as string)
    .neq('status', 'cancelado')
  if ((jaNaAula ?? 0) > 0) {
    // Falhou? não cria; o próximo poll tenta de novo. Só conta como duplicada
    // quando o DELETE deu certo — antes, um DELETE recusado era somado a cada
    // minuto (21/09: 1 slot virou 243 "duplicadas" em 3h).
    const del = await cancelarSlot(apiKey, s.slotId!)
    rejeitadas.push({
      slotId: s.slotId, eventId: s.eventId, ocorrenciaId,
      motivo: del.ok ? 'duplicada-mesma-aula' : `duplicada-mesma-aula (DELETE falhou: ${del.erro})`, etapa: 'criacao',
    })
    return del.ok ? 'duplicada' : 'duplicada-pendente'
  }

  // TETO DO MÊS (ex.: 12). A TotalPass não barra quem estourou o plano — então
  // conferimos o mesmo saldo do site e, sem crédito no mês, cancelamos o slot no
  // app deles. Sem pote cadastrado ou erro → libera (ver parceiro-limite-mensal).
  const limite = await parceiroSemSaldoNoMes(supabase, 'totalpass', clienteId as unknown as string, ocorrenciaId)
  if (limite.bloquear) {
    await cancelarSlot(apiKey, s.slotId!) // falhou? não cria; o próximo poll confere de novo
    rejeitadas.push({ slotId: s.slotId, eventId: s.eventId, ocorrenciaId, motivo: limite.motivo, etapa: 'criacao' })
    return 'rejeitada'
  }

  // Vaga real + posição (mesma regra da reativação).
  const vaga = await garantirVaga(supabase, ocorrenciaId, apiKey, s.slotId!)
  if (!vaga.ok) {
    rejeitadas.push({ slotId: s.slotId, eventId: s.eventId, ocorrenciaId, motivo: vaga.motivo, etapa: 'criacao' })
    return 'rejeitada'
  }
  const posicao = vaga.posicao

  // Insere. Reserva de parceiro NÃO passa pela trava de 1 treino/dia por app
  // (origem_sujeita_trava_app dispensa via_app/criado_via de parceiro de propósito
  // — quem manda na reserva do app é a TotalPass). Qualquer outra recusa do banco
  // vira rejeição limpa: cancela o slot deles em vez de deixar a reserva no limbo.
  // 23505 = já existe (reentrega) → trata como criada.
  const payload: any = {
    ocorrencia_id: ocorrenciaId,
    cliente_id: clienteId,
    tipo_credito: 'totalpass_app',
    status: 'reservado',
    via_app: true,
    criado_via: 'totalpass',
    totalpass_slot_id: s.slotId,
  }
  if (posicao) payload.posicao = posicao
  const { error: errIns } = await supabase.from('club_reservas').insert(payload)
  if (errIns) {
    if ((errIns as any).code === '23505') return 'ja'
    console.warn('[totalpass/pull] insert recusado:', (errIns as any).code, (errIns as any).message)
    await cancelarSlot(apiKey, s.slotId!)
    rejeitadas.push({
      slotId: s.slotId, eventId: s.eventId, ocorrenciaId, etapa: 'insert',
      motivo: `insert ${(errIns as any).code}: ${(errIns as any).message}`,
    })
    return 'rejeitada'
  }
  return 'criada'
}

// Escolhe a primeira posição LIVRE de uma ocorrência de Running: esteira (tipo
// 'R') antes de funcional ('F'), menor número primeiro. Rótulo = tipo+numero(2
// dígitos), ex.: 'R01', 'F03' — mesmo formato do site. null = tudo ocupado.
async function escolherPosicao(
  supabase: SupabaseClient, ocorrenciaId: string, unidadeId: string
): Promise<string | null> {
  if (!unidadeId) return null
  const rotulo = (p: any) => `${p.tipo}${String(p.numero).padStart(2, '0')}`

  const { data: pos } = await supabase
    .from('club_posicoes')
    .select('tipo, numero, bloqueado')
    .eq('unidade_id', unidadeId).eq('ativo', true)
  const { data: tomadas } = await supabase
    .from('club_reservas')
    .select('posicao')
    .eq('ocorrencia_id', ocorrenciaId).in('status', ['reservado', 'presente'])
  // Bloqueio PONTUAL (só nesta aula) conta igual ao global: equipamento parado não é
  // vaga em canal nenhum. Sem isto, a primeira esteira "livre" podia ser justamente a
  // que a recepção acabou de travar — o cliente do app caía num equipamento parado
  // (VO, Running 11:00 de 20/09: R04 bloqueada às 07:16 e ocupada pelo app às 10:08).
  const { data: bloqAula } = await supabase
    .from('club_posicoes_bloqueios_ocorrencia')
    .select('posicao')
    .eq('ocorrencia_id', ocorrenciaId)

  const ocupadas = new Set<string>((tomadas || []).map((t: any) => t.posicao).filter(Boolean))
  for (const p of (pos || [])) if ((p as any).bloqueado) ocupadas.add(rotulo(p)) // bloqueada = indisponível
  for (const b of (bloqAula || [])) if ((b as any).posicao) ocupadas.add((b as any).posicao)

  const livres = (pos || [])
    .filter((p: any) => !p.bloqueado)
    .sort((a: any, b: any) => (a.tipo !== b.tipo ? (a.tipo === 'R' ? -1 : 1) : a.numero - b.numero))
  for (const p of livres) {
    const l = rotulo(p)
    if (!ocupadas.has(l)) return l
  }
  return null
}

// Reservas TotalPass nossas (ativas) cujo slot não veio mais na listagem = canceladas
// no app. Escopado à janela [hojeStr, fimStr] pra não tocar reservas fora do poll.
async function conciliarCancelamentos(
  supabase: SupabaseClient, ativosIds: Set<string>, hojeStr: string, fimStr: string
): Promise<number> {
  const { data: nossas } = await supabase
    .from('club_reservas')
    .select('id, totalpass_slot_id, club_ocorrencias!inner(data)')
    .not('totalpass_slot_id', 'is', null)
    .eq('status', 'reservado')
    .gte('club_ocorrencias.data', hojeStr)
    .lte('club_ocorrencias.data', fimStr)
  let n = 0
  for (const r of (nossas || [])) {
    const sid = (r as any).totalpass_slot_id as string
    if (ativosIds.has(sid)) continue
    const { error } = await supabase
      .from('club_reservas')
      .update({ status: 'cancelado', cancelado_em: new Date().toISOString(), cancelado_via: 'totalpass_pull' })
      .eq('id', (r as any).id).eq('status', 'reservado')
    if (!error) n++
  }
  return n
}
