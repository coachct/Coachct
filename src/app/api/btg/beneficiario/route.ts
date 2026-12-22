// Escolher quem recebe uma despesa avulsa em Pagamentos do dia (22/12/2026). Só Ricardo e Ju.
// GET                          → coaches, funcionários e fornecedores (só diz SE tem Pix e documento)
// POST { despesaId, tipo, id } → liga o beneficiário à despesa. Não envia nada ao BTG.
import { NextRequest, NextResponse } from 'next/server'
import { exigirRH } from '@/lib/rh-docs'
import { btgDb } from '@/lib/btg'
import { hojeSP, listarPagamentos } from '@/lib/btg-pagamentos'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'

const TABELA = { coach: 'coaches', funcionario: 'funcionarios', fornecedor: 'fornecedores' } as const
type Tipo = keyof typeof TABELA

export async function GET(req: NextRequest) {
  const { erro } = await exigirRH(req)
  if (erro) return erro
  const supabase = btgDb()
  const [c, f, n, d] = await Promise.all([
    supabase.from('coaches').select('id, nome, ativo, cpf').order('nome'),
    supabase.from('funcionarios').select('id, nome, ativo').order('nome'),
    supabase.from('fornecedores').select('id, nome, ativo, documento').order('nome'),
    supabase.from('dados_bancarios')
      .select('coach_id, funcionario_id, fornecedor_id, pix_chave, pix_tipo, titular_documento').eq('ativo', true),
  ])
  const falha = c.error || f.error || n.error || d.error
  if (falha) return NextResponse.json({ error: 'Não consegui carregar os cadastros.' }, { status: 500 })

  const dado = new Map((d.data || []).map((x: any) => [x.coach_id || x.funcionario_id || x.fornecedor_id, x]))
  const montar = (tipo: Tipo, xs: any[] | null) => (xs || []).map((p) => {
    const b: any = dado.get(p.id)
    const chaveDoc = ['cpf', 'cnpj'].includes((b?.pix_tipo || '').toLowerCase())
    return {
      tipo, id: p.id, nome: p.nome, ativo: p.ativo !== false,
      temPix: !!b?.pix_chave,
      temDocumento: !!(b?.titular_documento || p.cpf || p.documento || (chaveDoc && b?.pix_chave)),
    }
  })
  return NextResponse.json({
    pessoas: [...montar('coach', c.data), ...montar('funcionario', f.data), ...montar('fornecedor', n.data)],
  })
}

export async function POST(req: NextRequest) {
  const { erro } = await exigirRH(req)
  if (erro) return erro
  const body = await req.json().catch(() => ({}))
  const despesaId = String(body?.despesaId || '')
  const id = String(body?.id || '')
  const tipo = body?.tipo as Tipo
  if (!despesaId || !id || !Object.prototype.hasOwnProperty.call(TABELA, tipo)) {
    return NextResponse.json({ error: 'Dados incompletos.' }, { status: 400 })
  }
  const supabase = btgDb()
  try {
    const [linha] = await listarPagamentos(supabase, hojeSP(), { ids: [despesaId] })
    if (!linha) return NextResponse.json({ error: 'Despesa não encontrada ou já paga.' }, { status: 404 })
    if (!linha.editavel) {
      return NextResponse.json({ error: 'O beneficiário desta despesa não pode ser trocado aqui.' }, { status: 409 })
    }
    const { data: pessoa } = await supabase.from(TABELA[tipo]).select('id').eq('id', id).maybeSingle()
    if (!pessoa) return NextResponse.json({ error: 'Cadastro não encontrado.' }, { status: 404 })

    // Coach ou funcionário: o fornecedor da despesa, se houver, fica como está (usado nos relatórios).
    const campos =
      tipo === 'coach' ? { beneficiario_coach_id: id, funcionario_id: null }
      : tipo === 'funcionario' ? { beneficiario_coach_id: null, funcionario_id: id }
      : { beneficiario_coach_id: null, funcionario_id: null, fornecedor_id: id }
    const u = await supabase.from('despesas').update(campos).eq('id', despesaId).eq('pago', false).select('id')
    if (u.error) throw new Error('Não consegui salvar.')
    if (!u.data?.length) return NextResponse.json({ error: 'Despesa já paga.' }, { status: 409 })
    const [nova] = await listarPagamentos(supabase, hojeSP(), { ids: [despesaId] })
    return NextResponse.json({ ok: true, elegivel: !!nova?.elegivel, motivo: nova?.motivo ?? null })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'erro' }, { status: 500 })
  }
}
