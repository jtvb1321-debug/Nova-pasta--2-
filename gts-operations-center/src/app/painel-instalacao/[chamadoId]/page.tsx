import { auth } from '@/lib/auth'
import { AcompanhamentoInstalacao } from '@/components/instalacoes/AcompanhamentoInstalacao'

export default async function PainelInstalacaoPage({ params }: { params: Promise<{ chamadoId: string }> }) {
  const { chamadoId } = await params
  const session = await auth()
  const tecnico = (session?.user as any)?.role === 'TECNICO'
  return <AcompanhamentoInstalacao chamadoId={chamadoId} modoJanela voltarHref={tecnico ? '/meus-chamados' : '/painel-instalacao'} />
}
