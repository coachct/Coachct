// Documentos do RH — regras comuns às rotas /api/rh/documentos (equipe) e
// /api/rh/envio (link público do estagiário). Só servidor.
import { NextRequest, NextResponse } from 'next/server'
import { SupabaseClient } from '@supabase/supabase-js'
import { supabaseAdmin } from '@/lib/api-admin'
import { podeVerRH } from '@/lib/rh'

export const RH_BUCKET = 'rh-documentos'
export const RH_MAX_BYTES = 15 * 1024 * 1024
export const RH_MIMES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']

// O que o estagiário envia pelo link.
export const TIPOS_ESTAGIARIO = ['termo_compromisso', 'documento', 'seguro'] as const
// O que a equipe pode guardar (inclui o termo já assinado, que volta pro estagiário).
export const TIPOS_EQUIPE = ['termo_compromisso', 'documento', 'seguro', 'termo_assinado', 'outro'] as const

export const BASES = ['coaches', 'funcionarios'] as const
export type Base = (typeof BASES)[number]

export function baseValida(b: any): b is Base {
  return BASES.includes(b)
}
export function uuidValido(s: any): boolean {
  return typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)
}

/** Só Ricardo e Ju. Valida o token do login no servidor. */
export async function exigirRH(
  req: NextRequest
): Promise<{ erro: NextResponse | null; userId: string; supabase: SupabaseClient }> {
  const supabase = supabaseAdmin()
  const cab = req.headers.get('authorization') || ''
  const token = cab.startsWith('Bearer ') ? cab.slice(7) : ''
  if (!token) return { erro: NextResponse.json({ error: 'Não autenticado' }, { status: 401 }), userId: '', supabase }
  const { data, error } = await supabase.auth.getUser(token)
  if (error || !data?.user) {
    return { erro: NextResponse.json({ error: 'Sessão inválida' }, { status: 401 }), userId: '', supabase }
  }
  if (!podeVerRH(data.user.id)) {
    return { erro: NextResponse.json({ error: 'Sem permissão' }, { status: 403 }), userId: '', supabase }
  }
  return { erro: null, userId: data.user.id, supabase }
}

export async function pessoaExiste(supabase: SupabaseClient, base: Base, id: string): Promise<{ nome: string } | null> {
  const { data } = await supabase.from(base).select('nome').eq('id', id).maybeSingle()
  return data ? { nome: data.nome } : null
}

function pastaDe(base: Base, pessoaId: string) {
  return `${base}/${pessoaId}`
}

/** Passo 1 do upload: devolve um endereço assinado para o navegador mandar o
 *  arquivo direto pro Storage (a Vercel corta corpo de requisição acima de ~4,5 MB). */
export async function iniciarUpload(
  supabase: SupabaseClient,
  base: Base,
  pessoaId: string,
  tipo: string,
  nome: string,
  mime: string,
  tamanho: number
): Promise<{ erro?: string; path?: string; uploadToken?: string }> {
  if (!RH_MIMES.includes(mime)) return { erro: 'Envie em PDF ou imagem (JPG/PNG).' }
  if (!(tamanho > 0) || tamanho > RH_MAX_BYTES) return { erro: 'Arquivo muito grande (máx 15 MB).' }
  const safe = String(nome || 'arquivo').replace(/[^\w.\-]+/g, '_').slice(-80)
  const path = `${pastaDe(base, pessoaId)}/${Date.now()}-${tipo}-${safe}`
  const { data, error } = await supabase.storage.from(RH_BUCKET).createSignedUploadUrl(path)
  if (error || !data?.token) return { erro: 'Não consegui preparar o envio.' }
  return { path, uploadToken: data.token }
}

/** Passo 2: confere que o arquivo chegou ao Storage na pasta da pessoa e registra. */
export async function confirmarUpload(
  supabase: SupabaseClient,
  dados: {
    base: Base
    pessoaId: string
    tipo: string
    path: string
    nome: string
    mime: string
    origem: 'link' | 'equipe'
    conviteId?: string | null
    enviadoPor?: string | null
  }
): Promise<{ erro?: string }> {
  const pasta = pastaDe(dados.base, dados.pessoaId)
  const arquivo = String(dados.path || '').slice(pasta.length + 1)
  if (!String(dados.path || '').startsWith(pasta + '/') || !arquivo || arquivo.includes('/')) {
    return { erro: 'Arquivo inválido.' }
  }
  const { data: lista } = await supabase.storage.from(RH_BUCKET).list(pasta, { search: arquivo })
  if (!(lista || []).some((o) => o.name === arquivo)) return { erro: 'O arquivo não chegou. Tente de novo.' }

  const { error } = await supabase.from('rh_documentos').insert({
    base: dados.base,
    pessoa_id: dados.pessoaId,
    tipo: dados.tipo,
    arquivo_path: dados.path,
    arquivo_nome: String(dados.nome || arquivo).slice(0, 200),
    mime: dados.mime,
    origem: dados.origem,
    convite_id: dados.conviteId ?? null,
    enviado_por: dados.enviadoPor ?? null,
  })
  if (error) return { erro: 'Não consegui registrar o documento.' }
  return {}
}
