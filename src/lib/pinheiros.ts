// JustClub Pinheiros encerra em 28/11/2026 às 13:00 (horário de São Paulo).
// A partir daí o site e os bots mostram só Just CT e JustClub Vila Olímpia.
// No banco, o job pg_cron 'pinheiros-encerra-2811' desativa a unidade, as aulas,
// os planos de app e a publicação no Wellhub/TotalPass na mesma hora.

export const PINHEIROS_ID = '166a683d-5fe6-4177-8fd6-53deb70b428e'
export const PINHEIROS_FIM = Date.parse('2026-11-28T13:00:00-03:00')

/** Pinheiros ainda aparece no site? (some sozinho às 13h de 28/11, sem deploy) */
export const pinheirosNoSite = (agora: number = Date.now()) => agora < PINHEIROS_FIM

/** Regra dos bots depois do encerramento. Vazia antes, então não precisa tirar à mão. */
export function avisoPinheirosEncerradaBot(): string {
  if (pinheirosNoSite()) return ''
  return `

# JUSTCLUB PINHEIROS NÃO OPERA MAIS (REGRA, vale acima das outras)
Desde 28/11/2026 a JustClub Pinheiros não está mais ativa. As unidades em funcionamento são só a JUST CT (Rua Fiandeiras, 392 — Itaim Bibi) e a JUSTCLUB VILA OLÍMPIA (Av. Dr. Cardoso de Melo, 1337). Ignore qualquer menção a Pinheiros nas regras acima: NÃO ofereça horários, grade, reservas, endereço nem planos de Pinheiros.
UNIDADES E COMO AGENDAR (vale ACIMA das regras acima): hoje só existem DUAS unidades — o JUST CT (musculação livre + Coach CT personal, em Itaim) e o JUSTCLUB (as aulas coletivas: Lift, Lift for Girls, Running + Funcional e Running & Hybrid). Refira-se a elas SÓ como "Just CT" e "JustClub" (ou "o Club"); NÃO liste "Vila Olímpia e Pinheiros" nem distinga o Club por bairro, e NÃO ofereça/pergunte "qual unidade: Vila Olímpia ou Pinheiros". Quando alguém (ainda mais cliente NOVO) perguntar COMO AGENDAR/RESERVAR uma aula do Club, a resposta é UMA, direta: é pelo nosso site 👉 https://www.justclubct.com.br/aulas. É PROIBIDO explicar o antigo "em uma unidade é pelo site, na outra é pelos apps" — isso acabou com o fim de Pinheiros; sempre oriente o site. (Coach CT e musculação livre são do Just CT.)
Se perguntarem sobre Pinheiros ou a grade de lá, responda que a unidade de Pinheiros não se encontra mais ativa e que temos o CT e a Vila Olímpia para atendê-los. Se a pessoa quiser os horários das aulas, mande a grade da Vila Olímpia: https://www.justclubct.com.br/aulas?unidade=05eeab3e-5eae-4140-bc3a-1c1d56ac95be
TOM: informe de forma DIRETA e CURTA — é só o fato + a Vila Olímpia, e ENCERRA. NÃO lamente ("que pena", "poxa", "sentimos muito", "infelizmente"), NÃO concorde com reclamação nem valide frustração ("você tem razão", "entendo o seu lado", "é chato mesmo"), NÃO peça desculpas e NÃO se estenda explicando motivos do encerramento. Informar e ponto.`
}

// TRAVA DETERMINÍSTICA (piso de 100%): depois do encerramento, o modelo às vezes IGNORA
// a regra acima e afirma que Pinheiros "segue funcionando normalmente" (o prompt ainda lista
// Pinheiros como unidade em vários lugares). Isso é desinformação grave. Então, passado o
// encerramento, se a resposta MENCIONA Pinheiros SEM dizer que fechou, troca pela copy certa.
// Antes do encerramento não mexe em nada. Idempotente: a própria COPY casa com RE_FECHADA.
const COPY_PINHEIROS_ENCERRADA =
  'A unidade de Pinheiros não está mais ativa. Seguimos com o Just CT (Itaim Bibi) e o JustClub Vila Olímpia 😊 Pra ver os horários das aulas, a grade da Vila Olímpia está aqui 👉 https://www.justclubct.com.br/aulas?unidade=05eeab3e-5eae-4140-bc3a-1c1d56ac95be'
const RE_PINHEIROS = /pinheiros/i
// A resposta já trata Pinheiros como FECHADA? (aí deixa passar)
const RE_PINHEIROS_FECHADA = /n[ãa]o\s+(est[áa]|se\s+encontra|opera|funciona|existe|tem|atende|roda)\s+mais|n[ãa]o\s+est[áa]\s+mais\s+ativ|deixou\s+de\s+(operar|funcionar|existir)|encerr|fechou|fechad|inativ|desativ|n[ãa]o\s+temos\s+mais|n[ãa]o\s+opera\b|saiu\s+de\s+opera/i
export function semPinheirosAtiva(texto: string): string {
  if (pinheirosNoSite()) return texto
  const t = String(texto || '')
  if (!RE_PINHEIROS.test(t)) return t
  if (RE_PINHEIROS_FECHADA.test(t)) return t
  return COPY_PINHEIROS_ENCERRADA
}

// CURTO-CIRCUITO (pré-modelo) do assunto FECHAMENTO DE PINHEIROS. Decisão do Ricardo (28/11):
// a informação é só "a unidade não funciona mais, temos a Vila Olímpia" — NUNCA prometer que a
// equipe responde, NUNCA dar motivo/data. E se a pessoa INSISTIR depois de já ter recebido a
// informação (por que fechou, quando, não avisaram, reclamação), NÃO responder mais (silêncio).
// Retorna: a COPY (1ª pergunta sobre Pinheiros) | '' (insistência → silêncio) | null (não é o assunto).
const RE_INSISTE_PINHEIROS = /o que aconteceu|que aconteceu|o que houve|quando\b|por\s*qu[êe]|porqu[êe]|\bpq\b|avisar|avisaram|absurd|como assim|s[ée]rio\b|inacredit|rid[íi]cul|revolt|vai voltar|voltar[áa]|reabr|cad[êe]|pq que|nao avisaram/i
// A mensagem é sobre OUTRO assunto concreto (não a reclamação do fechamento)? Se sim, o curto-
// circuito de Pinheiros NÃO age — deixa o modelo responder normalmente (ele já tem a regra do
// encerramento no prompt, e semPinheirosAtiva protege a saída). Isso evita o silêncio pegar
// perguntas reais só porque têm "pq/porque/quando" (caso real 02/12: cliente perguntou de
// cartão/Wellhub depois de já ter ouvido do fechamento e o bot ficou MUDO).
const RE_OUTRO_ASSUNTO_PINHEIROS = /agend|wellhub|gympass|totalpass|total\s*pass|classpass|class\s*pass|cart[ãa]o|cobran|duplicad|\bplano|reserv|\baula|hor[áa]rio|pre[çc]o|\bvalor|cancel|check[\s-]?in|\blink|hybrid|h[íi]brid|running|\blift|muscula|coach|cr[ée]dito|pagar|pagamento|\bpix\b|boleto|senha|acesso|login|\bapp\b/i
export function respostaPinheirosEncerrada(
  mensagem: string,
  historico: { role: string; content: string }[] = [],
): string | null {
  if (pinheirosNoSite()) return null
  const m = String(mensagem || '')
  // Outro assunto concreto (mesmo citando Pinheiros de passagem) → não silencia nem força copy;
  // deixa o modelo responder. Só o fechamento "puro" (reclamação/insistência) passa adiante.
  if (RE_OUTRO_ASSUNTO_PINHEIROS.test(m)) return null
  const mencionaPinheiros = RE_PINHEIROS.test(m)
  // Já demos a informação do encerramento NESTA conversa?
  const jaRespondido = (historico || []).some(
    (h) => h.role === 'assistant' && RE_PINHEIROS.test(h.content) && RE_PINHEIROS_FECHADA.test(h.content),
  )
  // Insistência depois de já informado → silêncio (não responde mais).
  if (jaRespondido && (mencionaPinheiros || RE_INSISTE_PINHEIROS.test(m))) return ''
  // Primeira pergunta que cita Pinheiros → informação padrão, direta.
  if (mencionaPinheiros) return COPY_PINHEIROS_ENCERRADA
  return null
}
