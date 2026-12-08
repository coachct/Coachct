'use client'
// Player da TV do Running + Funcional: aquecimento e explicação como no Running & Hybrid;
// no treino, só o bloco da vez em tamanho gigante. Cada bloco roda 2 vezes, com a troca no meio.
// Motor do relógio copiado de /hibrido-tv/Player (separado de propósito: não mexe na TV do Hybrid).
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { SkipBack, SkipForward, Play, Pause, RotateCcw, Maximize, X } from 'lucide-react'
import { mmss } from '@/lib/hibrido'
import { TreinoRF, SegRF, linhaRF } from '@/lib/running-tv'
import { Pictograma, itensAquecimento } from '@/app/hibrido-tv/Pictogramas'

const G = 'font-[family-name:var(--font-grotesk)]'

// Texto que cresce até preencher a caixa (sem cortar), respeitando as quebras de linha da Ju.
function TextoQueEnche({ texto, className = '', max = 0.22 }: { texto: string; className?: string; max?: number }) {
  const caixa = useRef<HTMLDivElement>(null)
  const dentro = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const cx = caixa.current, el = dentro.current
    if (!cx || !el) return
    const ajustar = () => {
      const H = cx.clientHeight, W = cx.clientWidth
      if (!H || !W) return
      let lo = 8, hi = Math.max(8, Math.min(H, W * max))
      for (let i = 0; i < 16; i++) {
        const mid = (lo + hi) / 2
        el.style.fontSize = `${mid}px`
        if (el.offsetHeight <= H && el.scrollWidth <= W) lo = mid
        else hi = mid
      }
      el.style.fontSize = `${Math.floor(lo)}px`
    }
    ajustar()
    const ro = new ResizeObserver(ajustar)
    ro.observe(cx)
    return () => ro.disconnect()
  }, [texto, max])
  return (
    <div ref={caixa} className={`flex-1 min-h-0 overflow-hidden flex items-center ${className}`}>
      <div ref={dentro} className="w-full leading-[1.15] break-words whitespace-pre-line">{texto}</div>
    </div>
  )
}

function useBip() {
  const ctx = useRef<AudioContext | null>(null)
  return {
    liberar() {
      try {
        if (!ctx.current) ctx.current = new (window.AudioContext || (window as any).webkitAudioContext)()
        ctx.current.resume()
      } catch {}
    },
    tocar(freq = 880, ms = 150) {
      const c = ctx.current
      if (!c) return
      try {
        const o = c.createOscillator(), g = c.createGain()
        o.frequency.value = freq
        g.gain.value = 0.25
        o.connect(g); g.connect(c.destination)
        o.start(); o.stop(c.currentTime + ms / 1000)
      } catch {}
    },
  }
}

export function Centro({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen flex items-center justify-center text-[#a1a1aa] text-lg p-8 text-center">{children}</div>
}

export default function PlayerRF({ treino: t, onFechar, cabecalho }: { treino: TreinoRF; onFechar: () => void; cabecalho?: string }) {
  const [idx, setIdx] = useState(0)
  const [rodando, setRodando] = useState(false)
  const [restante, setRestante] = useState(0) // ms
  const fimEm = useRef(0)
  const ultimoSegBip = useRef(-1)
  const bip = useBip()

  const segs = useMemo(() => linhaRF(t), [t])
  const offsets = useMemo(() => {
    const o: number[] = []
    segs.reduce((s, x, i) => { o[i] = s; return s + x.dur }, 0)
    return o
  }, [segs])
  const totalAula = segs.reduce((s, x) => s + x.dur, 0)
  const fim = segs.length > 0 && idx >= segs.length
  const seg = segs[idx]

  useEffect(() => {
    if (!rodando && seg) setRestante(seg.dur * 1000)
  }, [idx, segs])

  // Relógio: conta pelo horário de término (não acumula atraso)
  useEffect(() => {
    if (!rodando) return
    const tick = setInterval(() => {
      const r = fimEm.current - Date.now()
      if (r <= 0) {
        setIdx(i => {
          const prox = i + 1
          if (prox >= segs.length) { setRodando(false); setRestante(0); bip.tocar(660, 700); return prox }
          fimEm.current += segs[prox].dur * 1000
          setRestante(fimEm.current - Date.now())
          bip.tocar(segs[prox].tipo === 'troca' ? 660 : segs[prox].tipo === 'intervalo' ? 520 : 990, 450)
          return prox
        })
      } else {
        setRestante(r)
        const s = Math.ceil(r / 1000)
        if (s <= 3 && s !== ultimoSegBip.current) { ultimoSegBip.current = s; bip.tocar(880, 120) }
        if (s > 3) ultimoSegBip.current = -1
      }
    }, 200)
    return () => clearInterval(tick)
  }, [rodando, segs])

  function play() {
    bip.liberar()
    if (fim) return
    fimEm.current = Date.now() + restante
    setRodando(true)
  }
  function pause() {
    setRodando(false)
    setRestante(Math.max(0, fimEm.current - Date.now()))
  }
  function ir(novo: number) {
    const n = Math.max(0, Math.min(segs.length - 1, novo))
    setIdx(n)
    const ms = segs[n].dur * 1000
    setRestante(ms)
    fimEm.current = Date.now() + ms
  }
  function reiniciar() {
    setRodando(false)
    setIdx(0)
    if (segs[0]) setRestante(segs[0].dur * 1000)
  }
  async function telaCheia() {
    const el = document.documentElement as any
    if (document.fullscreenElement) { document.exitFullscreen?.(); return }
    try { await (el.requestFullscreen?.() ?? el.webkitRequestFullscreen?.()) } catch {}
    try { await (screen.orientation as any)?.lock?.('landscape') } catch {}
  }

  const [cheia, setCheia] = useState(false)
  const [suportaCheia, setSuportaCheia] = useState(true)
  const [modoApp, setModoApp] = useState(false)
  const [ajudaCheia, setAjudaCheia] = useState(false)
  useEffect(() => {
    const d = document as any
    setSuportaCheia(!!(d.fullscreenEnabled || d.webkitFullscreenEnabled))
    setModoApp(window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true)
    const ver = () => setCheia(!!(document.fullscreenElement || (document as any).webkitFullscreenElement))
    ver()
    document.addEventListener('fullscreenchange', ver)
    document.addEventListener('webkitfullscreenchange', ver)
    return () => { document.removeEventListener('fullscreenchange', ver); document.removeEventListener('webkitfullscreenchange', ver) }
  }, [])

  const [retrato, setRetrato] = useState(false)
  useEffect(() => {
    const ver = () => setRetrato(window.innerHeight > window.innerWidth && window.innerWidth < 900)
    ver()
    window.addEventListener('resize', ver)
    window.addEventListener('orientationchange', ver)
    return () => { window.removeEventListener('resize', ver); window.removeEventListener('orientationchange', ver) }
  }, [])

  // Comandos somem 3 s depois do último toque enquanto a aula roda
  const [cutucado, setCutucado] = useState(true)
  const timerCmd = useRef<any>(null)
  useEffect(() => {
    const cutucar = () => {
      setCutucado(true)
      clearTimeout(timerCmd.current)
      timerCmd.current = setTimeout(() => setCutucado(false), 3000)
    }
    cutucar()
    window.addEventListener('pointerdown', cutucar)
    window.addEventListener('pointermove', cutucar)
    window.addEventListener('keydown', cutucar)
    return () => {
      clearTimeout(timerCmd.current)
      window.removeEventListener('pointerdown', cutucar)
      window.removeEventListener('pointermove', cutucar)
      window.removeEventListener('keydown', cutucar)
    }
  }, [rodando])
  const comandosVisiveis = !rodando || cutucado

  // Tela não apaga enquanto a aula roda
  useEffect(() => {
    if (!rodando) return
    let lock: any = null
    ;(navigator as any).wakeLock?.request?.('screen').then((l: any) => { lock = l }).catch(() => {})
    return () => { try { lock?.release?.() } catch {} }
  }, [rodando])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); rodando ? pause() : play() }
      else if (e.key === 'ArrowRight') ir(idx + 1)
      else if (e.key === 'ArrowLeft') ir(idx - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!segs.length) return <Centro>Este treino ainda não tem tempos para rodar.</Centro>

  const decorrido = fim ? totalAula : offsets[idx] + (seg.dur - restante / 1000)
  const seg1 = Math.ceil(restante / 1000)
  const proximo = segs[idx + 1]
  const piscando = seg1 <= 3 && rodando
  const corRelogio = piscando ? 'text-[#ff8a9a] animate-pulse' : !seg ? '' : seg.tipo === 'troca' ? 'text-[#ffd27a]' : seg.tipo === 'intervalo' ? 'text-[#7ff0bd]' : seg.tipo === 'bloco' ? 'text-[#ff2d9b]' : 'text-[#f2f2f4]'
  const aSeguir = proximo ? `A seguir: ${resumoProximo(proximo)}` : ''

  return (
    <div className="h-[100dvh] overflow-hidden flex flex-col p-[calc(var(--u)*2.2)] gap-[calc(var(--u)*1.6)] select-none"
      style={{ ['--u' as any]: 'min(1vw, 1.7778vh)' }}>
      {retrato && (
        <div className="fixed inset-0 z-50 bg-black flex flex-col items-center justify-center gap-5 p-8 text-center">
          <div className={`${G} text-3xl font-bold`}>Gire o celular para a horizontal</div>
          <div className="text-[#a1a1aa]">Assim a aula ocupa a TV inteira no espelhamento.</div>
          <button onClick={() => (suportaCheia ? telaCheia() : setAjudaCheia(true))} className="min-h-[52px] px-6 rounded-xl bg-[#ff2d9b] text-[#1a0010] font-semibold">Tela cheia na horizontal</button>
        </div>
      )}
      {/* topo */}
      <div className="flex flex-col gap-[calc(var(--u)*0.8)]">
        <div className="flex justify-between items-baseline text-[calc(var(--u)*1.6)] text-[#a1a1aa]">
          <span>{cabecalho ? `${cabecalho} · ` : ''}{fim ? 'Fim da aula' : tituloSeg(seg, t)}</span>
          <span className={`${G} text-[#f2f2f4]`}>{mmss(decorrido)} <span className="text-[#a1a1aa]">/ {mmss(totalAula)}</span></span>
        </div>
        <div className="h-[calc(var(--u)*0.5)] min-h-[4px] rounded-full bg-[#1c1c22] overflow-hidden">
          <div className="h-full bg-[#ff2d9b] transition-[width] duration-200" style={{ width: `${(100 * decorrido) / Math.max(1, totalAula)}%` }} />
        </div>
      </div>

      {fim ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-[calc(var(--u)*1)]">
          <div className={`${G} text-[calc(var(--u)*9)] font-bold text-[#ff2d9b] leading-none`}>Fim da aula</div>
          <div className="text-[calc(var(--u)*2)] text-[#a1a1aa]">{t.nome}</div>
        </div>
      ) : seg.tipo === 'bloco' ? (
        <>
          {/* Bloco da vez: só o exercício, gigante */}
          <div className="flex items-center justify-between gap-[calc(var(--u)*2)]">
            <div className="flex items-center gap-[calc(var(--u)*1.6)]">
              <span className={`${G} text-[calc(var(--u)*6)] font-bold leading-none text-[#7ff0bd]`}>Bloco {seg.bloco + 1}</span>
              <span className="px-[calc(var(--u)*1.4)] py-[calc(var(--u)*0.5)] rounded-full bg-[#2a0f1e] border border-[#ff2d9b] text-[#ff6db8] text-[calc(var(--u)*2.2)] font-semibold whitespace-nowrap">{seg.vez}ª vez de 2</span>
            </div>
            <div className={`${G} font-bold leading-none tabular-nums text-[calc(var(--u)*10)] ${corRelogio}`}>{mmss(seg1)}</div>
          </div>
          <div className="flex-1 min-h-0 flex flex-col rounded-[calc(var(--u)*1.4)] border-2 border-[#2a2a31] bg-[#16161a] p-[calc(var(--u)*2)]">
            <TextoQueEnche texto={t.blocos[seg.bloco]?.exercicios || '—'} className="text-white font-bold" max={0.2} />
          </div>
          {aSeguir && <div className="text-center text-[calc(var(--u)*1.6)] text-[#a1a1aa]">{aSeguir}</div>}
        </>
      ) : seg.tipo === 'troca' ? (
        <>
          <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-[calc(var(--u)*1)]">
            <div className="text-[calc(var(--u)*3.4)] font-semibold tracking-[0.12em] uppercase text-[#ffd27a]">Troca</div>
            <div className={`${G} font-bold leading-none tabular-nums text-[calc(var(--u)*22)] ${corRelogio}`}>{mmss(seg1)}</div>
          </div>
          {aSeguir && <div className="text-center text-[calc(var(--u)*2.2)] text-[#d4d4d8]">{aSeguir}</div>}
        </>
      ) : seg.tipo === 'intervalo' ? (
        <>
          {/* Intervalo entre blocos: relógio + o próximo bloco na tela para o coach explicar */}
          <div className="flex items-center justify-between gap-[calc(var(--u)*2)]">
            <div className="flex items-center gap-[calc(var(--u)*1.6)]">
              <span className="text-[calc(var(--u)*3.4)] font-semibold tracking-[0.12em] uppercase text-[#7ff0bd]">Intervalo</span>
              <span className="px-[calc(var(--u)*1.4)] py-[calc(var(--u)*0.5)] rounded-full bg-[#0f2a1e] border border-[#7ff0bd] text-[#7ff0bd] text-[calc(var(--u)*2.2)] font-semibold whitespace-nowrap">Próximo: Bloco {seg.bloco + 1}</span>
            </div>
            <div className={`${G} font-bold leading-none tabular-nums text-[calc(var(--u)*10)] ${corRelogio}`}>{mmss(seg1)}</div>
          </div>
          <div className="flex-1 min-h-0 flex flex-col rounded-[calc(var(--u)*1.4)] border-2 border-[#2a2a31] bg-[#16161a] p-[calc(var(--u)*2)]">
            <TextoQueEnche texto={t.blocos[seg.bloco]?.exercicios || '—'} className="text-white font-bold" max={0.2} />
          </div>
          {aSeguir && <div className="text-center text-[calc(var(--u)*1.6)] text-[#a1a1aa]">{aSeguir}</div>}
        </>
      ) : seg.tipo === 'explicacao' && t.blocos.length ? (
        <>
          <div className="flex items-baseline justify-center gap-[calc(var(--u)*1.6)]">
            <div className="text-[calc(var(--u)*2.2)] font-semibold tracking-[0.12em] uppercase text-[#a1a1aa]">Explicação</div>
            <div className={`${G} font-bold leading-none tabular-nums text-[calc(var(--u)*6)] ${corRelogio}`}>{mmss(seg1)}</div>
          </div>
          {seg.desc.trim() && <div className="text-center text-[calc(var(--u)*2)] font-semibold leading-tight">{seg.desc}</div>}
          <div className="flex-1 min-h-0 grid gap-[calc(var(--u)*1)]"
            style={{ gridTemplateColumns: `repeat(${Math.min(t.blocos.length <= 4 ? t.blocos.length : Math.ceil(t.blocos.length / 2), 4)}, minmax(0, 1fr))`, gridAutoRows: 'minmax(0, 1fr)' }}>
            {t.blocos.map((b, i) => (
              <div key={b.id} className="rounded-[calc(var(--u)*1.2)] border-2 border-[#2a2a31] bg-[#16161a] p-[calc(var(--u)*1.1)] flex flex-col gap-[calc(var(--u)*0.6)] min-w-0 min-h-0">
                <div className="flex items-baseline justify-between gap-[calc(var(--u)*0.8)] shrink-0">
                  <span className={`${G} text-[calc(var(--u)*3)] font-bold text-[#7ff0bd] leading-none`}>Bloco {i + 1}</span>
                  <span className={`${G} text-[calc(var(--u)*1.5)] font-semibold tabular-nums text-[#a1a1aa] whitespace-nowrap`}>{mmss(b.duracao_seg)} · 2 vezes</span>
                </div>
                <TextoQueEnche texto={b.exercicios || '—'} className="text-[#f2f2f4] font-semibold !items-start" max={0.14} />
              </div>
            ))}
          </div>
          {aSeguir && <div className="text-center text-[calc(var(--u)*1.6)] text-[#a1a1aa]">{aSeguir}</div>}
        </>
      ) : (
        <>
          <div className="flex flex-col items-center gap-[calc(var(--u)*0.4)]">
            <div className="text-[calc(var(--u)*2.2)] font-semibold tracking-[0.12em] uppercase text-[#a1a1aa]">{seg.tipo === 'aquecimento' ? 'Aquecimento' : 'Explicação'}</div>
            <div className={`${G} font-bold leading-none tabular-nums text-[calc(var(--u)*14)] ${corRelogio}`}>{mmss(seg1)}</div>
          </div>
          <div className="flex-1 min-h-0">
            {seg.tipo === 'aquecimento' && itensAquecimento(seg.desc).length >= 2
              ? <ConteudoAquecimento desc={seg.desc} />
              : (
                <div className="h-full flex items-center justify-center text-center">
                  <div className="text-[calc(var(--u)*3.4)] font-semibold max-w-[calc(var(--u)*80)] leading-tight">{seg.desc || ' '}</div>
                </div>
              )}
          </div>
          {aSeguir && <div className="text-center text-[calc(var(--u)*1.6)] text-[#a1a1aa]">{aSeguir}</div>}
        </>
      )}

      {ajudaCheia && (
        <div className="fixed inset-0 z-[60] bg-black/90 flex items-center justify-center p-6" onClick={() => setAjudaCheia(false)}>
          <div className="max-w-[520px] w-full rounded-2xl bg-[#16161a] border border-[#2a2a31] p-6 flex flex-col gap-3 text-[15px]" onClick={e => e.stopPropagation()}>
            <div className={`${G} text-xl font-bold`}>Tela cheia no iPhone</div>
            <div className="text-[#d4d4d8]">O iPhone não deixa a página ocupar a tela sozinha. Faça uma vez:</div>
            <ol className="list-decimal pl-5 flex flex-col gap-1.5 text-[#d4d4d8]">
              <li>Toque em compartilhar (Safari: quadrado com seta · Chrome: o ícone ao lado do endereço).</li>
              <li>Escolha <b>Adicionar à Tela de Início</b>.</li>
              <li>Abra pelo ícone &quot;Just&quot; que aparece na tela do celular: a TV abre sem a barra do navegador.</li>
            </ol>
            <div className="text-[#a1a1aa] text-[13px]">No Android o botão funciona direto.</div>
            <button onClick={() => setAjudaCheia(false)} className="self-end min-h-[44px] px-5 rounded-xl bg-[#ff2d9b] text-[#1a0010] font-semibold">Entendi</button>
          </div>
        </div>
      )}
      {!cheia && !modoApp && (
        <button onClick={() => (suportaCheia ? telaCheia() : setAjudaCheia(true))}
          className="fixed top-3 right-3 z-40 inline-flex items-center gap-2 min-h-[48px] px-5 rounded-xl bg-[#ff2d9b] text-[#1a0010] font-semibold shadow-lg">
          <Maximize size={18} /> Tela cheia
        </button>
      )}
      <div className={`fixed bottom-[calc(var(--u)*1.2)] left-1/2 -translate-x-1/2 z-30 flex justify-center items-center gap-2 px-3 py-2 rounded-full bg-black/80 border border-[#2a2a31] transition-opacity duration-500 ${comandosVisiveis ? 'opacity-90 hover:opacity-100' : 'opacity-0 pointer-events-none'}`}>
        <Botao label="Etapa anterior" onClick={() => ir(idx - 1)} disabled={idx === 0}><SkipBack size={20} /></Botao>
        {rodando
          ? <Botao label="Pausar" onClick={pause} grande><Pause size={24} /></Botao>
          : <Botao label="Iniciar" onClick={play} grande disabled={fim}><Play size={24} /></Botao>}
        <Botao label="Próxima etapa" onClick={() => ir(idx + 1)} disabled={idx >= segs.length - 1}><SkipForward size={20} /></Botao>
        <Botao label="Recomeçar" onClick={reiniciar}><RotateCcw size={18} /></Botao>
        <Botao label="Tela cheia" onClick={telaCheia}><Maximize size={18} /></Botao>
        <button onClick={onFechar} aria-label="Fechar" className="w-11 h-11 inline-flex items-center justify-center rounded-full border border-[#3a3a42] text-[#d4d4d8]"><X size={18} /></button>
        <span className="text-xs text-[#a1a1aa] ml-2 hidden xl:inline whitespace-nowrap">espaço: iniciar/pausar · ← →: etapa</span>
      </div>
    </div>
  )
}

function tituloSeg(seg: SegRF, t: TreinoRF) {
  if (seg.tipo === 'aquecimento') return 'Abertura · aquecimento'
  if (seg.tipo === 'explicacao') return 'Abertura · explicação'
  if (seg.tipo === 'troca') return `Bloco ${seg.bloco + 1} de ${t.blocos.length} · troca`
  if (seg.tipo === 'intervalo') return `Intervalo · a seguir Bloco ${seg.bloco + 1} de ${t.blocos.length}`
  return `Bloco ${seg.bloco + 1} de ${t.blocos.length} · ${seg.vez}ª vez de 2`
}

function resumoProximo(seg: SegRF) {
  if (seg.tipo === 'aquecimento') return `Aquecimento ${mmss(seg.dur)}`
  if (seg.tipo === 'explicacao') return `Explicação ${mmss(seg.dur)}`
  if (seg.tipo === 'troca') return `troca ${mmss(seg.dur)}`
  if (seg.tipo === 'intervalo') return `intervalo ${mmss(seg.dur)}`
  return `Bloco ${seg.bloco + 1} · ${seg.vez}ª vez · ${mmss(seg.dur)}`
}

// Aquecimento em cards, igual ao do Running & Hybrid: pictograma + quantidade + nome
function ConteudoAquecimento({ desc }: { desc: string }) {
  const itens = itensAquecimento(desc)
  return (
    <div className="h-full flex items-center justify-center">
      <div className="grid gap-[calc(var(--u)*1.4)] w-full" style={{ gridTemplateColumns: `repeat(${Math.min(5, itens.length)}, minmax(0, 1fr))` }}>
        {itens.map((it, i) => (
          <div key={i} className="rounded-[calc(var(--u)*1.2)] border-2 border-[#2a2a31] bg-[#16161a] p-[calc(var(--u)*1)] flex items-center gap-[calc(var(--u)*1)] min-w-0">
            <Pictograma nome={it.nome} className="w-[calc(var(--u)*7)] h-[calc(var(--u)*7)] shrink-0 text-[#7ff0bd]" />
            <div className="flex flex-col gap-[calc(var(--u)*0.3)] min-w-0">
              {it.qtd && <div className={`${G} text-[calc(var(--u)*4.4)] font-bold leading-none text-[#ff2d9b]`}>{it.qtd}</div>}
              <div className="text-[calc(var(--u)*1.7)] font-semibold leading-tight">{it.nome}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function Botao({ children, label, onClick, disabled, grande }: { children: React.ReactNode; label: string; onClick: () => void; disabled?: boolean; grande?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={`${grande ? 'w-14 h-14 bg-[#ff2d9b] text-[#1a0010] border-transparent' : 'w-11 h-11 border-[#3a3a42] text-[#d4d4d8]'} inline-flex items-center justify-center rounded-full border disabled:opacity-30`}
    >
      {children}
    </button>
  )
}
