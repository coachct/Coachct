// Pendências do RH — só Ricardo e Ju (exigirRH).
// GET  → { itens, cientes }: itens = pendências ativas; cientes = as marcadas "ciente"
//        (somem do painel e do card do dashboard, mas ficam listadas para desfazer).
// POST { chave, titulo?, ciente: boolean } → marca/desmarca ciente (16/12/2026).
import { NextRequest, NextResponse } from 'next/server'
import { exigirRH } from '@/lib/rh-docs'
import { calcularPendencias, PODE_CIENTE } from '@/lib/rh-pendencias'
import { pendenciasContabilidade } from '@/lib/contabilidade-conciliar'
import { DONO_USER_ID } from '@/lib/dono'
import { pendenciasFinanceiro } from '@/lib/financeiro-pendencias'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
// Sem isso o Next guarda no Data Cache as consultas do supabase-js (fetch) e a lista
// fica velha mesmo com o banco certo — 16/12: coaches trocados p/ professor seguiam aqui.
export const fetchCache = 'force-no-store'

const SEM_CACHE = { 'Cache-Control': 'no-store, max-age=0' }

export async function GET(req: NextRequest) {
  try {
    const { erro, supabase, userId } = await exigirRH(req)
    if (erro) return erro
    const todos = await calcularPendencias(supabase)
    // Contas da contabilidade (Zen) ainda não lançadas: só no login do Ricardo (pedido dele, 16/12).
    if (userId === DONO_USER_ID) todos.push(...(await pendenciasContabilidade(supabase).catch(() => [])))
    // Contas do dia, vencidas sem baixa e o que está no BTG: também só para o Ricardo (21/12).
    if (userId === DONO_USER_ID) {
      todos.push(...(await pendenciasFinanceiro(supabase).catch((e) => { console.error('[financeiro]', e?.message); return [] })))
    }

    const { data: marcadas, error } = await supabase.from('rh_pendencias_ciente').select('chave')
    if (error) throw new Error(error.message)
    const ciente = new Set((marcadas || []).map((m: any) => m.chave))
    const itens = todos.filter((i) => !ciente.has(i.chave))
    const cientes = todos.filter((i) => ciente.has(i.chave))
    return NextResponse.json({ itens, cientes }, { headers: SEM_CACHE })
  } catch (e: any) {
    console.error('[rh/pendencias]', e?.message)
    return NextResponse.json({ error: 'Não foi possível calcular as pendências.' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const { erro, supabase, userId } = await exigirRH(req)
    if (erro) return erro
    const body = await req.json().catch(() => ({}))
    const chave = String(body.chave || '').slice(0, 300)
    if (!chave || !PODE_CIENTE.some((p) => chave.startsWith(p))) {
      return NextResponse.json({ error: 'Essa pendência não aceita ciente.' }, { status: 400 })
    }
    const r = body.ciente === false
      ? await supabase.from('rh_pendencias_ciente').delete().eq('chave', chave)
      : await supabase.from('rh_pendencias_ciente').upsert({
          chave, titulo: String(body.titulo || '').slice(0, 300) || null, ciente_por: userId, ciente_em: new Date().toISOString(),
        })
    if (r.error) throw new Error(r.error.message)
    return NextResponse.json({ ok: true }, { headers: SEM_CACHE })
  } catch (e: any) {
    console.error('[rh/pendencias POST]', e?.message)
    return NextResponse.json({ error: 'Não foi possível salvar.' }, { status: 500 })
  }
}
