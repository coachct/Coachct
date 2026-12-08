'use client'
// Cadastro do treino do Running + Funcional para a TV: aquecimento, explicação e os blocos.
// Cada bloco tem os exercícios e o tempo; na TV ele roda 2 vezes, com a troca no meio.
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowUp, ArrowDown, Trash2, Plus, Tv } from 'lucide-react'
import { createClient } from '@/lib/supabase'
import { mmss, lerMmss } from '@/lib/hibrido'
import { TreinoRF, BlocoRF, treinoRFVazio, blocoRFVazio, carregarTreinoRF, salvarTreinoRF, totalRF } from '@/lib/running-tv'
import { cls } from '../hibrido/ui'

function TempoInput({ valor, onChange, ariaLabel }: { valor: number; onChange: (v: number) => void; ariaLabel: string }) {
  const [txt, setTxt] = useState(valor ? mmss(valor) : '')
  const [ruim, setRuim] = useState(false)
  useEffect(() => { setTxt(valor ? mmss(valor) : '') }, [valor])
  return (
    <input
      value={txt}
      onChange={e => setTxt(e.target.value)}
      onBlur={() => {
        const v = lerMmss(txt)
        if (v == null) { setRuim(true); return }
        setRuim(false)
        onChange(v)
        setTxt(v ? mmss(v) : '')
      }}
      placeholder="00:00"
      inputMode="numeric"
      aria-label={ariaLabel}
      className={`${cls.input} text-center tabular-nums ${ruim ? '!border-[#ff8a9a]' : ''}`}
    />
  )
}

export default function EditorRunningFuncional({ id }: { id?: string }) {
  const supabase = createClient()
  const router = useRouter()
  const [t, setT] = useState<TreinoRF | null>(id ? null : treinoRFVazio())
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [salvo, setSalvo] = useState(false)

  useEffect(() => {
    if (!id) return
    carregarTreinoRF(supabase, id).then(tr => (tr ? setT(tr) : setErro('Treino não encontrado (ou sem permissão).')))
  }, [id])

  if (!t) return <div className={cls.muted}>{erro || 'Carregando…'}</div>

  const set = <K extends keyof TreinoRF>(k: K, v: TreinoRF[K]) => { setSalvo(false); setT(x => (x ? { ...x, [k]: v } : x)) }
  const setBloco = (i: number, p: Partial<BlocoRF>) => set('blocos', t.blocos.map((b, k) => (k === i ? { ...b, ...p } : b)))
  const mover = (i: number, d: number) => {
    const j = i + d
    if (j < 0 || j >= t.blocos.length) return
    const bl = [...t.blocos]
    ;[bl[i], bl[j]] = [bl[j], bl[i]]
    set('blocos', bl)
  }

  async function salvar() {
    if (!t) return
    setErro('')
    setSalvando(true)
    const r = await salvarTreinoRF(supabase, t)
    setSalvando(false)
    if (r.erro || !r.id) { setErro(r.erro || 'Não foi possível salvar.'); return }
    setSalvo(true)
    if (!t.id) router.replace(`/ju/running-funcional/${r.id}`)
  }

  return (
    <div className="max-w-[900px] mx-auto flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <Link href="/ju/running-funcional" className="text-[#a1a1aa] text-xs">← Treinos do Running + Funcional</Link>
          <h1 className={`${cls.titulo} text-2xl font-bold m-0 mt-1`}>{t.id ? 'Editar treino' : 'Novo treino'}</h1>
        </div>
        <div className="flex items-center gap-2">
          {salvo && <span className={cls.seloVerde}>Salvo</span>}
          {t.id && (
            <Link href={`/running-tv/${t.id}`} target="_blank" className={`${cls.btn} inline-flex items-center gap-2`}>
              <Tv size={16} /> Testar na TV
            </Link>
          )}
          <button onClick={salvar} disabled={salvando} className={cls.btnRosa}>{salvando ? 'Salvando…' : 'Salvar'}</button>
        </div>
      </div>
      {erro && <div className="text-[#ff8a9a]">{erro}</div>}

      <div className={`${cls.card} p-5 flex flex-col gap-4`}>
        <label className={cls.label}>Nome do treino
          <input value={t.nome} onChange={e => set('nome', e.target.value)} className={cls.input} />
        </label>
        <div className="grid grid-cols-[1fr_110px] gap-3 items-end">
          <label className={cls.label}>Aquecimento (exercícios separados por vírgula, como no Hybrid)
            <input value={t.aquecimento_desc} onChange={e => set('aquecimento_desc', e.target.value)} className={cls.input} />
          </label>
          <label className={cls.label}>Tempo
            <TempoInput valor={t.aquecimento_seg} onChange={v => set('aquecimento_seg', v)} ariaLabel="Tempo do aquecimento" />
          </label>
        </div>
        <div className="grid grid-cols-[1fr_110px] gap-3 items-end">
          <label className={cls.label}>Explicação (texto opcional; os blocos já aparecem na TV)
            <input value={t.explicacao_desc} onChange={e => set('explicacao_desc', e.target.value)} className={cls.input} />
          </label>
          <label className={cls.label}>Tempo
            <TempoInput valor={t.explicacao_seg} onChange={v => set('explicacao_seg', v)} ariaLabel="Tempo da explicação" />
          </label>
        </div>
      </div>

      <div className={`${cls.card} p-5 flex flex-col gap-4`}>
        <div className="flex items-end justify-between gap-3 flex-wrap">
          <div>
            <h2 className={`${cls.titulo} text-lg font-semibold m-0`}>Blocos</h2>
            <div className={`${cls.muted} text-xs mt-1`}>Cada bloco aparece 2 vezes na TV, com a troca no meio. O tempo é o de uma vez. Entre um bloco e outro entra o intervalo, com o próximo bloco na tela.</div>
          </div>
          <div className="flex items-end gap-3">
            <label className={`${cls.label} w-[150px]`}>Troca no meio do bloco
              <TempoInput valor={t.transicao_seg} onChange={v => set('transicao_seg', v)} ariaLabel="Tempo da troca" />
            </label>
            <label className={`${cls.label} w-[150px]`}>Intervalo entre blocos
              <TempoInput valor={t.intervalo_seg} onChange={v => set('intervalo_seg', v)} ariaLabel="Tempo do intervalo entre blocos" />
            </label>
          </div>
        </div>

        {t.blocos.map((b, i) => (
          <div key={b.id} className="rounded-xl border border-[#2a2a31] bg-[#0e0e11] p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className={`${cls.titulo} text-base font-bold text-[#ff6db8]`}>Bloco {i + 1}</div>
              <div className="flex items-center gap-1.5">
                <button onClick={() => mover(i, -1)} disabled={i === 0} aria-label="Subir bloco" className={cls.btnIcone}><ArrowUp size={16} /></button>
                <button onClick={() => mover(i, 1)} disabled={i === t.blocos.length - 1} aria-label="Descer bloco" className={cls.btnIcone}><ArrowDown size={16} /></button>
                <button onClick={() => set('blocos', t.blocos.filter((_, k) => k !== i))} aria-label="Remover bloco" className={cls.btnIcone}><Trash2 size={16} /></button>
              </div>
            </div>
            <div className="grid grid-cols-[1fr_110px] gap-3 items-start">
              <label className={cls.label}>Exercícios (um por linha)
                <textarea value={b.exercicios} onChange={e => setBloco(i, { exercicios: e.target.value })} rows={4}
                  className={`${cls.input} py-2.5 leading-snug resize-y`} />
              </label>
              <label className={cls.label}>Tempo do bloco
                <TempoInput valor={b.duracao_seg} onChange={v => setBloco(i, { duracao_seg: v })} ariaLabel={`Tempo do bloco ${i + 1}`} />
              </label>
            </div>
          </div>
        ))}

        <button onClick={() => set('blocos', [...t.blocos, blocoRFVazio()])} className={`${cls.btnTracejado} inline-flex items-center gap-2`}>
          <Plus size={16} /> Adicionar bloco
        </button>
      </div>

      <div className={`${cls.card} p-5 flex items-center justify-between`}>
        <span className={cls.muted}>Tempo total na TV (aquecimento, explicação, blocos 2 vezes, trocas e intervalos)</span>
        <span className={`${cls.titulo} text-2xl font-bold tabular-nums`}>{mmss(totalRF(t))}</span>
      </div>
    </div>
  )
}
