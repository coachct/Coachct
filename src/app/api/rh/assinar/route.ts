// Assinatura eletrônica simples do termo de compromisso — só Ricardo e Ju.
// O Ricardo assina pela empresa; a Ju, como supervisora (src/lib/rh.ts).
//
// POST { acao }:
//   'meus_dados' → papel de quem está logado + nome/CPF já guardados
//   'assinar'    → registra a assinatura. Havendo a assinatura da empresa, gera
//                  o PDF (original + página de registro) e guarda como
//                  "Termo assinado", que aparece no link do estagiário.
import { NextRequest, NextResponse } from 'next/server'
import { createHash, randomUUID } from 'crypto'
import { RH_BUCKET, exigirRH, uuidValido } from '@/lib/rh-docs'
import { papelAssinatura } from '@/lib/rh'
import { gerarPdfAssinado, type AssinaturaPdf } from '@/lib/rh-assinatura-pdf'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

function cpfValido(cpf: string): boolean {
  const d = cpf.replace(/\D/g, '')
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false
  for (const n of [9, 10]) {
    let soma = 0
    for (let i = 0; i < n; i++) soma += Number(d[i]) * (n + 1 - i)
    if (((soma * 10) % 11) % 10 !== Number(d[n])) return false
  }
  return true
}

export async function POST(req: NextRequest) {
  try {
    const { erro, supabase, userId } = await exigirRH(req)
    if (erro) return erro
    const papel = papelAssinatura(userId)
    if (!papel) return NextResponse.json({ error: 'Sem permissão para assinar' }, { status: 403 })

    const body = await req.json().catch(() => ({} as any))
    const acao = String(body.acao || '')

    if (acao === 'meus_dados') {
      const { data } = await supabase
        .from('rh_assinantes').select('nome, cpf, empresa_nome, empresa_cnpj').eq('user_id', userId).maybeSingle()
      return NextResponse.json({ papel, dados: data || null })
    }

    if (acao !== 'assinar') return NextResponse.json({ error: 'Ação inválida' }, { status: 400 })

    if (!uuidValido(body.id)) return NextResponse.json({ error: 'Documento inválido' }, { status: 400 })
    const nome = String(body.nome || '').trim().slice(0, 120)
    const cpf = String(body.cpf || '').replace(/\D/g, '')
    const empresaNome = papel === 'empresa' ? String(body.empresa_nome || '').trim().slice(0, 160) || null : null
    const empresaCnpj = papel === 'empresa' ? String(body.empresa_cnpj || '').replace(/\D/g, '') || null : null
    if (nome.split(/\s+/).length < 2) return NextResponse.json({ error: 'Informe o nome completo.' }, { status: 400 })
    if (!cpfValido(cpf)) return NextResponse.json({ error: 'CPF inválido.' }, { status: 400 })
    if (empresaCnpj && empresaCnpj.length !== 14) return NextResponse.json({ error: 'CNPJ inválido.' }, { status: 400 })

    const { data: doc } = await supabase
      .from('rh_documentos')
      .select('id, base, pessoa_id, tipo, arquivo_path, arquivo_nome, mime')
      .eq('id', body.id)
      .maybeSingle()
    if (!doc) return NextResponse.json({ error: 'Documento não encontrado' }, { status: 404 })
    if (doc.tipo !== 'termo_compromisso') {
      return NextResponse.json({ error: 'Só o termo de compromisso é assinado aqui.' }, { status: 400 })
    }
    if (!['application/pdf', 'image/jpeg', 'image/png'].includes(doc.mime || '')) {
      return NextResponse.json({ error: 'Para assinar, o termo precisa estar em PDF, JPG ou PNG.' }, { status: 400 })
    }

    const { data: jaAssinadas } = await supabase
      .from('rh_assinaturas')
      .select('id, papel, nome, cpf, empresa_nome, empresa_cnpj, ip, assinado_em')
      .eq('documento_id', doc.id)
    if ((jaAssinadas || []).some((a) => a.papel === papel)) {
      return NextResponse.json({ error: 'Você já assinou este documento.' }, { status: 400 })
    }

    const { data: blob, error: errDown } = await supabase.storage.from(RH_BUCKET).download(doc.arquivo_path)
    if (errDown || !blob) return NextResponse.json({ error: 'Arquivo não encontrado' }, { status: 404 })
    const original = new Uint8Array(await blob.arrayBuffer())
    const hash = createHash('sha256').update(original).digest('hex')

    const nova: AssinaturaPdf = {
      id: randomUUID(),
      papel,
      nome,
      cpf,
      empresa_nome: empresaNome,
      empresa_cnpj: empresaCnpj,
      ip: (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || null,
      assinado_em: new Date().toISOString(),
    }
    // Empresa primeiro, supervisora depois.
    const todas = [...((jaAssinadas || []) as AssinaturaPdf[]), nova]
      .sort((a, b) => (a.papel === b.papel ? 0 : a.papel === 'empresa' ? -1 : 1))

    // Gera antes de gravar: se o arquivo não puder ser lido (PDF protegido,
    // imagem corrompida), nada fica registrado pela metade.
    let pdf: Uint8Array
    try {
      pdf = await gerarPdfAssinado(original, doc.mime, { arquivoNome: doc.arquivo_nome, hash, assinaturas: todas })
    } catch {
      return NextResponse.json(
        { error: 'Não consegui ler este arquivo para assinar. Se for um PDF protegido, peça uma versão sem proteção.' },
        { status: 400 }
      )
    }

    const { error: errAss } = await supabase.from('rh_assinaturas').insert({
      id: nova.id,
      documento_id: doc.id,
      papel,
      user_id: userId,
      nome,
      cpf,
      empresa_nome: empresaNome,
      empresa_cnpj: empresaCnpj,
      ip: nova.ip,
      user_agent: (req.headers.get('user-agent') || '').slice(0, 300),
      hash_sha256: hash,
      assinado_em: nova.assinado_em,
    })
    if (errAss) return NextResponse.json({ error: 'Não consegui registrar a assinatura.' }, { status: 500 })

    await supabase.from('rh_assinantes').upsert({
      user_id: userId, nome, cpf, empresa_nome: empresaNome, empresa_cnpj: empresaCnpj,
      atualizado_em: new Date().toISOString(),
    })

    // Sem a assinatura da empresa ainda não há o que devolver ao estagiário.
    if (!todas.some((a) => a.papel === 'empresa')) return NextResponse.json({ ok: true, gerou: false })

    const { data: anteriores } = await supabase
      .from('rh_documentos').select('id, arquivo_path').eq('gerado_de', doc.id)

    const baseNome = doc.arquivo_nome.replace(/\.[^.]+$/, '').replace(/[^\w.\-]+/g, '_').slice(-60) || 'termo'
    const nomeFinal = `${baseNome}-assinado.pdf`
    const path = `${doc.base}/${doc.pessoa_id}/${Date.now()}-termo_assinado-${nomeFinal}`
    const { error: errUp } = await supabase.storage
      .from(RH_BUCKET).upload(path, Buffer.from(pdf), { contentType: 'application/pdf', upsert: false })
    if (errUp) return NextResponse.json({ error: 'Assinatura registrada, mas não consegui guardar o PDF.' }, { status: 500 })

    const { error: errDoc } = await supabase.from('rh_documentos').insert({
      base: doc.base,
      pessoa_id: doc.pessoa_id,
      tipo: 'termo_assinado',
      arquivo_path: path,
      arquivo_nome: nomeFinal,
      mime: 'application/pdf',
      origem: 'equipe',
      enviado_por: userId,
      gerado_de: doc.id,
    })
    if (errDoc) return NextResponse.json({ error: 'Assinatura registrada, mas não consegui guardar o PDF.' }, { status: 500 })

    // A versão anterior (ex.: só com a assinatura da empresa) sai de cena.
    for (const ant of anteriores || []) {
      await supabase.storage.from(RH_BUCKET).remove([ant.arquivo_path])
      await supabase.from('rh_documentos').delete().eq('id', ant.id)
    }

    return NextResponse.json({ ok: true, gerou: true })
  } catch (e: any) {
    console.error('[rh/assinar]', e?.message)
    return NextResponse.json({ error: 'Erro ao processar' }, { status: 500 })
  }
}
