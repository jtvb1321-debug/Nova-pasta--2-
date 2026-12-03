import { AcompanhamentoInstalacao } from '@/components/instalacoes/AcompanhamentoInstalacao'

export default async function AcompanhamentoPage({ params }: { params: Promise<{ chamadoId: string }> }) {
  const { chamadoId } = await params
  return <AcompanhamentoInstalacao chamadoId={chamadoId} />
}
