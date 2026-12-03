// Lista única da equipe para as telas do RH. Só LÊ as duas bases que já existem:
// `coaches` (professor e estagiário de aula) e `funcionarios` (recepção, limpeza,
// estagiário de recepção...). Não funde nada.
import { SupabaseClient } from '@supabase/supabase-js'

export type Tipo = 'professor' | 'estagiario' | 'funcionario'
export type Casa = 'ct' | 'club' | 'geral'

export type Pessoa = {
  chave: string
  base: 'coaches' | 'funcionarios'
  id: string
  nome: string
  tipo: Tipo
  funcao: string
  casas: Casa[]
  unidades: string[]
  inicio: string | null
  saida: string | null
  ativo: boolean
}

export const TIPO_LABEL: Record<Tipo, string> = {
  professor: 'Professor',
  estagiario: 'Estagiário',
  funcionario: 'Funcionário',
}
export const TIPO_PLURAL: Record<Tipo, string> = {
  professor: 'Professores',
  estagiario: 'Estagiários',
  funcionario: 'Funcionários',
}
export const TIPO_COR: Record<Tipo, string> = {
  professor: 'bg-blue-100 text-blue-700',
  estagiario: 'bg-amber-100 text-amber-700',
  funcionario: 'bg-gray-100 text-gray-700',
}
export const CASA_LABEL: Record<Casa, string> = { ct: 'CT', club: 'Club', geral: 'Geral' }

export function fmtData(d: string | null): string {
  if (!d) return '—'
  const [y, m, dd] = d.slice(0, 10).split('-')
  return `${dd}/${m}/${y}`
}

function casaDaUnidade(tipo: string | null | undefined): Casa {
  return tipo === 'ct' ? 'ct' : 'club'
}

export async function carregarPessoas(supabase: SupabaseClient): Promise<{ pessoas: Pessoa[]; erro: boolean }> {
  const [rUn, rCo, rCu, rFu] = await Promise.all([
    supabase.from('unidades').select('id, nome, tipo'),
    supabase.from('coaches').select('id, nome, cargo, ativo, data_inicio, data_saida').order('nome'),
    supabase.from('coach_unidades').select('coach_id, unidade_id, ativo'),
    supabase.from('funcionarios').select('id, nome, cargo, tipo, unidade_id, data_admissao, data_desligamento, ativo').order('nome'),
  ])
  if (rUn.error || rCo.error || rCu.error || rFu.error) return { pessoas: [], erro: true }

  const unidades = new Map<string, { nome: string; tipo: string }>()
  for (const u of rUn.data || []) unidades.set(u.id, { nome: u.nome, tipo: u.tipo })

  const vinculos = new Map<string, string[]>()
  for (const v of rCu.data || []) {
    if (v.ativo === false) continue
    vinculos.set(v.coach_id, [...(vinculos.get(v.coach_id) || []), v.unidade_id])
  }

  const lista: Pessoa[] = []
  for (const c of rCo.data || []) {
    const us = (vinculos.get(c.id) || []).map((id) => unidades.get(id)).filter(Boolean) as { nome: string; tipo: string }[]
    lista.push({
      chave: `c-${c.id}`,
      base: 'coaches',
      id: c.id,
      nome: c.nome,
      tipo: c.cargo === 'professor' ? 'professor' : 'estagiario',
      funcao: 'Coach',
      casas: Array.from(new Set(us.map((u) => casaDaUnidade(u.tipo)))),
      unidades: us.map((u) => u.nome),
      inicio: c.data_inicio,
      saida: c.data_saida,
      ativo: !!c.ativo,
    })
  }
  for (const f of rFu.data || []) {
    const u = f.unidade_id ? unidades.get(f.unidade_id) : null
    lista.push({
      chave: `f-${f.id}`,
      base: 'funcionarios',
      id: f.id,
      nome: f.nome,
      tipo: f.tipo === 'estagiario' ? 'estagiario' : 'funcionario',
      funcao: f.cargo || '—',
      casas: [u ? casaDaUnidade(u.tipo) : 'geral'],
      unidades: [u ? u.nome : 'Geral'],
      inicio: f.data_admissao,
      saida: f.data_desligamento,
      ativo: !!f.ativo,
    })
  }
  lista.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
  return { pessoas: lista, erro: false }
}
