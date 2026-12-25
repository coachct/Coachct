// PIX gerado no checkout e ainda não concluído. No celular a pessoa sai para o
// app do banco e, na volta, o navegador costuma recarregar a página: sem isto o
// checkout esquecia o PIX e mostrava as formas de pagamento de novo.
const CHAVE = 'pix_aberto'
const VALIDADE_MS = 60 * 60_000 // o PIX vale 1h

export type PixAberto = {
  id: string
  clienteId: string
  produtoId: string
  qrCode: string
  qrCodeUrl: string
  total: string
  quantidade: number
  destino: string // tela de compra confirmada, já com os parâmetros
  criadoEm: number
}

export function salvarPixAberto(p: Omit<PixAberto, 'criadoEm'>) {
  try { localStorage.setItem(CHAVE, JSON.stringify({ ...p, criadoEm: Date.now() })) } catch {}
}

export function limparPixAberto() {
  try { localStorage.removeItem(CHAVE) } catch {}
}

export function lerPixAberto(clienteId: string, produtoId: string | null): PixAberto | null {
  try {
    const p = JSON.parse(localStorage.getItem(CHAVE) || 'null') as PixAberto | null
    if (!p?.id || !p.destino) return null
    if (Date.now() - p.criadoEm > VALIDADE_MS) { limparPixAberto(); return null }
    return p.clienteId === clienteId && p.produtoId === produtoId ? p : null
  } catch { return null }
}
