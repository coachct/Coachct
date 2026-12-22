'use client'
// Modal de Pagamentos do dia (22/12/2026): escolher quem recebe uma despesa avulsa.
import { useEffect, useState } from 'react'
import { X } from 'lucide-react'

type Tipo = 'coach' | 'funcionario' | 'fornecedor'
type Pessoa = { tipo: Tipo; id: string; nome: string; ativo: boolean; temPix: boolean; temDocumento: boolean }

const TIPO: Record<Tipo, string> = { coach: 'Coach', funcionario: 'Funcionário', fornecedor: 'Fornecedor' }
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

export default function EscolherBeneficiario({ despesa, auth, onFechar, onSalvo }: {
  despesa: { id: string; descricao: string; valor: number }
  auth: () => Promise<{ Authorization: string }>
  onFechar: () => void
  onSalvo: (r: { nome: string; elegivel: boolean; motivo: string | null }) => void
}) {
  const [pessoas, setPessoas] = useState<Pessoa[] | null>(null)
  const [busca, setBusca] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  useEffect(() => {
    let vivo = true
    ;(async () => {
      try {
        const r = await fetch('/api/btg/beneficiario', { headers: await auth(), cache: 'no-store' })
        const j = await r.json()
        if (!r.ok) throw new Error(j.error || 'Falha ao carregar.')
        if (vivo) setPessoas(j.pessoas)
      } catch (e) {
        if (vivo) setErro(e instanceof Error ? e.message : 'Falha ao carregar.')
      }
    })()
    return () => { vivo = false }
  }, [auth])

  async function escolher(p: Pessoa) {
    setSalvando(true); setErro(null)
    try {
      const r = await fetch('/api/btg/beneficiario', {
        method: 'POST',
        headers: { ...(await auth()), 'Content-Type': 'application/json' },
        body: JSON.stringify({ despesaId: despesa.id, tipo: p.tipo, id: p.id }),
      })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'Não consegui salvar.')
      onSalvo({ nome: p.nome, elegivel: j.elegivel, motivo: j.motivo })
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não consegui salvar.')
      setSalvando(false)
    }
  }

  // Ativos primeiro; dentro deles, nomes que batem com alguma palavra da descrição.
  const palavras = norm(despesa.descricao).split(/[^a-z0-9]+/).filter((w) => w.length >= 3)
  const pontos = (p: Pessoa) =>
    (p.ativo ? 2 : 0) + (norm(p.nome).split(/\s+/).some((n) => palavras.some((w) => n.startsWith(w))) ? 1 : 0)
  const termo = norm(busca.trim())
  const visiveis = (pessoas || [])
    .filter((p) => !termo || norm(p.nome).includes(termo))
    .sort((a, b) => pontos(b) - pontos(a) || a.nome.localeCompare(b.nome, 'pt-BR'))

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="flex max-h-[85vh] w-full max-w-lg flex-col rounded-2xl bg-white shadow-xl">
        <div className="flex items-start gap-3 border-b border-gray-100 p-5">
          <div className="flex-1">
            <h2 className="text-lg font-bold text-gray-900">Quem recebe?</h2>
            <p className="mt-1 text-sm text-gray-600">
              {despesa.descricao} · <strong>{despesa.valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</strong>
            </p>
          </div>
          <button onClick={onFechar} aria-label="Fechar" className="text-gray-400 hover:text-gray-700"><X size={18} /></button>
        </div>
        <div className="p-5 pb-2">
          <input autoFocus value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar coach, funcionário ou fornecedor"
            className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm text-gray-900 outline-none focus:border-[#ff2d9b]" />
          {erro && <p className="mt-2 text-sm text-red-600">{erro}</p>}
        </div>
        <div className="flex-1 overflow-y-auto px-5 pb-5">
          {!pessoas ? (!erro && <div className="py-6 text-sm text-gray-400">Carregando…</div>)
            : visiveis.length === 0 ? <div className="py-6 text-sm text-gray-400">Ninguém encontrado.</div>
            : visiveis.map((p) => (
              <button key={`${p.tipo}:${p.id}`} disabled={salvando} onClick={() => escolher(p)}
                className="flex w-full items-center gap-3 border-b border-gray-100 py-2 text-left text-sm hover:bg-gray-50 disabled:opacity-50">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-gray-900">{p.nome}</span>
                  <span className="text-xs text-gray-500">{TIPO[p.tipo]}{p.ativo ? '' : ' · inativo'}</span>
                </span>
                {!p.temPix ? <span className="text-xs text-amber-700">Sem Pix</span>
                  : !p.temDocumento ? <span className="text-xs text-amber-700">Falta CPF/CNPJ</span>
                  : <span className="text-xs text-green-700">Dados completos</span>}
              </button>
            ))}
        </div>
      </div>
    </div>
  )
}
