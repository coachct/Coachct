// Alerta financeiro diário (21/12/2026) — pedido do Ricardo: "rodar diariamente um agente
// financeiro para entender as pendências que ficaram para trás, sem dar baixa, sem pagar, as
// contas do dia, se já estão no BTG ou não para pagar, e ficar me alertando".
// Calculado na hora em que o dashboard abre (sempre atual), a partir de Contas a Pagar e dos
// envios ao BTG. Só lê; não paga nem dá baixa. Vai para o card Tarefas, só no login do Ricardo.
import { SupabaseClient } from '@supabase/supabase-js'
import { hojeSP, listarPagamentos } from '@/lib/btg-pagamentos'
import type { Pendencia } from '@/lib/rh-pendencias'

const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const br = (s: string) => s.split('-').reverse().join('/')
const soma = (xs: { valor: number }[]) => xs.reduce((s, x) => s + Number(x.valor || 0), 0)
const AGUARDANDO = ['enviado', 'aprovado']
const FALHOU = ['recusado', 'falhou', 'cancelado']

export async function pendenciasFinanceiro(supabase: SupabaseClient): Promise<Pendencia[]> {
  const hoje = hojeSP()
  // Em aberto vencendo até hoje; lançamento de R$ 0,00 (parcela zerada) não conta.
  const todas = (await listarPagamentos(supabase, hoje, { atrasadas: true })).filter((l) => Number(l.valor) > 0)
  const out: Pendencia[] = []
  const P = '/admin/financeiro/pagamentos-do-dia'

  // 1) Já no BTG, esperando aprovação no app (qualquer vencimento).
  const aguardando = todas.filter((l) => l.envio && AGUARDANDO.includes(l.envio.status))
  if (aguardando.length) {
    out.push({
      chave: `fin-aprovar:${hoje}`, grupo: 'financeiro', urgente: true, link: P,
      titulo: `${aguardando.length} pagamento(s) no BTG esperando sua aprovação · ${brl(soma(aguardando))}`,
      detalhe: 'Aprovar no app do BTG',
    })
  }

  // 2) Envio ao BTG que voltou com erro, falhou ou foi cancelado.
  const falhas = todas.filter((l) => l.envio && FALHOU.includes(l.envio.status))
  if (falhas.length) {
    out.push({
      chave: `fin-falha:${hoje}`, grupo: 'financeiro', urgente: true, link: P,
      titulo: `${falhas.length} envio(s) ao BTG com erro, falha ou cancelado · ${brl(soma(falhas))}`,
      detalhe: falhas.map((l) => l.beneficiario?.nome || l.descricao).slice(0, 3).join(', '),
    })
  }

  // 3) Contas de hoje, separadas pelo que falta fazer.
  const doDia = todas.filter((l) => l.vencimento === hoje)
  if (doDia.length) {
    const noBTG = doDia.filter((l) => l.envio && AGUARDANDO.includes(l.envio.status)).length
    const prontas = doDia.filter((l) => l.elegivel).length
    const fora = doDia.length - noBTG - prontas
    const partes = [
      prontas ? `${prontas} pronta(s) para enviar ao BTG` : '',
      noBTG ? `${noBTG} já no BTG` : '',
      fora ? `${fora} fora do BTG (boleto, sem Pix ou sem beneficiário)` : '',
    ].filter(Boolean)
    out.push({
      chave: `fin-hoje:${hoje}`, grupo: 'financeiro', urgente: true, link: P,
      titulo: `Contas de hoje: ${doDia.length} · ${brl(soma(doDia))}`,
      detalhe: partes.join(' · '),
    })
  }

  // 4) Vencidas sem baixa (pagas fora do sistema ou ainda não pagas).
  //    As marcadas "Ciente" em Contas a Pagar (ciente_vencida_em) saem do alerta. O link abre a
  //    tela filtrada: em aberto, da mais antiga até ontem.
  const { data: cientes } = await supabase.from('despesas').select('id')
    .eq('pago', false).lt('vencimento', hoje).not('ciente_vencida_em', 'is', null).limit(1000)
  const ciente = new Set((cientes || []).map((c: { id: string }) => c.id))
  const vencidas = todas.filter((l) => l.vencimento < hoje && !ciente.has(l.id))
  if (vencidas.length) {
    const prontas = vencidas.filter((l) => l.elegivel).length
    const [y, m, d] = hoje.split('-').map(Number)
    const ontem = new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10)
    out.push({
      chave: `fin-vencidas:${hoje}`, grupo: 'financeiro', urgente: true,
      link: `/admin/financeiro/contas-a-pagar?de=${vencidas[0].vencimento}&ate=${ontem}&status=aberto`,
      titulo: `${vencidas.length} conta(s) vencida(s) sem baixa · ${brl(soma(vencidas))}`,
      detalhe: `A mais antiga venceu em ${br(vencidas[0].vencimento)}${prontas ? ` · ${prontas} dá(ão) para enviar ao BTG` : ''}`,
    })
  }
  // 5) Boletos no DDA do BTG (não ocultos) ainda sem despesa lançada — 21/12/2026.
  const { data: dda } = await supabase.from('btg_dda')
    .select('valor, vencimento, emissor_nome').eq('ambiente', 'producao')
    .eq('situacao', 'aberto').eq('oculto', false).is('despesa_id', null).is('ciente_em', null).order('vencimento')
  if (dda?.length) {
    out.push({
      chave: `fin-dda:${hoje}`, grupo: 'financeiro', urgente: true, link: P,
      titulo: `${dda.length} boleto(s) no DDA sem despesa lançada · ${brl(soma(dda as any))}`,
      detalhe: dda.slice(0, 3).map((b: any) => `${b.emissor_nome || 'emissor'} ${b.vencimento ? br(b.vencimento) : ''}`).join(', '),
    })
  }
  return out
}
