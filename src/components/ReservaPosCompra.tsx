'use client'
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase'
import { aulaJaComecou } from '@/lib/tempo'
import { usaPosicao } from '@/lib/club-formato'
import { mensagemTravaApp, TEXTO_SEM_CANCELAMENTO } from '@/lib/utils'

// Quem compra o Treino Avulso pelo aviso da aula exclusiva (ex.: Hybrid 25/12) confirma a
// reserva na própria tela de compra confirmada, sem voltar para a grade (Ricardo, 23/12/2026).
// A gravação é a mesma do /aulas (insert em club_reservas com tipo_credito 'avulso'): vaga,
// crédito e exclusividade continuam sendo conferidos pelos triggers do banco.
const ACCENT = '#ff2d9b'
const SUCCESS = '#22c55e'
const FONTE = "'DM Sans', sans-serif"

type Estado = 'carregando' | 'pronto' | 'reservado' | 'indisponivel'

export default function ReservaPosCompra({ ocorrenciaId, perfilId }: { ocorrenciaId: string; perfilId?: string }) {
  const router = useRouter()
  const supabase = createClient()
  const [estado, setEstado] = useState<Estado>('carregando')
  const [oc, setOc] = useState<any>(null)
  const [clienteId, setClienteId] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState('')
  const travado = useRef(false)

  useEffect(() => { if (perfilId) carregar() }, [perfilId, ocorrenciaId])

  async function jaReservou(cliente: string): Promise<boolean> {
    const { data } = await supabase.from('club_reservas').select('id')
      .eq('ocorrencia_id', ocorrenciaId).eq('cliente_id', cliente).in('status', ['reservado', 'presente']).limit(1)
    return (data || []).length > 0
  }

  async function carregar() {
    const [{ data: aula }, { data: cli }] = await Promise.all([
      supabase.from('club_ocorrencias')
        .select('id, data, status, sem_cancelamento, club_aulas(tipo, sem_posicao, horario, unidade_id, unidades(nome))')
        .eq('id', ocorrenciaId).maybeSingle(),
      supabase.from('clientes').select('id, bloqueado').eq('user_id', perfilId).maybeSingle(),
    ])
    const a: any = (aula as any)?.club_aulas
    setOc(aula)
    if (!aula || !cli || cli.bloqueado || (aula as any).status !== 'ativa' || usaPosicao(a)
        || aulaJaComecou((aula as any).data, a?.horario)) { setEstado('indisponivel'); return }
    setClienteId(cli.id)
    setEstado(await jaReservou(cli.id) ? 'reservado' : 'pronto')
  }

  async function confirmar() {
    if (travado.current || !clienteId) return
    travado.current = true
    setEnviando(true); setErro('')
    try {
      // Recarregou a página ou abriu em duas abas: não reserva duas vezes.
      if (await jaReservou(clienteId)) { setEstado('reservado'); return }
      let nova: any = null, error: any = null
      // O crédito pode levar alguns segundos para entrar depois do pagamento.
      for (let i = 0; i < 4; i++) {
        const r = await supabase.from('club_reservas').insert({
          ocorrencia_id: ocorrenciaId, cliente_id: clienteId, tipo_credito: 'avulso', status: 'reservado', criado_via: 'cliente',
        }).select('id').single()
        nova = r.data; error = r.error
        if (!error?.message?.includes('PREFERENCIA_AVULSO')) break
        if (i < 3) await new Promise(ok => setTimeout(ok, 2500))
      }
      if (error) {
        setErro(error.message?.includes('AULA_LOTADA')
          ? 'Esta aula acabou de lotar. Seu crédito continua na sua conta.'
          : error.message?.includes('PREFERENCIA_AVULSO')
            ? 'Seu crédito ainda está sendo liberado. Tente de novo em alguns segundos.'
            : mensagemTravaApp(error) || 'Não foi possível reservar agora. Tente de novo.')
        return
      }
      setEstado('reservado')
      if (nova?.id) avisarPorEmail(nova.id)
    } catch {
      setErro('Não foi possível reservar agora. Tente de novo.')
    } finally {
      travado.current = false
      setEnviando(false)
    }
  }

  async function avisarPorEmail(reservaId: string) {
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.access_token) return
      fetch('/api/notificacoes/reserva-confirmada', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ tipo: 'club', reservaId }),
      }).catch(() => {})
    } catch {}
  }

  const botao = { width: '100%', background: ACCENT, color: '#fff', border: 'none', borderRadius: 12, padding: '1rem', fontWeight: 700, fontSize: 16, cursor: 'pointer', fontFamily: FONTE } as const
  const a: any = oc?.club_aulas
  const nomeAula = a?.tipo === 'treino_hibrido' ? 'Running & Hybrid' : 'Aula'
  const [, mes, dia] = String(oc?.data || '').split('-')
  const quando = oc ? `${nomeAula} · ${dia}/${mes} às ${String(a?.horario || '').slice(0, 5)}` : ''

  if (estado === 'carregando') return null
  if (estado === 'indisponivel') return (
    <button onClick={() => router.push(a?.unidade_id ? `/aulas?unidade=${a.unidade_id}` : '/agendar')} style={{ ...botao, marginBottom: '1rem' }}>
      Ver calendário de aulas →
    </button>
  )
  const reservado = estado === 'reservado'
  return (
    <div style={{ background: '#111', border: `1.5px solid ${reservado ? SUCCESS : ACCENT}66`, borderRadius: 16, padding: '1.5rem', marginBottom: '1rem', textAlign: 'center' }}>
      <div style={{ fontSize: 17, fontWeight: 700, color: '#fff', lineHeight: 1.5 }}>
        {reservado ? 'Reserva confirmada!' : 'Falta só confirmar sua reserva'}
      </div>
      <div style={{ fontSize: 14, color: '#ddd', lineHeight: 1.6, marginTop: 6 }}>{quando}</div>
      <div style={{ fontSize: 13, color: '#999', lineHeight: 1.6 }}>{a?.unidades?.nome}</div>
      {!reservado && oc?.sem_cancelamento && (
        <div style={{ fontSize: 12, color: '#aaa', lineHeight: 1.6, marginTop: '1rem' }}>{TEXTO_SEM_CANCELAMENTO}</div>
      )}
      {erro && <div role="alert" style={{ fontSize: 13, color: '#ffaa00', lineHeight: 1.6, marginTop: '1rem' }}>{erro}</div>}
      <button onClick={reservado ? () => router.push('/minha-conta') : confirmar} disabled={enviando}
        style={{ ...botao, marginTop: '1.25rem', opacity: enviando ? 0.6 : 1 }}>
        {reservado ? 'Ver minhas reservas →' : enviando ? 'Confirmando...' : 'Confirmar reserva'}
      </button>
    </div>
  )
}
