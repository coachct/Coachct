// Contas a Pagar — ler boleto/conta por foto ou PDF (admin e coordenadora).
//
// POST (formData: file): guarda o arquivo no bucket privado "financeiro-anexos",
//   pede ao Claude para ler e devolve os dados para PREENCHER a despesa na tela.
//   Nada é lançado aqui: quem subiu confere, escolhe a unidade e salva.
// GET ?path=...: URL assinada temporária para abrir o anexo.
// DELETE ?path=...: apaga o arquivo se nenhuma despesa estiver usando (leitura descartada).
//
// Mesmo padrão de /api/admin/fiscal/guias.
import { NextRequest, NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { exigirAdmin, supabaseAdmin } from '@/lib/api-admin'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const BUCKET = 'financeiro-anexos'
// A Vercel corta corpo de requisição acima de ~4,5 MB; a tela reduz a foto antes de enviar.
const MAX_BYTES = 4 * 1024 * 1024
const MODELO = process.env.FINANCEIRO_BOLETO_MODELO || 'claude-opus-5-5'
const TIPOS_OK = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
const PAPEIS = ['admin', 'coordenadora']

const FERRAMENTA: Anthropic.Tool = {
  name: 'registrar_conta',
  description: 'Registra os dados lidos de um boleto ou conta a pagar.',
  input_schema: {
    type: 'object',
    properties: {
      eh_conta: { type: 'boolean', description: 'false se o arquivo não for um boleto, fatura ou conta a pagar' },
      beneficiario: { type: ['string', 'null'], description: 'Quem recebe o pagamento (beneficiário/cedente/emissor), como aparece' },
      documento_beneficiario: { type: ['string', 'null'], description: 'CNPJ/CPF do beneficiário, se aparecer' },
      descricao: { type: ['string', 'null'], description: 'Descrição curta da conta, em português (ex.: "Conta de energia Enel 11/2026", "Boleto Fornecedor X - NF 1234")' },
      valor: { type: ['number', 'null'], description: 'Valor a pagar (valor do documento / total a pagar)' },
      vencimento: { type: ['string', 'null'], description: 'Data de vencimento, formato AAAA-MM-DD' },
      linha_digitavel: { type: ['string', 'null'], description: 'Linha digitável ou código de barras, só se estiver legível por inteiro' },
      fornecedor_id: { type: ['string', 'null'], description: 'id EXATO do fornecedor da lista que corresponde ao beneficiário; null se nenhum corresponder com segurança' },
      categoria_id: { type: ['string', 'null'], description: 'id EXATO da categoria da lista que melhor descreve a conta; null se não der para saber' },
      observacao: { type: ['string', 'null'], description: 'Em português, curto: qualquer dúvida de leitura (valor ou data pouco legível, juros/multa, mais de um valor no documento)' },
    },
    required: ['eh_conta'],
  },
}

async function autenticar(req: NextRequest) {
  const supabase = supabaseAdmin()
  const { erro, userId } = await exigirAdmin(req, supabase, PAPEIS)
  return { erro, userId, supabase }
}

function caminhoValido(p: string): boolean {
  return /^\d{4}-\d{2}\/[\w.\-]+$/.test(p)
}

export async function POST(req: NextRequest) {
  try {
    const { erro, supabase } = await autenticar(req)
    if (erro) return erro

    const form = await req.formData()
    const file = form.get('file') as File | null
    if (!file) return NextResponse.json({ error: 'Arquivo ausente' }, { status: 400 })
    const mime = file.type || 'application/octet-stream'
    if (!TIPOS_OK.includes(mime)) return NextResponse.json({ error: 'Envie o boleto em PDF ou imagem (JPG/PNG).' }, { status: 400 })
    if (file.size > MAX_BYTES) return NextResponse.json({ error: 'Arquivo muito grande (máx 4 MB).' }, { status: 400 })

    const bytes = Buffer.from(await file.arrayBuffer())
    const safe = (file.name || 'boleto').replace(/[^\w.\-]+/g, '_').slice(-80)
    const path = `${new Date().toISOString().slice(0, 7)}/${Date.now()}-${safe}`
    const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, bytes, { contentType: mime, upsert: false })
    if (upErr) return NextResponse.json({ error: 'Não consegui guardar o arquivo.' }, { status: 500 })

    const [{ data: forn }, { data: cats }] = await Promise.all([
      supabase.from('fornecedores').select('id, nome, documento, categoria_padrao_id').eq('ativo', true).order('nome'),
      supabase.from('categorias_despesa').select('id, nome').eq('ativo', true).order('ordem'),
    ])
    const listaForn = (forn || []).map((f: any) => ({ id: f.id, nome: f.nome, documento: f.documento }))
    const listaCat = (cats || []).map((c: any) => ({ id: c.id, nome: c.nome }))

    const bloco: Anthropic.ContentBlockParam =
      mime === 'application/pdf'
        ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: bytes.toString('base64') } }
        : { type: 'image', source: { type: 'base64', media_type: mime as 'image/jpeg' | 'image/png' | 'image/webp', data: bytes.toString('base64') } }

    let dados: any = null
    try {
      const client = new Anthropic() // lê ANTHROPIC_API_KEY do ambiente
      const resp = await client.messages.create({
        model: MODELO,
        max_tokens: 8000,
        tools: [FERRAMENTA],
        // Os modelos atuais recusam (400) a chamada forçada de ferramenta: fica em auto
        // e o pedido manda responder sempre pela ferramenta.
        tool_choice: { type: 'auto' },
        messages: [{
          role: 'user',
          content: [
            bloco,
            {
              type: 'text',
              text:
                'Leia este boleto ou conta a pagar de uma empresa (Brasil) e registre os dados chamando a ferramenta registrar_conta. ' +
                'Responda SEMPRE chamando a ferramenta, uma única vez, sem texto solto — mesmo que o arquivo não seja uma conta (eh_conta false). ' +
                'Use só o que está escrito no documento — o que não aparece ou não está legível fica null, não deduza. ' +
                'O valor é o total a pagar; o vencimento é a data de vencimento do documento. ' +
                'Depois compare o beneficiário com a lista de fornecedores (pelo CNPJ/CPF ou pelo nome) e escolha a categoria da lista. ' +
                'Se não houver correspondência segura, deixe o id null.\n\n' +
                `FORNECEDORES:\n${JSON.stringify(listaForn)}\n\nCATEGORIAS:\n${JSON.stringify(listaCat)}`,
            },
          ],
        }],
      })
      const uso = resp.content.find((c) => c.type === 'tool_use') as Anthropic.ToolUseBlock | undefined
      dados = uso?.input ?? null
    } catch (e: any) {
      console.error('[financeiro/boleto] leitura:', e?.message)
    }

    if (!dados) {
      return NextResponse.json({ ok: true, path, lido: false, aviso: 'Não foi possível ler o arquivo automaticamente. Preencha à mão.' })
    }
    if (dados.eh_conta === false) {
      await supabase.storage.from(BUCKET).remove([path])
      return NextResponse.json({ error: 'O arquivo não parece ser um boleto ou uma conta.' }, { status: 400 })
    }

    // Só aceita ids que existem de fato nas listas enviadas.
    const fornecedor = (forn || []).find((f: any) => f.id === dados.fornecedor_id) as any
    let categoriaId: string | null = listaCat.some((c) => c.id === dados.categoria_id) ? dados.categoria_id : null
    // Fornecedor com categoria padrão no cadastro: vale a do cadastro.
    if (fornecedor?.categoria_padrao_id && listaCat.some((c) => c.id === fornecedor.categoria_padrao_id)) {
      categoriaId = fornecedor.categoria_padrao_id
    }
    const venc = typeof dados.vencimento === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dados.vencimento) ? dados.vencimento : null
    const valor = typeof dados.valor === 'number' && dados.valor > 0 ? Math.round(dados.valor * 100) / 100 : null
    const txt = (v: any, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

    return NextResponse.json({
      ok: true,
      path,
      lido: true,
      dados: {
        descricao: txt(dados.descricao, 200) || txt(dados.beneficiario, 200),
        beneficiario: txt(dados.beneficiario, 200),
        valor,
        vencimento: venc,
        linha_digitavel: txt(dados.linha_digitavel, 120),
        fornecedor_id: fornecedor?.id || null,
        categoria_id: categoriaId,
        observacao: txt(dados.observacao, 300),
      },
    })
  } catch (e: any) {
    console.error('[financeiro/boleto]', e?.message)
    return NextResponse.json({ error: 'Erro ao processar o arquivo.' }, { status: 500 })
  }
}

export async function GET(req: NextRequest) {
  try {
    const { erro, supabase } = await autenticar(req)
    if (erro) return erro
    const p = String(req.nextUrl.searchParams.get('path') ?? '').trim()
    if (!caminhoValido(p)) return NextResponse.json({ error: 'Caminho inválido' }, { status: 400 })
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(p, 600)
    if (error || !data?.signedUrl) return NextResponse.json({ error: 'Arquivo não encontrado' }, { status: 404 })
    return NextResponse.json({ url: data.signedUrl })
  } catch {
    return NextResponse.json({ error: 'Erro' }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { erro, supabase } = await autenticar(req)
    if (erro) return erro
    const p = String(req.nextUrl.searchParams.get('path') ?? '').trim()
    if (!caminhoValido(p)) return NextResponse.json({ error: 'Caminho inválido' }, { status: 400 })
    const { count } = await supabase.from('despesas').select('id', { count: 'exact', head: true }).eq('anexo_url', p)
    if ((count || 0) > 0) return NextResponse.json({ error: 'Arquivo em uso' }, { status: 409 })
    await supabase.storage.from(BUCKET).remove([p])
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Erro' }, { status: 500 })
  }
}
