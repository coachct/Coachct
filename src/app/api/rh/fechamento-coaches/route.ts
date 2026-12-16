// Tela "Fechamento dos coaches" — só Ricardo e Ju.
// GET                                   → rascunhos (mais recentes) com itens
// POST { acao:'validar', itemIds }      → lança no Contas a Pagar
// POST { acao:'excluir'|'incluir', itemId }
// POST { acao:'recalcular', fechamentoId } → refaz o rascunho (só se nada foi validado)
import { NextRequest, NextResponse } from 'next/server'
import { exigirRH } from '@/lib/rh-docs'
import { btgDb } from '@/lib/btg'
import { calcularFechamento, validarItens } from '@/lib/fechamento-coaches'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'
export const maxDuration = 300

export async function GET(req: NextRequest) {
  const { erro } = await exigirRH(req)
  if (erro) return erro
  const sb = btgDb()
  const { data: fechs, error } = await sb.from('coach_fechamentos').select('*')
    .order('periodo_fim', { ascending: false }).order('tipo').limit(6)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const ids = (fechs || []).map((f: any) => f.id)
  const { data: itens } = ids.length
    ? await sb.from('coach_fechamento_itens').select('*, coaches(nome)').in('fechamento_id', ids)
    : { data: [] as any[] }
  const despIds = (itens || []).map((i: any) => i.despesa_id).filter(Boolean)
  const { data: desps } = despIds.length
    ? await sb.from('despesas').select('id, pago').in('id', despIds)
    : { data: [] as any[] }
  const pago = new Map((desps || []).map((d: any) => [d.id, d.pago]))
  return NextResponse.json({
    fechamentos: (fechs || []).map((f: any) => ({
      ...f,
      itens: (itens || []).filter((i: any) => i.fechamento_id === f.id)
        .map((i: any) => ({ ...i, coach_nome: i.coaches?.nome || '—', coaches: undefined, pago: i.despesa_id ? !!pago.get(i.despesa_id) : false }))
        .sort((a: any, b: any) => Number(b.valor_total) - Number(a.valor_total)),
    })),
  })
}

export async function POST(req: NextRequest) {
  const { erro, userId } = await exigirRH(req)
  if (erro) return erro
  const sb = btgDb()
  const body = await req.json().catch(() => ({}))
  const acao = body?.acao
  try {
    if (acao === 'validar') {
      const ids: string[] = Array.isArray(body.itemIds) ? body.itemIds.filter((x: unknown) => typeof x === 'string') : []
      if (!ids.length) return NextResponse.json({ error: 'Nenhum coach selecionado.' }, { status: 400 })
      return NextResponse.json(await validarItens(sb, ids, userId))
    }
    if (acao === 'excluir' || acao === 'incluir') {
      const de = acao === 'excluir' ? 'pendente' : 'excluido'
      const para = acao === 'excluir' ? 'excluido' : 'pendente'
      const { error } = await sb.from('coach_fechamento_itens').update({ status: para }).eq('id', body.itemId).eq('status', de)
      if (error) throw new Error(error.message)
      // reabre o rascunho se voltou a ter pendente
      if (acao === 'incluir') {
        const { data: it } = await sb.from('coach_fechamento_itens').select('fechamento_id').eq('id', body.itemId).maybeSingle()
        if (it) await sb.from('coach_fechamentos').update({ status: 'rascunho', validado_em: null, validado_por: null }).eq('id', it.fechamento_id)
      }
      return NextResponse.json({ ok: true })
    }
    if (acao === 'recalcular') {
      const { data: f } = await sb.from('coach_fechamentos').select('*').eq('id', body.fechamentoId).maybeSingle()
      if (!f) return NextResponse.json({ error: 'Fechamento não encontrado.' }, { status: 404 })
      const { count } = await sb.from('coach_fechamento_itens').select('id', { count: 'exact', head: true })
        .eq('fechamento_id', f.id).eq('status', 'validado')
      if (count) return NextResponse.json({ error: 'Já tem coach validado neste fechamento; não dá para recalcular.' }, { status: 400 })
      const itens = await calcularFechamento(sb, f.tipo, f.periodo_inicio, f.periodo_fim)
      await sb.from('coach_fechamento_itens').delete().eq('fechamento_id', f.id)
      if (itens.length) {
        const { error } = await sb.from('coach_fechamento_itens').insert(itens.map(({ coach_nome, ...i }: any) => ({ ...i, fechamento_id: f.id })))
        if (error) throw new Error(error.message)
      }
      await sb.from('coach_fechamentos').update({ gerado_em: new Date().toISOString(), status: 'rascunho' }).eq('id', f.id)
      return NextResponse.json({ ok: true, itens: itens.length })
    }
    return NextResponse.json({ error: 'Ação inválida.' }, { status: 400 })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'erro' }, { status: 500 })
  }
}
