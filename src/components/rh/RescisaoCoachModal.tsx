'use client'
// RH › Contratos e saídas — rescisão do coach (07/12/2026).
// Mesma conta e mesmo lançamento da tela Coaches, usando as MESMAS funções de
// src/lib/pagamento-coach.ts: período do dia 1º do mês da saída até a saída,
// aulas + horas por unidade + fixo proporcional do estagiário; uma despesa por
// unidade em Contas a Pagar, vencendo 10 dias depois da saída.
// Também mostra o que continua marcado para ele depois da saída (nada é cancelado).
import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { fmt } from '@/lib/utils'
import { periodoRescisao, totaisCoachPorUnidade, lancarPagamentoCoachUnidade, fixoProporcional, type TotalUnidade } from '@/lib/pagamento-coach'
import { X, DollarSign } from 'lucide-react'

const supabase = createClient()

function fmtData(s: string) {
  if (!s) return ''
  const [y, m, d] = s.split('T')[0].split('-')
  return `${d}/${m}/${y}`
}
function brl(v: number) {
  return `R$ ${v.toFixed(2).replace('.', ',')}`
}

export default function RescisaoCoachModal({ coachId, onFechar }: { coachId: string; onFechar: () => void }) {
  const [coach, setCoach] = useState<any>(null)
  const [unids, setUnids] = useState<any[]>([])
  const [linhas, setLinhas] = useState<TotalUnidade[]>([])
  const [jaGerada, setJaGerada] = useState(false)
  const [pagamentos, setPagamentos] = useState(0)
  const [conflitos, setConflitos] = useState<{ ct: any[]; club: any[] }>({ ct: [], club: [] })
  const [carregando, setCarregando] = useState(true)
  const [gerando, setGerando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  async function carregar() {
    setCarregando(true); setErro(null)
    const { data: c, error } = await supabase.from('coaches').select('*').eq('id', coachId).maybeSingle()
    if (error || !c) { setErro('Não foi possível carregar o cadastro.'); setCarregando(false); return }
    setCoach(c)
    if (!c.data_saida) { setCarregando(false); return }
    const p = periodoRescisao(c.data_saida)

    const [{ data: todas }, { data: cu }] = await Promise.all([
      supabase.from('unidades').select('id, nome, tipo').eq('ativo', true).order('tipo').order('nome'),
      supabase.from('coach_unidades').select('unidade_id').eq('coach_id', c.id).eq('ativo', true),
    ])
    const ids = (cu || []).map((x: any) => x.unidade_id)
    const us = (todas || []).filter((u: any) => ids.includes(u.id))
    setUnids(us)

    setLinhas(await totaisCoachPorUnidade(supabase, { coach: c, unidades: us, inicio: p.inicio, fim: p.fim }))

    // Rescisão já gerada para esta data? E quantos pagamentos já cobrem o período?
    const { data: pags } = await supabase.from('coach_pagamentos')
      .select('id, observacao, periodo_inicio, periodo_fim')
      .eq('coach_id', c.id).lte('periodo_inicio', p.fim).gte('periodo_fim', p.inicio)
    setJaGerada((pags || []).some((x: any) => String(x.observacao || '').startsWith('Rescisão')))
    setPagamentos((pags || []).filter((x: any) => !String(x.observacao || '').startsWith('Rescisão')).length)

    // O que continua marcado para ele DEPOIS da saída.
    const { data: ags } = await supabase.from('agendamentos')
      .select('data, horario').eq('coach_id', c.id)
      .gt('data', c.data_saida).neq('status', 'cancelado')
      .order('data').order('horario').limit(50)
    const { data: clubAulas } = await supabase.from('club_aulas')
      .select('id, horario').eq('coach_id', c.id).eq('ativo', true)
    const idsAulas = (clubAulas || []).map((a: any) => a.id)
    let club: any[] = []
    if (idsAulas.length) {
      const horaMap: Record<string, string> = {}
      for (const a of (clubAulas || [])) horaMap[a.id] = a.horario
      const { data: ocs } = await supabase.from('club_ocorrencias')
        .select('data, aula_id, coach_id').in('aula_id', idsAulas)
        .gt('data', c.data_saida).eq('status', 'ativa').order('data').limit(50)
      // Ocorrência com coach corrigido para outra pessoa já não é problema dele.
      club = (ocs || []).filter((oc: any) => !oc.coach_id || oc.coach_id === c.id)
        .map((oc: any) => ({ data: oc.data, horario: horaMap[oc.aula_id] || '' }))
    }
    setConflitos({ ct: ags || [], club })
    setCarregando(false)
  }

  useEffect(() => {
    carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coachId])

  const p = coach?.data_saida ? periodoRescisao(coach.data_saida) : null
  const fx = coach?.data_saida ? fixoProporcional(coach, coach.data_saida) : { dias: 0, diasMes: 0, valor: 0 }
  const total = linhas.reduce((s, l) => s + l.valor, 0) + fx.valor

  async function gerar() {
    if (!coach?.data_saida || !p) return
    setErro(null); setAviso(null)

    // Uma despesa por unidade. O fixo proporcional é do coach, não de uma unidade:
    // entra junto na unidade de maior valor (ou na primeira vinculada, se ele não
    // deu aula nem hora no período).
    const lancamentos = linhas.filter((l) => l.valor > 0).map((l) => ({
      unidade: { id: l.unidade_id, nome: l.unidade_nome },
      aulas: l.aulas, bonus: l.bonus, horas: l.horas, vhoras: l.vhoras, fixo: 0,
    }))
    if (fx.valor > 0) {
      if (lancamentos.length) {
        [...lancamentos].sort((a, b) => (b.bonus + b.vhoras) - (a.bonus + a.vhoras))[0].fixo = fx.valor
      } else if (unids[0]) {
        lancamentos.push({ unidade: { id: unids[0].id, nome: unids[0].nome }, aulas: 0, bonus: 0, horas: 0, vhoras: 0, fixo: fx.valor })
      }
    }
    if (!lancamentos.length) { setErro('Nada a pagar no período — rescisão não lançada.'); return }

    const tot = lancamentos.reduce((s, l) => s + l.bonus + l.vhoras + l.fixo, 0)
    if (!window.confirm(
      `Gerar rescisão de ${coach.nome}?\n\n` +
      `Período: ${fmtData(p.inicio)} a ${fmtData(p.fim)}\n` +
      `Valor: ${brl(tot)}${fx.valor > 0 ? ` (inclui fixo proporcional de ${fx.dias}/${fx.diasMes} dias)` : ''}\n` +
      `Vencimento: ${fmtData(p.vencimento)}\n\n` +
      `Sai ${lancamentos.length} despesa${lancamentos.length !== 1 ? 's' : ''} em contas a pagar (uma por unidade).`
    )) return

    setGerando(true)
    const ok: string[] = []
    const falhas: string[] = []
    for (const l of lancamentos) {
      const r = await lancarPagamentoCoachUnidade(supabase, {
        coach,
        unidade: l.unidade,
        inicio: p.inicio,
        fim: p.fim,
        totalAulas: l.aulas,
        bonus: l.bonus,
        totalHoras: l.horas,
        valorHoras: l.vhoras,
        fixo: l.fixo,
        competencia: p.competencia,
        vencimento: p.vencimento,
        rotulo: 'Rescisão',
      })
      if (r.pagou && !r.erro) ok.push(l.unidade.nome)
      else falhas.push(`${l.unidade.nome}: ${r.erro}`)
    }
    setGerando(false)
    if (falhas.length) { setErro(`${ok.length} despesa(s) lançada(s). Falhou em — ${falhas.join(' · ')}`); if (ok.length) setJaGerada(true); return }
    setJaGerada(true)
    setAviso(`Rescisão lançada: ${brl(tot)} em ${ok.length} despesa(s), vencendo ${fmtData(p.vencimento)}.`)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 py-6">
      <div className="max-h-full w-full max-w-lg overflow-y-auto rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-gray-900">Rescisão</h2>
            {coach && <p className="text-sm text-gray-500">{coach.nome}{coach.data_saida ? ` · saída em ${fmtData(coach.data_saida)}` : ''}</p>}
          </div>
          <button onClick={onFechar} disabled={gerando} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700">
            <X size={20} />
          </button>
        </div>

        <div className="space-y-4 px-6 py-5">
          {erro && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">{erro}</div>}
          {aviso && <div className="rounded-xl border border-green-200 bg-green-50 px-4 py-2.5 text-sm text-green-700">{aviso}</div>}

          {carregando ? (
            <div className="py-6 text-center text-sm text-gray-500">Calculando…</div>
          ) : !coach?.data_saida || !p ? (
            <div className="text-sm text-gray-500">Registre a data de saída primeiro.</div>
          ) : (
            <>
              {(conflitos.ct.length > 0 || conflitos.club.length > 0) && (
                <div className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-3">
                  <div className="mb-1 text-xs font-semibold text-orange-800">
                    Ainda há compromissos marcados para ele depois de {fmtData(coach.data_saida)}
                  </div>
                  <p className="mb-2 text-xs text-orange-700">Nada foi cancelado. Trate manualmente (remarcar aluno / corrigir coach da aula):</p>
                  <ul className="max-h-32 space-y-0.5 overflow-y-auto text-xs text-orange-800">
                    {conflitos.ct.map((a, i) => <li key={`ct${i}`}>• CT — {fmtData(a.data)} às {String(a.horario).slice(0, 5)}</li>)}
                    {conflitos.club.map((a, i) => <li key={`cl${i}`}>• Club — {fmtData(a.data)}{a.horario ? ` às ${String(a.horario).slice(0, 5)}` : ''}</li>)}
                  </ul>
                </div>
              )}

              <div className="text-xs text-gray-500">
                Período: {fmtData(p.inicio)} a {fmtData(p.fim)} · vencimento {fmtData(p.vencimento)}
              </div>

              {linhas.length === 0 && fx.valor <= 0 ? (
                <p className="text-sm italic text-gray-400">Nada a pagar no período.</p>
              ) : (
                <div className="space-y-1">
                  {linhas.map((l) => (
                    <div key={l.unidade_id} className="flex items-center justify-between border-b border-gray-100 pb-1 text-sm">
                      <div className="min-w-0">
                        <div className="text-gray-700">{l.unidade_nome}</div>
                        <div className="text-[11px] text-gray-400">
                          {l.aulas > 0 ? `${l.aulas} aula${l.aulas !== 1 ? 's' : ''}` : ''}
                          {l.aulas > 0 && l.horas > 0 ? ' · ' : ''}
                          {l.horas > 0 ? `${l.horas} h × ${fmt(coach.valor_hora)}` : ''}
                        </div>
                      </div>
                      <span className="font-semibold text-gray-900">{brl(l.valor)}</span>
                    </div>
                  ))}
                  {fx.valor > 0 && (
                    <div className="flex items-center justify-between border-b border-gray-100 pb-1 text-sm">
                      <div className="min-w-0">
                        <div className="text-gray-700">Salário fixo proporcional</div>
                        <div className="text-[11px] text-gray-400">
                          {fmt(coach.salario_fixo)}/mês × {fx.dias}/{fx.diasMes} dias trabalhados
                          {linhas.length > 0 ? ' · entra na despesa da unidade de maior valor' : ''}
                        </div>
                      </div>
                      <span className="font-semibold text-gray-900">{brl(fx.valor)}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between pt-1 text-sm">
                    <span className="font-semibold text-gray-900">Total da rescisão</span>
                    <span className="font-bold text-[#ff2d9b]">{brl(total)}</span>
                  </div>
                </div>
              )}

              {pagamentos > 0 && (
                <p className="rounded-lg border border-amber-100 bg-amber-50 px-3 py-2 text-xs text-amber-700">
                  Já existe {pagamentos} pagamento{pagamentos !== 1 ? 's' : ''} lançado{pagamentos !== 1 ? 's' : ''} cobrindo parte deste período. Confira em Contas a Pagar antes de gerar, para não pagar duas vezes.
                </p>
              )}
              {jaGerada && (
                <p className="rounded-lg border border-green-100 bg-green-50 px-3 py-2 text-xs text-green-700">
                  Rescisão já lançada para esta data de saída.
                </p>
              )}

              <div className="flex justify-end gap-2 border-t border-gray-100 pt-4">
                <button onClick={onFechar} disabled={gerando} className="rounded-xl border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700">Fechar</button>
                <button onClick={gerar} disabled={gerando || total <= 0 || jaGerada}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#ff2d9b] px-4 py-2 text-sm font-semibold text-white hover:bg-[#e0277f] disabled:opacity-50">
                  <DollarSign size={14} /> {gerando ? 'Lançando…' : `Gerar rescisão — ${brl(total)}`}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
