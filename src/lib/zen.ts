// Cliente do portal Questor Zen da Contabem (contabilidade).
// Não há API REST documentada para o cliente: entra com o token do usuário
// (Minha Conta › Token API Questor Zen, em ZEN_TOKEN) e usa os mesmos endereços
// internos que as telas do portal usam. SÓ LEITURA: nunca chamar arquivar/enviar.
// Baixar o PDF não muda o status "Novo" no portal (testado 15/12/2026).

const BASE = (process.env.ZEN_BASE_URL || 'https://contabem.app.questorpublico.com.br').replace(/\/$/, '')

export type EmpresaZen = 'matriz' | 'filial_2' | 'filial_3'

// CompanyId no Zen → empresa. Matriz = JustClub Vila Olímpia, Filial 2 = Pinheiros, Filial 3 = Just CT.
export const EMPRESAS_ZEN: { empresa: EmpresaZen; companyId: string; cnpj: string }[] = [
  { empresa: 'matriz', companyId: '5c33470d4b54161c54c23b00', cnpj: '26.625.454/0001-41' },
  { empresa: 'filial_2', companyId: '66ba67afcb19cf12387f40f8', cnpj: '26.625.454/0002-22' },
  { empresa: 'filial_3', companyId: '67913f60cb19cf13b0915268', cnpj: '26.625.454/0003-03' },
]

// Categorias do Zen que são só leitura (o resto vai para a fila de Pagamentos para conferir).
const CATEGORIAS_COMUNICADO = ['circulares', 'publicações legais', 'publicacoes legais']

export function tipoDoDocumento(categoria: string): 'pagamento' | 'comunicado' {
  return CATEGORIAS_COMUNICADO.includes(categoria.trim().toLowerCase()) ? 'comunicado' : 'pagamento'
}

export type DocumentoZen = {
  Id: string
  Title: string
  CategoryDescription: string
  DateCreation: string // dd/mm/aaaa
  DateExpire: string
  Competence: string
  UserCreateName: string | null
  DownloadId: string | null
  DownloadFilename: string | null
  ShouldToFileAfterDownload: boolean
}

// dd/mm/aaaa → aaaa-mm-dd (ou null)
export function dataZen(s: string | null | undefined): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec((s || '').trim())
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null
}

function ddmmaaaa(d: Date): string {
  return d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' })
}

// O que o botão Download do portal manda para baixar um documento (null = sem arquivo).
export function refDownload(d: DocumentoZen): string | null {
  if (!d.DownloadId) return null
  return `${d.Id}|${d.DownloadId}|${d.DownloadFilename}|${d.ShouldToFileAfterDownload}`
}

export function zenConfigurado(): boolean {
  return !!process.env.ZEN_TOKEN
}

// Uma sessão no Zen (cookies próprios). Não imprime nem devolve token/cookies.
export class SessaoZen {
  private jar = new Map<string, string>()

  private cookie() {
    return Array.from(this.jar, ([k, v]) => `${k}=${v}`).join('; ')
  }

  private async req(caminho: string, init: RequestInit = {}): Promise<Response> {
    let url = caminho.startsWith('http') ? caminho : BASE + caminho
    let opt: RequestInit = init
    for (let i = 0; i < 8; i++) {
      const res = await fetch(url, {
        ...opt,
        redirect: 'manual',
        cache: 'no-store',
        headers: { ...(opt.headers as Record<string, string> | undefined), cookie: this.cookie() },
      })
      const sets = (res.headers as any).getSetCookie?.() as string[] | undefined
      for (const c of sets || []) {
        const kv = c.split(';')[0]
        const j = kv.indexOf('=')
        if (j > 0) this.jar.set(kv.slice(0, j).trim(), kv.slice(j + 1))
      }
      const loc = res.headers.get('location')
      if (res.status >= 300 && res.status < 400 && loc) {
        url = new URL(loc, url).toString()
        opt = {} // redirecionamento depois de POST vira GET
        continue
      }
      return res
    }
    throw new Error('Zen: redirecionamentos demais')
  }

  async entrar(): Promise<void> {
    const token = process.env.ZEN_TOKEN
    if (!token) throw new Error('ZEN_TOKEN ausente')
    const res = await this.req(`/entrarcomtoken?token=${encodeURIComponent(token)}`)
    if (res.status !== 200 || this.jar.size === 0) throw new Error(`Zen: login com token falhou (${res.status})`)
    const html = await res.text()
    if (!/JUST RUN/i.test(html)) throw new Error('Zen: login não chegou ao painel (token inválido ou redefinido?)')
  }

  // O portal às vezes devolve 500 avulso aqui (visto 15/12): tenta até 3 vezes.
  async trocarEmpresa(companyId: string): Promise<void> {
    let status = 0
    for (let tentativa = 0; tentativa < 3; tentativa++) {
      if (tentativa) await new Promise(r => setTimeout(r, 2000 * tentativa))
      const res = await this.req('/trocarempresa', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-requested-with': 'XMLHttpRequest' },
        body: `CompanyId=${encodeURIComponent(companyId)}`,
      })
      status = res.status
      if (status === 200) return
    }
    throw new Error(`Zen: troca de empresa falhou (${status})`)
  }

  async empresaAtual(): Promise<string | null> {
    const html = await (await this.req('/cliente/painel')).text()
    return (/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/.exec(html) || [null])[0]
  }

  // Documentos recebidos da empresa atual, enviados entre as datas.
  async listar(desde: Date, ate: Date): Promise<DocumentoZen[]> {
    const q = new URLSearchParams({
      sEcho: '1', iColumns: '7', iDisplayStart: '0', iDisplayLength: '1000',
      mDataProp_0: 'function', mDataProp_1: 'Title', mDataProp_2: 'Status', mDataProp_3: 'CategoryDescription',
      mDataProp_4: 'DateCreation', mDataProp_5: 'DateExpire', mDataProp_6: 'Id',
      Received: 'Document.Forward', Name: '', Key: '', DeadlineDate: '', 'category[]': '', UserSearch: '',
      Status: '', Period: 'periodo', PeriodStart: ddmmaaaa(desde), PeriodEnd: ddmmaaaa(ate),
    })
    const res = await this.req(`/cliente/documentos/listar?${q}`, { headers: { 'x-requested-with': 'XMLHttpRequest' } })
    if (res.status !== 200) throw new Error(`Zen: listar falhou (${res.status})`)
    const j = await res.json()
    if (!Array.isArray(j?.aaData)) throw new Error('Zen: resposta da lista mudou de formato')
    return j.aaData as DocumentoZen[]
  }

  // Baixa o arquivo do documento (o mesmo GET do botão Download do portal).
  // ref = refDownload(d), guardado em contabilidade_documentos.zen_download_ref.
  async baixar(ref: string): Promise<{ bytes: Buffer; mime: string }> {
    const sel = JSON.stringify([ref], null, 2)
    const res = await this.req(
      `/cliente/transferenciaArquivo/downloaddocumentosselecionados?generateLog=True&idListDocumentsSelected=${encodeURIComponent(sel)}`
    )
    const mime = (res.headers.get('content-type') || '').split(';')[0].trim()
    if (res.status !== 200 || /html|json/.test(mime)) throw new Error(`Zen: download falhou (${res.status} ${mime})`)
    return { bytes: Buffer.from(await res.arrayBuffer()), mime }
  }
}
