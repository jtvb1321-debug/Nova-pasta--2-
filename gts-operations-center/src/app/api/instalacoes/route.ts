import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { contextoDoUsuario, listarResumos, type SituacaoLista } from '@/lib/instalacoes/servico'

// Central de Instalacoes: listagem (um resumo por instalacao, derivado no servidor).
export async function GET(request: NextRequest) {
  const session = await auth()
  const u = await contextoDoUsuario(session?.user as any)
  if (!u) return NextResponse.json({ error: 'Nao autorizado' }, { status: 401 })
  if (!['ADMIN', 'GESTOR', 'OPERADOR', 'TECNICO'].includes(u.role)) return NextResponse.json({ error: 'Sem permissao' }, { status: 403 })

  const sp = new URL(request.url).searchParams
  const situacao = (['andamento', 'concluidas', 'todas'] as const).find(x => x === sp.get('situacao')) as SituacaoLista | undefined
  const dados = await listarResumos(u, { situacao, busca: sp.get('busca') ?? undefined, equipeId: sp.get('equipeId') ?? undefined })
  return NextResponse.json({ data: dados })
}
