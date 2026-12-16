'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/hooks/useAuth'
import { createClient } from '@/lib/supabase'
import { gerarArte, type Estilo, type Retrospectiva } from '@/lib/retrospectiva-arte'

const ACCENT = '#ff2d9b'
const NOME: Record<Estilo, string> = { comprovante: 'Comprovante', anilha: 'Anilha', cargas: 'Cargas', resumo: 'Resumo' }

// Só para quem está testando e não tem carga registrada no CT: o estilo aparece
// com números de exemplo, avisado na tela. Aluno comum nunca recebe isto.
const CARGAS_EXEMPLO = [
  { nome: 'Cadeira abdutora', de: 85, para: 145 }, { nome: 'Leg press', de: 70, para: 120 },
  { nome: 'Bom dia', de: 30, para: 55 }, { nome: 'Puxada aberta', de: 17.5, para: 35 },
]

export default function RetrospectivaPage() {
  const { user, loading } = useAuth()
  const router = useRouter()
  const [d, setD] = useState<Retrospectiva | null>(null)
  const [exemplo, setExemplo] = useState(false)
  const [estilo, setEstilo] = useState<Estilo>('comprovante')
  const [soDados, setSoDados] = useState(false)
  const [arte, setArte] = useState<{ file: File; url: string } | null>(null)
  const [msg, setMsg] = useState('')
  const [copiado, setCopiado] = useState(false)

  useEffect(() => {
    if (loading) return
    if (!user) { router.replace('/login'); return }
    let vivo = true
    createClient().rpc('minha_retrospectiva').then(({ data }) => {
      if (!vivo) return
      const r = data as Retrospectiva | null
      if (!r) { router.replace('/minha-conta'); return }
      const ex = !!r.teste && r.cargas.length === 0
      setExemplo(ex)
      setD(ex ? { ...r, cargas: CARGAS_EXEMPLO } : r)
    })
    return () => { vivo = false }
  }, [user, loading])

  // A imagem fica pronta antes do toque: iPhone só deixa copiar e compartilhar
  // na hora do clique, sem espera no meio.
  useEffect(() => {
    if (!d) return
    let vivo = true, url = ''
    setArte(null); setMsg(''); setCopiado(false)
    gerarArte(d, estilo, soDados).then(b => {
      if (!vivo) return
      url = URL.createObjectURL(b)
      setArte({ url, file: new File([b], `just-${d.ano}-${estilo}${soDados ? '-dados' : ''}.png`, { type: 'image/png' }) })
    }).catch(() => { if (vivo) setMsg('Não deu para montar a imagem. Recarregue a página.') })
    return () => { vivo = false; if (url) URL.revokeObjectURL(url) }
  }, [d, estilo, soDados])

  function baixar() {
    if (!arte) return
    const a = document.createElement('a')
    a.href = arte.url; a.download = arte.file.name
    document.body.appendChild(a); a.click(); a.remove()
  }

  async function compartilhar() {
    if (!arte) return
    if (!navigator.canShare?.({ files: [arte.file] })) { baixar(); setMsg('Imagem salva. Agora é só postar no Stories.'); return }
    try { await navigator.share({ files: [arte.file] }) }
    catch (e: any) { if (e?.name !== 'AbortError') { baixar(); setMsg('Imagem salva. Agora é só postar no Stories.') } }
  }

  // No iPhone, "Salvar Imagem" (nas Fotos) só existe dentro do menu de compartilhar
  function salvar() {
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    if (ios) compartilhar(); else baixar()
  }

  async function copiar() {
    if (!arte) return
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': arte.file })])
      setCopiado(true); setMsg('Agora abra o Stories, escolha sua foto e cole.')
    } catch { setMsg('Seu celular não deixou copiar. Salve a imagem e coloque na sua foto.') }
  }

  if (!d) return (
    <div style={{ minHeight: '100vh', background: '#080808', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#b5b5b5', fontFamily: "'DM Sans', sans-serif", fontSize: 14 }}>Carregando…</div>
  )

  const estilos: Estilo[] = ['comprovante', 'anilha', ...(d.cargas.length ? ['cargas' as const] : []), ...(soDados ? ['resumo' as const] : [])]
  const pill = (on: boolean): React.CSSProperties => ({
    flex: '1 1 auto', minHeight: 44, padding: '0 8px', borderRadius: 8, fontSize: 13.5, fontWeight: 700, cursor: 'pointer',
    fontFamily: "'DM Sans', sans-serif", border: `1px solid ${on ? '#fff' : '#666'}`, background: on ? '#fff' : 'transparent', color: on ? '#0a0a0a' : '#fff',
  })
  const btn = (cheio: boolean): React.CSSProperties => ({
    flex: 1, minHeight: 48, borderRadius: 10, fontSize: 15, fontWeight: 700, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif",
    border: cheio ? 'none' : '1px solid #666', background: cheio ? ACCENT : 'transparent', color: cheio ? '#0a0a0a' : '#fff', opacity: arte ? 1 : .5,
  })
  const dica = msg || (estilo === 'cargas' && exemplo ? 'Cargas de exemplo: você não tem carga registrada no CT.'
    : soDados ? 'Fundo transparente, para colar na sua foto.' : 'Pronto para postar, do jeito que está.')

  return (
    <div style={{ minHeight: '100vh', background: '#080808', color: '#fff', fontFamily: "'DM Sans', sans-serif" }}>
      <main style={{ maxWidth: 430, margin: '0 auto', padding: 'calc(10px + env(safe-area-inset-top)) 20px calc(20px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Link href="/minha-conta?aba=perfil" style={{ display: 'flex', alignItems: 'center', minHeight: 44, color: '#fff', fontSize: 15, textDecoration: 'none' }}>‹ Voltar</Link>
          <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 22, letterSpacing: '.04em' }}>JUST CLUB &amp; <span style={{ color: ACCENT }}>CT</span></div>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button style={pill(!soDados)} aria-pressed={!soDados} onClick={() => { setSoDados(false); if (estilo === 'resumo') setEstilo('comprovante') }}>Card completo</button>
          <button style={pill(soDados)} aria-pressed={soDados} onClick={() => setSoDados(true)}>Só os dados</button>
        </div>

        <div style={{
          height: 'min(56vh, 520px)', minHeight: 320, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 10, padding: soDados ? 12 : 0,
          ...(soDados ? { backgroundColor: '#5c5c5c', backgroundImage: 'conic-gradient(#6b6b6b 25%, transparent 0 50%, #6b6b6b 0 75%, transparent 0)', backgroundSize: '22px 22px' } : {}),
        }}>
          {arte && <img src={arte.url} alt={`${NOME[estilo]}: ${d.aulas} aulas em ${d.ano}`} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', borderRadius: soDados ? 0 : 8, display: 'block' }} />}
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {estilos.map(e => <button key={e} style={pill(estilo === e)} aria-pressed={estilo === e} onClick={() => setEstilo(e)}>{NOME[e]}</button>)}
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          {soDados
            ? <button style={btn(true)} disabled={!arte} onClick={copiar}>{copiado ? 'Copiado' : 'Copiar dados'}</button>
            : <button style={btn(true)} disabled={!arte} onClick={compartilhar}>Postar no Stories</button>}
          <button style={btn(false)} disabled={!arte} onClick={salvar}>Salvar imagem</button>
        </div>
        <div role="status" style={{ fontSize: 14, lineHeight: 1.35, color: '#c4c4c4', textAlign: 'center', minHeight: 38 }}>{dica}</div>
      </main>
    </div>
  )
}
