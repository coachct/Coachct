// Leitura de boleto/conta/guia por IA para preencher uma despesa.
// Usada pelo "Ler boleto ou conta" (Contas a Pagar) e pelos documentos da
// contabilidade (Questor Zen). Nada é lançado aqui: só devolve os dados.
import Anthropic from '@anthropic-ai/sdk'
import type { SupabaseClient } from '@supabase/supabase-js'

const MODELO = process.env.FINANCEIRO_BOLETO_MODELO || 'claude-opus-5-5'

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

export type DadosConta = {
  descricao: string | null
  beneficiario: string | null
  valor: number | null
  vencimento: string | null
  linha_digitavel: string | null
  fornecedor_id: string | null
  categoria_id: string | null
  observacao: string | null
}

// lido false: naoEhConta true = a IA disse que não é conta; false = não conseguiu ler.
export type ResultadoLeitura = { lido: boolean; naoEhConta?: boolean; dados?: DadosConta }

export async function lerConta(
  supabase: SupabaseClient,
  bytes: Buffer,
  mime: string,
  contexto?: string
): Promise<ResultadoLeitura> {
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
              (contexto ? `${contexto}\n\n` : '') +
              `FORNECEDORES:\n${JSON.stringify(listaForn)}\n\nCATEGORIAS:\n${JSON.stringify(listaCat)}`,
          },
        ],
      }],
    })
    const uso = resp.content.find((c) => c.type === 'tool_use') as Anthropic.ToolUseBlock | undefined
    dados = uso?.input ?? null
  } catch (e: any) {
    console.error('[ler-conta] leitura:', e?.message)
  }

  if (!dados) return { lido: false, naoEhConta: false }
  if (dados.eh_conta === false) return { lido: false, naoEhConta: true }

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

  return {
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
  }
}
