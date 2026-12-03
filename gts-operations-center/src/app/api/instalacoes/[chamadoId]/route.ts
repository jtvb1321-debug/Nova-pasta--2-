import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { carregarGrafo, contextoDoUsuario } from '@/lib/instalacoes/servico'

// Grafo da instalacao de UM chamado: etapas, pendencias, conexoes e acoes permitidas para quem esta logado.
export async function GET(_req: Request, { params }: { params: Promise<{ chamadoId: string }> }) {
  const session = await auth()
  const u = await contextoDoUsuario(session?.user as any)
  if (!u) return NextResponse.json({ error: 'Nao autorizado' }, { status: 401 })
  const { chamadoId } = await params
  const grafo = await carregarGrafo(chamadoId, u)
  if (!grafo) return NextResponse.json({ error: 'Instalacao nao encontrada' }, { status: 404 })
  return NextResponse.json(grafo, { headers: { 'Cache-Control': 'no-store' } })
}
