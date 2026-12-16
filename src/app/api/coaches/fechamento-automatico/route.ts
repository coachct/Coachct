// Cron diário do fechamento dos coaches (ver src/lib/fechamento-coaches.ts).
// Roda todo dia; gera o RASCUNHO do último período fechado se ainda não existir:
// Club a partir do dia 16 (ciclo 16→15), CT a partir do dia 1º (mês anterior).
// Não lança nada no Contas a Pagar — isso só acontece no "Validar" da tela.
import { NextRequest, NextResponse } from 'next/server'
import { btgDb } from '@/lib/btg'
import { gerarFechamento, hojeSP, periodoFechado, type TipoFechamento } from '@/lib/fechamento-coaches'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'
export const maxDuration = 300

const CRON_SECRET = process.env.CRON_SECRET || ''
// A automação começou em 16/12/2026: períodos que terminaram antes disso já foram
// fechados à mão (CT de novembro) e não ganham rascunho.
const PRIMEIRO_FIM = '2026-12-15'

export async function GET(req: NextRequest) {
  const auth = req.headers.get('authorization') || ''
  if (CRON_SECRET && auth !== `Bearer ${CRON_SECRET}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const sb = btgDb()
  const hoje = hojeSP()
  const out: any[] = []
  for (const tipo of ['club', 'ct'] as TipoFechamento[]) {
    const p = periodoFechado(tipo, hoje)
    if (p.fim < PRIMEIRO_FIM) { out.push({ tipo, fim: p.fim, pulado: 'antes do início da automação' }); continue }
    try {
      out.push(await gerarFechamento(sb, tipo, hoje))
    } catch (e) {
      out.push({ tipo, erro: e instanceof Error ? e.message : 'erro' })
    }
  }
  return NextResponse.json({ hoje, resultado: out })
}
