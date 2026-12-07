'use client'
import { useParams } from 'next/navigation'
import EditorRunningFuncional from '../Editor'

export default function EditarTreinoRunningFuncionalPage() {
  const { id } = useParams<{ id: string }>()
  return <EditorRunningFuncional id={id} />
}
