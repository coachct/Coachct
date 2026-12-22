import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { gerarIcs, tituloAula, type TreinoCalendario } from '@/lib/calendario'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'

const DIAS_PASSADOS = 60

/**
 * Agenda que o iPhone assina (webcal://). Sem login: quem abre é o próprio
 * celular, então o acesso é pelo token secreto do aluno. Só leitura.
 * Em falha do banco devolve 503, NUNCA agenda vazia: vazia apagaria os
 * treinos do calendário do aluno.
 */
export async function GET(_req: NextRequest, { params }: { params: { token: string } }) {
  const naoAchou = () => new NextResponse('Não encontrado', { status: 404 })
  if (!/^[0-9a-f]{64}$/.test(params.token)) return naoAchou()

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
  const falhou = (e: { message: string }) => {
    console.error('[calendario] falha ao ler:', e.message)
    return new NextResponse('Indisponível', { status: 503, headers: { 'Retry-After': '600' } })
  }

  const { data: link, error: errLink } = await supabase
    .from('calendario_links').select('cliente_id').eq('token', params.token).maybeSingle()
  if (errLink) return falhou(errLink)
  if (!link) return naoAchou()

  const desde = new Date(Date.now() - DIAS_PASSADOS * 86400000).toISOString().slice(0, 10)
  const [cfg, ct, club] = await Promise.all([
    supabase.from('calendario_config').select('duracao_ct_min').eq('id', 1).single(),
    supabase.from('agendamentos').select('id, data, horario, unidades(nome, endereco)')
      .eq('cliente_id', link.cliente_id).gte('data', desde).neq('status', 'cancelado'),
    supabase.from('club_reservas')
      .select('id, club_ocorrencias!inner(data, status, club_aulas(tipo, horario, duracao_min, unidades(nome, endereco)))')
      .eq('cliente_id', link.cliente_id).neq('status', 'cancelado')
      .gte('club_ocorrencias.data', desde).neq('club_ocorrencias.status', 'cancelada'),
  ])
  const erro = cfg.error || ct.error || club.error
  if (erro) return falhou(erro)

  const treinos: TreinoCalendario[] = [
    ...(ct.data || []).map((a: any) => ({
      id: a.id, tipo: 'ct' as const, data: a.data, horario: (a.horario || '').slice(0, 5),
      titulo: 'Coach CT', unidadeNome: a.unidades?.nome || 'Just CT',
      unidadeEndereco: a.unidades?.endereco, duracaoMin: cfg.data?.duracao_ct_min ?? null,
    })),
    ...(club.data || []).map((r: any) => {
      const aula = r.club_ocorrencias?.club_aulas
      return {
        id: r.id, tipo: 'club' as const, data: r.club_ocorrencias?.data,
        horario: (aula?.horario || '').slice(0, 5), titulo: tituloAula(aula?.tipo),
        unidadeNome: aula?.unidades?.nome || 'JustClub',
        unidadeEndereco: aula?.unidades?.endereco, duracaoMin: aula?.duracao_min ?? null,
      }
    }),
  ].filter(t => t.data && t.horario)
    .sort((a, b) => `${a.data}${a.horario}`.localeCompare(`${b.data}${b.horario}`))

  return new NextResponse(gerarIcs(treinos), {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex',
    },
  })
}
