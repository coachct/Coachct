'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

// Popup de suspensão por chargeback: aparece para o cliente bloqueado que tem
// pendência marcada como "chargeback" na observação (contestou a multa no banco).
// O texto vem de clientes.motivo_bloqueio. Ao pagar pela tela de cartão, a pendência
// é cobrada e o desbloqueio unificado libera a conta.
export default function PopupSuspensaoChargeback({ cliente, cobrancas }: { cliente: any; cobrancas: any[] }) {
  const router = useRouter()
  const [fechado, setFechado] = useState(false)

  const pendChargeback = (cobrancas || []).filter((c: any) => /chargeback/i.test(c?.observacao || ''))
  if (fechado || !cliente?.bloqueado || pendChargeback.length === 0) return null

  const total = pendChargeback.reduce((s: number, c: any) => s + Number(c.valor), 0)
  const totalFmt = total.toFixed(2).replace('.', ',')

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
      <div style={{ background: '#1a0000', border: '2px solid #ff4444', borderRadius: 16, padding: '1.75rem', maxWidth: 480, width: '100%', fontFamily: "'DM Sans', sans-serif" }}>
        <div style={{ fontSize: 40, marginBottom: 8 }}>🚫</div>
        <div style={{ fontSize: 24, color: '#ff4444', fontWeight: 700, fontFamily: "'Bebas Neue', sans-serif", letterSpacing: 1, marginBottom: '0.75rem' }}>
          AGENDAMENTOS SUSPENSOS
        </div>
        <div style={{ fontSize: 14, color: '#eee', lineHeight: 1.7, marginBottom: '1.25rem', whiteSpace: 'pre-line' }}>
          {cliente.motivo_bloqueio}
        </div>
        <button
          onClick={() => router.push('/cadastrar-cartao')}
          style={{ width: '100%', background: '#ff4444', color: '#fff', border: 'none', borderRadius: 10, padding: '0.85rem', fontWeight: 700, fontSize: 14, cursor: 'pointer', marginBottom: 8 }}
        >
          💳 Pagar R$ {totalFmt} e liberar
        </button>
        <button
          onClick={() => setFechado(true)}
          style={{ width: '100%', background: 'transparent', color: '#888', border: '1px solid #333', borderRadius: 10, padding: '0.7rem', fontSize: 13, cursor: 'pointer' }}
        >
          Fechar
        </button>
      </div>
    </div>
  )
}
