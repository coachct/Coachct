import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { Coach, CoachMetrics } from '@/types'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function fmt(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value)
}

export function fmtDec(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
  }).format(value)
}

export function fmtCPF(cpf: string): string {
  const n = cpf.replace(/\D/g, '')
  return n.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
}

export function maskCPF(cpf: string): string {
  const clean = cpf.replace(/\D/g, '')
  return `***.${clean.slice(3, 6)}.${clean.slice(6, 9)}-**`
}

export function calcCoachMetrics(
  coach: Coach,
  aulasMes: number,
  slotsDisponiveis: number
): CoachMetrics {
  const custoFixo = coach.salario_fixo
  const custoVariavel = coach.adicional_por_aula * aulasMes
  const custoTotal = custoFixo + custoVariavel
  const faturamento = coach.valor_cliente_aula * aulasMes
  const margem = faturamento - custoTotal
  const margemPct = faturamento > 0 ? (margem / faturamento) * 100 : 0
  const margemUnit = coach.valor_cliente_aula - coach.adicional_por_aula
  const breakevenAulas = margemUnit > 0 ? Math.ceil(custoFixo / margemUnit) : Infinity
  const ocupacaoPct = slotsDisponiveis > 0 ? Math.round((aulasMes / slotsDisponiveis) * 100) : 0

  return {
    coach,
    aulas_mes: aulasMes,
    slots_disponiveis: slotsDisponiveis,
    ocupacao_pct: ocupacaoPct,
    custo_fixo: custoFixo,
    custo_variavel: custoVariavel,
    custo_total: custoTotal,
    faturamento,
    margem,
    margem_pct: margemPct,
    breakeven_aulas: breakevenAulas,
    breakeven_atingido: aulasMes >= breakevenAulas,
  }
}

export function perfLabel(ocupacaoPct: number): { txt: string; color: string } {
  if (ocupacaoPct >= 65) return { txt: 'Ótimo', color: 'green' }
  if (ocupacaoPct >= 44) return { txt: 'Médio', color: 'amber' }
  return { txt: 'Baixo', color: 'red' }
}

// Travas de regra levantadas pelos triggers do banco, já com o texto pronto em
// português depois do prefixo técnico:
//   APP_1_POR_DIA        — um treino por dia por app (Wellhub/TotalPass)
//   TETO_MES_APP         — acabou o saldo do app (Wellhub/TotalPass) no mês da aula
//   ILIMITADO_1_POR_AULA — plano ilimitado vale uma posição por aula
//   ILIMITADO_FIM_PLANO  — crédito do ilimitado não paga aula depois do fim do plano
// Aqui só tiramos o prefixo pra mostrar pro aluno.
// Janela preferencial das aulas inaugurais do Running & Hybrid de 29/11 (texto do Ricardo).
export const MSG_PREFERENCIA_FREQUENTES = 'Ops, somente clientes Just frequentes, possuem preferencia de agendamento até dia 26/11 às 12:00. Após isso, todos conseguem agendar livremente.'
// Running & Hybrid de 25/12/2026, só Treino Avulso (texto do Ricardo, 23/12). Mesmo texto em club_preferencia_msg.
export const MSG_QUEIMA_CEIA = 'Treino especial Queima-ceia, reservas somente com Treino Avulso.'
// Produto "Treino Avulso": o botão Comprar desse aviso abre o checkout já com ele.
export const TREINO_AVULSO_PRODUTO_ID = '1941646d-98bf-45a1-a27b-7cce1c5243ae'
// Aula com club_ocorrencias.sem_cancelamento (ex.: Hybrid 25/12): modal antes de reservar e aviso no Cancelar.
export const TEXTO_SEM_CANCELAMENTO = 'Esse treino não permite cancelamento, só confirme sua reserva quando tiver 100% de certeza do comparecimento. uma vez reservada, não é possível cancelar, em nenhum prazo — mesmo reservando com dias de antecedência. Se não comparecer, o crédito será consumido.'
const TRAVAS_NEGOCIO: Record<string, string> = {
  APP_1_POR_DIA: 'Você já tem um treino nesse dia com esse app. Cada app permite apenas um treino por dia, em qualquer unidade.',
  TETO_MES_APP: 'Você não tem saldo nesse plano para reservar essa aula.',
  CT_1_POR_DIA: 'Você já tem um treino agendado no Coach CT nesse dia. É permitido apenas um agendamento por dia.',
  CT_DIA_NAO_ABERTO: 'Esse dia ainda não abriu para agendamento.',
  CT_HORARIO_LOTADO: 'Esse horário acabou de lotar. Escolha outro horário ou entre na fila de espera.',
  ILIMITADO_1_POR_AULA: 'O plano ilimitado vale só para o titular — uma posição por aula.',
  ILIMITADO_FIM_PLANO: 'Esta aula é depois do fim do seu plano ilimitado.',
  PREFERENCIA_FREQUENTES: MSG_PREFERENCIA_FREQUENTES,
  PREFERENCIA_FECHADA: 'Em breve',
  PREFERENCIA_AVULSO: 'Por enquanto esta aula é exclusiva para reservas com o produto "Treino Avulso".',
  SEM_CANCELAMENTO: 'Esta aula não tem cancelamento nem troca, em nenhum prazo. Se não comparecer, o treino é perdido.',
  AGENDAMENTO_CT_BLOQUEADO: 'Notamos que você não tem comparecido aos treinos, o que está ocasionando coaches sem atendimentos em horários que temos alunos querendo agendamentos. Favor entrar em contato com a equipe via whatsapp para liberarmos novamente os seus agendamentos.',
}
export function mensagemTravaApp(error: any): string | null {
  const m = String(error?.message || '')
  const prefixo = Object.keys(TRAVAS_NEGOCIO).find(p => m.includes(p))
  if (!prefixo) return null
  const t = (m.split(prefixo + ':')[1] || '').trim()
  if (!t) return TRAVAS_NEGOCIO[prefixo]
  return t.charAt(0).toUpperCase() + t.slice(1)
}

export const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

export const HORARIOS = [
  '05:30','06:00','06:30','07:00','07:30','08:00','08:30',
  '09:00','09:30','10:00','10:30','11:00','11:30','12:00',
  '12:30','13:00','13:30','14:00','14:30','15:00','15:30',
  '16:00','16:30','17:00','17:30','18:00','18:30','19:00',
  '19:30','20:00'
]
