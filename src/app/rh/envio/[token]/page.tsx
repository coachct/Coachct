'use client'
// Página pública do link de documentos do estagiário (RH etapa 2, 03/12/2026).
// Sem login: o token da URL é a credencial. Abre no celular, então tudo
// empilhado e botão grande. O arquivo sobe direto pro Storage por endereço
// assinado (a Vercel corta upload grande que passa pela rota).
import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase'

const ACCENT = '#ff2d9b'
const supabase = createClient()

const ITENS = [
  { tipo: 'termo_compromisso', titulo: 'Termo de compromisso' },
  { tipo: 'documento', titulo: 'Documento' },
  { tipo: 'seguro', titulo: 'Seguro' },
]

type Enviado = { tipo: string; arquivo_nome: string; criado_em: string }

async function api(token: string, dados: Record<string, any>) {
  const r = await fetch('/api/rh/envio', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, ...dados }),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error || 'Erro')
  return j
}

export default function EnvioDocumentosPage({ params }: { params: { token: string } }) {
  const token = params.token
  const [estado, setEstado] = useState<'carregando' | 'ok' | 'invalido'>('carregando')
  const [nome, setNome] = useState('')
  const [enviados, setEnviados] = useState<Enviado[]>([])
  const [assinado, setAssinado] = useState(false)
  const [enviando, setEnviando] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  async function carregar() {
    try {
      const j = await api(token, { acao: 'ver' })
      setNome(j.nome || '')
      setEnviados(j.enviados || [])
      setAssinado(!!j.termo_assinado)
      setEstado('ok')
    } catch {
      setEstado('invalido')
    }
  }

  useEffect(() => { carregar() /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [token])

  async function enviar(tipo: string, file: File | null) {
    if (!file) return
    setErro(null)
    setEnviando(tipo)
    try {
      const mime = file.type || 'application/octet-stream'
      const ini = await api(token, { acao: 'iniciar', tipo, nome: file.name, mime, tamanho: file.size })
      const up = await supabase.storage.from('rh-documentos').uploadToSignedUrl(ini.path, ini.uploadToken, file, { contentType: mime })
      if (up.error) throw new Error('Não foi possível enviar o arquivo. Tente de novo.')
      await api(token, { acao: 'confirmar', tipo, path: ini.path, nome: file.name, mime })
      await carregar()
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível enviar o arquivo.')
    }
    setEnviando(null)
  }

  async function baixarAssinado() {
    setErro(null)
    try {
      const j = await api(token, { acao: 'baixar' })
      window.open(j.url, '_blank')
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível abrir o arquivo.')
    }
  }

  return (
    <div style={{
      background: '#080808', minHeight: '100vh', color: '#f0f0f0',
      fontFamily: "'DM Sans', sans-serif", display: 'flex',
      alignItems: 'flex-start', justifyContent: 'center',
      padding: '1.5rem 1rem 6rem',
    }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Bebas+Neue&family=DM+Sans:wght@400;600;700&display=swap');
        * { box-sizing: border-box; margin: 0; padding: 0; }
      `}</style>

      <div style={{
        background: '#111', border: '1px solid #222', borderRadius: 20,
        padding: '2rem 1.5rem', maxWidth: 460, width: '100%',
      }}>
        <div style={{
          fontFamily: "'Bebas Neue', sans-serif", fontSize: 26, letterSpacing: 2,
          color: '#fff', marginBottom: '1.5rem', textAlign: 'center',
        }}>
          JUST CLUB &amp; <span style={{ color: ACCENT }}>CT</span>
        </div>

        {estado === 'carregando' && (
          <div style={{ textAlign: 'center', color: '#999', fontSize: 14 }}>Carregando…</div>
        )}

        {estado === 'invalido' && (
          <div style={{ textAlign: 'center', color: '#ccc', fontSize: 15, lineHeight: 1.6 }}>
            Link inválido ou expirado. Peça um novo link.
          </div>
        )}

        {estado === 'ok' && (
          <>
            <div style={{ fontSize: 17, fontWeight: 700, color: '#fff', marginBottom: '0.5rem' }}>
              {nome ? `Olá, ${nome}.` : 'Olá.'}
            </div>
            <div style={{ fontSize: 14, color: '#999', lineHeight: 1.6, marginBottom: '1.25rem' }}>
              Envie seus documentos do estágio. PDF ou foto, até 15 MB cada.
            </div>

            {erro && (
              <div style={{
                background: '#2a1010', border: '1px solid #5a1f1f', color: '#ffb4b4',
                borderRadius: 12, padding: '0.75rem 1rem', fontSize: 14, marginBottom: '1rem',
              }}>{erro}</div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {ITENS.map((it) => {
                const doTipo = enviados.filter((e) => e.tipo === it.tipo)
                // Termo assinado já guardado vale como termo entregue (mesma regra de RH › Documentos).
                const ok = doTipo.length > 0 || (it.tipo === 'termo_compromisso' && assinado)
                const ocupado = enviando === it.tipo
                return (
                  <div key={it.tipo} style={{
                    background: '#1a1a1a', border: `1px solid ${ok ? '#1f5a37' : '#262626'}`,
                    borderRadius: 14, padding: '1rem',
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <div style={{ fontSize: 15, fontWeight: 700, color: '#fff' }}>{it.titulo}</div>
                      <div style={{ fontSize: 12, fontWeight: 700, color: ok ? '#4ade80' : '#888' }}>
                        {ok ? 'Enviado' : 'Pendente'}
                      </div>
                    </div>
                    {doTipo.map((d, i) => (
                      <div key={i} style={{ fontSize: 12, color: '#888', marginTop: 6, wordBreak: 'break-all' }}>
                        {d.arquivo_nome}
                      </div>
                    ))}
                    <label style={{
                      display: 'block', marginTop: 12, textAlign: 'center',
                      background: ok ? 'transparent' : ACCENT, color: '#fff',
                      border: ok ? '1px solid #333' : 'none', borderRadius: 10,
                      padding: '0.8rem', fontWeight: 700, fontSize: 14,
                      cursor: enviando ? 'default' : 'pointer', opacity: enviando && !ocupado ? 0.5 : 1,
                    }}>
                      {ocupado ? 'Enviando…' : ok ? 'Enviar outro arquivo' : 'Escolher arquivo'}
                      <input
                        type="file"
                        accept="application/pdf,image/jpeg,image/png,image/webp"
                        disabled={!!enviando}
                        style={{ display: 'none' }}
                        onChange={(e) => { const f = e.target.files?.[0] || null; e.target.value = ''; enviar(it.tipo, f) }}
                      />
                    </label>
                  </div>
                )
              })}
            </div>

            <div style={{
              marginTop: 16, background: '#1a1a1a', border: '1px solid #262626',
              borderRadius: 14, padding: '1rem',
            }}>
              <div style={{ fontSize: 15, fontWeight: 700, color: '#fff' }}>Termo assinado</div>
              {assinado ? (
                <button onClick={baixarAssinado} style={{
                  width: '100%', marginTop: 12, background: ACCENT, color: '#fff', border: 'none',
                  borderRadius: 10, padding: '0.8rem', fontWeight: 700, fontSize: 14, cursor: 'pointer',
                  fontFamily: "'DM Sans', sans-serif",
                }}>
                  Baixar termo assinado
                </button>
              ) : (
                <div style={{ fontSize: 13, color: '#888', marginTop: 6, lineHeight: 1.5 }}>
                  Fica disponível aqui quando for assinado.
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
