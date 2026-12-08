// TV do Running + Funcional (JustClub Vila Olímpia): treino em blocos (Bloco 1, Bloco 2…).
// A Ju cadastra os exercícios e o tempo de cada bloco; na TV o bloco roda 2 vezes, com a troca
// no meio: quem começa no funcional faz, depois quem desce da esteira faz o mesmo bloco.
import { UNIDADE_VO, novoId } from '@/lib/hibrido'

export interface BlocoRF {
  id: string
  exercicios: string
  duracao_seg: number
}

export interface TreinoRF {
  id: string | null
  nome: string
  aquecimento_desc: string
  aquecimento_seg: number
  explicacao_desc: string
  explicacao_seg: number
  transicao_seg: number
  intervalo_seg: number
  blocos: BlocoRF[]
}

export type SegRF =
  | { tipo: 'aquecimento'; dur: number; desc: string }
  | { tipo: 'explicacao'; dur: number; desc: string }
  | { tipo: 'bloco'; dur: number; bloco: number; vez: 1 | 2 }
  | { tipo: 'troca'; dur: number; bloco: number }
  | { tipo: 'intervalo'; dur: number; bloco: number }

// Aula inteira: abertura e, para cada bloco, 1ª vez → troca → 2ª vez. Entre um bloco e outro entra o intervalo
// (para explicar o próximo bloco); depois do último bloco não tem intervalo.
export function linhaRF(t: TreinoRF): SegRF[] {
  const out: SegRF[] = []
  if (t.aquecimento_seg > 0) out.push({ tipo: 'aquecimento', dur: t.aquecimento_seg, desc: t.aquecimento_desc })
  if (t.explicacao_seg > 0) out.push({ tipo: 'explicacao', dur: t.explicacao_seg, desc: t.explicacao_desc })
  let teveBloco = false
  t.blocos.forEach((b, bi) => {
    if (b.duracao_seg <= 0) return
    if (teveBloco && t.intervalo_seg > 0) out.push({ tipo: 'intervalo', dur: t.intervalo_seg, bloco: bi })
    teveBloco = true
    out.push({ tipo: 'bloco', dur: b.duracao_seg, bloco: bi, vez: 1 })
    if (t.transicao_seg > 0) out.push({ tipo: 'troca', dur: t.transicao_seg, bloco: bi })
    out.push({ tipo: 'bloco', dur: b.duracao_seg, bloco: bi, vez: 2 })
  })
  return out
}

export const totalRF = (t: TreinoRF) => linhaRF(t).reduce((s, x) => s + x.dur, 0)

export function treinoRFVazio(): TreinoRF {
  return { id: null, nome: '', aquecimento_desc: '', aquecimento_seg: 0, explicacao_desc: '', explicacao_seg: 0, transicao_seg: 0, intervalo_seg: 0, blocos: [blocoRFVazio()] }
}

export const blocoRFVazio = (): BlocoRF => ({ id: novoId(), exercicios: '', duracao_seg: 0 })

const txt = (v: any) => (v == null ? '' : String(v))

export function treinoRFDoBanco(r: any): TreinoRF {
  return {
    id: r.id,
    nome: txt(r.nome),
    aquecimento_desc: txt(r.aquecimento_desc),
    aquecimento_seg: r.aquecimento_seg || 0,
    explicacao_desc: txt(r.explicacao_desc),
    explicacao_seg: r.explicacao_seg || 0,
    transicao_seg: r.transicao_seg || 0,
    intervalo_seg: r.intervalo_seg || 0,
    blocos: (Array.isArray(r.blocos) ? r.blocos : []).map((b: any) => ({
      id: txt(b.id) || novoId(),
      exercicios: txt(b.exercicios),
      duracao_seg: Number(b.duracao_seg) || 0,
    })),
  }
}

export async function carregarTreinoRF(supabase: any, id: string): Promise<TreinoRF | null> {
  const { data } = await supabase.from('running_tv_treinos').select('*').eq('id', id).maybeSingle()
  return data ? treinoRFDoBanco(data) : null
}

export async function listarTreinosRF(supabase: any) {
  const { data, error } = await supabase
    .from('running_tv_treinos')
    .select('*')
    .eq('unidade_id', UNIDADE_VO)
    .order('atualizado_em', { ascending: false })
  return { data: ((data || []) as any[]).map(treinoRFDoBanco), error }
}

export async function salvarTreinoRF(supabase: any, t: TreinoRF): Promise<{ id: string | null; erro: string | null }> {
  const cab = {
    nome: t.nome.trim() || 'Treino Running + Funcional',
    unidade_id: UNIDADE_VO,
    aquecimento_desc: t.aquecimento_desc.trim() || null,
    aquecimento_seg: t.aquecimento_seg,
    explicacao_desc: t.explicacao_desc.trim() || null,
    explicacao_seg: t.explicacao_seg,
    transicao_seg: t.transicao_seg,
    intervalo_seg: t.intervalo_seg,
    blocos: t.blocos.map(b => ({ id: b.id, exercicios: b.exercicios.trim(), duracao_seg: b.duracao_seg })),
    atualizado_em: new Date().toISOString(),
  }
  if (t.id) {
    const { data, error } = await supabase.from('running_tv_treinos').update(cab).eq('id', t.id).select('id')
    if (error) return { id: null, erro: error.message }
    if (!data?.length) return { id: null, erro: 'Sem permissão para salvar' }
    return { id: t.id, erro: null }
  }
  const { data: u } = await supabase.auth.getUser()
  const { data, error } = await supabase
    .from('running_tv_treinos')
    .insert({ ...cab, criado_por: u?.user?.id || null })
    .select('id')
    .single()
  if (error || !data) return { id: null, erro: error?.message || 'Não foi possível criar o treino' }
  return { id: data.id as string, erro: null }
}

// Um treino por dia na sala (substitui o que estava programado na data).
export async function programarRF(supabase: any, data: string, treinoId: string) {
  const { error } = await supabase
    .from('running_tv_programacao')
    .upsert({ data, unidade_id: UNIDADE_VO, treino_id: treinoId }, { onConflict: 'data,unidade_id' })
  return error ? error.message : null
}
