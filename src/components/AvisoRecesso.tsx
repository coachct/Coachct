'use client'

// Aviso do recesso de fim de ano (home, acima da frase). Some sozinho em 03/01/2027 às 20h.
const FIM = new Date('2027-01-03T20:00:00-03:00')
const ACCENT = '#ff2d9b'

const UNIDADES = [
  {
    nome: 'CT',
    linhas: ['Dia 24 até as 13h', 'Dia 25 fechado', 'Dias 26 e 27 das 09h às 14h', 'De 28 a 03 fechado', 'Retorno normal dia 04'],
  },
  {
    nome: 'Club',
    linhas: ['Fechado de 28 a 03', 'Voltamos normalmente dia 04'],
  },
]

export default function AvisoRecesso() {
  if (new Date() >= FIM) return null
  return (
    <div style={{ maxWidth: 820, margin: '0 auto', padding: '2.5rem 1.25rem 0' }}>
      <div style={{ background: '#111', border: `1px solid ${ACCENT}55`, borderRadius: 18, padding: '1.5rem', textAlign: 'center', fontFamily: "'DM Sans', sans-serif" }}>
        <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 32, lineHeight: 1, letterSpacing: 1, color: '#fff', marginBottom: '1.25rem' }}>Recesso de final de ano</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '1.25rem' }}>
          {UNIDADES.map(u => (
            <div key={u.nome}>
              <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 24, letterSpacing: 1, color: '#fff', marginBottom: 4 }}>
                Just <span style={{ color: ACCENT }}>{u.nome}</span>
              </div>
              {u.linhas.map(l => (
                <div key={l} style={{ fontSize: 16, lineHeight: 1.7, color: '#ddd' }}>{l}</div>
              ))}
            </div>
          ))}
        </div>
        <div style={{ fontSize: 14, color: '#aaa', marginTop: '1.25rem' }}>Verificar sempre a grade no site.</div>
      </div>
    </div>
  )
}
