'use client'
// Reservas no calendário do celular (Minha conta).
//  • iPhone: assina uma vez e as reservas entram e saem sozinhas.
//  • Demais: um botão por reserva, que abre o Google Agenda preenchido. Esse
//    evento é uma cópia; se a reserva mudar, avisamos pra corrigir à mão.
// Tudo aqui é acessório: qualquer falha só esconde o botão ou o aviso.
import { useCallback, useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { linkGoogleAgenda, type TreinoCalendario } from '@/lib/calendario'

const CYAN = '#00e5ff'
const AMARELO = '#ffaa00'
const FONTE = "'DM Sans', sans-serif"

type Salvo = { tipo: 'club' | 'ct'; data: string; horario: string; titulo: string }
type Salvos = Record<string, Salvo>
type Mudanca = Salvo & { id: string; cancelada: boolean }

const ehApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) // iPad se passa por Mac

const dataHoje = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })

export function useCalendarioCelular(clienteId: string | undefined, versao: unknown) {
  const [link, setLink] = useState<{ token: string; duracaoCt: number | null } | null>(null)
  const [apple, setApple] = useState(false)
  const [salvos, setSalvos] = useState<Salvos>({})
  const [mudancas, setMudancas] = useState<Mudanca[]>([])
  const chave = `calendario-${clienteId}`

  const gravar = useCallback((s: Salvos) => {
    setSalvos(s)
    try { localStorage.setItem(chave, JSON.stringify(s)) } catch {}
  }, [chave])

  useEffect(() => {
    if (!clienteId) return
    setApple(ehApple())
    createClient().rpc('calendario_meu_link').then(({ data }: any) => {
      if (data?.ativo && data.token) setLink({ token: data.token, duracaoCt: data.duracao_ct_min ?? null })
    })
  }, [clienteId])

  // Confere no banco as reservas que a pessoa já copiou pro Google Agenda. Pega
  // qualquer caminho (site, taxa, recepção, aula cancelada). Só avisa com a
  // linha lida em mãos: erro de leitura nunca vira "foi cancelada".
  useEffect(() => {
    if (!link || apple) return
    let vivo = true
    ;(async () => {
      let guardados: Salvos = {}
      try { guardados = JSON.parse(localStorage.getItem(chave) || '{}') } catch {}
      const atuais = Object.fromEntries(Object.entries(guardados).filter(([, s]) => s.data >= dataHoje()))
      if (vivo) setSalvos(atuais)
      const ids = (t: string) => Object.keys(atuais).filter(id => atuais[id].tipo === t)
      const supabase = createClient()
      const achadas: Mudanca[] = []
      const comparar = (id: string, status: string, data: string, horario: string) => {
        const s = atuais[id]
        if (!s) return
        const cancelada = status === 'cancelado'
        if (cancelada || (data && horario && (data !== s.data || horario !== s.horario))) {
          achadas.push({ ...s, id, cancelada })
        }
      }
      if (ids('ct').length) {
        const { data } = await supabase.from('agendamentos').select('id, status, data, horario').in('id', ids('ct'))
        for (const a of (data || []) as any[]) comparar(a.id, a.status, a.data, (a.horario || '').slice(0, 5))
      }
      if (ids('club').length) {
        const { data } = await supabase.from('club_reservas')
          .select('id, status, club_ocorrencias(data, club_aulas(horario))').in('id', ids('club'))
        for (const r of (data || []) as any[]) {
          comparar(r.id, r.status, r.club_ocorrencias?.data || '', (r.club_ocorrencias?.club_aulas?.horario || '').slice(0, 5))
        }
      }
      if (vivo) setMudancas(achadas)
    })().catch(() => {})
    return () => { vivo = false }
  }, [link, apple, chave, versao])

  return {
    link, apple, salvos, mudancas,
    marcar: (t: TreinoCalendario) => gravar({
      ...salvos, [t.id]: { tipo: t.tipo, data: t.data, horario: t.horario, titulo: t.titulo },
    }),
    // Corrigiu: esquece a cópia antiga e o botão da reserva volta a aparecer.
    resolver: (id: string) => {
      const { [id]: _fora, ...resto } = salvos
      gravar(resto)
      setMudancas(m => m.filter(x => x.id !== id))
    },
  }
}

export type CalendarioCelular = ReturnType<typeof useCalendarioCelular>

/** Topo de "Próximos treinos": assinatura (iPhone) ou avisos de evento desatualizado. */
export function CalendarioTopo({ cal }: { cal: CalendarioCelular }) {
  if (!cal.link) return null
  if (cal.apple) {
    return (
      <a href={`webcal://${window.location.host}/api/calendario/${cal.link.token}/treinos.ics`}
        style={{ display: 'block', textAlign: 'center', textDecoration: 'none', border: `1px solid ${CYAN}55`, borderRadius: 10, padding: '0.65rem', marginBottom: 8, color: CYAN, fontSize: 13, fontWeight: 600, fontFamily: FONTE }}>
        📅 Adicionar meus treinos ao calendário
      </a>
    )
  }
  return (
    <>
      {cal.mudancas.map(m => (
        <div key={m.id} style={{ background: `${AMARELO}12`, border: `1px solid ${AMARELO}55`, borderRadius: 10, padding: '0.75rem 0.9rem', marginBottom: 8, fontSize: 13, color: '#ffddaa', lineHeight: 1.5 }}>
          {m.titulo} de {m.data.slice(8, 10)}/{m.data.slice(5, 7)} às {m.horario} {m.cancelada ? 'foi cancelado. Apague o evento do seu calendário.' : 'mudou de horário. Apague o evento antigo do seu calendário.'}
          <button onClick={() => cal.resolver(m.id)}
            style={{ display: 'block', marginTop: 8, background: 'transparent', border: `1px solid ${AMARELO}55`, borderRadius: 8, padding: '0.4rem 0.8rem', color: AMARELO, fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: FONTE }}>
            Já apaguei
          </button>
        </div>
      ))}
    </>
  )
}

/** Botão de cada reserva (fora do iPhone). */
export function CalendarioBotao({ cal, treino }: { cal: CalendarioCelular; treino: TreinoCalendario }) {
  if (!cal.link || cal.apple || cal.mudancas.some(m => m.id === treino.id)) return null
  const t = treino.tipo === 'ct' ? { ...treino, duracaoMin: cal.link.duracaoCt } : treino
  return (
    <a href={linkGoogleAgenda(t)} target="_blank" rel="noopener noreferrer" onClick={() => cal.marcar(t)}
      style={{ display: 'block', textAlign: 'center', textDecoration: 'none', border: '1px solid #333', borderRadius: 10, padding: '0.45rem', marginTop: 8, color: '#bbb', fontSize: 12, fontWeight: 600, fontFamily: FONTE }}>
      📅 Adicionar ao calendário
    </a>
  )
}
