'use client'
// RH › Pessoas — cadastro de pessoa nova dentro do RH (07/12/2026).
// Um formulário só para os quatro casos. Por baixo continuam as duas bases:
//   • quem dá aula (professor / estagiário de aula) → `coaches`, pela rota
//     /api/criar-coach (cria o login e o cadastro, igual à tela Coaches);
//   • quem não dá aula (funcionário / estagiário) → `funcionarios`.
// Estagiário já sai com a vigência do contrato (rh_estagio).
// Unidades, bônus por aula e grade de quem dá aula seguem na tela Coaches.
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase'
import { X } from 'lucide-react'

const supabase = createClient()

type Perfil = 'professor' | 'estagiario_aula' | 'funcionario' | 'estagiario_func'
const PERFIS: { key: Perfil; label: string; dica: string }[] = [
  { key: 'estagiario_aula', label: 'Estagiário que dá aula', dica: 'Entra na grade e recebe bônus por aula.' },
  { key: 'professor', label: 'Professor', dica: 'Entra na grade; recebe por hora e por aula.' },
  { key: 'funcionario', label: 'Funcionário', dica: 'Recepção, limpeza etc. Entra na folha.' },
  { key: 'estagiario_func', label: 'Estagiário (não dá aula)', dica: 'Recepção, administrativo etc.' },
]

function parseValor(s: string): number {
  const n = Number(String(s || '').replace(/\./g, '').replace(',', '.'))
  return isNaN(n) ? 0 : n
}

export default function NovaPessoaModal({ onFechar, onCriado }: { onFechar: () => void; onCriado: () => void }) {
  const [perfil, setPerfil] = useState<Perfil>('estagiario_aula')
  const [nome, setNome] = useState('')
  const [cpf, setCpf] = useState('')
  const [inicio, setInicio] = useState('')
  // quem dá aula
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [fixo, setFixo] = useState('')
  const [valorHora, setValorHora] = useState('')
  // quem não dá aula
  const [funcao, setFuncao] = useState('')
  const [unidade, setUnidade] = useState('geral')
  const [salario, setSalario] = useState('')
  const [vt, setVt] = useState('')
  const [va, setVa] = useState('')
  const [diaPag, setDiaPag] = useState('5')
  // estágio
  const [estInicio, setEstInicio] = useState('')
  const [estFim, setEstFim] = useState('')

  const [unidades, setUnidades] = useState<{ id: string; nome: string }[]>([])
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [criado, setCriado] = useState<{ nome: string; aula: boolean; estagio: boolean; avisoVigencia: boolean } | null>(null)

  const daAula = perfil === 'professor' || perfil === 'estagiario_aula'
  const ehEstagio = perfil === 'estagiario_aula' || perfil === 'estagiario_func'

  useEffect(() => {
    supabase.from('unidades').select('id, nome').eq('ativo', true).order('nome')
      .then(({ data }) => setUnidades((data || []) as any))
  }, [])

  async function salvar() {
    setErro(null)
    if (!nome.trim()) { setErro('Informe o nome.'); return }
    if (ehEstagio && estInicio && estFim && estFim < estInicio) { setErro('O fim do contrato de estágio não pode ser antes do início.'); return }
    if (daAula) {
      if (!email.trim() || !senha) { setErro('Informe o e-mail de acesso e a senha inicial.'); return }
      if (senha.length < 6) { setErro('A senha inicial precisa ter pelo menos 6 caracteres.'); return }
    } else {
      const d = parseInt(diaPag, 10)
      if (isNaN(d) || d < 1 || d > 28) { setErro('Dia de pagamento deve estar entre 1 e 28.'); return }
    }

    setSalvando(true)
    let base: 'coaches' | 'funcionarios'
    let pessoaId: string | null = null
    try {
      if (daAula) {
        base = 'coaches'
        const { data: s } = await supabase.auth.getSession()
        const r = await fetch('/api/criar-coach', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.session?.access_token || ''}` },
          body: JSON.stringify({
            nome: nome.trim(), cpf: cpf.trim(), email: email.trim(), senha,
            cargo: perfil === 'professor' ? 'professor' : 'estagiario',
            salario_fixo: perfil === 'estagiario_aula' ? parseValor(fixo) : 0,
            valor_hora: perfil === 'professor' ? parseValor(valorHora) : 0,
            contrato: 'PJ', adicional_por_aula: 0, valor_cliente_aula: 0,
            data_inicio: inicio || null,
          }),
        })
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'Não foi possível criar o cadastro.')
        pessoaId = j.coachId || null
      } else {
        base = 'funcionarios'
        const { data: u } = await supabase.auth.getUser()
        const { data, error } = await supabase.from('funcionarios').insert({
          nome: nome.trim(),
          cargo: funcao.trim() || null,
          tipo: perfil === 'estagiario_func' ? 'estagiario' : 'funcionario',
          unidade_id: unidade === 'geral' ? null : unidade,
          salario: parseValor(salario),
          vale_transporte: parseValor(vt),
          vale_alimentacao: parseValor(va),
          dias_semana: [],
          dia_pagamento: parseInt(diaPag, 10),
          data_admissao: inicio || null,
          ativo: true,
          criado_por: u.user?.id ?? null,
        }).select('id').single()
        if (error || !data) throw new Error('Não foi possível criar o cadastro.')
        pessoaId = data.id
      }
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível criar o cadastro.')
      setSalvando(false)
      return
    }

    // Vigência do estágio: se falhar, a pessoa já está criada — avisa para preencher depois.
    let avisoVigencia = false
    if (ehEstagio && (estInicio || estFim)) {
      if (!pessoaId) avisoVigencia = true
      else {
        const { error } = await supabase.from('rh_estagio').upsert({
          base, pessoa_id: pessoaId, inicio: estInicio || null, fim: estFim || null,
          atualizado_em: new Date().toISOString(),
        })
        if (error) avisoVigencia = true
      }
    }

    setSalvando(false)
    setCriado({ nome: nome.trim(), aula: daAula, estagio: ehEstagio, avisoVigencia })
    onCriado()
  }

  const inputCls = 'w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-[#ff2d9b]'
  const labelCls = 'mb-1 block text-xs font-medium text-gray-600'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 py-6">
      <div className="max-h-full w-full max-w-xl overflow-y-auto rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
          <h2 className="text-lg font-bold text-gray-900">Nova pessoa</h2>
          <button onClick={onFechar} disabled={salvando} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700">
            <X size={20} />
          </button>
        </div>

        {criado ? (
          <div className="space-y-4 px-6 py-5">
            <div className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
              {criado.nome} foi cadastrado.
            </div>
            {criado.avisoVigencia && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                Não consegui gravar a vigência do estágio. Preencha em Contratos e saídas.
              </div>
            )}
            <div className="text-sm text-gray-700">Próximos passos:</div>
            <div className="space-y-2">
              {criado.estagio && (
                <Link href="/admin/rh/documentos" className="block rounded-xl border border-gray-200 px-4 py-3 text-sm font-medium text-gray-900 hover:border-[#ff2d9b]">
                  Documentos — gerar o link para ele enviar termo, documento e seguro
                </Link>
              )}
              {criado.aula && (
                <Link href="/admin/coaches" className="block rounded-xl border border-gray-200 px-4 py-3 text-sm font-medium text-gray-900 hover:border-[#ff2d9b]">
                  Coaches — vincular às unidades, bônus por aula e grade
                </Link>
              )}
            </div>
            <div className="flex justify-end">
              <button onClick={onFechar} className="rounded-xl bg-[#ff2d9b] px-4 py-2 text-sm font-semibold text-white hover:bg-[#e0277f]">Fechar</button>
            </div>
          </div>
        ) : (
          <div className="space-y-4 px-6 py-5">
            {erro && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">{erro}</div>}

            <div>
              <div className={labelCls}>Tipo</div>
              <div className="grid grid-cols-2 gap-2">
                {PERFIS.map((p) => (
                  <button key={p.key} type="button" onClick={() => setPerfil(p.key)}
                    className={`rounded-xl border px-3 py-2 text-left transition ${perfil === p.key ? 'border-[#ff2d9b] bg-[#ff2d9b]/5' : 'border-gray-200 hover:border-gray-300'}`}>
                    <div className="text-sm font-semibold text-gray-900">{p.label}</div>
                    <div className="text-[11px] text-gray-500">{p.dica}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className={labelCls}>Nome completo *</label>
                <input className={inputCls} value={nome} onChange={(e) => setNome(e.target.value)} />
              </div>
              {daAula && (
                <div>
                  <label className={labelCls}>CPF</label>
                  <input className={inputCls} value={cpf} onChange={(e) => setCpf(e.target.value)} placeholder="Opcional" />
                </div>
              )}
              <div>
                <label className={labelCls}>{daAula ? 'Data de início' : 'Data de admissão'}</label>
                <input type="date" className={inputCls} value={inicio} onChange={(e) => setInicio(e.target.value)} />
              </div>
            </div>

            {daAula ? (
              <div className="grid grid-cols-2 gap-3 rounded-xl bg-gray-50 p-4">
                <div>
                  <label className={labelCls}>E-mail de acesso *</label>
                  {/* autoComplete: sem isso o navegador preenche com o login de quem está cadastrando */}
                  <input type="email" name="novo-acesso-email" autoComplete="off" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} />
                </div>
                <div>
                  <label className={labelCls}>Senha inicial *</label>
                  <input type="password" name="novo-acesso-senha" autoComplete="new-password" className={inputCls} value={senha} onChange={(e) => setSenha(e.target.value)} placeholder="Mínimo 6 caracteres" />
                </div>
                {perfil === 'professor' ? (
                  <div>
                    <label className={labelCls}>Valor por hora (R$)</label>
                    <input className={inputCls} value={valorHora} onChange={(e) => setValorHora(e.target.value)} placeholder="0,00" />
                  </div>
                ) : (
                  <div>
                    <label className={labelCls}>Salário fixo/mês (R$)</label>
                    <input className={inputCls} value={fixo} onChange={(e) => setFixo(e.target.value)} placeholder="0,00" />
                  </div>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 rounded-xl bg-gray-50 p-4">
                <div>
                  <label className={labelCls}>Função</label>
                  <input className={inputCls} value={funcao} onChange={(e) => setFuncao(e.target.value)} placeholder="Ex.: Recepção" />
                </div>
                <div>
                  <label className={labelCls}>Unidade</label>
                  <select className={inputCls} value={unidade} onChange={(e) => setUnidade(e.target.value)}>
                    <option value="geral">Geral</option>
                    {unidades.map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Salário (R$)</label>
                  <input className={inputCls} value={salario} onChange={(e) => setSalario(e.target.value)} placeholder="0,00" />
                </div>
                <div>
                  <label className={labelCls}>Dia de pagamento</label>
                  <input className={inputCls} value={diaPag} onChange={(e) => setDiaPag(e.target.value)} />
                </div>
                <div>
                  <label className={labelCls}>Vale-transporte (R$)</label>
                  <input className={inputCls} value={vt} onChange={(e) => setVt(e.target.value)} placeholder="0,00" />
                </div>
                <div>
                  <label className={labelCls}>Vale-alimentação (R$)</label>
                  <input className={inputCls} value={va} onChange={(e) => setVa(e.target.value)} placeholder="0,00" />
                </div>
              </div>
            )}

            {ehEstagio && (
              <div className="grid grid-cols-2 gap-3 rounded-xl bg-amber-50 p-4">
                <div className="col-span-2 text-xs font-semibold uppercase tracking-wide text-amber-700">Contrato de estágio</div>
                <div>
                  <label className={labelCls}>Início</label>
                  <input type="date" className={inputCls} value={estInicio} onChange={(e) => setEstInicio(e.target.value)} />
                </div>
                <div>
                  <label className={labelCls}>Fim</label>
                  <input type="date" className={inputCls} value={estFim} onChange={(e) => setEstFim(e.target.value)} />
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 border-t border-gray-100 pt-4">
              <button onClick={onFechar} disabled={salvando} className="rounded-xl border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700">Cancelar</button>
              <button onClick={salvar} disabled={salvando} className="rounded-xl bg-[#ff2d9b] px-4 py-2 text-sm font-semibold text-white hover:bg-[#e0277f] disabled:opacity-50">
                {salvando ? 'Cadastrando…' : 'Cadastrar'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
