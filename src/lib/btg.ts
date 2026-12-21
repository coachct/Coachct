// Conexão com a API do BTG Pactual Empresas. Só servidor.
//
// Login por Authorization Code (BTG Id): Ricardo ou Ju clicam em "Conectar BTG",
// entram com o login do BTG e autorizam; o BTG devolve um código na rota
// /api/btg/callback, que troca por access token (24h) + refresh token (10 dias,
// renovável). Os tokens ficam em btg_conexao (sem policy: só service_role lê).
//
// Ambiente vem de BTG_AMBIENTE ('sandbox' | 'producao'). Credenciais do app:
// BTG_CLIENT_ID e BTG_CLIENT_SECRET (cadastradas na Vercel, nunca no código).
//
// Em produção o login tem de ser de usuário OPERADOR ou superior; usuário só
// "desenvolvedor" gera token que falha nas chamadas (doc do BTG).
import { createClient, SupabaseClient } from '@supabase/supabase-js'

/** Cliente service_role que SEMPRE lê fresco do banco. Sem o no-store o Next
 *  cacheia o GET do Supabase e a conexão fica presa no 1º valor lido (mesmo
 *  problema do totem). Use este em todas as rotas do BTG. */
export function btgDb(): SupabaseClient {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: (input: any, init?: any) => fetch(input, { ...init, cache: 'no-store' }) },
  })
}

export type AmbienteBTG = 'sandbox' | 'producao'

export const BTG_REDIRECT_URI = 'https://www.justclubct.com.br/api/btg/callback'
export const BTG_ESCOPOS = 'openid brn:btg:empresas:banking:payments brn:btg:empresas:banking:direct-debit.readonly brn:btg:empresas:banking:authorized-direct-debits.readonly'

const HOSTS: Record<AmbienteBTG, { id: string; api: string }> = {
  sandbox: { id: 'https://id.sandbox.btgpactual.com', api: 'https://api.sandbox.empresas.btgpactual.com' },
  producao: { id: 'https://id.btgpactual.com', api: 'https://api.empresas.btgpactual.com' },
}

// Margem para não usar um access token que vence no meio da chamada.
const MARGEM_MS = 5 * 60 * 1000
const REFRESH_DIAS = 10

export function ambienteBTG(): AmbienteBTG {
  return process.env.BTG_AMBIENTE === 'producao' ? 'producao' : 'sandbox'
}

export function btgConfigurado(): boolean {
  return !!process.env.BTG_CLIENT_ID && !!process.env.BTG_CLIENT_SECRET
}

export function urlApiBTG(): string {
  return HOSTS[ambienteBTG()].api
}

export function urlAutorizacao(state: string): string {
  const p = new URLSearchParams({
    client_id: process.env.BTG_CLIENT_ID || '',
    response_type: 'code',
    redirect_uri: BTG_REDIRECT_URI,
    scope: BTG_ESCOPOS,
    prompt: 'login',
    state,
  })
  return `${HOSTS[ambienteBTG()].id}/oauth2/authorize?${p.toString()}`
}

type RespostaToken = {
  access_token: string
  refresh_token: string
  expires_in: number
  scope?: string
}

async function pedirToken(corpo: Record<string, string>): Promise<RespostaToken> {
  const basic = Buffer.from(`${process.env.BTG_CLIENT_ID}:${process.env.BTG_CLIENT_SECRET}`).toString('base64')
  const r = await fetch(`${HOSTS[ambienteBTG()].id}/oauth2/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${basic}`,
    },
    body: new URLSearchParams(corpo).toString(),
    cache: 'no-store',
  })
  const texto = await r.text()
  if (!r.ok) throw new Error(`BTG token ${r.status}: ${texto.slice(0, 300)}`)
  const j = JSON.parse(texto)
  if (!j?.access_token || !j?.refresh_token) throw new Error('BTG não devolveu os tokens.')
  return j
}

async function gravar(supabase: SupabaseClient, t: RespostaToken, userId?: string | null) {
  const agora = Date.now()
  const linha: Record<string, unknown> = {
    ambiente: ambienteBTG(),
    access_token: t.access_token,
    refresh_token: t.refresh_token,
    access_expira_em: new Date(agora + (Number(t.expires_in) || 86400) * 1000).toISOString(),
    refresh_expira_em: new Date(agora + REFRESH_DIAS * 86400 * 1000).toISOString(),
    escopo: t.scope ?? null,
    atualizado_em: new Date(agora).toISOString(),
    ultimo_erro: null,
  }
  if (userId) {
    linha.conectado_por = userId
    linha.conectado_em = new Date(agora).toISOString()
  }
  const { error } = await supabase.from('btg_conexao').upsert(linha, { onConflict: 'ambiente' })
  if (error) throw new Error('Não consegui gravar a conexão com o BTG.')
}

/** Troca o código do login pelos tokens e grava. */
export async function concluirLogin(supabase: SupabaseClient, code: string, userId: string) {
  const t = await pedirToken({
    grant_type: 'authorization_code',
    code,
    redirect_uri: BTG_REDIRECT_URI,
  })
  await gravar(supabase, t, userId)
}

/** Renova usando o refresh token. Usado pelo cron e quando o access vence. */
export async function renovar(supabase: SupabaseClient): Promise<void> {
  const { data } = await supabase
    .from('btg_conexao')
    .select('refresh_token, refresh_expira_em')
    .eq('ambiente', ambienteBTG())
    .maybeSingle()
  if (!data) throw new Error('BTG não conectado.')
  if (new Date(data.refresh_expira_em).getTime() <= Date.now()) {
    throw new Error('A conexão com o BTG expirou. Conecte de novo.')
  }
  try {
    const t = await pedirToken({ grant_type: 'refresh_token', refresh_token: data.refresh_token })
    await gravar(supabase, t)
  } catch (e) {
    await supabase
      .from('btg_conexao')
      .update({ ultimo_erro: e instanceof Error ? e.message.slice(0, 500) : 'erro', atualizado_em: new Date().toISOString() })
      .eq('ambiente', ambienteBTG())
    throw e
  }
}

/** Access token válido, renovando se estiver perto de vencer. */
export async function tokenBTG(supabase: SupabaseClient): Promise<string> {
  const { data } = await supabase
    .from('btg_conexao')
    .select('access_token, access_expira_em')
    .eq('ambiente', ambienteBTG())
    .maybeSingle()
  if (!data) throw new Error('BTG não conectado.')
  if (new Date(data.access_expira_em).getTime() - MARGEM_MS > Date.now()) return data.access_token
  await renovar(supabase)
  const { data: novo } = await supabase
    .from('btg_conexao')
    .select('access_token')
    .eq('ambiente', ambienteBTG())
    .maybeSingle()
  if (!novo) throw new Error('BTG não conectado.')
  return novo.access_token
}

/** CNPJ (só números) da empresa pagadora em cada ambiente. No sandbox o BTG
 *  só tem a empresa fictícia dele; em produção vem de BTG_COMPANY_ID. */
export function empresaBTG(): string {
  if (ambienteBTG() === 'sandbox') return '30306294000145'
  return (process.env.BTG_COMPANY_ID || '').replace(/\D/g, '')
}

/** Chamada autenticada à API do BTG. Devolve status e corpo como vieram
 *  (o BTG responde 207 em lote parcial, então não dá para olhar só r.ok). */
export async function chamarBTG(
  supabase: SupabaseClient,
  metodo: 'GET' | 'POST' | 'DELETE',
  caminho: string,
  corpo?: unknown,
  cabecalhos: Record<string, string> = {},
): Promise<{ status: number; corpo: unknown }> {
  const token = await tokenBTG(supabase)
  const r = await fetch(`${urlApiBTG()}${caminho}`, {
    method: metodo,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      ...(corpo !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...cabecalhos,
    },
    body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
    cache: 'no-store',
  })
  const texto = await r.text()
  let json: unknown = texto
  try {
    json = texto ? JSON.parse(texto) : null
  } catch {
    // corpo não-JSON: devolve o texto
  }
  return { status: r.status, corpo: json }
}

/** Situação da conexão para a tela (sem token nenhum). */
export async function statusBTG(supabase: SupabaseClient) {
  const { data } = await supabase
    .from('btg_conexao')
    .select('access_expira_em, refresh_expira_em, conectado_em, atualizado_em, ultimo_erro')
    .eq('ambiente', ambienteBTG())
    .maybeSingle()
  return {
    ambiente: ambienteBTG(),
    configurado: btgConfigurado(),
    conectado: !!data && new Date(data.refresh_expira_em).getTime() > Date.now(),
    conectadoEm: data?.conectado_em ?? null,
    renovadoEm: data?.atualizado_em ?? null,
    expiraEm: data?.refresh_expira_em ?? null,
    ultimoErro: data?.ultimo_erro ?? null,
  }
}
