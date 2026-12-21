// Pendências do RH — calculadas na hora, a partir do que já está no banco.
// Só servidor (usa o cliente service_role de /api/rh/pendencias). Não grava nada.
//
// Urgente (sobe para o card do dashboard) — decisão do Ricardo, 03/12/2026:
//   1. contrato de estágio vencido ou vencendo em 7 dias
//   2. estagiário ativo sem termo assinado ou sem seguro
//   3. salário vencendo em 3 dias ou menos sem a folha do mês, ou diferente do líquido
//   4. fechamento dos coaches (CT dia 1º, Club dia 16) enquanto não estiver fechado
// O resto fica só no painel do RH (aviso de estágio começa 30 dias antes do fim).
import { SupabaseClient } from '@supabase/supabase-js'

export type GrupoPendencia = 'estagio' | 'documentos' | 'folha' | 'fechamento' | 'rotina' | 'contabilidade' | 'financeiro'

export type Pendencia = {
  chave: string
  grupo: GrupoPendencia
  titulo: string
  detalhe: string | null
  link: string
  urgente: boolean
}

export const GRUPO_LABEL: Record<GrupoPendencia, string> = {
  estagio: 'Contratos de estágio',
  documentos: 'Documentos dos estagiários',
  folha: 'Folha e salários',
  fechamento: 'Fechamento dos coaches',
  rotina: 'Próximas rotinas',
  contabilidade: 'Contas da contabilidade a lançar',
  financeiro: 'Contas a pagar',
}

// Prefixos de chave que aceitam "Ciente" (contratos de estágio e documentos).
// Fechamento e folha não: somem sozinhos quando resolvidos. 16/12/2026.
export const PODE_CIENTE = ['estagio-sem:', 'estagio:', 'docs:', 'doc-id:']

const AVISO_ESTAGIO_DIAS = 30
const URGENTE_ESTAGIO_DIAS = 7
const URGENTE_SALARIO_DIAS = 3
const ROTINA_DIAS = 5
// A folha da contabilidade entrou no sistema na competência 11/2026.
const FOLHA_DESDE = '2026-11-01'
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

function hojeSP(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
}
function utc(s: string): number {
  const [a, m, d] = s.split('-').map(Number)
  return Date.UTC(a, m - 1, d)
}
function iso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}
function somaDias(s: string, n: number): string {
  return iso(utc(s) + n * 86400000)
}
function diasAte(alvo: string, de: string): number {
  return Math.round((utc(alvo) - utc(de)) / 86400000)
}
function br(s: string): string {
  const [a, m, d] = s.split('-')
  return `${d}/${m}/${a}`
}
function mesDe(s: string): string {
  const [a, m] = s.split('-')
  return `${MESES[Number(m) - 1]} de ${a}`
}
function emDias(n: number): string {
  return n === 0 ? 'hoje' : n === 1 ? 'amanhã' : `em ${n} dias`
}

export async function calcularPendencias(supabase: SupabaseClient): Promise<Pendencia[]> {
  const hoje = hojeSP()
  const [ano, mes, dia] = hoje.split('-').map(Number)
  const out: Pendencia[] = []

  const [coaches, funcs, estagio, docs, cats, unidades, pags, folhas, rascunhos] = await Promise.all([
    supabase.from('coaches').select('id, nome').eq('ativo', true).eq('cargo', 'estagiario'),
    supabase.from('funcionarios').select('id, nome').eq('ativo', true).eq('tipo', 'estagiario'),
    supabase.from('rh_estagio').select('base, pessoa_id, fim'),
    supabase.from('rh_documentos').select('base, pessoa_id, tipo'),
    supabase.from('categorias_despesa').select('id').eq('nome', 'Salário'),
    supabase.from('unidades').select('id, nome, tipo').eq('ativo', true),
    supabase.from('coach_pagamentos').select('unidade_id, periodo_fim, observacao').gte('periodo_fim', somaDias(hoje, -75)),
    supabase.from('rh_folhas').select('id, competencia'),
    // rascunho do fechamento automático (src/lib/fechamento-coaches.ts) esperando validação
    supabase.from('coach_fechamentos').select('tipo, periodo_fim').eq('status', 'rascunho'),
  ])
  for (const r of [coaches, funcs, estagio, docs, cats, unidades, pags, folhas, rascunhos]) {
    if (r.error) throw new Error(r.error.message)
  }

  // ── Estagiários: vigência e documentos ──
  const estagiarios = [
    ...(coaches.data || []).map((c: any) => ({ base: 'coaches', id: c.id, nome: c.nome })),
    ...(funcs.data || []).map((f: any) => ({ base: 'funcionarios', id: f.id, nome: f.nome })),
  ].sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'))

  const fimPor = new Map<string, string | null>()
  for (const e of estagio.data || []) fimPor.set(`${e.base}:${e.pessoa_id}`, e.fim)
  const docsPor = new Map<string, Set<string>>()
  for (const d of docs.data || []) {
    const k = `${d.base}:${d.pessoa_id}`
    if (!docsPor.has(k)) docsPor.set(k, new Set())
    docsPor.get(k)!.add(d.tipo)
  }

  for (const p of estagiarios) {
    const k = `${p.base}:${p.id}`
    const fim = fimPor.get(k) || null
    if (!fim) {
      out.push({
        chave: `estagio-sem:${k}`, grupo: 'estagio', urgente: false, link: '/admin/rh/contratos',
        titulo: `${p.nome}: contrato de estágio sem data de fim`, detalhe: null,
      })
    } else {
      const d = diasAte(fim, hoje)
      if (d < 0) {
        out.push({
          chave: `estagio:${k}:${fim}`, grupo: 'estagio', urgente: true, link: '/admin/rh/contratos',
          titulo: `${p.nome}: contrato de estágio venceu`, detalhe: `Fim em ${br(fim)}`,
        })
      } else if (d <= AVISO_ESTAGIO_DIAS) {
        out.push({
          chave: `estagio:${k}:${fim}`, grupo: 'estagio', urgente: d <= URGENTE_ESTAGIO_DIAS, link: '/admin/rh/contratos',
          titulo: `${p.nome}: contrato de estágio vence ${emDias(d)}`, detalhe: `Fim em ${br(fim)}`,
        })
      }
    }

    const tem = docsPor.get(k) || new Set<string>()
    const falta: string[] = []
    if (!tem.has('termo_assinado')) falta.push('termo assinado')
    if (!tem.has('seguro')) falta.push('seguro')
    if (falta.length) {
      out.push({
        chave: `docs:${k}`, grupo: 'documentos', urgente: true, link: '/admin/rh/documentos',
        titulo: `${p.nome}: falta ${falta.join(' e ')}`,
        detalhe: !tem.has('termo_assinado') && tem.has('termo_compromisso') ? 'Termo já enviado, aguardando assinatura' : null,
      })
    }
    if (!tem.has('documento')) {
      out.push({
        chave: `doc-id:${k}`, grupo: 'documentos', urgente: false, link: '/admin/rh/documentos',
        titulo: `${p.nome}: falta o documento`, detalhe: null,
      })
    }
  }

  // ── Folha e salários em aberto ──
  const catIds = (cats.data || []).map((c: any) => c.id)
  if (catIds.length) {
    const desp = await supabase.from('despesas')
      .select('id, funcionario_id, valor, competencia, vencimento')
      .eq('origem', 'folha').eq('pago', false).is('excluido_em', null)
      .in('categoria_id', catIds).gte('competencia', FOLHA_DESDE)
    if (desp.error) throw new Error(desp.error.message)

    const porComp = new Map<string, any[]>()
    for (const d of desp.data || []) porComp.set(d.competencia, [...(porComp.get(d.competencia) || []), d])
    const folhaPor = new Map<string, string>()
    for (const f of folhas.data || []) folhaPor.set(f.competencia, f.id)

    for (const [comp, ds] of Array.from(porComp.entries()).sort()) {
      const venc = ds.map((d) => d.vencimento).filter(Boolean).sort()[0] as string | undefined
      const d = venc ? diasAte(venc, hoje) : null
      const urgente = d !== null && d <= URGENTE_SALARIO_DIAS
      const quando = venc ? (d! < 0 ? `venceram em ${br(venc)}` : `vencem ${emDias(d!)} (${br(venc)})`) : 'sem vencimento'
      const folhaId = folhaPor.get(comp)
      if (!folhaId) {
        out.push({
          chave: `folha-falta:${comp}`, grupo: 'folha', urgente, link: '/admin/rh/folha',
          titulo: `Folha de ${mesDe(comp)} ainda não enviada`,
          detalhe: `${ds.length} salário(s) em aberto ${quando}`,
        })
        continue
      }
      const lin = await supabase.from('rh_folha_linhas').select('funcionario_id, liquido').eq('folha_id', folhaId)
      if (lin.error) throw new Error(lin.error.message)
      const liquidoPor = new Map<string, number>()
      for (const l of lin.data || []) if (l.funcionario_id) liquidoPor.set(l.funcionario_id, Number(l.liquido))
      const qtdPor = new Map<string, number>()
      for (const x of ds) if (x.funcionario_id) qtdPor.set(x.funcionario_id, (qtdPor.get(x.funcionario_id) || 0) + 1)
      const diferentes = ds.filter((x) => {
        const liq = x.funcionario_id ? liquidoPor.get(x.funcionario_id) : undefined
        return liq !== undefined && liq > 0 && qtdPor.get(x.funcionario_id) === 1 && Math.abs(Number(x.valor) - liq) >= 0.005
      }).length
      if (diferentes > 0) {
        out.push({
          chave: `folha-dif:${comp}`, grupo: 'folha', urgente, link: '/admin/rh/folha',
          titulo: `${diferentes} salário(s) de ${mesDe(comp)} diferentes do líquido da folha`,
          detalhe: `Lançamentos em aberto ${quando}`,
        })
      }
    }
  }

  // ── Fechamento dos coaches ──
  const fechados = new Set<string>()
  for (const p of pags.data || []) {
    if (!String(p.observacao || '').startsWith('Rescisão')) fechados.add(`${p.unidade_id}:${p.periodo_fim}`)
  }
  const fimMesAnterior = iso(Date.UTC(ano, mes - 1, 0))
  const fimCicloClub = dia >= 16 ? iso(Date.UTC(ano, mes - 1, 15)) : iso(Date.UTC(ano, mes - 2, 15))
  const proximoDia1 = iso(Date.UTC(ano, mes, 1))
  const proximoDia16 = dia < 16 ? iso(Date.UTC(ano, mes - 1, 16)) : iso(Date.UTC(ano, mes, 16))

  for (const u of (unidades.data || []) as any[]) {
    const club = u.tipo === 'club'
    const fim = club ? fimCicloClub : fimMesAnterior
    const temRascunho = (rascunhos.data || []).some((r: any) => r.tipo === (club ? 'club' : 'ct') && r.periodo_fim === fim)
    if (!fechados.has(`${u.id}:${fim}`)) {
      out.push(temRascunho ? {
        chave: `fechamento:${u.id}:${fim}`, grupo: 'fechamento', urgente: true, link: '/admin/financeiro/fechamento-coaches',
        titulo: `Validar o pagamento dos coaches — ${u.nome}`,
        detalhe: `Fechamento até ${br(fim)} pronto, aguardando sua validação`,
      } : {
        chave: `fechamento:${u.id}:${fim}`, grupo: 'fechamento', urgente: true, link: '/admin/relatorios/pagamentos-coaches',
        titulo: `Fechar o pagamento dos coaches — ${u.nome}`,
        detalhe: `Período até ${br(fim)} ainda não fechado`,
      })
    }
    const prox = club ? proximoDia16 : proximoDia1
    const d = diasAte(prox, hoje)
    if (d > 0 && d <= ROTINA_DIAS) {
      out.push({
        chave: `rotina-fechamento:${u.id}:${prox}`, grupo: 'rotina', urgente: false, link: '/admin/relatorios/pagamentos-coaches',
        titulo: `Fechamento dos coaches — ${u.nome} ${emDias(d)}`,
        detalhe: `Dia ${br(prox)}`,
      })
    }
  }

  return out
}
