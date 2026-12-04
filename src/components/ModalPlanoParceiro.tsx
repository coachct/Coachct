'use client'
import { useState } from 'react'
import { PLANOS_PARCEIRO, NOME_APP_PARCEIRO, type AppParceiro } from '@/lib/plano-parceiro'

const COR: Record<AppParceiro, string> = { wellhub: '#c77dff', totalpass: '#5dade2' }

/** Opções de plano do app (uma escolha). Usado no modal da reserva e na ativação do plano. */
export function OpcoesPlanoParceiro({ app, valor, onChange }: { app: AppParceiro; valor: string; onChange: (plano: string) => void }) {
  const cor = COR[app]
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
      {PLANOS_PARCEIRO[app].map((plano) => {
        const sel = valor === plano
        return (
          <button key={plano} type="button" onClick={() => onChange(plano)} aria-pressed={sel}
            style={{ background: sel ? cor + '22' : '#0a0a0a', border: `1.5px solid ${sel ? cor : '#2a2a2a'}`, borderRadius: 10, padding: '0.85rem 0.5rem', color: sel ? '#fff' : '#bbb', fontSize: 15, fontWeight: 700, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif" }}>
            {plano}
          </button>
        )
      })}
    </div>
  )
}

/**
 * Pergunta qual plano o cliente tem no app parceiro. Aparece uma vez por app,
 * na reserva com crédito do app. `onConfirmar` recebe o plano escolhido.
 */
export default function ModalPlanoParceiro({ app, onConfirmar, onVoltar }: { app: AppParceiro; onConfirmar: (plano: string) => void | Promise<void>; onVoltar: () => void }) {
  const [plano, setPlano] = useState('')
  const [salvando, setSalvando] = useState(false)
  const cor = COR[app]

  async function confirmar() {
    if (!plano || salvando) return
    setSalvando(true)
    try { await onConfirmar(plano) } finally { setSalvando(false) }
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#000000e0', zIndex: 115, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
      <div style={{ background: '#111', border: `1px solid ${cor}55`, borderRadius: 20, width: '100%', maxWidth: 460, padding: '1.5rem', maxHeight: '90vh', overflowY: 'auto' }}>
        <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 24, color: cor, letterSpacing: 1, marginBottom: 4 }}>
          QUAL É O SEU PLANO {NOME_APP_PARCEIRO[app].toUpperCase()}?
        </div>
        <div style={{ fontSize: 13, color: '#888', marginBottom: '1.25rem', lineHeight: 1.5 }}>
          Marque o plano que você tem hoje no app {NOME_APP_PARCEIRO[app]}. Você só informa uma vez.
        </div>
        <div style={{ marginBottom: '1.25rem' }}>
          <OpcoesPlanoParceiro app={app} valor={plano} onChange={setPlano} />
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={onVoltar} disabled={salvando} style={{ flex: 1, background: 'transparent', border: '1px solid #333', borderRadius: 10, padding: '0.85rem', color: '#888', fontSize: 14, cursor: 'pointer', fontFamily: "'DM Sans', sans-serif" }}>Voltar</button>
          <button onClick={confirmar} disabled={!plano || salvando}
            style={{ flex: 2, background: plano ? cor : '#333', color: plano ? '#000' : '#666', border: 'none', borderRadius: 10, padding: '0.85rem', fontWeight: 700, fontSize: 15, cursor: plano && !salvando ? 'pointer' : 'default', fontFamily: "'DM Sans', sans-serif" }}>
            {salvando ? 'Salvando...' : 'Confirmar'}
          </button>
        </div>
      </div>
    </div>
  )
}
