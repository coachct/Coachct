'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase'
import { horasDe, type Retrospectiva } from '@/lib/retrospectiva-arte'

const BEBAS = "'Bebas Neue', sans-serif"

// Chamada da retrospectiva: destaque na entrada (aba Início, soDestaque) e
// completa, com os números, na aba Perfil. Quem decide quem vê é o banco
// (supabase/retrospectiva-aluno.sql): sem liberação vem null e nada aparece.
export default function RetrospectivaCard({ soDestaque = false }: { soDestaque?: boolean }) {
  const [d, setD] = useState<Retrospectiva | null>(null)

  useEffect(() => {
    let vivo = true
    createClient().rpc('minha_retrospectiva').then(({ data }) => { if (vivo && data) setD(data as Retrospectiva) })
    return () => { vivo = false }
  }, [])

  if (!d) return null

  const numeros: [number, string][] = [
    [horasDe(d), 'horas de treino'],
    [d.semanas, 'semanas seguidas'],
    d.antes8 * 2 >= d.aulas ? [d.antes8, 'aulas antes das 8h'] : [d.dias, 'dias com treino'],
    [d.coaches, 'coaches diferentes'],
  ]

  return (
    <div style={{ marginBottom: soDestaque ? '1.75rem' : '2rem' }}>
      <section style={{ background: '#151515', borderRadius: 14, padding: '22px 20px', marginBottom: soDestaque ? 0 : 24 }}>
        <div style={{ display: 'flex', gap: 18, alignItems: 'center', marginBottom: 18 }}>
          <MiniAnilha d={d} />
          <div>
            <h2 style={{ fontFamily: BEBAS, fontWeight: 400, fontSize: 31, lineHeight: .95, color: '#fff' }}>Sua retrospectiva {d.ano} chegou</h2>
            <div style={{ fontSize: 14, lineHeight: 1.35, color: '#c4c4c4', marginTop: 8 }}>{d.aulas} aulas. A gente contou.</div>
          </div>
        </div>
        <Link href="/minha-conta/retrospectiva" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 48, borderRadius: 10, background: '#ff2d9b', color: '#0a0a0a', fontWeight: 700, fontSize: 15, textDecoration: 'none' }}>
          Ver e postar
        </Link>
      </section>
      {!soDestaque && <>
      <h2 style={{ fontFamily: BEBAS, fontWeight: 400, fontSize: 26, lineHeight: 1, color: '#fff', marginBottom: 14 }}>Seus números</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
        {numeros.map(([n, t]) => (
          <div key={t} style={{ background: '#151515', borderRadius: 14, padding: 16 }}>
            <div style={{ fontFamily: BEBAS, fontSize: 40, lineHeight: .95, color: '#fff' }}>{n}</div>
            <div style={{ fontSize: 14, color: '#b5b5b5' }}>{t}</div>
          </div>
        ))}
      </div>
      <div style={{ fontSize: 13, color: '#b5b5b5', marginTop: 14 }}>Atualiza sozinho a cada aula com presença.</div>
      </>}
    </div>
  )
}

function MiniAnilha({ d }: { d: Retrospectiva }) {
  const ms: number[] = []
  for (let m = d.mes_ini; m <= d.mes_fim; m++) ms.push(d.meses[m] || 0)
  const melhor = Math.max(...ms), seg = 360 / ms.length
  const p = (r: number, a: number) => {
    const t = ((a - 90) * Math.PI) / 180
    return `${(170 + r * Math.cos(t)).toFixed(1)} ${(170 + r * Math.sin(t)).toFixed(1)}`
  }
  return (
    <svg width="124" height="124" viewBox="0 0 340 340" role="img" aria-label={`${d.aulas} aulas em ${d.ano}`} style={{ flex: 'none' }}>
      <circle cx="170" cy="170" r="116" fill="#0d0d0d" />
      {ms.map((n, i) => (
        <path key={i} strokeWidth="3.4" strokeLinecap="round" fill="none" stroke={n === melhor ? '#ff2d9b' : '#f2f2f2'}
          d={Array.from({ length: n }, (_, j) => { const a = i * seg + 3 + ((seg - 6) * (j + .5)) / n; return `M${p(130, a)}L${p(160, a)}` }).join('') || 'M0 0'} />
      ))}
      <text x="170" y="222" textAnchor="middle" fontFamily="'Bebas Neue', sans-serif" fontSize={d.aulas > 99 ? 118 : 150} fill="#fff">{d.aulas}</text>
    </svg>
  )
}
