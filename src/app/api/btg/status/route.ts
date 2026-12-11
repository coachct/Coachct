// Situação da conexão com o BTG para a tela (nenhum token sai daqui). Só Ricardo e Ju.
import { NextRequest, NextResponse } from 'next/server'
import { exigirRH } from '@/lib/rh-docs'
import { btgDb, statusBTG } from '@/lib/btg'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'

export async function GET(req: NextRequest) {
  const { erro } = await exigirRH(req)
  if (erro) return erro
  return NextResponse.json(await statusBTG(btgDb()))
}
