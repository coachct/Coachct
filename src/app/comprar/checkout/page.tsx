'use client'
import { useEffect, useRef, useState, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { dataBR, passouDaJanela, ERRO_CAMPANHA_ENCERRADA } from '@/lib/summer'
import { ehBlackFriday, bfResumoCheckout } from '@/lib/blackFriday'
import { rastrear, sessaoId, origemSalva } from '@/lib/rastreio'
import { TREINO_AVULSO_PRODUTO_ID } from '@/lib/utils'
import { salvarPixAberto, lerPixAberto, limparPixAberto } from '@/lib/pixAberto'
import { APP_PRO_PRODUTO_ID, carregarAppProOferta } from '@/lib/appPro'
import { CLUB_EXTRA_PRODUTO_ID, carregarClubExtraOferta, ERRO_CLUB_EXTRA_NAO_ELEGIVEL } from '@/lib/clubExtra'

const ACCENT = '#ff2d9b'

type Etapa = 'auth' | 'login' | 'cadastro' | 'pagamento' | 'processando'
type MetodoPagamento = 'pix' | 'cartao'

export default function CheckoutPage() {
  return (
    <Suspense fallback={
      <div style={{ minHeight: '100vh', background: '#080808', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <style>{`@keyframes spin { to { transform: rotate(360deg) } }`}</style>
        <div style={{ width: 32, height: 32, border: `4px solid ${ACCENT}`, borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
      </div>
    }>
      <CheckoutContent />
    </Suspense>
  )
}

function CheckoutContent() {
  const router = useRouter()
  const supabase = createClient()
  const { perfil, signIn } = useAuth()
  const searchParams = useSearchParams()
  const produtoId = searchParams.get('produto')
  // Veio do aviso de aula exclusiva (/aulas): leva a aula até a tela de compra confirmada
  const reservar = searchParams.get('reservar') || ''
  const sufixoReserva = produtoId === TREINO_AVULSO_PRODUTO_ID && /^[0-9a-f-]{36}$/i.test(reservar) ? `&reservar=${reservar}` : ''

  const [produto, setProduto] = useState<any>(null)
  const [campanhaEncerrada, setCampanhaEncerrada] = useState(false)
  const [cliente, setCliente] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [etapa, setEtapa] = useState<Etapa>('auth')
  const [metodo, setMetodo] = useState<MetodoPagamento>('cartao')
  const [parcelas, setParcelas] = useState(1)
  const [quantidade, setQuantidade] = useState(1)
  const [erro, setErro] = useState('')

  // Cupom de desconto (só cartão)
  const [cupomInput, setCupomInput] = useState('')
  const [cupomAplicado, setCupomAplicado] = useState<any>(null)
  const [cupomErro, setCupomErro] = useState('')
  const [validandoCupom, setValidandoCupom] = useState(false)

  // PIX
  const [pixQrCode, setPixQrCode] = useState('')
  const [pixQrCodeUrl, setPixQrCodeUrl] = useState('')
  const [pixPagamentoId, setPixPagamentoId] = useState('')
  const [pixDestino, setPixDestino] = useState('')
  const pixRetomado = useRef(false)

  // Cartão
  const [cartaoNumero, setCartaoNumero] = useState('')
  const [cartaoNome, setCartaoNome] = useState('')
  const [cartaoCvv, setCartaoCvv] = useState('')
  const [cartaoMes, setCartaoMes] = useState('')
  const [cartaoAno, setCartaoAno] = useState('')

  // Login inline
  const [emailLogin, setEmailLogin] = useState('')
  const [senhaLogin, setSenhaLogin] = useState('')
  const [loadingLogin, setLoadingLogin] = useState(false)

  // Cadastro inline
  const [nome, setNome] = useState('')
  const [cpf, setCpf] = useState('')
  const [telefone, setTelefone] = useState('')
  const [emailCadastro, setEmailCadastro] = useState('')
  const [senha, setSenha] = useState('')
  const [senha2, setSenha2] = useState('')
  const [loadingCadastro, setLoadingCadastro] = useState(false)

  // CPF do cliente JÁ logado, quando o cadastro veio sem CPF (Pagar.me exige).
  const [mostrarCpf, setMostrarCpf] = useState(false)

  useEffect(() => {
    if (!produtoId) { router.push('/comprar'); return }
    carregarProduto()
  }, [produtoId])

  useEffect(() => {
    if (perfil?.role === 'cliente') {
      carregarCliente()
    } else if (perfil && ['admin', 'coach', 'coordenadora', 'recepcao'].includes(perfil.role as string)) {
      setErro('Apenas clientes podem realizar compras pelo site. Use a aba "Vender produto" no painel.')
    }
  }, [perfil])

  // Carrinho abandonado: registra que o cliente logado abriu o checkout deste
  // produto. A função identifica o cliente pelo login e ignora repetição em
  // 30 min. Silencioso — nunca pode atrapalhar a compra.
  useEffect(() => {
    if (!cliente?.id || !produto?.id) return
    supabase.rpc('registrar_visita_checkout', { p_produto_id: produto.id }).then(() => {}, () => {})
  }, [cliente?.id, produto?.id])

  // App Coach CT PRO: só quem treina Coach CT pelo app. Avisa já na tela (a API
  // barra de novo antes de cobrar).
  useEffect(() => {
    if (!cliente?.id || produtoId !== APP_PRO_PRODUTO_ID) return
    carregarAppProOferta(supabase, cliente.id).then(o => {
      if (o && !o.pode_comprar) {
        setErro(o.tem_app_pro
          ? 'Você já tem o App Coach CT PRO ativo.'
          : 'Este plano é exclusivo para quem treina no Coach CT pelo Wellhub ou TotalPass.')
      }
    })
  }, [cliente?.id, produtoId])

  // Check ins Extra for Clubs: só quem usou 70%+ dos check-ins do app no Club.
  useEffect(() => {
    if (!cliente?.id || produtoId !== CLUB_EXTRA_PRODUTO_ID) return
    carregarClubExtraOferta(supabase, cliente.id).then(o => {
      if (o && !o.pode_comprar) setErro(ERRO_CLUB_EXTRA_NAO_ELEGIVEL)
    })
  }, [cliente?.id, produtoId])

  // PIX: quem confirma o pagamento é o webhook. Enquanto o QR está na tela,
  // consulta o status a cada 4s e segue pro sucesso quando cair. Para sozinho
  // se o pagamento sair de 'pendente' sem pagar ou depois de 65 min (PIX vale 1h).
  useEffect(() => {
    if (!pixPagamentoId) return
    const limite = Date.now() + 65 * 60_000
    let parado = false
    const timer = setInterval(async () => {
      if (parado) return
      if (Date.now() > limite) { parado = true; clearInterval(timer); return }
      try {
        const res = await fetch(`/api/pagamento/status?id=${pixPagamentoId}`, { cache: 'no-store' })
        if (!res.ok || parado) return
        const { status } = await res.json()
        if (status === 'pendente') return
        parado = true
        clearInterval(timer)
        limparPixAberto()
        if (status === 'pago') {
          router.push(pixDestino)
        } else if (status === 'cancelado') {
          // Cliente pagou no cartão (o PIX foi cancelado no Pagar.me): tira o QR
          // da tela e volta a mostrar as formas de pagamento.
          setPixQrCode('')
          setPixQrCodeUrl('')
          setPixPagamentoId('')
        }
      } catch {}
    }, 4000)
    return () => { parado = true; clearInterval(timer) }
  }, [pixPagamentoId])

  async function carregarProduto() {
    setLoading(true)
    // App Coach CT PRO fica fora da vitrine (visivel_site = false), mas é
    // vendido aqui para quem vem de /app-pro. A API confere quem pode comprar.
    // Idem o Check ins Extra for Clubs (vem do card em /minha-conta).
    let query = supabase
      .from('produtos')
      .select('*, unidades(nome)')
      .eq('id', produtoId)
      .eq('ativo', true)
    if (produtoId !== APP_PRO_PRODUTO_ID && produtoId !== CLUB_EXTRA_PRODUTO_ID) query = query.eq('visivel_site', true)
    const { data } = await query.maybeSingle()
    // Campanha encerrada não vende nem por link direto (a API também recusa).
    if (data?.campanha && passouDaJanela(data)) {
      setCampanhaEncerrada(true)
      setProduto(null)
      setLoading(false)
      return
    }
    setProduto(data)
    setLoading(false)
    // Terceiro degrau do funil, só para produto de campanha.
    if (data?.campanha) {
      rastrear('checkout', { campanha: data.campanha, produto_id: data.id })
    }
  }

  async function carregarCliente() {
    if (!perfil) return
    const { data } = await supabase
      .from('clientes')
      .select('*')
      .eq('user_id', perfil.id)
      .maybeSingle()
    if (data) {
      setCliente(data)
      if (await retomarPix(data.id)) return
      setEtapa('pagamento')
    }
  }

  // Voltou do app do banco e a página recarregou: retoma o PIX em aberto. Pago
  // segue para a compra confirmada; pendente volta a mostrar o QR e a consultar.
  async function retomarPix(clienteId: string): Promise<boolean> {
    if (pixRetomado.current) return true
    const pix = lerPixAberto(clienteId, produtoId)
    if (!pix) return false
    pixRetomado.current = true
    setEtapa('processando')
    let status = 'pendente' // sem resposta: mostra o QR e deixa a consulta seguir
    try {
      const res = await fetch(`/api/pagamento/status?id=${pix.id}`, { cache: 'no-store' })
      if (res.ok) status = (await res.json()).status
      else if (res.status === 404) status = 'inexistente'
    } catch {}
    if (status === 'pago') {
      limparPixAberto()
      router.push(pix.destino)
      return true
    }
    if (status === 'pendente') {
      setMetodo('pix')
      setQuantidade(pix.quantidade)
      setPixQrCode(pix.qrCode)
      setPixQrCodeUrl(pix.qrCodeUrl)
      setPixDestino(pix.destino)
      setPixPagamentoId(pix.id)
    } else {
      limparPixAberto()
    }
    setEtapa('pagamento')
    return true
  }

  // Desistiu do PIX: volta às formas de pagamento. Se pagar no cartão, a API
  // cancela o PIX em aberto antes de cobrar.
  function trocarFormaPagamento() {
    limparPixAberto()
    setPixQrCode('')
    setPixQrCodeUrl('')
    setPixPagamentoId('')
  }

  function formatarCPF(v: string) {
    return v.replace(/\D/g, '').slice(0, 11)
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d{1,2})$/, '$1-$2')
  }

  function formatarTel(v: string) {
    return v.replace(/\D/g, '').slice(0, 11)
      .replace(/(\d{2})(\d)/, '($1) $2')
      .replace(/(\d{5})(\d{4})$/, '$1-$2')
  }

  function formatarCartao(v: string) {
    return v.replace(/\D/g, '').slice(0, 16)
      .replace(/(\d{4})(\d)/, '$1 $2')
      .replace(/(\d{4})(\d)/, '$1 $2')
      .replace(/(\d{4})(\d)/, '$1 $2')
  }

  async function fazerLogin(e: React.FormEvent) {
    e.preventDefault()
    setErro('')
    setLoadingLogin(true)
    const { error } = await signIn(emailLogin, senhaLogin)
    if (error) {
      setErro('Email ou senha incorretos.')
      setLoadingLogin(false)
    }
  }

  async function fazerCadastro(e: React.FormEvent) {
    e.preventDefault()
    setErro('')
    if (!nome.trim() || nome.trim().split(' ').length < 2) { setErro('Digite seu nome completo.'); return }
    if (cpf.replace(/\D/g, '').length < 11) { setErro('CPF inválido.'); return }
    if (telefone.replace(/\D/g, '').length < 10) { setErro('Telefone inválido.'); return }
    if (!emailCadastro.trim()) { setErro('Preencha o email.'); return }
    if (senha.length < 6) { setErro('A senha deve ter pelo menos 6 caracteres.'); return }
    if (senha !== senha2) { setErro('As senhas não coincidem.'); return }

    setLoadingCadastro(true)
    const cpfLimpo = cpf.replace(/\D/g, '')

    // Visitante não lê a tabela clientes: o banco só responde se CPF/email já existem.
    const { data: existe } = await supabase.rpc('cadastro_existente', { p_cpf: cpfLimpo, p_email: emailCadastro.trim() })
    if ((existe as any)?.cpf) { setErro('Este CPF já está cadastrado. Faça login.'); setLoadingCadastro(false); return }

    if ((existe as any)?.email) { setErro('Este email já está cadastrado. Faça login.'); setLoadingCadastro(false); return }

    const { data: authData, error: authError } = await supabase.auth.signUp({
      email: emailCadastro,
      password: senha,
      options: { data: { nome } }
    })

    if (authError || !authData.user) {
      setErro(authError?.message === 'User already registered' ? 'Este email já está cadastrado.' : 'Erro ao criar conta.')
      setLoadingCadastro(false)
      return
    }

    const userId = authData.user.id
    await supabase.from('perfis').upsert({ id: userId, nome: nome.trim(), role: 'cliente', ativo: true })
    const { error: clienteError } = await supabase.from('clientes').insert({
      user_id: userId, nome: nome.trim(), cpf: cpfLimpo,
      telefone: telefone.replace(/\D/g, ''), whatsapp: telefone.replace(/\D/g, ''),
      email: emailCadastro.trim(), notificacao_preferida: 'email', bloqueado: false, ativo: true,
    })

    if (clienteError) { setErro('Erro ao finalizar cadastro.'); setLoadingCadastro(false); return }
    setLoadingCadastro(false)
  }

  // Cadastro do cliente logado está sem CPF válido? (campo precisa aparecer)
  const cpfCadastroLimpo = (cliente?.cpf || '').replace(/\D/g, '')
  const semCpfCadastro = !!cliente && cpfCadastroLimpo.length !== 11
  const precisaCpf = semCpfCadastro || mostrarCpf

  // Cliente logado sem telefone válido? (mesmo padrão do CPF: campo aparece inline)
  // Telefone não é obrigatório pro Pagar.me, mas é essencial para avisos de reserva —
  // então coletamos aqui, no único momento em que o cliente está preenchendo dados.
  const telCadastroLimpo = (cliente?.telefone || '').replace(/\D/g, '')
  const precisaTelefone = !!cliente && telCadastroLimpo.length < 10

  async function confirmarPagamento() {
    setErro('')

    // Pagar.me exige CPF (customer.document) tanto no cartão quanto no PIX.
    if (precisaCpf && cpf.replace(/\D/g, '').length !== 11) {
      setErro('Informe seu CPF para concluir a compra.')
      return
    }

    // Telefone NÃO trava a compra (não é exigência do Pagar.me): se preenchido, salvamos;
    // se em branco, a venda segue normalmente. O campo fica visível como convite, não gate.

    if (metodo === 'cartao') {
      if (cartaoNumero.replace(/\s/g, '').length < 16) { setErro('Número do cartão inválido.'); return }
      if (!cartaoNome.trim()) { setErro('Digite o nome impresso no cartão.'); return }
      if (!cartaoMes || !cartaoAno) { setErro('Digite a validade do cartão.'); return }
      if (cartaoCvv.length < 3) { setErro('CVV inválido.'); return }
    }

    setEtapa('processando')

    try {
      const payload: any = {
        produto_id: produtoId,
        cliente_id: cliente.id,
        metodo: metodo === 'cartao' ? 'cartao_credito' : 'pix',
        parcelas,
        quantidade: qtdCompra,
        // Origem da visita, pra venda aprovada saber de qual canal veio.
        // O evento de compra é gravado no servidor, quando a venda existe.
        rastreio: { sessao_id: sessaoId(), ...origemSalva() },
      }

      // Cadastro sem CPF: manda o CPF informado aqui pra API validar e gravar.
      if (precisaCpf) payload.cpf = cpf.replace(/\D/g, '')
      // Cadastro sem telefone: manda o telefone informado pra API gravar.
      if (precisaTelefone) payload.telefone = telefone.replace(/\D/g, '')

      if (metodo === 'cartao') {
        payload.cartao = {
          numero: cartaoNumero.replace(/\s/g, ''),
          nome: cartaoNome,
          cvv: cartaoCvv,
          mes: cartaoMes,
          ano: cartaoAno,
        }
        if (cupomAplicado) payload.cupom_codigo = cupomAplicado.codigo
      }

      const res = await fetch('/api/pagamento/criar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      const data = await res.json()

      if (!res.ok) {
        if (data.precisa_cpf) setMostrarCpf(true) // revela o campo de CPF
        setErro(data.detalhes || data.error || 'Erro ao processar pagamento.')
        setEtapa('pagamento')
        return
      }

      if (metodo === 'cartao' && data.cartao?.aprovado) {
        router.push(`/comprar/sucesso?produto=${produtoId}&metodo=cartao&pagamento=${data.pagamento_id}&total=${valorFinal.toFixed(2)}&qtd=${qtdCompra}${sufixoReserva}`)
        return
      }

      if (metodo === 'cartao' && !data.cartao?.aprovado) {
        setErro(data.cartao?.motivo || 'Cartão recusado. Verifique os dados ou tente outro cartão.')
        setEtapa('pagamento')
        return
      }

      if (metodo === 'pix' && data.pix?.qr_code) {
        setPixQrCode(data.pix.qr_code)
        setPixQrCodeUrl(data.pix.qr_code_url)
        const total = valorFinal.toFixed(2)
        const destino = `/comprar/sucesso?produto=${produtoId}&metodo=pix&pagamento=${data.pagamento_id}&total=${total}&qtd=${qtdCompra}${sufixoReserva}`
        setPixDestino(destino)
        setPixPagamentoId(data.pagamento_id)
        salvarPixAberto({
          id: data.pagamento_id, clienteId: cliente.id, produtoId: produtoId || '',
          qrCode: data.pix.qr_code, qrCodeUrl: data.pix.qr_code_url || '',
          total, quantidade: qtdCompra, destino,
        })
        setEtapa('pagamento')
        return
      }

      setErro('Não foi possível gerar o PIX. Tente novamente ou use cartão de crédito.')
      setEtapa('pagamento')

    } catch (err) {
      setErro('Erro de conexão. Tente novamente.')
      setEtapa('pagamento')
    }
  }

  function formatarValor(v: number) {
    return `R$ ${v.toFixed(2).replace('.', ',')}`
  }

  function calcularParcela(valor: number, n: number) {
    return valor / n
  }

  async function aplicarCupom() {
    setCupomErro('')
    const codigo = cupomInput.trim()
    if (!codigo) return
    if (!cliente?.id) { setCupomErro('Identifique-se antes de aplicar o cupom.'); return }
    setValidandoCupom(true)
    const { data, error } = await supabase.rpc('validar_cupom', {
      p_codigo: codigo,
      p_cliente_id: cliente.id,
      p_produto_id: produtoId,
    })
    setValidandoCupom(false)
    if (error || !data?.valido) {
      setCupomAplicado(null)
      setCupomErro(data?.motivo || 'Cupom inválido.')
      return
    }
    setCupomAplicado({ ...data, codigo: codigo.toUpperCase() })
    setCupomErro('')
  }

  function removerCupom() {
    setCupomAplicado(null)
    setCupomInput('')
    setCupomErro('')
  }

  // Descrição do produto no resumo do pedido
  function ehCoachAvulso(p: any): boolean {
    return p?.subtipo === 'credito' && p?.tipo === 'credito_coach'
  }

  function nomeProduto(p: any): string {
    return ehCoachAvulso(p) ? 'Coach CT' : p.nome
  }

  function descricaoProduto(p: any, qtd: number): string {
    if (ehCoachAvulso(p)) {
      return 'Produto exclusivo da unidade CT, para acompanhamento 1x1 dos nossos Coaches. Não válido para unidade Club.'
    }
    switch (p.subtipo) {
      case 'acesso':
        return `Acesso ilimitado ao Just CT por ${p.dias_validade} dias`
      case 'pacote':
        if (ehBlackFriday(p)) return bfResumoCheckout(p)
        // Produto de campanha tem data de vencimento fixa (não conta dias a partir da compra).
        return p.validade_fixa
          ? `${p.creditos_por_venda} créditos · válidos até ${dataBR(p.validade_fixa)} · Todas as unidades`
          : `${p.creditos_por_venda} créditos · válidos por ${p.dias_validade} dias a partir da compra · Todas as unidades`
      case 'ilimitado_club':
        return `30 créditos/mês por 6 meses · Renovação mensal na data da compra · JustClub + Just CT`
      case 'credito_extra':
        return p.creditos_por_venda > 1
          ? `${p.creditos_por_venda} créditos de aula · sem validade · Just CT`
          : `1 crédito de aula · sem validade · Just CT`
      case 'credito':
      default:
        return qtd > 1
          ? `${qtd} créditos · válidos por ${p.dias_validade || 30} dias`
          : `1 crédito · válido por ${p.dias_validade || 30} dias`
    }
  }

  const card = { background: '#111', border: '1px solid #222', borderRadius: 16, padding: '2rem' }
  const inputStyle = {
    width: '100%', background: '#080808', border: '1px solid #333', borderRadius: 10,
    padding: '0.75rem 1rem', color: '#fff', fontSize: 14,
    fontFamily: "'DM Sans', sans-serif", boxSizing: 'border-box' as const,
  }
  const labelStyle = {
    fontSize: 12, color: '#555', display: 'block', marginBottom: 6,
    textTransform: 'uppercase' as const, letterSpacing: 1,
  }

  if (loading) return (
    <div style={{ minHeight: '100vh', background: '#080808', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <style>{`@keyframes spin { to { transform: rotate(360deg) } }`}</style>
      <div style={{ width: 32, height: 32, border: `4px solid ${ACCENT}`, borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
    </div>
  )

  if (!produto) return (
    <div style={{ minHeight: '100vh', background: '#080808', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '2rem', color: '#fff', fontFamily: "'DM Sans', sans-serif" }}>
      <div style={{ textAlign: 'center' as const }}>
        <div style={{ fontSize: 48, marginBottom: '1rem' }}>❌</div>
        <div style={{ fontSize: 18, fontWeight: 600 }}>{campanhaEncerrada ? ERRO_CAMPANHA_ENCERRADA : 'Produto não encontrado.'}</div>
        <button onClick={() => router.push('/comprar')}
          style={{ marginTop: '1.5rem', background: ACCENT, color: '#fff', border: 'none', borderRadius: 8, padding: '0.75rem 1.5rem', fontWeight: 600, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif" }}>
          ← Voltar pra lista
        </button>
      </div>
    </div>
  )

  const valor = Number(produto.valor)
  const maxParcelas = produto.max_parcelas || 1
  const descontoPct = (cupomAplicado && metodo === 'cartao') ? Number(cupomAplicado.desconto_percentual) : 0
  // Quantidade livre no site: crédito extra de aula (unitário) e Treino Avulso
  // (o registrar_venda gera um crédito por unidade). Os demais seguem em 1 por compra.
  const permiteQuantidade = Number(produto.creditos_por_venda) === 1 && (
    produto.subtipo === 'credito_extra' ||
    (produto.subtipo === 'credito' && produto.tipo === 'credito_treino')
  )
  const qtdCompra = permiteQuantidade ? quantidade : 1
  const valorUnitFinal = descontoPct > 0 ? Math.round(valor * (1 - descontoPct / 100) * 100) / 100 : valor
  const valorFinal = Math.round(valorUnitFinal * qtdCompra * 100) / 100

  return (
    <div style={{ background: '#080808', minHeight: '100vh', color: '#f0f0f0', fontFamily: "'DM Sans', sans-serif" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Bebas+Neue&family=DM+Sans:wght@300;400;500;600&family=DM+Mono&display=swap');
        * { box-sizing: border-box; margin: 0; padding: 0; }
        @keyframes spin { to { transform: rotate(360deg) } }
        input:focus { outline: none; border-color: ${ACCENT} !important; }
        .btn-primary-h:hover { opacity: 0.85; }
        .btn-ghost-h:hover { border-color: ${ACCENT} !important; color: ${ACCENT} !important; }
        .metodo-card-h { transition: all .2s; }
        .parcela-btn-h:hover { border-color: ${ACCENT}80 !important; }
      `}</style>

      <nav style={{ position: 'fixed', top: 0, left: 0, right: 0, zIndex: 50, padding: '0 2rem', height: 64, display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#08080895', backdropFilter: 'blur(16px)', borderBottom: '1px solid #1a1a1a' }}>
        <div onClick={() => router.push('/')} style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 26, color: '#fff', letterSpacing: 2, cursor: 'pointer' }}>
          JUST<span style={{ color: ACCENT }}>CT</span>
        </div>
        <button onClick={() => router.push('/comprar')} className="btn-ghost-h"
          style={{ background: 'transparent', color: '#aaa', border: '1px solid #333', borderRadius: 6, padding: '0.45rem 1rem', fontWeight: 500, fontSize: 13, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif" }}>
          ← Voltar
        </button>
      </nav>

      <div style={{ paddingTop: 100, padding: '100px 1.5rem 4rem', maxWidth: 540, margin: '0 auto' }}>

        <div style={{ marginBottom: '2rem' }}>
          <div style={{ fontSize: 11, textTransform: 'uppercase' as const, letterSpacing: 3, color: ACCENT, fontFamily: "'DM Mono', monospace", marginBottom: '0.5rem' }}>// checkout</div>
          <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 36, color: '#fff', lineHeight: 1.05 }}>CONFIRME SEU PEDIDO</div>
        </div>

        {/* RESUMO DO PEDIDO */}
        <div style={{ ...card, marginBottom: '1.5rem' }}>
          <div style={{ fontSize: 11, textTransform: 'uppercase' as const, letterSpacing: 2, color: '#555', marginBottom: '0.75rem', fontFamily: "'DM Mono', monospace" }}>Seu pedido</div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem' }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 16, fontWeight: 600, color: '#fff', marginBottom: 4 }}>{nomeProduto(produto)}</div>
              <div style={{ fontSize: 13, color: '#888', lineHeight: 1.5 }}>
                {descricaoProduto(produto, qtdCompra)}
              </div>
            </div>
            <div style={{ textAlign: 'right' as const }}>
              <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 28, color: '#fff', lineHeight: 1, whiteSpace: 'nowrap' as const }}>
                {formatarValor(valor * qtdCompra)}
              </div>
              {qtdCompra > 1 && (
                <div style={{ fontSize: 12, color: '#666', marginTop: 4, whiteSpace: 'nowrap' as const }}>{qtdCompra} × {formatarValor(valor)}</div>
              )}
            </div>
          </div>

          {permiteQuantidade && !pixQrCode && (
            <div style={{ marginTop: '1.25rem', paddingTop: '1.25rem', borderTop: '1px solid #222' }}>
              <label style={labelStyle}>Quantidade</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <button type="button" onClick={() => setQuantidade(q => Math.max(1, q - 1))} disabled={quantidade <= 1}
                  style={{ width: 40, height: 40, borderRadius: 10, border: '1.5px solid #333', background: 'transparent', color: quantidade <= 1 ? '#333' : '#fff', fontSize: 20, cursor: quantidade <= 1 ? 'default' : 'pointer', flexShrink: 0 }}>−</button>
                <div style={{ flex: 1, textAlign: 'center' as const, fontFamily: "'Bebas Neue', sans-serif", fontSize: 30, color: '#fff', lineHeight: 1 }}>{quantidade}</div>
                <button type="button" onClick={() => setQuantidade(q => Math.min(20, q + 1))} disabled={quantidade >= 20}
                  style={{ width: 40, height: 40, borderRadius: 10, border: '1.5px solid #333', background: 'transparent', color: quantidade >= 20 ? '#333' : '#fff', fontSize: 20, cursor: quantidade >= 20 ? 'default' : 'pointer', flexShrink: 0 }}>+</button>
              </div>
            </div>
          )}
        </div>

        {/* ETAPA: AUTH */}
        {etapa === 'auth' && !perfil && (
          <div style={card}>
            <div style={{ fontSize: 15, fontWeight: 600, color: '#fff', marginBottom: '0.5rem' }}>Para continuar, precisamos te identificar</div>
            <div style={{ fontSize: 13, color: '#666', marginBottom: '1.5rem', lineHeight: 1.6 }}>Vamos vincular essa compra à sua conta. Demora 1 minuto.</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <button onClick={() => { setEtapa('cadastro'); setErro('') }} className="btn-primary-h"
                style={{ background: ACCENT, color: '#fff', border: 'none', borderRadius: 10, padding: '0.85rem', fontWeight: 600, fontSize: 15, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif" }}>
                Criar minha conta →
              </button>
              <button onClick={() => { setEtapa('login'); setErro('') }} className="btn-ghost-h"
                style={{ background: 'transparent', color: '#aaa', border: '1.5px solid #333', borderRadius: 10, padding: '0.85rem', fontWeight: 600, fontSize: 15, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif" }}>
                Já tenho conta · Entrar
              </button>
            </div>
          </div>
        )}

        {/* ETAPA: LOGIN */}
        {etapa === 'login' && !perfil && (
          <div style={card}>
            <div style={{ fontSize: 15, fontWeight: 600, color: '#fff', marginBottom: '1.5rem' }}>Entrar na sua conta</div>
            <form onSubmit={fazerLogin}>
              <div style={{ marginBottom: '1rem' }}>
                <label style={labelStyle}>Email</label>
                <input type="email" placeholder="seu@email.com" value={emailLogin} onChange={e => setEmailLogin(e.target.value)} required style={inputStyle} />
              </div>
              <div style={{ marginBottom: '1.5rem' }}>
                <label style={labelStyle}>Senha</label>
                <input type="password" placeholder="••••••••" value={senhaLogin} onChange={e => setSenhaLogin(e.target.value)} required style={inputStyle} />
              </div>
              {erro && <div style={{ background: `${ACCENT}15`, border: `1px solid ${ACCENT}44`, borderRadius: 8, padding: '0.6rem 1rem', fontSize: 13, color: ACCENT, marginBottom: '1rem' }}>{erro}</div>}
              <button type="submit" disabled={loadingLogin} className="btn-primary-h"
                style={{ width: '100%', background: ACCENT, color: '#fff', border: 'none', borderRadius: 10, padding: '0.85rem', fontWeight: 600, fontSize: 15, cursor: loadingLogin ? 'default' : 'pointer', fontFamily: "'DM Sans', sans-serif", opacity: loadingLogin ? 0.7 : 1 }}>
                {loadingLogin ? 'Entrando...' : 'Entrar →'}
              </button>
              <div style={{ textAlign: 'center' as const, marginTop: '1rem' }}>
                <span style={{ fontSize: 13, color: '#555' }}>Não tem conta? </span>
                <span onClick={() => { setEtapa('cadastro'); setErro('') }} style={{ fontSize: 13, color: ACCENT, cursor: 'pointer', fontWeight: 600 }}>Criar agora</span>
              </div>
            </form>
          </div>
        )}

        {/* ETAPA: CADASTRO */}
        {etapa === 'cadastro' && !perfil && (
          <div style={card}>
            <div style={{ fontSize: 15, fontWeight: 600, color: '#fff', marginBottom: '1.5rem' }}>Criar conta</div>
            <form onSubmit={fazerCadastro}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div><label style={labelStyle}>Nome completo *</label><input style={inputStyle} type="text" placeholder="Seu nome completo" value={nome} onChange={e => setNome(e.target.value)} /></div>
                <div><label style={labelStyle}>CPF *</label><input style={inputStyle} type="text" placeholder="000.000.000-00" value={cpf} onChange={e => setCpf(formatarCPF(e.target.value))} /></div>
                <div><label style={labelStyle}>Telefone / WhatsApp *</label><input style={inputStyle} type="text" placeholder="(11) 99999-9999" value={telefone} onChange={e => setTelefone(formatarTel(e.target.value))} /></div>
                <div><label style={labelStyle}>Email *</label><input style={inputStyle} type="email" placeholder="seu@email.com" value={emailCadastro} onChange={e => setEmailCadastro(e.target.value)} /></div>
                <div><label style={labelStyle}>Senha *</label><input style={inputStyle} type="password" placeholder="Mínimo 6 caracteres" value={senha} onChange={e => setSenha(e.target.value)} /></div>
                <div><label style={labelStyle}>Confirmar senha *</label><input style={inputStyle} type="password" placeholder="Repita a senha" value={senha2} onChange={e => setSenha2(e.target.value)} /></div>
                {erro && <div style={{ background: `${ACCENT}15`, border: `1px solid ${ACCENT}44`, borderRadius: 8, padding: '0.6rem 1rem', fontSize: 13, color: ACCENT }}>{erro}</div>}
                <button type="submit" disabled={loadingCadastro} className="btn-primary-h"
                  style={{ width: '100%', background: ACCENT, color: '#fff', border: 'none', borderRadius: 10, padding: '0.85rem', fontWeight: 600, fontSize: 15, cursor: loadingCadastro ? 'default' : 'pointer', fontFamily: "'DM Sans', sans-serif", opacity: loadingCadastro ? 0.7 : 1, marginTop: '0.5rem' }}>
                  {loadingCadastro ? 'Criando conta...' : 'Criar conta e continuar →'}
                </button>
                <div style={{ textAlign: 'center' as const }}>
                  <span style={{ fontSize: 13, color: '#555' }}>Já tem conta? </span>
                  <span onClick={() => { setEtapa('login'); setErro('') }} style={{ fontSize: 13, color: ACCENT, cursor: 'pointer', fontWeight: 600 }}>Entrar</span>
                </div>
              </div>
            </form>
          </div>
        )}

        {/* ETAPA: PAGAMENTO */}
        {etapa === 'pagamento' && cliente && (
          <>
            <div style={{ ...card, marginBottom: '1.5rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem' }}>
                <div>
                  <div style={{ fontSize: 11, textTransform: 'uppercase' as const, letterSpacing: 2, color: '#555', marginBottom: '0.5rem', fontFamily: "'DM Mono', monospace" }}>Cliente</div>
                  <div style={{ fontSize: 15, fontWeight: 600, color: '#fff', marginBottom: 4 }}>{cliente.nome}</div>
                  <div style={{ fontSize: 13, color: '#888' }}>{cliente.email}</div>
                </div>
                <div style={{ width: 28, height: 28, borderRadius: '50%', background: '#22c55e', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 700, flexShrink: 0 }}>✓</div>
              </div>
            </div>

            {metodo === 'pix' && pixQrCode && (
              <div style={{ ...card, marginBottom: '1.5rem', textAlign: 'center' as const }}>
                <div style={{ fontSize: 11, textTransform: 'uppercase' as const, letterSpacing: 2, color: '#555', marginBottom: '1rem', fontFamily: "'DM Mono', monospace" }}>PIX gerado</div>
                {pixQrCodeUrl && <img src={pixQrCodeUrl} alt="QR Code PIX" style={{ width: 180, height: 180, margin: '0 auto 1rem', display: 'block' }} />}
                <div style={{ fontSize: 12, color: '#666', marginBottom: '1rem' }}>Ou copie o código abaixo:</div>
                <div style={{ background: '#080808', border: '1px solid #333', borderRadius: 8, padding: '0.75rem', fontSize: 11, color: '#aaa', wordBreak: 'break-all' as const, fontFamily: "'DM Mono', monospace", marginBottom: '1rem' }}>
                  {pixQrCode}
                </div>
                <button onClick={() => navigator.clipboard.writeText(pixQrCode)} className="btn-ghost-h"
                  style={{ background: 'transparent', color: '#aaa', border: '1px solid #333', borderRadius: 8, padding: '0.6rem 1.5rem', fontWeight: 600, fontSize: 13, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif" }}>
                  Copiar código PIX
                </button>
                <div style={{ fontSize: 12, color: '#555', marginTop: '1rem' }}>Após o pagamento, seus créditos serão liberados automaticamente.</div>
                <button type="button" onClick={trocarFormaPagamento}
                  style={{ background: 'transparent', border: 'none', color: '#888', fontSize: 13, textDecoration: 'underline', cursor: 'pointer', marginTop: '1rem', fontFamily: "'DM Sans', sans-serif" }}>
                  Pagar de outra forma
                </button>
              </div>
            )}

            {!pixQrCode && (precisaCpf || precisaTelefone) && (
              <div style={{ ...card, marginBottom: '1.5rem' }}>
                <div style={{ fontSize: 11, textTransform: 'uppercase' as const, letterSpacing: 2, color: '#555', marginBottom: '1rem', fontFamily: "'DM Mono', monospace" }}>Seus dados</div>

                {precisaCpf && (
                  <div style={{ marginBottom: precisaTelefone ? '1.25rem' : 0 }}>
                    <label style={labelStyle}>CPF</label>
                    <input style={inputStyle} type="text" inputMode="numeric" placeholder="000.000.000-00" value={cpf} onChange={e => setCpf(formatarCPF(e.target.value))} />
                    <div style={{ fontSize: 12, color: '#888', marginTop: 6 }}>
                      Seu cadastro está sem CPF. Informe-o para concluir a compra (exigência do pagamento).
                    </div>
                  </div>
                )}

                {precisaTelefone && (
                  <div>
                    <label style={labelStyle}>Telefone / WhatsApp</label>
                    <input style={inputStyle} type="text" inputMode="numeric" placeholder="(11) 99999-9999" value={telefone} onChange={e => setTelefone(formatarTel(e.target.value))} />
                    <div style={{ fontSize: 12, color: '#888', marginTop: 6 }}>
                      Seu cadastro está sem telefone. Informe-o para receber avisos das suas reservas.
                    </div>
                  </div>
                )}
              </div>
            )}

            {!pixQrCode && (
              <div style={{ ...card, marginBottom: '1.5rem' }}>
                <div style={{ fontSize: 11, textTransform: 'uppercase' as const, letterSpacing: 2, color: '#555', marginBottom: '1rem', fontFamily: "'DM Mono', monospace" }}>Forma de pagamento</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {[
                    { key: 'cartao' as MetodoPagamento, label: 'Cartão de crédito', icon: '💳', desc: maxParcelas > 1 ? `À vista ou em até ${maxParcelas}x` : 'À vista' },
                    { key: 'pix' as MetodoPagamento, label: 'Pix', icon: '⚡', desc: '' },
                  ].map(m => (
                    <div key={m.key} onClick={() => { setMetodo(m.key); setParcelas(1); setErro('') }} className="metodo-card-h"
                      style={{ border: `1.5px solid ${metodo === m.key ? ACCENT : '#333'}`, background: metodo === m.key ? `${ACCENT}10` : 'transparent', borderRadius: 10, padding: '0.85rem 1rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                      <span style={{ fontSize: 22 }}>{m.icon}</span>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 15, fontWeight: 600, color: metodo === m.key ? '#fff' : '#888' }}>{m.label}</div>
                        {m.desc && <div style={{ fontSize: 12, color: '#555', marginTop: 1 }}>{m.desc}</div>}
                      </div>
                      <div style={{ width: 18, height: 18, borderRadius: '50%', border: `2px solid ${metodo === m.key ? ACCENT : '#444'}`, background: metodo === m.key ? ACCENT : 'transparent', flexShrink: 0 }} />
                    </div>
                  ))}
                </div>

                {metodo === 'cartao' && (
                  <div style={{ marginTop: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    <div>
                      <label style={labelStyle}>Número do cartão</label>
                      <input style={inputStyle} type="text" placeholder="0000 0000 0000 0000" value={cartaoNumero} onChange={e => setCartaoNumero(formatarCartao(e.target.value))} />
                    </div>
                    <div>
                      <label style={labelStyle}>Nome impresso no cartão</label>
                      <input style={inputStyle} type="text" placeholder="NOME SOBRENOME" value={cartaoNome} onChange={e => setCartaoNome(e.target.value.toUpperCase())} />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
                      <div>
                        <label style={labelStyle}>Mês</label>
                        <input style={inputStyle} type="text" placeholder="MM" maxLength={2} value={cartaoMes} onChange={e => setCartaoMes(e.target.value.replace(/\D/g, ''))} />
                      </div>
                      <div>
                        <label style={labelStyle}>Ano</label>
                        <input style={inputStyle} type="text" placeholder="AAAA" maxLength={4} value={cartaoAno} onChange={e => setCartaoAno(e.target.value.replace(/\D/g, ''))} />
                      </div>
                      <div>
                        <label style={labelStyle}>CVV</label>
                        <input style={inputStyle} type="text" placeholder="000" maxLength={4} value={cartaoCvv} onChange={e => setCartaoCvv(e.target.value.replace(/\D/g, ''))} />
                      </div>
                    </div>
                  </div>
                )}

                {metodo === 'cartao' && maxParcelas > 1 && (
                  <div style={{ marginTop: '1.25rem' }}>
                    <label style={labelStyle}>Parcelamento</label>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 8 }}>
                      {Array.from({ length: maxParcelas }, (_, i) => i + 1).map(n => (
                        <button key={n} type="button" onClick={() => setParcelas(n)} className="parcela-btn-h"
                          style={{ padding: '0.65rem 0.5rem', background: parcelas === n ? `${ACCENT}15` : '#080808', border: `1.5px solid ${parcelas === n ? ACCENT : '#333'}`, borderRadius: 8, cursor: 'pointer', textAlign: 'center' as const, fontFamily: "'DM Sans', sans-serif" }}>
                          <div style={{ fontSize: 13, fontWeight: 600, color: parcelas === n ? '#fff' : '#888' }}>{n}x</div>
                          <div style={{ fontSize: 11, color: '#555', marginTop: 2 }}>{formatarValor(calcularParcela(valorFinal, n))}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {metodo === 'cartao' && (
                  <div style={{ marginTop: '1.25rem' }}>
                    <label style={labelStyle}>Cupom de desconto</label>
                    {cupomAplicado ? (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: `${ACCENT}15`, border: `1px solid ${ACCENT}44`, borderRadius: 8, padding: '0.7rem 0.9rem' }}>
                        <span style={{ fontSize: 13, color: '#fff' }}>
                          <strong style={{ color: ACCENT }}>{cupomAplicado.codigo}</strong> aplicado · -{Number(cupomAplicado.desconto_percentual)}%
                        </span>
                        <button type="button" onClick={removerCupom} style={{ background: 'none', border: 'none', color: '#888', cursor: 'pointer', fontSize: 12, fontFamily: "'DM Sans', sans-serif" }}>remover ✕</button>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', gap: 8 }}>
                        <input style={{ ...inputStyle, flex: 1, textTransform: 'uppercase' as const }} type="text" placeholder="DIGITE O CUPOM"
                          value={cupomInput} onChange={e => { setCupomInput(e.target.value.toUpperCase()); setCupomErro('') }} />
                        <button type="button" onClick={aplicarCupom} disabled={validandoCupom || !cupomInput.trim()} className="btn-ghost-h"
                          style={{ padding: '0 1.1rem', background: '#080808', border: `1.5px solid ${ACCENT}`, color: ACCENT, borderRadius: 8, cursor: 'pointer', fontWeight: 600, fontFamily: "'DM Sans', sans-serif", whiteSpace: 'nowrap' as const, opacity: (validandoCupom || !cupomInput.trim()) ? 0.5 : 1 }}>
                          {validandoCupom ? '...' : 'Aplicar'}
                        </button>
                      </div>
                    )}
                    {cupomErro && <div style={{ fontSize: 12, color: ACCENT, marginTop: 6 }}>{cupomErro}</div>}
                  </div>
                )}

                {cupomAplicado && (
                  <div style={{ marginTop: '1rem', display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#888' }}>
                    <span>Desconto ({Number(cupomAplicado.desconto_percentual)}%)</span>
                    <span style={{ color: ACCENT }}>- {formatarValor(valor * qtdCompra - valorFinal)}</span>
                  </div>
                )}

                <div style={{ marginTop: '1.5rem', paddingTop: '1.25rem', borderTop: '1px solid #222', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 14, color: '#aaa' }}>Total</span>
                  <div style={{ textAlign: 'right' as const }}>
                    <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 32, color: '#fff', lineHeight: 1 }}>{formatarValor(valorFinal)}</div>
                    {metodo === 'cartao' && parcelas > 1 && (
                      <div style={{ fontSize: 12, color: '#555', marginTop: 2 }}>em {parcelas}x de {formatarValor(calcularParcela(valorFinal, parcelas))}</div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {erro && <div style={{ background: `${ACCENT}15`, border: `1px solid ${ACCENT}44`, borderRadius: 8, padding: '0.8rem 1rem', fontSize: 13, color: ACCENT, marginBottom: '1rem' }}>{erro}</div>}

            {!pixQrCode && (
              <button onClick={confirmarPagamento} className="btn-primary-h"
                style={{ width: '100%', background: ACCENT, color: '#fff', border: 'none', borderRadius: 12, padding: '1rem', fontWeight: 700, fontSize: 16, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif" }}>
                {metodo === 'pix' ? 'Gerar PIX →' : `Pagar ${formatarValor(valorFinal)} →`}
              </button>
            )}

            <div style={{ fontSize: 11, color: '#444', textAlign: 'center' as const, marginTop: '1rem', lineHeight: 1.6 }}>
              🔒 Pagamento processado pela Pagar.me · Seus dados estão protegidos
            </div>
          </>
        )}

        {etapa === 'processando' && (
          <div style={{ ...card, textAlign: 'center' as const, padding: '3rem 2rem' }}>
            <div style={{ width: 48, height: 48, border: `4px solid ${ACCENT}`, borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite', margin: '0 auto 1.5rem' }} />
            <div style={{ fontSize: 18, fontWeight: 600, color: '#fff', marginBottom: 8 }}>Processando pagamento...</div>
            <div style={{ fontSize: 13, color: '#666' }}>Aguarde, estamos confirmando com o Pagar.me.</div>
          </div>
        )}

      </div>
    </div>
  )
}
