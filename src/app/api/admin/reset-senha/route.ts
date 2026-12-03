import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { exigirAdmin } from '@/lib/api-admin'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

export async function POST(req: NextRequest) {
  // Só admin ou coordenadora logados trocam senha.
  const { erro } = await exigirAdmin(req, supabase, ['admin', 'coordenadora'])
  if (erro) return erro

  const { user_id, nova_senha } = await req.json()

  if (!user_id || !nova_senha || nova_senha.length < 6) {
    return NextResponse.json({ error: 'Dados inválidos' }, { status: 400 })
  }

  // Esta rota só é usada na tela de Coaches. Só troca senha de login que
  // pertence a um coach: sem isso serviria para tomar a conta de um admin.
  const { data: coach } = await supabase
    .from('coaches').select('id').eq('user_id', user_id).limit(1).maybeSingle()
  if (!coach) {
    return NextResponse.json({ error: 'Usuário não é coach' }, { status: 400 })
  }

  const { error } = await supabase.auth.admin.updateUserById(user_id, {
    password: nova_senha
  })

  if (error) return NextResponse.json({ error: error.message }, { status: 400 })
  return NextResponse.json({ ok: true })
}
