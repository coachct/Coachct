// Pagamento de TESTE no sandbox do BTG (respostas simuladas, nenhum dinheiro
// se move). Serve para validar o formato do envio e a consulta de status antes
// da tela "Pagamentos do dia". Recusa em produção. Só Ricardo e Ju.
//
// POST { acao: 'enviar' }            → 1 Pix por chave, R$ 0,01
// POST { acao: 'consultar', id }     → status de um pagamento já enviado
import { NextRequest, NextResponse } from 'next/server'
import { randomUUID } from 'crypto'
import { exigirRH } from '@/lib/rh-docs'
import { ambienteBTG, btgDb, chamarBTG, empresaBTG } from '@/lib/btg'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'

export async function POST(req: NextRequest) {
  const { erro } = await exigirRH(req)
  if (erro) return erro
  if (ambienteBTG() !== 'sandbox') {
    return NextResponse.json({ error: 'Rota de teste só funciona no sandbox.' }, { status: 400 })
  }

  const body = await req.json().catch(() => ({}))
  const supabase = btgDb()
  const empresa = empresaBTG()

  try {
    if (body?.acao === 'listar') {
      const r = await chamarBTG(supabase, 'GET', `/${empresa}/banking/payments?pageSize=10&pageNumber=1`, undefined, {
        'api-version': '2026-05-18',
      })
      return NextResponse.json(r)
    }
    if (body?.acao === 'consultar') {
      const id = String(body.id || '').replace(/[^\w-]/g, '')
      if (!id) return NextResponse.json({ error: 'Falta o id.' }, { status: 400 })
      const r = await chamarBTG(supabase, 'GET', `/${empresa}/banking/payments/${id}`, undefined, {
        'api-version': '2026-05-18',
      })
      return NextResponse.json(r)
    }

    const externalId = randomUUID()
    const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' })
    const pagamento: { items: unknown[] } = {
      items: [
        {
          tags: { externalId },
          type: 'PIX_KEY',
          detail: {
            creditParty: { name: 'Teste Coach', taxId: '12345678909' },
            key: { value: 'teste@justclub.com.br' },
          },
          description: 'Teste Just Club & CT',
          internalDescription: 'Teste de integracao (sandbox)',
          amount: 0.01,
          // Conta de débito do exemplo da documentação (empresa fictícia do sandbox).
          // O sandbox recusa bankCode e type (que aparecem no exemplo da doc).
          debitParty: { branchCode: '50', number: '000000050' },
          paymentDate: hoje,
        },
      ],
    }
    // Só sandbox: permite testar variações do formato sem publicar de novo.
    if (Array.isArray(body?.items) && body.items.length > 0 && body.items.length <= 20) {
      pagamento.items = body.items
    }
    const r = await chamarBTG(supabase, 'POST', `/${empresa}/banking/payments`, pagamento, {
      'api-version': '2026-05-18',
      'x-idempotency-key': externalId,
    })
    return NextResponse.json({ enviado: pagamento, resposta: r })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'erro' }, { status: 500 })
  }
}
