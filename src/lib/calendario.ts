// Calendário do celular: monta o evento de uma reserva (Club ou Coach CT).
// Usado pelo feed que o iPhone assina e pelo link do Google Agenda no Android.
import { enderecoUnidade } from '@/lib/email/templates'

export type TreinoCalendario = {
  id: string
  tipo: 'club' | 'ct'
  data: string            // AAAA-MM-DD
  horario: string         // HH:MM
  titulo: string
  unidadeNome: string
  unidadeEndereco?: string | null
  duracaoMin: number | null // null = sem duração definida: evento só com o início
}

const MODALIDADE: Record<string, string> = {
  lift: 'Lift',
  lift_for_girls: 'Lift for Girls',
  running_funcional: 'Running + Funcional',
  treino_hibrido: 'Running & Hybrid',
}

export function tituloAula(tipo?: string | null): string {
  return (tipo && MODALIDADE[tipo]) || 'Aula'
}

const tituloEvento = (t: TreinoCalendario) => `${t.titulo} · ${t.unidadeNome}`
const localEvento = (t: TreinoCalendario) => enderecoUnidade(t.unidadeNome, t.unidadeEndereco)

// São Paulo é UTC-3 fixo (sem horário de verão desde 2019).
function utcCompacto(d: Date): string {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
}
function inicioFim(t: TreinoCalendario): { inicio: string; fim: string } {
  const ini = new Date(`${t.data}T${t.horario}:00-03:00`)
  return {
    inicio: utcCompacto(ini),
    fim: utcCompacto(new Date(ini.getTime() + (t.duracaoMin || 0) * 60000)),
  }
}

export function linkGoogleAgenda(t: TreinoCalendario): string {
  const { inicio, fim } = inicioFim(t)
  const p = new URLSearchParams({
    action: 'TEMPLATE', text: tituloEvento(t), dates: `${inicio}/${fim}`,
    ctz: 'America/Sao_Paulo', location: localEvento(t),
  })
  return `https://calendar.google.com/calendar/render?${p}`
}

const escapar = (s: string) =>
  s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')

// RFC 5545: linha com no máximo 75 bytes; a continuação começa com espaço.
function dobrar(linha: string): string {
  const enc = new TextEncoder()
  const partes: string[] = []
  let atual = '', bytes = 0
  for (const c of Array.from(linha)) {
    const n = enc.encode(c).length
    if (bytes + n > 74) { partes.push(atual); atual = ''; bytes = 0 }
    atual += c; bytes += n
  }
  partes.push(atual)
  return partes.join('\r\n ')
}

export function gerarIcs(treinos: TreinoCalendario[], agora = new Date()): string {
  const linhas = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Just Club & CT//Treinos//PT-BR',
    'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapar('Just Club & CT')}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H',
  ]
  for (const t of treinos) {
    const { inicio, fim } = inicioFim(t)
    linhas.push('BEGIN:VEVENT', `UID:${t.tipo}-${t.id}@justclubct.com.br`,
      `DTSTAMP:${utcCompacto(agora)}`, `DTSTART:${inicio}`)
    if (t.duracaoMin) linhas.push(`DTEND:${fim}`)
    linhas.push(`SUMMARY:${escapar(tituloEvento(t))}`)
    const local = localEvento(t)
    if (local) linhas.push(`LOCATION:${escapar(local)}`)
    linhas.push('END:VEVENT')
  }
  linhas.push('END:VCALENDAR')
  return linhas.map(dobrar).join('\r\n') + '\r\n'
}
