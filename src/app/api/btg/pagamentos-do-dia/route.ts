// Tela "Pagamentos do dia". Só Ricardo e Ju.
// GET  ?data=YYYY-MM-DD&atrasadas=1 → despesas em aberto com Pix e status de envio
// POST { despesaIds, acao: 'conferir' } → consulta os boletos no BTG (só leitura, não envia)
// POST { despesaIds: string[] }      → envia ao BTG (aguarda aprovação no app do BTG)
import { NextRequest, NextResponse } from 'next/server'
import { exigirRH } from '@/lib/rh-docs'
import { ambienteBTG, btgDb, statusBTG } from '@/lib/btg'
import { conferirBoletos, enviarLote, hojeSP, listarPagamentos } from '@/lib/btg-pagamentos'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'
export const maxDuration = 60

export async function GET(req: NextRequest) {
  const { erro } = await exigirRH(req)
  if (erro) return erro
  const data = req.nextUrl.searchParams.get('data') || hojeSP()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return NextResponse.json({ error: 'Data inválida.' }, { status: 400 })
  const atrasadas = req.nextUrl.searchParams.get('atrasadas') === '1'
  try {
    const supabase = btgDb()
    const [linhas, btg] = await Promise.all([listarPagamentos(supabase, data, { atrasadas }), statusBTG(supabase)])
    // Campos internos (nome do titular e documento) não saem do servidor.
    const limpas = linhas.map(({ _titularNome, _documento, ...l }) => l)
    return NextResponse.json({ data, hoje: hojeSP(), ambiente: ambienteBTG(), btgConectado: btg.conectado, linhas: limpas })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'erro' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const { erro, userId } = await exigirRH(req)
  if (erro) return erro
  const body = await req.json().catch(() => ({}))
  const ids: string[] = Array.isArray(body?.despesaIds) ? body.despesaIds.filter((x: unknown) => typeof x === 'string') : []
  if (!ids.length) return NextResponse.json({ error: 'Nenhum pagamento selecionado.' }, { status: 400 })
  if (ids.length > 200) return NextResponse.json({ error: 'Máximo de 200 por vez.' }, { status: 400 })
  try {
    const supabase = btgDb()
    const st = await statusBTG(supabase)
    if (!st.conectado) return NextResponse.json({ error: 'BTG não conectado.' }, { status: 400 })
    if (body?.acao === 'conferir') {
      const conf = await conferirBoletos(supabase, await listarPagamentos(supabase, hojeSP(), { ids }))
      return NextResponse.json({ boletos: Object.fromEntries(conf) })
    }
    return NextResponse.json(await enviarLote(supabase, ids, userId!))
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'erro' }, { status: 500 })
  }
}
