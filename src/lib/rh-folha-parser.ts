// Lê o texto da "Relação de Cálculo" (folha de pagamento) que a contabilidade
// manda em PDF. Sem dependência do projeto, para poder ser testado sozinho.
//
// O relatório tem um bloco por funcionário:
//   Func:<código><NOME>Adm<data>Dem<data?>Dep.IR:...
//   Cargo:<cargo>C.H.M: ...Salário:<valor>Cbo:...Situação:<situação>
//   ...verbas...
//   Proventos:<v>Vantagens:<v>Descontos:<v>Líquido:<v>
// e, no fim, "Total Empresa" com o líquido geral e a quantidade de funcionários —
// usados aqui para conferir se a leitura bateu.

export type LinhaFolha = {
  codigo: string
  nome: string
  cargo: string
  filial: string | null
  admissao: string | null
  demissao: string | null
  situacao: string
  salario_base: number
  proventos: number
  descontos: number
  liquido: number
  // Rescisão: o relatório zera o líquido e mostra o valor pago em "Desconto Líquido Rescisão".
  liquido_rescisao: number | null
  pro_labore: boolean
}

export type FolhaLida = {
  competencia: string | null // AAAA-MM-01
  linhas: LinhaFolha[]
  total_liquido: number | null
  total_funcionarios: number | null
  guias: { fgts_guia_mensal: number | null; inss: number | null; sindical: number | null }
  // true quando a soma dos líquidos e a contagem batem com o "Total Empresa" do arquivo
  conferido: boolean
}

const VALOR = '\\d{1,3}(?:\\.\\d{3})*,\\d{2}'

function num(s: string): number {
  return Number(s.replace(/\./g, '').replace(',', '.'))
}
function dataIso(s: string | undefined): string | null {
  if (!s) return null
  const [d, m, a] = s.split('/')
  return `${a}-${m}-${d}`
}
function nomeBonito(s: string): string {
  const minusculas = new Set(['de', 'da', 'do', 'das', 'dos', 'e'])
  return s.trim().toLowerCase().split(/\s+/)
    .map((p, i) => (i > 0 && minusculas.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(' ')
}

export function parseFolha(texto: string): FolhaLida {
  const linhasTxt = texto.split(/\r?\n/).map((l) => l.trim())
  const out: FolhaLida = {
    competencia: null, linhas: [], total_liquido: null, total_funcionarios: null,
    guias: { fgts_guia_mensal: null, inss: null, sindical: null }, conferido: false,
  }
  const vistos = new Set<string>()
  let filial: string | null = null
  let atual: LinhaFolha | null = null
  let emTotalEmpresa = false

  for (const l of linhasTxt) {
    if (!out.competencia) {
      const m = l.match(/Período:\s*\d{2}\/(\d{2})\/(\d{4})\s*a/)
      if (m) out.competencia = `${m[2]}-${m[1]}-01`
    }

    const mFil = l.match(/^Filial:\s*(\d{4})\s*-/)
    if (mFil) filial = mFil[1]

    if (/^Total Empresa:/.test(l)) { emTotalEmpresa = true; atual = null; continue }

    const mFunc = l.match(/^Func:(\d+)(\D.*?)Adm(\d{2}\/\d{2}\/\d{4})Dem(\d{2}\/\d{2}\/\d{4})?Dep\.IR/)
    if (mFunc) {
      atual = {
        codigo: mFunc[1], nome: nomeBonito(mFunc[2]), cargo: '', filial,
        admissao: dataIso(mFunc[3]), demissao: dataIso(mFunc[4]), situacao: '',
        salario_base: 0, proventos: 0, descontos: 0, liquido: 0, liquido_rescisao: null, pro_labore: false,
      }
      continue
    }

    const mTot = l.match(new RegExp(`^Proventos:(${VALOR})Vantagens:(${VALOR})Descontos:(${VALOR})Líquido:(${VALOR})`))

    if (atual) {
      const mCargo = l.match(new RegExp(`^Cargo:(.*?)C\\.H\\.M:.*?Salário:(${VALOR})Cbo:.*?Situação:(.*)$`))
      if (mCargo) {
        atual.cargo = nomeBonito(mCargo[1])
        atual.salario_base = num(mCargo[2])
        atual.situacao = mCargo[3].trim()
        continue
      }
      const mResc = l.match(new RegExp(`Desconto Líquido Rescisão(${VALOR})`))
      if (mResc) atual.liquido_rescisao = num(mResc[1])
      if (/\d{2,5}Pro-Labore/.test(l)) atual.pro_labore = true
      if (mTot) {
        atual.proventos = num(mTot[1]); atual.descontos = num(mTot[3]); atual.liquido = num(mTot[4])
        if (!vistos.has(atual.codigo)) { vistos.add(atual.codigo); out.linhas.push(atual) }
        atual = null
      }
      continue
    }

    if (emTotalEmpresa) {
      if (mTot && out.total_liquido === null) out.total_liquido = num(mTot[4])
      const mQtd = l.match(/Total Funcionários(\d+)$/)
      if (mQtd && out.total_funcionarios === null) { out.total_funcionarios = Number(mQtd[1]); emTotalEmpresa = false }
    }

    const mFgts = l.match(new RegExp(`^Total Guia Mensal(${VALOR})`))
    if (mFgts) out.guias.fgts_guia_mensal = num(mFgts[1])
    const mInss = l.match(new RegExp(`^Total EMPRESA:\\s*\\d{2}\\.\\d{3}\\.\\d{3}/\\d{4}-\\d{2}(${VALOR})`))
    if (mInss) out.guias.inss = num(mInss[1])
    if (/^Total Descontos Sindicais/.test(l)) {
      const mS = l.match(new RegExp(`(\\d{1,3},\\d{2}|${VALOR})$`))
      if (mS) out.guias.sindical = num(mS[1])
    }
  }

  const soma = Math.round(out.linhas.reduce((s, x) => s + x.liquido, 0) * 100) / 100
  out.conferido =
    out.linhas.length > 0 &&
    out.total_liquido !== null && Math.abs(soma - out.total_liquido) < 0.005 &&
    out.total_funcionarios === out.linhas.length
  return out
}
