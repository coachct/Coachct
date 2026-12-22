// Boleto no BTG (22/12/2026): acha a linha digitável na observação da despesa e
// consulta o boleto no BTG (valor, juros, recebedor) antes de enviar. Só servidor.
// A consulta é leitura: não cria pagamento nenhum.
import { SupabaseClient } from '@supabase/supabase-js'
import { chamarBTG, empresaBTG } from '@/lib/btg'

const so = (s: string | null | undefined) => (s || '').replace(/\D/g, '')
const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const centavos = (n: number) => Math.round(n * 100)

/** Dígito verificador (módulo 10) de cada um dos 3 primeiros campos da linha. */
function campoOk(campo: string): boolean {
  let soma = 0
  let peso = 2
  for (let i = campo.length - 2; i >= 0; i--) {
    const p = Number(campo[i]) * peso
    soma += p > 9 ? p - 9 : p
    peso = peso === 2 ? 1 : 2
  }
  return (10 - (soma % 10)) % 10 === Number(campo[campo.length - 1])
}

export function linhaValida(linha: string): boolean {
  return /^\d{47}$/.test(linha)
    && campoOk(linha.slice(0, 10)) && campoOk(linha.slice(10, 21)) && campoOk(linha.slice(21, 32))
}

const S = '[\\s.-]*'
const PADRAO = `(?<!\\d)\\d{5}${S}\\d{5}${S}\\d{5}${S}\\d{6}${S}\\d{5}${S}\\d{6}${S}\\d${S}\\d{14}(?!\\d)`

/** Linha digitável (47 números) escrita na observação, ou o motivo de não dar para usar. */
export function linhaDaObservacao(obs: string | null | undefined): { linha: string | null; motivo: string | null } {
  const achadas = new Set<string>()
  let invalida = false
  for (const texto of (obs || '').split(/\r?\n/)) {
    for (const m of texto.match(new RegExp(PADRAO, 'g')) || []) {
      const l = so(m)
      if (linhaValida(l)) achadas.add(l)
      else invalida = true
    }
  }
  if (achadas.size === 1) return { linha: Array.from(achadas)[0], motivo: null }
  if (achadas.size > 1) return { linha: null, motivo: 'Mais de uma linha digitável na observação' }
  if (invalida) return { linha: null, motivo: 'Linha digitável com número errado na observação' }
  return { linha: null, motivo: 'Boleto sem linha digitável na observação' }
}

export type ConferenciaBoleto = {
  /** null = pode enviar. */
  erro: string | null
  aviso: string | null
  recebedor: string | null
  valorBTG: number | null
}

/** Pergunta ao BTG sobre o boleto e compara com a despesa. */
export async function conferirBoleto(
  supabase: SupabaseClient,
  linha: string,
  valor: number,
  data: string,
  documentoFornecedor: string | null,
): Promise<ConferenciaBoleto> {
  const vazio = { aviso: null, recebedor: null, valorBTG: null }
  let r: { status: number; corpo: unknown }
  try {
    r = await chamarBTG(supabase, 'GET', `/${empresaBTG()}/banking/payments/barcodes?codes=${linha}&intendedPaymentDate=${data}`)
  } catch (e) {
    return { ...vazio, erro: `Não consegui consultar o boleto no BTG: ${e instanceof Error ? e.message : 'erro'}` }
  }
  const b = (r.corpo || {}) as Record<string, any>
  const erros = Array.isArray(b.errors) ? b.errors : Array.isArray(b.data?.errors) ? b.data.errors : []
  const detalhe = erros.map((x: any) => x?.detail || x?.message || x?.code).filter(Boolean).join(' · ')
  const o = Array.isArray(b.data) ? b.data[0] : null
  if (r.status >= 400 || !o) {
    return { ...vazio, erro: `BTG não aceitou o boleto: ${detalhe || b.message || `HTTP ${r.status}`}`.slice(0, 300) }
  }

  const recebedor: string | null = o.payee?.socialName || o.payee?.fantasyName || null
  const base = Number(o.amount)
  const juros = Number(o.interest) || 0
  const multa = Number(o.fine) || 0
  const desconto = Number(o.discount) || 0
  if (!(base > 0)) return { ...vazio, recebedor, erro: 'O BTG não informou o valor do boleto' }
  // A doc não diz se amount já vem com os encargos; quando há encargos, aceita os dois totais.
  const total = base + juros + multa - desconto
  const aceitos = [centavos(base), centavos(total)]
  const extras = [juros ? `juros ${brl(juros)}` : '', multa ? `multa ${brl(multa)}` : '', desconto ? `desconto ${brl(desconto)}` : '']
    .filter(Boolean).join(', ')
  const texto = `${brl(base)}${extras ? ` (${extras})` : ''}`
  if (!aceitos.includes(centavos(valor))) {
    return { aviso: null, recebedor, valorBTG: base, erro: `Valor diferente: despesa ${brl(valor)}, BTG ${texto}. Acerte a despesa antes de enviar` }
  }

  const avisos: string[] = []
  if (extras) avisos.push(`BTG informa ${texto}`)
  const docBoleto = so(o.payee?.taxId)
  const docForn = so(documentoFornecedor)
  if (docBoleto && docForn && docBoleto !== docForn) avisos.push('CNPJ do recebedor diferente do cadastro do fornecedor')
  return { erro: null, aviso: avisos.join(' · ') || null, recebedor, valorBTG: base }
}
