// src/lib/instagram/canal.ts
//
// Envio de DM pelo Instagram (Graph API) + histórico da conversa
// (tabela instagram_mensagens). Usado pelo webhook do Instagram.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { TurnoConversa } from './agente-info'
import { corrigirDominioSite } from '@/lib/whatsapp/canal'

const GRAPH_VERSION = 'v21.0'

/**
 * Envia uma DM de texto pelo Instagram.
 * Endpoint: POST /{IG_ACCOUNT_ID}/messages com recipient = IGSID do usuário.
 * (Confirmar conta/permissões na config da Meta; usa INSTAGRAM_TOKEN.)
 */
export type EnvioResultado = { ok: boolean; status?: number; erro?: string }

export async function enviarTextoInstagram(igsid: string, texto: string): Promise<EnvioResultado> {
  const accountId = process.env.INSTAGRAM_ACCOUNT_ID
  const token = process.env.INSTAGRAM_TOKEN
  if (!accountId || !token) {
    console.error('[instagram/canal] INSTAGRAM_ACCOUNT_ID ou INSTAGRAM_TOKEN ausente')
    return { ok: false, erro: 'config ausente (INSTAGRAM_ACCOUNT_ID/INSTAGRAM_TOKEN)' }
  }
  const corpo = JSON.stringify({
    recipient: { id: igsid },
    message: { text: corrigirDominioSite(texto) },
    messaging_type: 'RESPONSE',
  })
  // Até 3 tentativas: falha de REDE (fetch rejeita → não chegou) e erros TRANSITÓRIOS do
  // servidor (429 rate limit, 5xx) merecem retry. Erro 4xx (janela de 24h, permissão, token)
  // não adianta repetir — retorna o erro pra quem chamou SINALIZAR (antes era engolido e a
  // mensagem sumia só pro cliente, ficando no painel como se tivesse ido — caso real 11/12).
  let ultimoErro = ''
  let ultimoStatus: number | undefined
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    try {
      const resp = await fetch(`https://graph.instagram.com/${GRAPH_VERSION}/${accountId}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: corpo,
      })
      if (resp.ok) return { ok: true, status: resp.status }
      ultimoStatus = resp.status
      ultimoErro = await resp.text().catch(() => '')
      console.error(`[instagram/canal] falha ao enviar (tentativa ${tentativa}, ${resp.status}): ${ultimoErro}`)
      const transitorio = resp.status === 429 || resp.status >= 500
      if (!transitorio) break // 4xx não transitório: não repete
    } catch (e: any) {
      ultimoErro = e?.message ?? 'erro de rede'
      ultimoStatus = undefined
      console.error(`[instagram/canal] erro de rede ao enviar (tentativa ${tentativa}): ${ultimoErro}`)
    }
    if (tentativa < 3) await new Promise((r) => setTimeout(r, 400 * tentativa))
  }
  return { ok: false, status: ultimoStatus, erro: `${ultimoStatus ?? 'rede'}: ${ultimoErro}`.slice(0, 500) }
}

/** Últimos turnos da conversa desse usuário do Instagram (ordem cronológica). */
export async function carregarHistoricoInstagram(
  supabase: SupabaseClient,
  igsid: string,
  limite = 10,
): Promise<TurnoConversa[]> {
  const { data, error } = await supabase
    .from('instagram_mensagens')
    .select('role, conteudo')
    .eq('igsid', igsid)
    .order('criado_em', { ascending: false })
    .limit(limite)
  if (error || !data) return []
  return data.reverse().map((m: any) => ({ role: m.role, content: m.conteudo }))
}

/** Salva um turno (user ou assistant) no histórico do Instagram. */
export async function salvarMensagemInstagram(
  supabase: SupabaseClient,
  params: { igsid: string; role: 'user' | 'assistant'; conteudo: string; autor?: 'bot' | 'humano' },
): Promise<string | null> {
  // Assistente: salva já sanitizado (igual ao envio), pro painel mostrar o que a
  // pessoa recebeu (e o histórico não reinjetar "Boa pergunta" etc.).
  const conteudo = params.role === 'assistant' ? corrigirDominioSite(params.conteudo) : params.conteudo
  const row: any = { igsid: params.igsid, role: params.role, conteudo }
  if (params.autor) row.autor = params.autor
  const { data, error } = await supabase.from('instagram_mensagens').insert(row).select('id').single()
  if (error) {
    console.error('[instagram/canal] falha ao salvar mensagem:', error.message)
    return null
  }
  return (data as any)?.id ?? null
}

/** Marca uma mensagem já salva como NÃO entregue (envio falhou), guardando o erro. */
export async function marcarNaoEntregueInstagram(
  supabase: SupabaseClient,
  id: string,
  erro: string,
): Promise<void> {
  const { error } = await supabase
    .from('instagram_mensagens')
    .update({ entregue: false, erro_envio: erro })
    .eq('id', id)
  if (error) console.error('[instagram/canal] falha ao marcar não entregue:', error.message)
}

/** Conversa do Instagram está sob atendimento humano? (instagram_controle.modo_humano) */
export async function emModoHumanoInstagram(supabase: SupabaseClient, igsid: string): Promise<boolean> {
  const { data } = await supabase
    .from('instagram_controle')
    .select('modo_humano')
    .eq('igsid', igsid)
    .maybeSingle()
  return !!(data as any)?.modo_humano
}
