import type { Metadata } from 'next'
import { auth } from '@/lib/auth'
import { redirect } from 'next/navigation'
import { AppShell } from '@/components/layout/AppShell'
import { temPermissao } from '@/lib/permissions'

export const metadata: Metadata = { title: 'Central de Instalações' }

// Dentro do sistema (menu e barra superior). O tecnico usa a janela limpa em /painel-instalacao.
export default async function InstalacoesLayout({ children }: { children: React.ReactNode }) {
  const session = await auth()
  if (!session) redirect('/login')
  const role = (session.user as any)?.role
  if (role === 'TECNICO') redirect('/meus-chamados')
  if (!temPermissao(role, 'verChamados')) redirect('/403')
  return <AppShell variante="orbia" paginaAtual="Central de Instalações">{children}</AppShell>
}
