import { NextResponse } from 'next/server'
import { z } from 'zod'
import { auth } from '@/lib/auth'
import { contextoDoUsuario, ErroInstalacao, executarAcao } from '@/lib/instalacoes/servico'

const corpo = z.object({
  acao: z.enum(['REGISTRAR_CHEGADA', 'REGISTRAR_TESTES', 'ATIVAR_ENCERRAR', 'ABRIR_PENDENCIA', 'RESOLVER_PENDENCIA']),
  versao: z.number().int().min(1),
  dados: z.record(z.unknown()).optional(),
})

// Acoes operacionais da timeline. NAO existe "marcar etapa como concluida": cada acao e' validada no servidor
// (perfil, equipe, ordem das etapas e versao) e so entao grava o fato no historico.
export async function POST(request: Request, { params }: { params: Promise<{ chamadoId: string }> }) {
  const session = await auth()
  const u = await contextoDoUsuario(session?.user as any)
  if (!u) return NextResponse.json({ error: 'Nao autorizado' }, { status: 401 })
  const parsed = corpo.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Pedido invalido' }, { status: 400 })
  const { chamadoId } = await params
  try {
    const grafo = await executarAcao(chamadoId, u, parsed.data)
    return NextResponse.json(grafo)
  } catch (e) {
    if (e instanceof ErroInstalacao) return NextResponse.json({ error: e.message, grafo: e.grafo ?? null }, { status: e.status })
    console.error('[instalacoes] erro na acao', e)
    return NextResponse.json({ error: 'Erro interno ao registrar a acao' }, { status: 500 })
  }
}
