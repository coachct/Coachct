// Arte da retrospectiva do aluno, desenhada em canvas (card 1080×1920 ou só os
// dados, com fundo transparente). A mesma imagem é prévia, post e cópia.

export type Retrospectiva = {
  ano: number; nome: string; sexo: string | null
  aulas: number; dias: number; minutos: number; coaches: number
  antes8: number; horario: string; semanas: number
  posicao: number; alunos: number
  mes_ini: number; mes_fim: number; meses: Record<string, number>
  modalidades: { tipo: string; n: number }[]
  cargas: { nome: string; de: number; para: number }[]
}
export type Estilo = 'comprovante' | 'anilha' | 'cargas' | 'resumo'

const ROSA = '#ff2d9b'
const MES = ['JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ']
const MOD: Record<string, string> = {
  coach_ct: 'Coach CT', lift: 'Lift', lift_for_girls: 'Lift for Girls',
  running_funcional: 'Running + Funcional', treino_hibrido: 'Running & Hybrid',
}
const bebas = (n: number) => `400 ${n}px "Bebas Neue", sans-serif`
const sans  = (n: number, p = 500) => `${p} ${n}px "DM Sans", sans-serif`
const mono  = (n: number, p = 400) => `${p} ${n}px "DM Mono", monospace`

const num    = (n: number) => Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 1 })
const ordem  = (d: Retrospectiva) => `${num(d.posicao)}${d.sexo === 'F' ? 'ª' : 'º'}`
export const horasDe = (d: Retrospectiva) => Math.floor(d.minutos / 60)
const pl = (n: number, um: string, mais: string) => (n === 1 ? um : mais)
const mods = (d: Retrospectiva) => d.modalidades.map(m => ({ nome: MOD[m.tipo] || m.tipo, n: m.n }))

// "Ricardo pelosini da silva" → "Ricardo Silva"
function nomeCurto(nome: string) {
  const p = (nome || '').trim().split(/\s+/).filter(Boolean).map(x => x[0].toUpperCase() + x.slice(1).toLowerCase())
  return p.length > 1 ? `${p[0]} ${p[p.length - 1]}` : p[0] || ''
}

type Ctx = CanvasRenderingContext2D
type Op = { cor?: string; al?: CanvasTextAlign; esp?: number; max?: number }

function txt(c: Ctx, s: string, x: number, y: number, fonte: string, o: Op = {}) {
  c.font = fonte
  c.fillStyle = o.cor || '#fff'
  c.textBaseline = 'alphabetic'
  // Encolhe até caber (nome comprido, carga de 3 dígitos)
  if (o.max && c.measureText(s).width > o.max) {
    const k = o.max / c.measureText(s).width
    c.font = fonte.replace(/([\d.]+)px/, (_, n) => `${Number(n) * k}px`)
  }
  if (!o.esp) { c.textAlign = o.al || 'left'; c.fillText(s, x, y); return c.measureText(s).width }
  const ls = [...s], w = ls.reduce((t, l) => t + c.measureText(l).width + o.esp!, -o.esp)
  let px = o.al === 'center' ? x - w / 2 : o.al === 'right' ? x - w : x
  c.textAlign = 'left'
  for (const l of ls) { c.fillText(l, px, y); px += c.measureText(l).width + o.esp }
  return w
}

// Logo = "JUST CLUB & CT", com CT sempre em rosa
function logo(c: Ctx, x: number, y: number, n: number, cor = '#fff', al: 'left' | 'center' = 'left') {
  const e = n * 0.04
  c.font = bebas(n)
  const larg = (s: string) => [...s].reduce((t, l) => t + c.measureText(l).width + e, 0)
  const a = larg('JUST CLUB & '), b = larg('CT')
  const x0 = al === 'center' ? x - (a + b) / 2 : x
  txt(c, 'JUST CLUB & ', x0, y, bebas(n), { cor, esp: e })
  txt(c, 'CT', x0 + a, y, bebas(n), { cor: ROSA, esp: e })
}

function quebra(c: Ctx, s: string, fonte: string, max: number) {
  c.font = fonte
  const out: string[] = []; let l = ''
  for (const p of s.split(' ')) {
    const t = l ? `${l} ${p}` : p
    if (c.measureText(t).width > max && l) { out.push(l); l = p } else l = t
  }
  return l ? [...out, l] : out
}

function tracejado(c: Ctx, x1: number, x2: number, y: number, cor: string, esp: number) {
  c.save(); c.strokeStyle = cor; c.lineWidth = esp; c.setLineDash([5, 4])
  c.beginPath(); c.moveTo(x1, y); c.lineTo(x2, y); c.stroke(); c.restore()
}

// Um traço por aula, agrupado por mês. Melhor mês em rosa.
function anilha(c: Ctx, d: Retrospectiva, cx: number, cy: number, r: number, limpo: boolean) {
  const k = r / 168
  const ms: { m: number; n: number }[] = []
  for (let m = d.mes_ini; m <= d.mes_fim; m++) ms.push({ m, n: d.meses[m] || 0 })
  const melhor = Math.max(...ms.map(x => x.n)), seg = 360 / ms.length
  const rad = (a: number) => ((a - 90) * Math.PI) / 180
  if (!limpo) for (const [R, f] of [[168, '#151515'], [116, '#0d0d0d']] as const) {
    c.beginPath(); c.arc(cx, cy, R * k, 0, 7); c.fillStyle = f; c.fill()
    c.strokeStyle = '#2b2b2b'; c.lineWidth = 1.5; c.stroke()
  }
  ms.forEach(({ m, n }, i) => {
    const top = n === melhor, a0 = i * seg + 3, a1 = (i + 1) * seg - 3
    c.lineCap = 'butt'; c.lineWidth = 2 * k
    c.strokeStyle = top ? ROSA : limpo ? '#fff' : '#4a4a4a'
    c.beginPath(); c.arc(cx, cy, 123 * k, rad(a0), rad(a1)); c.stroke()
    c.lineCap = 'round'; c.strokeStyle = top ? ROSA : limpo ? '#fff' : '#f2f2f2'
    c.lineWidth = Math.min(3.4, ((a1 - a0) / Math.max(n, 1)) * 1.45) * k
    c.beginPath()
    for (let j = 0; j < n; j++) {
      const a = rad(a0 + ((a1 - a0) * (j + 0.5)) / n)
      c.moveTo(cx + 130 * k * Math.cos(a), cy + 130 * k * Math.sin(a))
      c.lineTo(cx + 160 * k * Math.cos(a), cy + 160 * k * Math.sin(a))
    }
    c.stroke()
    const a = rad((a0 + a1) / 2)
    txt(c, MES[m - 1], cx + 101 * k * Math.cos(a), cy + (101 * Math.sin(a) + 4.5) * k, sans(12 * k, 600),
      { al: 'center', cor: limpo ? '#fff' : top ? ROSA : '#a8a8a8' })
  })
  txt(c, String(d.aulas), cx, cy + 28 * k, bebas(112 * k), { al: 'center', max: 150 * k })
  txt(c, 'AULAS', cx, cy + 50 * k, bebas(21 * k), { al: 'center', cor: limpo ? '#fff' : ROSA, esp: 3 * k })
}

function noExercicio(nome: string) {
  const p = nome.trim().split(' ')[0].toLowerCase()
  return `${/(a|ção)$/.test(p) ? 'na' : 'no'} ${nome.trim().toLowerCase()}`
}
const ganho = (x: { de: number; para: number }) => `+${num(x.para - x.de)} KG`
const deAte = (x: { de: number; para: number }): [string, string] => [`${num(x.de)} › `, `${num(x.para)} KG`]

// ── Cards completos (405×720) ────────────────────────────────────────────────

function cardComprovante(c: Ctx, d: Retrospectiva) {
  c.fillStyle = ROSA; c.fillRect(0, 0, 405, 720)
  const X1 = 34, X2 = 371, A = X1 + 26, B = X2 - 26, F = 686, N = 22
  c.beginPath(); c.moveTo(X1, 0); c.lineTo(X2, 0)
  for (let i = 0; i <= N; i++) c.lineTo(X2 - (i * (X2 - X1)) / N, i % 2 ? F - 9 : F)
  c.closePath(); c.fillStyle = '#f3f3f1'; c.fill()
  const P = '#141414', LH = 22.4
  const lin = (y: number, a: string, b: string) => {
    txt(c, a, A, y, mono(14), { cor: P }); txt(c, b, B, y, mono(14, 500), { cor: P, al: 'right' })
  }
  const linhas = (xs: [string, string][]) => ({ h: xs.length * LH, f: (y: number) => xs.forEach((l, i) => lin(y + 16 + i * LH, ...l)) })
  const risco = { h: 1.5, f: (y: number) => tracejado(c, A, B, y, '#777', 1.5) }
  const blocos = [
    { h: 64, f: (y: number) => {
      logo(c, 202.5, y + 29, 34, P, 'center')
      txt(c, `Comprovante de treino ${d.ano}`, 202.5, y + 58, mono(14), { cor: P, al: 'center' })
    } },
    risco,
    linhas([[d.sexo === 'F' ? 'Aluna' : d.sexo === 'M' ? 'Aluno' : 'Nome', nomeCurto(d.nome)], ['Período', `${MES[d.mes_ini - 1].toLowerCase()} a ${MES[d.mes_fim - 1].toLowerCase()}`]]),
    risco,
    linhas(mods(d).map(m => [m.nome, `${m.n}x`])),
    risco,
    { h: 68, f: (y: number) => {
      txt(c, 'TOTAL DE AULAS', A, y + 66, bebas(34), { cor: P })
      txt(c, String(d.aulas), B, y + 66, bebas(92), { cor: P, al: 'right' })
    } },
    risco,
    linhas([['Horas suadas', String(horasDe(d))], ['Semanas seguidas', String(d.semanas)], ['Coaches que te aguentaram', String(d.coaches)], ['Desculpas', 'não constam']]),
    { h: 57, f: (y: number) => {
      ['Não trocamos.', 'Não devolvemos', 'preguiça.'].forEach((s, i) => txt(c, s, A, y + 14 + i * 19, mono(13), { cor: P }))
      const s = `${ordem(d)} DE ${num(d.alunos)}`
      c.font = bebas(30); const w = c.measureText(s).width + 30, k = Math.min(1, 158 / w)
      c.save(); c.translate(B - (w * k) / 2, y + 28); c.rotate((-7 * Math.PI) / 180); c.scale(k, k)
      c.strokeStyle = '#d1096f'; c.lineWidth = 3; c.strokeRect(-w / 2, -23, w, 46)
      txt(c, s, 0, 11, bebas(30), { cor: '#d1096f', al: 'center' }); c.restore()
    } },
  ]
  let y = 30
  const gap = (F - 34 - y - blocos.reduce((t, b) => t + b.h, 0)) / (blocos.length - 1)
  for (const b of blocos) { b.f(y); y += b.h + gap }
}

function cardAnilha(c: Ctx, d: Retrospectiva) {
  c.fillStyle = '#080808'; c.fillRect(0, 0, 405, 720)
  logo(c, 28, 43, 20); txt(c, String(d.ano), 377, 43, bebas(20), { al: 'right', esp: 0.8 })
  txt(c, nomeCurto(d.nome).toUpperCase(), 202.5, 108, bebas(50), { al: 'center', max: 349 })
  anilha(c, d, 202.5, 302, 163, false)
  const st: [string, string][] = [
    [String(horasDe(d)), pl(horasDe(d), 'hora de treino', 'horas de treino')],
    [String(d.semanas), pl(d.semanas, 'semana seguida', 'semanas seguidas')],
    [ordem(d), `entre ${num(d.alunos)} alunos`],
  ]
  st.forEach(([a, b], i) => {
    const x = 28 + 349 * ((i + 0.5) / 3)
    txt(c, a, x, 523, bebas(42), { al: 'center' }); txt(c, b, x, 546, sans(13, 400), { al: 'center', cor: '#b5b5b5' })
  })
  const cores = [ROSA, '#f2f2f2', '#ff9fd2', '#8a8a8a', '#5a5a5a'], ms = mods(d)
  const util = 349 - 3 * (ms.length - 1); let x = 28
  ms.forEach((m, i) => { const w = (util * m.n) / d.aulas; c.fillStyle = cores[i % 5]; c.fillRect(x, 573, w, 8); x += w + 3 })
  x = 28; let y = 604
  ms.forEach((m, i) => {
    c.font = sans(13, 600); const wn = c.measureText(String(m.n)).width
    c.font = sans(13, 400); const w = 14 + c.measureText(m.nome).width + 6 + wn
    if (x + w > 377) { x = 28; y += 22 }
    c.fillStyle = cores[i % 5]; c.fillRect(x, y - 9, 8, 8)
    txt(c, m.nome, x + 14, y, sans(13, 400)); txt(c, String(m.n), x + w - wn, y, sans(13, 600)); x += w + 16
  })
  const frase = d.antes8 * 2 >= d.aulas
    ? `${d.antes8} das ${d.aulas} aulas foram antes das 8h. Sua cama segue sem entender.`
    : `Horário favorito: ${d.horario.replace(/^0/, '').replace(':00', 'h').replace(':', 'h')}.`
  quebra(c, frase, sans(15), 349).forEach((l, i) => txt(c, l, 28, 669 + i * 20, sans(15)))
}

function cardCargas(c: Ctx, d: Retrospectiva) {
  const cg = d.cargas, top = cg[0], max = Math.max(...cg.map(x => x.para))
  c.fillStyle = '#080808'; c.fillRect(0, 0, 405, 720)
  logo(c, 28, 43, 20); txt(c, String(d.ano), 377, 43, bebas(20), { al: 'right', esp: 0.8 })
  txt(c, nomeCurto(d.nome).toUpperCase(), 28, 129, bebas(40), { max: 349 })
  txt(c, ganho(top), 28, 270, bebas(158), { cor: ROSA, max: 349 })
  const frase = `${noExercicio(top.nome)}.${/^cadeira/i.test(top.nome) ? ' A cadeira pediu férias.' : ''}`
  quebra(c, frase, sans(17), 349).forEach((l, i) => txt(c, l, 28, 313 + i * 23, sans(17)))
  cg.forEach((x, i) => {
    const y = 392 + i * 68, [a, b] = deAte(x)
    c.font = bebas(27); const wb = c.measureText(b).width, wa = c.measureText(a).width
    txt(c, x.nome.trim(), 28, y, sans(16), { max: 340 - wa - wb })
    txt(c, b, 377, y, bebas(27), { al: 'right' }); txt(c, a, 377 - wb, y, bebas(27), { al: 'right', cor: '#a8a8a8' })
    const w1 = (346 * x.de) / max, w2 = (346 * (x.para - x.de)) / max
    c.fillStyle = '#5a5a5a'; c.fillRect(28, y + 13, w1, 16)
    c.fillStyle = ROSA; c.fillRect(31 + w1, y + 13, w2, 16)
  })
  txt(c, 'Primeira carga registrada › maior do ano', 28, 690, sans(13, 400), { cor: '#b5b5b5' })
}

// ── Só os dados (fundo transparente) ─────────────────────────────────────────

const M = 14 // respiro para a sombra não ser cortada
function horasSemanas(d: Retrospectiva): [string, string] {
  const h = horasDe(d)
  return [`${h} ${pl(h, 'HORA', 'HORAS')}`, `${d.semanas} ${pl(d.semanas, 'SEMANA SEGUIDA', 'SEMANAS SEGUIDAS')}`]
}

function dadosComprovante(d: Retrospectiva) {
  const ms = mods(d), LH = 23.25, A = M, B = M + 320, y1 = 89, y2 = y1 + 15 + ms.length * LH + 13
  return { w: 348, h: y2 + 85 + 13 + 13 + 3 * LH + M, f: (c: Ctx) => {
    const lin = (y: number, a: string, b: string) => { txt(c, a, A, y, mono(15, 500)); txt(c, b, B, y, mono(15, 500), { al: 'right' }) }
    logo(c, 174, M + 29, 34, '#fff', 'center')
    txt(c, `Comprovante de treino ${d.ano}`, 174, M + 59, mono(15, 500), { al: 'center' })
    tracejado(c, A, B, y1, '#fff', 2)
    ms.forEach((m, i) => lin(y1 + 30 + i * LH, m.nome, `${m.n}x`))
    tracejado(c, A, B, y2, '#fff', 2)
    txt(c, 'TOTAL DE AULAS', A, y2 + 85, bebas(34)); txt(c, String(d.aulas), B, y2 + 85, bebas(92), { al: 'right' })
    const y3 = y2 + 104
    tracejado(c, A, B, y3, '#fff', 2)
    lin(y3 + 27, 'Horas suadas', String(horasDe(d)))
    lin(y3 + 27 + LH, 'Semanas seguidas', String(d.semanas))
    lin(y3 + 27 + 2 * LH, 'Desculpas', 'não constam')
  } }
}

function dadosAnilha(d: Retrospectiva) {
  return { w: 358, h: 428, f: (c: Ctx) => {
    anilha(c, d, 179, M + 165, 163, true)
    const [a, b] = horasSemanas(d)
    c.font = bebas(28); const wa = c.measureText(a).width, t = wa + 24 + c.measureText(b).width
    txt(c, a, 179 - t / 2, 379, bebas(28)); txt(c, b, 179 - t / 2 + wa + 24, 379, bebas(28))
    logo(c, 179, 411, 24, '#fff', 'center')
  } }
}

function dadosCargas(d: Retrospectiva) {
  const [top, ...resto] = d.cargas, y0 = 170 + resto.length * 35
  return { w: 377, h: y0 + 46 + M - 6, f: (c: Ctx) => {
    txt(c, ganho(top), M, M + 117, bebas(158), { cor: ROSA, max: 349 })
    txt(c, `${noExercicio(top.nome)} em ${d.ano}`, M, M + 152, sans(18, 600), { max: 349 })
    resto.forEach((x, i) => {
      const y = 202 + i * 35, s = deAte(x).join('')
      c.font = bebas(29); const w = c.measureText(s).width
      txt(c, x.nome.trim(), M, y, sans(17, 600), { max: 337 - w }); txt(c, s, 363, y, bebas(29), { al: 'right' })
    })
    logo(c, M, y0 + 38, 24)
  } }
}

function dadosResumo(d: Retrospectiva) {
  return { w: 377, h: 262, f: (c: Ctx) => {
    const w = txt(c, String(d.aulas), M, 156, bebas(190))
    txt(c, 'AULAS', M + w + 12, 123, bebas(34)); txt(c, `EM ${d.ano}`, M + w + 12, 156, bebas(34))
    const [a, b] = horasSemanas(d)
    const wa = txt(c, a, M, 199, bebas(30)); txt(c, b, M + wa + 26, 199, bebas(30))
    logo(c, M, 238, 24)
  } }
}

export async function gerarArte(d: Retrospectiva, estilo: Estilo, soDados: boolean): Promise<Blob> {
  await Promise.all([bebas(40), sans(15, 400), sans(15), sans(15, 600), mono(14), mono(14, 500)].map(f => document.fonts.load(f, 'Aã1›ª')))
  const cv = document.createElement('canvas'), c = cv.getContext('2d')!
  if (soDados) {
    const k = 3, a = { comprovante: dadosComprovante, anilha: dadosAnilha, cargas: dadosCargas, resumo: dadosResumo }[estilo](d)
    cv.width = Math.ceil(a.w * k); cv.height = Math.ceil(a.h * k); c.scale(k, k)
    // Sombra leve: mantém o texto branco legível em cima da foto
    c.shadowColor = 'rgba(0,0,0,.55)'; c.shadowBlur = 10 * k; c.shadowOffsetY = k
    a.f(c)
  } else {
    cv.width = 1080; cv.height = 1920; c.scale(1080 / 405, 1080 / 405)
    ;(estilo === 'cargas' ? cardCargas : estilo === 'anilha' ? cardAnilha : cardComprovante)(c, d)
  }
  return new Promise((ok, erro) => cv.toBlob(b => (b ? ok(b) : erro(new Error('imagem vazia'))), 'image/png'))
}
