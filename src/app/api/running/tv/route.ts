// POST /api/running/tv  { pin }
// TV da sala de Running (Vila Olímpia) nas aulas de Running + Funcional, entrada pelo PIN dos coaches.
// Devolve as aulas de Running + Funcional de hoje (com reservas) e o treino programado para hoje.
import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/api-admin'
import { hojeSP } from '@/lib/tempo'
import { conferirPin } from '@/lib/playlist'
import { UNIDADE_VO } from '@/lib/hibrido'
import { carregarTreinoRF } from '@/lib/running-tv'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    const sb = supabaseAdmin()
    const erroPin = await conferirPin(sb, body?.pin)
    if (erroPin) return NextResponse.json({ error: erroPin }, { status: 401 })
    const hoje = hojeSP()

    const { data: prog } = await sb
      .from('running_tv_programacao')
      .select('treino_id')
      .eq('data', hoje)
      .eq('unidade_id', UNIDADE_VO)
      .maybeSingle()
    const treino = prog?.treino_id ? await carregarTreinoRF(sb, prog.treino_id) : null

    const { data: ocs } = await sb
      .from('club_ocorrencias')
      .select('id, status, club_aulas!inner(horario, tipo, unidade_id), club_reservas(status)')
      .eq('data', hoje)
      .neq('status', 'cancelada')
      .eq('club_aulas.tipo', 'running_funcional')
      .eq('club_aulas.unidade_id', UNIDADE_VO)
    const aulas = (ocs || [])
      .map((o: any) => ({
        id: o.id,
        horario: String(o.club_aulas.horario).slice(0, 5),
        reservas: (o.club_reservas || []).filter((r: any) => r.status === 'reservado' || r.status === 'presente').length,
      }))
      .sort((a: any, b: any) => a.horario.localeCompare(b.horario))

    return NextResponse.json({ data: hoje, aulas, treino })
  } catch (err: any) {
    console.error('Erro em POST /api/running/tv:', err)
    return NextResponse.json({ error: 'Erro inesperado' }, { status: 500 })
  }
}
