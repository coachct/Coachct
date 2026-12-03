// Gera o PDF assinado: o documento original + uma página final com o registro
// das assinaturas eletrônicas. Sem dependência do projeto (só pdf-lib), para
// poder ser testado sozinho. Só servidor.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

export type AssinaturaPdf = {
  id: string
  papel: 'empresa' | 'supervisora'
  nome: string
  cpf: string
  empresa_nome?: string | null
  empresa_cnpj?: string | null
  ip?: string | null
  assinado_em: string
}

const PAPEL_LABEL: Record<string, string> = {
  empresa: 'Empresa',
  supervisora: 'Supervisora',
}

// As fontes padrão do PDF só escrevem Latin-1; o que fugir disso vira "?".
function seguro(s: string): string {
  return String(s ?? '').replace(/[^\x20-\x7E -ÿ]/g, '?')
}

export function fmtCpf(cpf: string): string {
  const d = String(cpf || '').replace(/\D/g, '')
  return d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : d
}

export function fmtCnpj(cnpj: string): string {
  const d = String(cnpj || '').replace(/\D/g, '')
  return d.length === 14 ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` : d
}

function dataHoraSP(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) + ' (horário de Brasília)'
}

export async function gerarPdfAssinado(
  original: Uint8Array,
  mime: string,
  info: { arquivoNome: string; hash: string; assinaturas: AssinaturaPdf[] }
): Promise<Uint8Array> {
  let pdf: PDFDocument
  if (mime === 'application/pdf') {
    pdf = await PDFDocument.load(original)
  } else if (mime === 'image/jpeg' || mime === 'image/png') {
    pdf = await PDFDocument.create()
    const img = mime === 'image/jpeg' ? await pdf.embedJpg(original) : await pdf.embedPng(original)
    // A4 com margem; a imagem é reduzida para caber, nunca ampliada.
    const W = 595.28, H = 841.89, M = 28
    const escala = Math.min((W - 2 * M) / img.width, (H - 2 * M) / img.height, 1)
    const w = img.width * escala, h = img.height * escala
    const pg = pdf.addPage([W, H])
    pg.drawImage(img, { x: (W - w) / 2, y: (H - h) / 2, width: w, height: h })
  } else {
    throw new Error('FORMATO')
  }

  const fonte = await pdf.embedFont(StandardFonts.Helvetica)
  const negrito = await pdf.embedFont(StandardFonts.HelveticaBold)
  const W = 595.28, H = 841.89, M = 50
  const pg = pdf.addPage([W, H])
  const cinza = rgb(0.4, 0.4, 0.4)
  let y = H - M

  const linha = (t: string, o: { tam?: number; f?: any; cor?: any; gap?: number } = {}) => {
    const tam = o.tam ?? 10
    pg.drawText(seguro(t), { x: M, y, size: tam, font: o.f ?? fonte, color: o.cor ?? rgb(0.1, 0.1, 0.1) })
    y -= o.gap ?? tam + 6
  }

  linha('Registro de assinaturas eletrônicas', { tam: 16, f: negrito, gap: 26 })
  linha(`Documento: ${info.arquivoNome.slice(0, 80)}`, {})
  linha('Código de integridade do arquivo original (SHA-256):', { cor: cinza })
  linha(info.hash, { tam: 9, gap: 22 })

  for (const a of info.assinaturas) {
    pg.drawLine({ start: { x: M, y: y + 6 }, end: { x: W - M, y: y + 6 }, thickness: 0.5, color: rgb(0.8, 0.8, 0.8) })
    y -= 10
    linha(PAPEL_LABEL[a.papel] || a.papel, { tam: 12, f: negrito, gap: 18 })
    if (a.papel === 'empresa' && a.empresa_nome) {
      linha(`${a.empresa_nome}${a.empresa_cnpj ? ' · CNPJ ' + fmtCnpj(a.empresa_cnpj) : ''}`)
    }
    linha(`Assinado por: ${a.nome} · CPF ${fmtCpf(a.cpf)}`)
    linha(`Data e hora: ${dataHoraSP(a.assinado_em)}`)
    linha(`IP: ${a.ip || 'não registrado'}`, { cor: cinza })
    linha(`Código da assinatura: ${a.id}`, { cor: cinza, gap: 22 })
  }

  y -= 6
  linha('Assinatura eletrônica simples, registrada no sistema da empresa mediante login individual.', { tam: 8, cor: cinza })
  linha('Esta página foi acrescentada ao documento original, que não foi alterado.', { tam: 8, cor: cinza })

  return pdf.save()
}
