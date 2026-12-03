import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { exigirAdmin, supabaseAdmin as clienteAdmin } from '@/lib/api-admin'

export async function POST(req: NextRequest) {
  try {
    // Cria usuário com qualquer papel: só admin logado.
    const { erro } = await exigirAdmin(req, clienteAdmin())
    if (erro) return erro

    const body = await req.json()
    const { nome, email, senha, role } = body

    if (!nome || !email || !senha || !role) {
      return NextResponse.json({ error: 'Campos obrigatórios faltando.' }, { status: 400 })
    }

    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    )

    const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email,
      password: senha,
      email_confirm: true,
      user_metadata: { nome, role }
    })

    if (authError) {
      return NextResponse.json({ error: authError.message }, { status: 400 })
    }

    await supabaseAdmin.from('perfis').update({ nome, role }).eq('id', authData.user.id)

    return NextResponse.json({ success: true })
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
