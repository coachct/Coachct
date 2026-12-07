'use client'
// Treinos do Running + Funcional para a TV da sala, e em que dia cada um roda.
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Plus, Tv, Trash2 } from 'lucide-react'
import { createClient } from '@/lib/supabase'
import { UNIDADE_VO, mmss, fmtDia } from '@/lib/hibrido'
import { hojeSP } from '@/lib/tempo'
import { TreinoRF, listarTreinosRF, programarRF, totalRF } from '@/lib/running-tv'
import { cls } from '../hibrido/ui'

type Prog = { data: string; treino_id: string }

export default function TreinosRunningFuncionalPage() {
  const supabase = createClient()
  const [treinos, setTreinos] = useState<TreinoRF[] | null>(null)
  const [progs, setProgs] = useState<Prog[]>([])
  const [erro, setErro] = useState('')
  const [data, setData] = useState('')
  const [treinoId, setTreinoId] = useState('')

  async function carregar() {
    const { data: lista, error } = await listarTreinosRF(supabase)
    if (error) setErro(error.message)
    setTreinos(lista)
    const { data: p } = await supabase
      .from('running_tv_programacao')
      .select('data, treino_id')
      .eq('unidade_id', UNIDADE_VO)
      .gte('data', hojeSP())
      .order('data')
    setProgs((p || []) as Prog[])
  }
  useEffect(() => { carregar() }, [])

  async function programar() {
    if (!data || !treinoId) { setErro('Escolha o dia e o treino.'); return }
    setErro('')
    const e = await programarRF(supabase, data, treinoId)
    if (e) { setErro(e); return }
    setData('')
    carregar()
  }

  async function tirar(d: string) {
    const { error } = await supabase.from('running_tv_programacao').delete().eq('data', d).eq('unidade_id', UNIDADE_VO)
    if (error) { setErro(error.message); return }
    carregar()
  }

  async function excluir(t: TreinoRF) {
    if (!t.id || !confirm(`Excluir o treino "${t.nome}"?`)) return
    const { error } = await supabase.from('running_tv_treinos').delete().eq('id', t.id)
    if (error) { setErro(error.message); return }
    carregar()
  }

  const nomeDe = (id: string) => treinos?.find(t => t.id === id)?.nome || '—'

  return (
    <div className="max-w-[900px] mx-auto flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className={`${cls.titulo} text-2xl font-bold m-0`}>Running + Funcional · treinos da TV</h1>
        <div className="flex items-center gap-2">
          <Link href="/running-tv" target="_blank" className={`${cls.btn} inline-flex items-center gap-2`}><Tv size={16} /> TV da sala</Link>
          <Link href="/ju/running-funcional/novo" className={`${cls.btnRosa} inline-flex items-center gap-2`}><Plus size={16} /> Novo treino</Link>
        </div>
      </div>
      {erro && <div className="text-[#ff8a9a]">{erro}</div>}

      <div className={`${cls.card} p-5 flex flex-col gap-4`}>
        <h2 className={`${cls.titulo} text-lg font-semibold m-0`}>Dia de cada treino</h2>
        <div className="grid grid-cols-1 md:grid-cols-[170px_1fr_auto] gap-3 items-end">
          <label className={cls.label}>Dia
            <input type="date" value={data} min={hojeSP()} onChange={e => setData(e.target.value)} className={cls.input} />
          </label>
          <label className={cls.label}>Treino
            <select value={treinoId} onChange={e => setTreinoId(e.target.value)} className={cls.input}>
              <option value="">Escolha…</option>
              {(treinos || []).map(t => <option key={t.id} value={t.id || ''}>{t.nome}</option>)}
            </select>
          </label>
          <button onClick={programar} className={cls.btnRosa}>Programar</button>
        </div>
        {progs.length === 0 ? (
          <div className={cls.muted}>Nenhum dia programado.</div>
        ) : (
          <div className="flex flex-col">
            {progs.map(p => (
              <div key={p.data} className="flex items-center justify-between gap-3 py-2.5 border-t border-[#2a2a31]">
                <div className="flex items-center gap-3 min-w-0">
                  <span className={`${cls.titulo} font-semibold whitespace-nowrap`}>{fmtDia(p.data).completo}</span>
                  <span className="text-[#d4d4d8] truncate">{nomeDe(p.treino_id)}</span>
                </div>
                <button onClick={() => tirar(p.data)} aria-label="Tirar do dia" className={cls.btnIcone}><Trash2 size={16} /></button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className={`${cls.card} p-5 flex flex-col gap-2`}>
        <h2 className={`${cls.titulo} text-lg font-semibold m-0 mb-2`}>Treinos</h2>
        {treinos === null ? (
          <div className={cls.muted}>Carregando…</div>
        ) : treinos.length === 0 ? (
          <div className={cls.muted}>Nenhum treino cadastrado.</div>
        ) : (
          treinos.map(t => (
            <div key={t.id} className="flex items-center justify-between gap-3 py-2.5 border-t border-[#2a2a31]">
              <Link href={`/ju/running-funcional/${t.id}`} className="min-w-0 flex-1">
                <div className="font-semibold truncate">{t.nome}</div>
                <div className={`${cls.muted} text-xs`}>{t.blocos.length} {t.blocos.length === 1 ? 'bloco' : 'blocos'} · {mmss(totalRF(t))} na TV</div>
              </Link>
              <Link href={`/running-tv/${t.id}`} target="_blank" className={`${cls.btn} inline-flex items-center gap-2`}><Tv size={16} /> Testar</Link>
              <button onClick={() => excluir(t)} aria-label="Excluir treino" className={cls.btnIcone}><Trash2 size={16} /></button>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
