// Running & Hybrid (sala de Running da JustClub Vila Olímpia): tipos, contas e acesso ao banco.
// Tempos ficam em segundos no banco e aparecem como mm:ss.

export const UNIDADE_VO = '05eeab3e-5eae-4140-bc3a-1c1d56ac95be'
export const DURACAO_PADRAO = 3000
// Rascunho do editor para a prévia da TV (/hibrido-tv/previa), antes de salvar
export const CHAVE_PREVIA_TV = 'hibrido-previa-tv'

export type Formato = 'grupos_ab' | 'circuito' | 'todos'
export type Estacao = 'corrida' | 'remo' | 'ski' | 'wall_ball' | 'sled' | 'funcional'
export type ModoDupla = 'individual' | 'alternado' | 'juntos' | 'meta_dividida'

// 3 faixas por número de reservas (Ricardo, 24/11; limites 20/36/40 desde 03/12). O treino da Faixa 2 também serve na Faixa 3.
export const FAIXAS: { n: number; alunos: string; curto: string }[] = [
  { n: 1, alunos: 'até 20 alunos', curto: 'até 20' },
  { n: 2, alunos: '21 a 36 alunos', curto: '21 a 36' },
  { n: 3, alunos: '37 a 40 alunos · 20 duplas', curto: '37 a 40' },
]

// Nas primeiras aulas, usar sempre a Faixa 3 (a que mais caracteriza o formato do treino).
// A TV sugere esta faixa e o calendário cobra treino nela. Para voltar a seguir as reservas: null.
export const FAIXA_PADRAO: number | null = 3

/** Faixa cujo treino vale para a faixa pedida: a Faixa 3 usa o da Faixa 2 quando não tem o próprio. */
export function faixaComTreino(faixa: number, programadas: Set<number> | number[]): number | null {
  const tem = new Set(programadas)
  if (tem.has(faixa)) return faixa
  if (faixa === 3 && tem.has(2)) return 2
  return null
}

export const FORMATOS: { key: Formato; label: string }[] = [
  { key: 'grupos_ab', label: 'Grupos A/B (troca)' },
  { key: 'circuito', label: 'Circuito por estações' },
  { key: 'todos', label: 'Todos na mesma estação' },
]

export const ESTACOES: { key: Estacao; label: string }[] = [
  { key: 'corrida', label: 'Corrida' },
  { key: 'remo', label: 'Remo' },
  { key: 'ski', label: 'SkiErg' },
  { key: 'wall_ball', label: 'Wall ball' },
  { key: 'sled', label: 'Sled' },
  { key: 'funcional', label: 'Funcional' },
]

export const MODOS_DUPLA: { key: ModoDupla; label: string }[] = [
  { key: 'individual', label: 'Individual' },
  { key: 'alternado', label: 'Alternado' },
  { key: 'juntos', label: 'Juntos' },
  { key: 'meta_dividida', label: 'Meta dividida' },
]

// Sala de Running VO (Ricardo, 24/11): as 10 esteiras ficam em pares E1…E5 e as 5 estações do chão
// usam os mesmos códigos. Na 1ª troca, esteira E1 ↔ chão E1; depois sempre no sentido horário
// (E1 → E2 → … → E5 → E1). Em Grupos A/B a ordem das linhas do chão = E1…E5.
export const SALA_CHAO: { cod: string; nome: string; tipo: Estacao | null }[] = [
  { cod: 'E1', nome: 'Grama', tipo: null },
  { cod: 'E2', nome: 'Ski', tipo: 'ski' },
  { cod: 'E3', nome: 'Funcional', tipo: 'funcional' },
  { cod: 'E4', nome: 'Remo', tipo: 'remo' },
  { cod: 'E5', nome: 'Parede', tipo: 'wall_ball' }, // era "Wall Ball" (Ricardo, 27/11)
]
export const codChao = (p: number) => SALA_CHAO[p]?.cod || `E${p + 1}`
/** Nome que aparece ao lado do código: sempre o nome da estação na sala (E1 Grama, E2 Ski…), não o tipo. */
export const nomeNaSala = (e: EstacaoRow, p: number) => SALA_CHAO[p]?.nome || nomeEstacao(e)

/** Linhas do chão na ordem da sala (E1…E5): cada tipo vai para o código dele; o resto fica na Grama (E1). */
export function ordenarComoSala(b: Bloco): EstacaoRow[] {
  const pos = (e: EstacaoRow) => {
    const k = SALA_CHAO.findIndex(s => s.tipo === e.estacao)
    return k < 0 ? 0 : k
  }
  const corrida = b.estacoes.filter(e => e.estacao === 'corrida')
  const chao = b.estacoes.filter(e => e.estacao !== 'corrida').map((e, i) => ({ e, i })).sort((x, y) => pos(x.e) - pos(y.e) || x.i - y.i).map(x => x.e)
  return [...corrida, ...chao]
}

/**
 * Passagem por código (formato da Ju): circuito sem linha de corrida, uma linha por código E1…E5.
 * Cada etapa é uma passagem: no tempo da estação (ex.: 3:40) a dupla faz o chão E a esteira daquele
 * código, trocando entre si (ex.: tiro 45'' cada). Depois da transição, gira para o código seguinte.
 */
export const circuitoPorCodigo = (b: Bloco) =>
  b.formato === 'circuito' && b.estacoes.length > 0 && !b.estacoes.some(e => e.estacao === 'corrida')

/** Linha do chão que não bate com a estação da sala daquele código (E1 Grama aceita qualquer uma). */
export function foraDaSala(chao: EstacaoRow[]) {
  return chao.map((e, p) => ({ e, p, sala: SALA_CHAO[p] })).filter(x => x.sala?.tipo && x.e.estacao !== x.sala.tipo)
}

export const LIMITE_ESTEIRA = 10
export const LIMITE_ESTEIRA_DUPLA = 20

export interface EstacaoRow {
  id: string
  estacao: Estacao
  rotulo: string
  postos: string
  pessoas: string
  modo_dupla: ModoDupla
  instrucao: string
  meta: string
  carga_f: string
  carga_m: string
  // Grupos A/B: o que se faz na esteira do mesmo código desta estação do chão (ex.: E1 "Tiro 45'' cada")
  esteira: string
}

export interface Rodizio {
  a_comeca?: 'corrida' | 'estacoes'
  // Grupos A/B: a cada volta ao chão, a dupla vai para a próxima estação (padrão: sim)
  rodizio_chao?: boolean
  ordem?: string[]
  // Transições do começo mais longas (a sala ainda se organiza): as N primeiras trocas
  // do bloco usam trans_longa_seg; as demais, o transicao_seg do bloco (27/11, Ricardo).
  trans_longas?: number
  trans_longa_seg?: number
  // Ajuste de uma troca só: índice da troca (0 = 1ª) → segundos
  trans_ajuste?: Record<string, number>
  // Treino especial (Queima-ceia 25/12): código da sala de cada linha do chão, quando o bloco não usa
  // os 5 na ordem (ex.: [0, 1, 3, 4] = E1, E2, E4, E5). Sem isto, tudo segue o padrão E1…E5.
  salas?: number[]
}

export interface Bloco {
  id: string
  nome: string
  formato: Formato
  etapa_seg: number
  transicao_seg: number
  rounds: number
  rodizio: Rodizio
  alunos_corrida: number
  corrida_em_dupla: boolean
  estacoes: EstacaoRow[]
}

export interface Treino {
  id: string | null
  nome: string
  faixa: number
  duracao_seg: number
  aquecimento_desc: string
  aquecimento_seg: number
  explicacao_desc: string
  explicacao_seg: number
  modelo: boolean
  blocos: Bloco[]
}

export const novoId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = (Math.random() * 16) | 0
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
      })

// ---- mm:ss -------------------------------------------------------------------

export function mmss(seg: number) {
  const s = Math.max(0, Math.round(seg))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

// "5" = 5 min; "5:30" / "05:30" = 5min30. Inválido → null.
export function lerMmss(txt: string): number | null {
  const t = txt.trim()
  if (!t) return 0
  if (/^\d+$/.test(t)) return parseInt(t, 10) * 60
  const m = /^(\d+):([0-5]?\d)$/.exec(t)
  if (!m) return null
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10)
}

export const labelEstacao = (e: Estacao) => ESTACOES.find(x => x.key === e)?.label || e
export const nomeEstacao = (row: EstacaoRow) => row.rotulo.trim() || labelEstacao(row.estacao)

// ---- contas ------------------------------------------------------------------

// Ordem do circuito: só ids que ainda existem na tabela; vazia = ordem da tabela.
export function ordemCircuito(b: Bloco): EstacaoRow[] {
  const porId = new Map(b.estacoes.map(e => [e.id, e]))
  const ord = (b.rodizio.ordem || []).map(id => porId.get(id)).filter(Boolean) as EstacaoRow[]
  return ord.length ? ord : b.estacoes
}

export function etapasPorRound(b: Bloco) {
  if (b.formato === 'grupos_ab') return 2
  return Math.max(1, ordemCircuito(b).length)
}

/** Bloco com códigos próprios da sala (treino especial)? */
export const temSalas = (b?: Bloco | null) => !!b?.rodizio?.salas?.length

// Tempo da troca k do bloco (0 = 1ª troca, depois da 1ª etapa).
export function transicaoDe(b: Bloco, k: number) {
  const aj = b.rodizio?.trans_ajuste?.[String(k)]
  if (typeof aj === 'number') return aj
  if (k < (b.rodizio?.trans_longas || 0) && typeof b.rodizio?.trans_longa_seg === 'number') return b.rodizio.trans_longa_seg
  return b.transicao_seg
}

// Quantas trocas o bloco tem: uma depois de cada etapa, menos a última se o bloco encerra a aula.
export function qtdTransicoes(b: Bloco, ultimoDaAula = false) {
  const etapas = b.rounds * etapasPorRound(b)
  return ultimoDaAula ? Math.max(0, etapas - 1) : etapas
}

export const transicoesBloco = (b: Bloco, ultimoDaAula = false) =>
  Array.from({ length: qtdTransicoes(b, ultimoDaAula) }, (_, k) => transicaoDe(b, k))

// Algum tempo de troca diferente do padrão?
export const temTransicaoVariada = (b: Bloco) =>
  ((b.rodizio?.trans_longas || 0) > 0 && b.rodizio?.trans_longa_seg !== b.transicao_seg) ||
  Object.keys(b.rodizio?.trans_ajuste || {}).length > 0

// Só grava os campos de troca quando usados (treinos antigos ficam iguais)
function transicoesSalvar(b: Bloco): Partial<Rodizio> {
  const r = b.rodizio || {}
  const out: Partial<Rodizio> = {}
  if ((r.trans_longas || 0) > 0 && typeof r.trans_longa_seg === 'number') {
    out.trans_longas = r.trans_longas
    out.trans_longa_seg = r.trans_longa_seg
  }
  if (r.trans_ajuste && Object.keys(r.trans_ajuste).length) out.trans_ajuste = r.trans_ajuste
  if (r.salas?.length) out.salas = r.salas
  return out
}

// Cada etapa é seguida de uma transição; rounds repetem o bloco inteiro.
// O último bloco da aula não tem a transição depois da última etapa: a aula acaba ali.
export function totalBloco(b: Bloco, ultimoDaAula = false) {
  const etapas = b.rounds * etapasPorRound(b)
  return etapas * b.etapa_seg + transicoesBloco(b, ultimoDaAula).reduce((a, x) => a + x, 0)
}

// Tempo que cada aluno/dupla passa na corrida dentro do bloco.
export function corridaBloco(b: Bloco) {
  if (b.formato === 'grupos_ab') return b.rounds * b.etapa_seg
  const corridas = ordemCircuito(b).filter(e => e.estacao === 'corrida').length
  return b.rounds * corridas * b.etapa_seg
}

// ---- Grupos A/B: esteira × chão ------------------------------------------------

export const estacoesChao = (b: Bloco) => b.estacoes.filter(e => e.estacao !== 'corrida')
export const rodizioChaoLigado = (b: Bloco) => b.rodizio.rodizio_chao !== false

export type EtapaAB = {
  n: number
  round: number
  inicio: number
  fim: number
  aEsteira: boolean
  // Qual volta ao chão é esta para o grupo que está no chão (0 = primeira)
  voltaChao: number
}

// Etapa por etapa do bloco A/B: em cada round os grupos trocam de lado uma vez.
export function roteiroAB(b: Bloco): EtapaAB[] {
  const aComecaEsteira = (b.rodizio.a_comeca || 'corrida') === 'corrida'
  const out: EtapaAB[] = []
  let t = 0
  let voltaA = 0, voltaB = 0
  for (let r = 0; r < b.rounds; r++) {
    for (let k = 0; k < 2; k++) {
      const aEsteira = (k === 0) === aComecaEsteira
      const voltaChao = aEsteira ? voltaB++ : voltaA++
      out.push({ n: out.length + 1, round: r + 1, inicio: t, fim: t + b.etapa_seg, aEsteira, voltaChao })
      t += b.etapa_seg + transicaoDe(b, out.length - 1)
    }
  }
  return out
}

// Estação de quem começou na posição p (ordem da tabela) na volta v ao chão.
export function estacaoNaVolta(chao: EstacaoRow[], p: number, v: number, rodizio: boolean) {
  if (!chao.length) return null
  return chao[rodizio ? (p + v) % chao.length : p]
}

// ---- Linha do tempo da aula (TV) -----------------------------------------------

export type Segmento =
  | { tipo: 'aquecimento'; dur: number; desc: string }
  | { tipo: 'explicacao'; dur: number; desc: string }
  | {
      tipo: 'etapa' | 'transicao'
      dur: number
      bloco: number          // índice do bloco
      etapa: number          // índice da etapa dentro do bloco (0..)
      etapasBloco: number
      round: number          // 1..
      // Grupos A/B
      aEsteira?: boolean
      voltaChao?: number
      // Circuito / todos: posição na ordem das estações
      pos?: number
      // Transição: aEsteira/voltaChao/pos já são da etapa seguinte; fimBloco = vem outro bloco
      fimBloco?: boolean
    }

// Aula inteira, segundo a segundo: abertura, etapas e transições.
// A transição depois da última etapa do último bloco não existe (a aula acaba ali).
export function linhaDoTempo(t: Treino): Segmento[] {
  const out: Segmento[] = []
  if (t.aquecimento_seg > 0) out.push({ tipo: 'aquecimento', dur: t.aquecimento_seg, desc: t.aquecimento_desc })
  if (t.explicacao_seg > 0) out.push({ tipo: 'explicacao', dur: t.explicacao_seg, desc: t.explicacao_desc })
  t.blocos.forEach((b, bi) => {
    const ultimoBloco = bi === t.blocos.length - 1
    const porRound = etapasPorRound(b)
    const total = b.rounds * porRound
    const ab = b.formato === 'grupos_ab' ? roteiroAB(b) : null
    for (let k = 0; k < total; k++) {
      const base = { bloco: bi, etapa: k, etapasBloco: total, round: Math.floor(k / porRound) + 1 }
      const extra = ab ? { aEsteira: ab[k].aEsteira, voltaChao: ab[k].voltaChao } : { pos: k % porRound }
      if (b.etapa_seg > 0) out.push({ tipo: 'etapa', dur: b.etapa_seg, ...base, ...extra })
      const fimDaAula = ultimoBloco && k === total - 1
      const durTrans = transicaoDe(b, k)
      if (durTrans > 0 && !fimDaAula) {
        // Na transição o que importa é para onde cada um vai: guarda a etapa seguinte
        const fimBloco = k === total - 1
        const destino = fimBloco
          ? extra
          : ab ? { aEsteira: ab[k + 1].aEsteira, voltaChao: ab[k + 1].voltaChao } : { pos: (k + 1) % porRound }
        out.push({ tipo: 'transicao', dur: durTrans, ...base, ...destino, fimBloco })
      }
    }
  })
  return out
}

export function limiteEsteira(b: Bloco) {
  return b.corrida_em_dupla ? LIMITE_ESTEIRA_DUPLA : LIMITE_ESTEIRA
}

export function passouEsteira(b: Bloco) {
  return b.alunos_corrida > limiteEsteira(b)
}

export function resumo(t: Treino) {
  const abertura = t.aquecimento_seg + t.explicacao_seg
  const blocos = t.blocos.reduce((s, b, i) => s + totalBloco(b, i === t.blocos.length - 1), 0)
  const corrida = t.blocos.reduce((s, b) => s + corridaBloco(b), 0)
  const soma = abertura + blocos
  const diff = t.duracao_seg - soma
  // Passagem por código: a corrida acontece dentro do tempo da estação (não dá para medir à parte)
  const blocosMedidos = t.blocos.reduce((s, b, i) => s + (circuitoPorCodigo(b) ? 0 : totalBloco(b, i === t.blocos.length - 1)), 0)
  const pctCorrida = blocosMedidos > 0 ? Math.round((100 * corrida) / blocosMedidos) : 0
  return {
    abertura,
    blocos,
    corrida,
    soma,
    diff,
    fecha: diff === 0,
    pctCorrida,
    blocosMedidos,
    poucaCorrida: blocosMedidos > 0 && corrida * 2 < blocosMedidos,
    esteiraEstourada: t.blocos.some(passouEsteira),
  }
}

// Máximo de alunos de cada faixa (Faixa 1 até 20, 2 até 36, 3 até 40).
export const MAX_ALUNOS_FAIXA: Record<number, number> = { 1: 20, 2: 36, 3: 40 }

/**
 * Pontos do treino que o coach precisa conferir. O sistema não corrige nada sozinho:
 * só aponta onde está a possível falha para quem montou ajustar.
 */
export function inconsistencias(t: Treino): string[] {
  const out: string[] = []
  const r = resumo(t)
  if (!r.fecha) out.push(r.diff > 0
    ? `A soma dá ${mmss(r.soma)}: faltam ${mmss(r.diff)} para ${mmss(t.duracao_seg)}.`
    : `A soma dá ${mmss(r.soma)}: passou ${mmss(-r.diff)} de ${mmss(t.duracao_seg)}.`)
  if (t.aquecimento_seg <= 0) out.push('Aquecimento sem tempo.')
  if (!t.blocos.length) out.push('Nenhum bloco no treino.')

  t.blocos.forEach((b, i) => {
    const nome = `Bloco ${i + 1}${b.nome ? ` (${b.nome})` : ''}`
    if (!b.estacoes.length) { out.push(`${nome}: sem estações.`); return }
    if (b.etapa_seg <= 0) out.push(`${nome}: sem tempo de etapa.`)
    if (passouEsteira(b)) out.push(`${nome}: ${b.alunos_corrida} na esteira, o máximo é ${limiteEsteira(b)}${b.corrida_em_dupla ? ' em dupla' : ''}.`)

    if (b.formato === 'grupos_ab') {
      // Pessoas por estação não se cobra: o treino é montado para a Faixa 3 e cada estação é em dupla ou sozinho
      const chao = estacoesChao(b)
      if (!temSalas(b) && chao.length !== SALA_CHAO.length) {
        out.push(`${nome}: o chão tem ${chao.length} ${chao.length === 1 ? 'estação' : 'estações'}; a sala tem ${SALA_CHAO.length} (E1 a E5), uma para cada par de esteiras.`)
      }
      if (chao.some(e => e.esteira.trim())) {
        chao.forEach((e, p) => { if (!e.esteira.trim()) out.push(`${nome}: falta dizer o que se faz na esteira ${codChao(p)}.`) })
      }
      if (!temSalas(b)) foraDaSala(chao).forEach(x => out.push(`${nome}: ${x.sala.cod} na sala é ${x.sala.nome}, mas a linha ${x.p + 1} do chão está como ${nomeEstacao(x.e)}.`))
      if (rodizioChaoLigado(b) && chao.length > 1 && b.rounds % chao.length !== 0) {
        out.push(`${nome}: ${b.rounds} ${b.rounds === 1 ? 'round' : 'rounds'} para ${chao.length} estações no chão, nem todos passam pelas mesmas estações.`)
      }
    }

    if (circuitoPorCodigo(b)) {
      const linhas = ordemCircuito(b)
      if (linhas.length !== SALA_CHAO.length) {
        out.push(`${nome}: são ${linhas.length} passagens; a sala tem ${SALA_CHAO.length} códigos (E1 a E5).`)
      }
      linhas.forEach((e, p) => { if (!e.esteira.trim()) out.push(`${nome}: falta dizer o que se faz na esteira ${codChao(p)}.`) })
      foraDaSala(linhas).forEach(x => out.push(`${nome}: ${x.sala.cod} na sala é ${x.sala.nome}, mas a passagem ${x.p + 1} está como ${nomeEstacao(x.e)}.`))
    }

    const esteiraPorCodigo = b.formato === 'grupos_ab' && b.estacoes.some(e => e.estacao !== 'corrida' && e.esteira.trim())
    b.estacoes.forEach(e => {
      if (e.estacao === 'corrida' && esteiraPorCodigo) return
      const en = nomeEstacao(e)
      if ((e.estacao === 'sled' || e.estacao === 'wall_ball') && !e.carga_f.trim() && !e.carga_m.trim()) out.push(`${nome}: ${en} sem carga.`)
      if (!e.instrucao.trim() && !e.meta.trim()) out.push(`${nome}: ${en} sem instrução nem meta.`)
    })
  })
  if (r.poucaCorrida) out.push(`Pouca corrida: ${mmss(r.corrida)} na esteira de ${mmss(r.blocosMedidos)} de blocos (${r.pctCorrida}%). O ideal é pelo menos metade.`)
  return out
}

export function faixaDeAlunos(n: number) {
  if (n <= 20) return 1
  if (n <= 36) return 2
  return 3
}

export function estacoesUsadas(blocos: { estacoes: { estacao: Estacao }[] }[]): Estacao[] {
  const s = new Set<Estacao>()
  blocos.forEach(b => b.estacoes.forEach(e => s.add(e.estacao)))
  return ESTACOES.map(e => e.key).filter(k => s.has(k))
}

// ---- novos itens -------------------------------------------------------------

export function treinoVazio(faixa = 1): Treino {
  return {
    id: null,
    nome: '',
    faixa,
    duracao_seg: DURACAO_PADRAO,
    aquecimento_desc: '',
    aquecimento_seg: 0,
    explicacao_desc: '',
    explicacao_seg: 0,
    modelo: false,
    blocos: [],
  }
}

export function blocoVazio(): Bloco {
  return {
    id: novoId(),
    nome: '',
    formato: 'grupos_ab',
    etapa_seg: 0,
    transicao_seg: 0,
    rounds: 1,
    rodizio: { a_comeca: 'corrida', rodizio_chao: true },
    alunos_corrida: 0,
    corrida_em_dupla: false,
    estacoes: [],
  }
}

export function estacaoVazia(estacao: Estacao, existentes: EstacaoRow[]): EstacaoRow {
  // Funcional pode repetir no bloco: Funcional A, Funcional B…
  let rotulo = ''
  if (estacao === 'funcional') {
    const n = existentes.filter(e => e.estacao === 'funcional').length
    rotulo = `Funcional ${String.fromCharCode(65 + n)}`
  }
  return {
    id: novoId(),
    estacao,
    rotulo,
    postos: '',
    pessoas: '',
    modo_dupla: 'individual',
    instrucao: '',
    meta: '',
    carga_f: '',
    carga_m: '',
    esteira: '',
  }
}

// Cópia com ids novos (blocos, estações e a ordem do circuito apontando para os novos ids).
export function clonarBlocos(blocos: Bloco[]): Bloco[] {
  return blocos.map(b => {
    const mapa = new Map<string, string>()
    const estacoes = b.estacoes.map(e => {
      const id = novoId()
      mapa.set(e.id, id)
      return { ...e, id }
    })
    const rodizio: Rodizio = { ...b.rodizio }
    if (rodizio.ordem) rodizio.ordem = rodizio.ordem.map(id => mapa.get(id)).filter(Boolean) as string[]
    return { ...b, id: novoId(), estacoes, rodizio }
  })
}

// ---- banco -------------------------------------------------------------------

const SELECT_TREINO = '*, hibrido_blocos(*, hibrido_estacoes(*))'

const txt = (v: any) => (v == null ? '' : String(v))
const intOuNull = (v: string) => {
  const n = parseInt(v, 10)
  return Number.isFinite(n) ? n : null
}

const palavras = (s: string) =>
  (s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/\d+|[a-z]+\d*/g) || [])
    .filter(p => !['c', 'com', 'e', 'de', 'do', 'da'].includes(p))
    .map(p => (p === 'abs' ? 'abdominais' : p))
// Mesma palavra, aceitando abreviação e plural ("agach" = "agachamentos"); número tem que ser igual
const mesmaPalavra = (a: string, b: string) =>
  a === b || (!/\d/.test(a + b) && (b.startsWith(a) || (a.length >= 4 && b.length >= 4 && a.startsWith(b))))

/**
 * A meta só repete o que a instrução já diz? A TV mostra instrução + meta, então a meta repetida
 * fazia o exercício aparecer duas vezes no card (30/11 e 11/12). Só conta se o trecho inteiro estiver lá, em sequência.
 */
export function metaRepetida(instrucao: string, meta: string) {
  const i = palavras(instrucao)
  const m = palavras(meta)
  if (m.length < 2) return false
  return i.some((_, k) => k + m.length <= i.length && m.every((p, j) => mesmaPalavra(p, i[k + j])))
}

export function treinoDoBanco(r: any): Treino {
  const blocos: Bloco[] = (r.hibrido_blocos || [])
    .sort((a: any, b: any) => a.ordem - b.ordem)
    .map((b: any) => ({
      id: b.id,
      nome: b.nome || '',
      formato: b.formato,
      etapa_seg: b.etapa_seg,
      transicao_seg: b.transicao_seg,
      rounds: b.rounds,
      rodizio: b.rodizio || {},
      alunos_corrida: b.alunos_corrida,
      corrida_em_dupla: b.corrida_em_dupla,
      estacoes: (b.hibrido_estacoes || [])
        .sort((x: any, y: any) => x.ordem - y.ordem)
        .map((e: any) => ({
          id: e.id,
          estacao: e.estacao,
          rotulo: txt(e.rotulo),
          postos: txt(e.postos),
          pessoas: txt(e.pessoas),
          modo_dupla: e.modo_dupla,
          instrucao: txt(e.instrucao),
          meta: metaRepetida(txt(e.instrucao), txt(e.meta)) ? '' : txt(e.meta),
          carga_f: txt(e.carga_f),
          carga_m: txt(e.carga_m),
          esteira: txt(e.esteira),
        })),
    }))
  return {
    id: r.id,
    nome: r.nome,
    faixa: r.faixa,
    duracao_seg: r.duracao_seg,
    aquecimento_desc: txt(r.aquecimento_desc),
    aquecimento_seg: r.aquecimento_seg,
    explicacao_desc: txt(r.explicacao_desc),
    explicacao_seg: r.explicacao_seg,
    modelo: r.modelo,
    blocos,
  }
}

export async function carregarTreino(supabase: any, id: string): Promise<Treino | null> {
  const { data } = await supabase.from('hibrido_treinos').select(SELECT_TREINO).eq('id', id).maybeSingle()
  return data ? treinoDoBanco(data) : null
}

export async function listarTreinos(supabase: any) {
  const { data, error } = await supabase
    .from('hibrido_treinos')
    .select('id, nome, faixa, duracao_seg, modelo, atualizado_em, criado_por, hibrido_blocos(hibrido_estacoes(estacao))')
    .eq('unidade_id', UNIDADE_VO)
    .order('atualizado_em', { ascending: false })
  return { data: (data || []) as any[], error }
}

// Grava o treino inteiro: cabeçalho, depois troca blocos e estações. Devolve o id.
export async function salvarTreino(supabase: any, t: Treino): Promise<{ id: string | null; erro: string | null }> {
  const { data: u } = await supabase.auth.getUser()
  const cab = {
    nome: t.nome.trim() || 'Treino híbrido',
    faixa: t.faixa,
    duracao_seg: t.duracao_seg,
    aquecimento_desc: t.aquecimento_desc.trim() || null,
    aquecimento_seg: t.aquecimento_seg,
    explicacao_desc: t.explicacao_desc.trim() || null,
    explicacao_seg: t.explicacao_seg,
    modelo: t.modelo,
    unidade_id: UNIDADE_VO,
    atualizado_em: new Date().toISOString(),
  }
  let id = t.id
  if (id) {
    const { data, error } = await supabase.from('hibrido_treinos').update(cab).eq('id', id).select('id')
    if (error) return { id: null, erro: error.message }
    if (!data?.length) return { id: null, erro: 'Sem permissão para salvar' }
    const { error: eDel } = await supabase.from('hibrido_blocos').delete().eq('treino_id', id)
    if (eDel) return { id: null, erro: eDel.message }
  } else {
    const { data, error } = await supabase
      .from('hibrido_treinos')
      .insert({ ...cab, criado_por: u?.user?.id || null })
      .select('id')
      .single()
    if (error || !data) return { id: null, erro: error?.message || 'Não foi possível criar o treino' }
    id = data.id as string
  }

  if (t.blocos.length) {
    const blocos = t.blocos.map((b, i) => ({
      id: b.id,
      treino_id: id,
      ordem: i,
      nome: b.nome.trim(),
      formato: b.formato,
      etapa_seg: b.etapa_seg,
      transicao_seg: b.transicao_seg,
      rounds: b.rounds,
      rodizio: {
        ...(b.formato === 'grupos_ab'
          ? { a_comeca: b.rodizio.a_comeca || 'corrida', rodizio_chao: b.rodizio.rodizio_chao !== false }
          : { ordem: (b.rodizio.ordem || []).filter(oid => b.estacoes.some(e => e.id === oid)) }),
        ...transicoesSalvar(b),
      },
      alunos_corrida: b.alunos_corrida,
      corrida_em_dupla: b.corrida_em_dupla,
    }))
    const { error: eB } = await supabase.from('hibrido_blocos').insert(blocos)
    if (eB) return { id, erro: eB.message }
    const estacoes = t.blocos.flatMap(b =>
      b.estacoes.map((e, i) => ({
        id: e.id,
        bloco_id: b.id,
        ordem: i,
        estacao: e.estacao,
        rotulo: e.rotulo.trim() || null,
        postos: intOuNull(e.postos),
        // Grupos A/B: as pessoas na esteira são os "alunos na corrida" do bloco
        pessoas: b.formato === 'grupos_ab' && e.estacao === 'corrida' ? b.alunos_corrida : intOuNull(e.pessoas),
        modo_dupla: e.modo_dupla,
        instrucao: e.instrucao.trim() || null,
        meta: e.meta.trim() || null,
        carga_f: e.carga_f.trim() || null,
        carga_m: e.carga_m.trim() || null,
        esteira: b.formato !== 'todos' && e.estacao !== 'corrida' ? (e.esteira || '').trim() || null : null,
      }))
    )
    if (estacoes.length) {
      const { error: eE } = await supabase.from('hibrido_estacoes').insert(estacoes)
      if (eE) return { id, erro: eE.message }
    }
  }
  return { id, erro: null }
}

// Programa o treino no dia e faixa (substitui o que estava) e marca o dia como híbrido.
export async function programar(supabase: any, data: string, faixa: number, treinoId: string) {
  const { error } = await supabase
    .from('hibrido_programacao')
    .upsert({ data, faixa, unidade_id: UNIDADE_VO, treino_id: treinoId }, { onConflict: 'data,faixa,unidade_id' })
  if (error) return error.message
  await supabase
    .from('hibrido_dias')
    .upsert({ data, unidade_id: UNIDADE_VO }, { onConflict: 'data,unidade_id', ignoreDuplicates: true })
  return null
}

// Média de reservas por dia da semana/horário → faixas prováveis de cada dia da semana.
export type MediaHorario = { dia_semana: number; horario: string; media: number }

export async function carregarMedias(supabase: any): Promise<MediaHorario[]> {
  const { data } = await supabase.rpc('hibrido_media_reservas', { p_unidade: UNIDADE_VO })
  return ((data || []) as any[]).map(r => ({ dia_semana: r.dia_semana, horario: r.horario, media: Number(r.media) }))
}

export function diaSemana(data: string) {
  const [y, m, d] = data.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

export function faixasProvaveis(medias: MediaHorario[], data: string): Set<number> {
  if (FAIXA_PADRAO) return new Set([FAIXA_PADRAO])
  const dw = diaSemana(data)
  return new Set(medias.filter(m => m.dia_semana === dw).map(m => faixaDeAlunos(Math.round(m.media))))
}

export function addDias(data: string, n: number) {
  const [y, m, d] = data.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

export function fmtDia(data: string) {
  const [y, m, d] = data.split('-').map(Number)
  const sem = new Date(Date.UTC(y, m - 1, d))
    .toLocaleDateString('pt-BR', { weekday: 'short', timeZone: 'UTC' })
    .replace('.', '')
  return { sem, dm: `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`, completo: `${sem} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}` }
}

export function fmtData(data: string | null) {
  if (!data) return '—'
  const [y, m, d] = data.split('-')
  return `${d}/${m}/${y.slice(2)}`
}

// ── Dias do Running & Hybrid nos bots (WhatsApp + Instagram) ──────────────────
// Grade nova vale a partir de 07/12/2026: manhã de seg/qui às 05:45/06:45/07:45 e noite de
// ter/qua/sex também Hybrid. Até lá os textos dizem "a partir de 07/12"; na virada do dia 07
// (horário de SP) o aviso some sozinho, sem deploy. Chamar na hora de responder (não em const).
export const GRADE_0712 = Date.parse('2026-12-07T00:00:00-03:00')
export const antesGrade0712 = (agora: number = Date.now()) => agora < GRADE_0712

/** Frase das respostas fixas (COPY_HYBRID_*). */
export function diasHybridCopy(): string {
  return antesGrade0712()
    ? 'Rola às SEGUNDAS e QUINTAS (todas as aulas da sala de Running), a partir de 07/12 também às TERÇAS, QUARTAS e SEXTAS nas aulas da noite, e aos DOMINGOS às 09:30, 10:30 e 11:30.'
    : 'Rola às SEGUNDAS e QUINTAS (todas as aulas da sala de Running), às TERÇAS, QUARTAS e SEXTAS nas aulas da noite, e aos DOMINGOS às 09:30, 10:30 e 11:30.'
}

/** Linha "- Dias:" da regra RUNNING & HYBRID no prompt dos dois cérebros. */
export function diasHybridPrompt(): string {
  return antesGrade0712()
    ? '- Dias: SEGUNDA e QUINTA (todas as aulas da sala de Running desses dias; a partir de 07/12 as da manhã passam a ser 05:45, 06:45 e 07:45, no lugar de 06:00 e 07:00), TERÇA, QUARTA e SEXTA nas aulas da NOITE a partir de 07/12 (18:30 e 19:30; sexta só 18:30) e DOMINGO às 09:30, 10:30 e 11:30. Nos demais horários (manhã e almoço de terça, quarta e sexta, e sábado) a sala segue com o Running + Funcional tradicional.'
    : '- Dias: SEGUNDA e QUINTA (todas as aulas da sala de Running desses dias; de manhã às 05:45, 06:45 e 07:45), TERÇA, QUARTA e SEXTA nas aulas da NOITE (18:30 e 19:30; sexta só 18:30) e DOMINGO às 09:30, 10:30 e 11:30. Nos demais horários (manhã e almoço de terça, quarta e sexta, e sábado) a sala segue com o Running + Funcional tradicional.'
}
