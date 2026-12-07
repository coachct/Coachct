// RH › saída de coach — só Ricardo e Ju (exigirRH).
//
// POST { acao: 'saida_coach', coach_id, data | null }: grava (ou remove) a data de
// saída do coach. É a mesma coluna que a tela Coaches usa: a grade para no dia
// seguinte e o cron /api/coaches/encerrar-vencidos bloqueia o acesso. O cálculo
// da rescisão (aulas até a saída) continua na tela Coaches.
import { NextRequest, NextResponse } from 'next/server'
import { exigirRH, uuidValido } from '@/lib/rh-docs'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  try {
    const { erro, supabase } = await exigirRH(req)
    if (erro) return erro
    const body = await req.json().catch(() => ({}))

    if (body.acao === 'saida_coach') {
      if (!uuidValido(body.coach_id)) return NextResponse.json({ error: 'Coach inválido' }, { status: 400 })
      const data = body.data === null || body.data === '' ? null : String(body.data)
      if (data !== null && !/^\d{4}-\d{2}-\d{2}$/.test(data)) return NextResponse.json({ error: 'Data inválida' }, { status: 400 })
      const { data: linha, error } = await supabase.from('coaches')
        .update({ data_saida: data }).eq('id', body.coach_id).select('id').maybeSingle()
      if (error || !linha) return NextResponse.json({ error: 'Não foi possível salvar a saída.' }, { status: 500 })
      return NextResponse.json({ ok: true })
    }

    return NextResponse.json({ error: 'Ação desconhecida' }, { status: 400 })
  } catch (e: any) {
    console.error('[rh/pessoas]', e?.message)
    return NextResponse.json({ error: 'Erro ao processar.' }, { status: 500 })
  }
}
