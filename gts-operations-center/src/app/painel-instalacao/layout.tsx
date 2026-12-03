import type { Metadata, Viewport } from 'next'
import { auth } from '@/lib/auth'
import { redirect } from 'next/navigation'

export const metadata: Metadata = { title: 'Acompanhamento de instalação' }
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' }

// Janela SEPARADA do sistema: sem menu nem barra superior, para deixar em outra tela acompanhando.
// Usa a mesma sessao e as mesmas permissoes (a API confere perfil e equipe).
export default async function PainelInstalacaoLayout({ children }: { children: React.ReactNode }) {
  const session = await auth()
  if (!session) redirect('/login')
  return <div className="min-h-screen bg-tema-fundo p-3 sm:p-4">{children}</div>
}
