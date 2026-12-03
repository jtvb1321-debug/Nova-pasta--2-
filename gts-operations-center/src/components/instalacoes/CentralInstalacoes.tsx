'use client'

// Central de Instalacoes: lista das instalacoes (uma linha por chamado de instalacao). Clicar abre o mapa do processo.

import Link from 'next/link'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { ResumoInstalacao } from '@/lib/instalacoes/tipos'
import { formatarDataHoraCompleta, VISUAL_STATUS } from './visual'

const SITUACOES = [['andamento', 'Em andamento'], ['concluidas', 'Concluídas'], ['todas', 'Todas']] as const

export function CentralInstalacoes({ modoJanela = false }: { modoJanela?: boolean }) {
  const [situacao, setSituacao] = useState<(typeof SITUACOES)[number][0]>('andamento')
  const [busca, setBusca] = useState('')
  const q = useQuery<{ data: ResumoInstalacao[] }>({
    queryKey: ['instalacoes', situacao, busca],
    queryFn: async () => {
      const r = await fetch(`/api/instalacoes?situacao=${situacao}${busca.trim() ? `&busca=${encodeURIComponent(busca.trim())}` : ''}`, { cache: 'no-store' })
      const c = await r.json().catch(() => null)
      if (!r.ok) throw new Error(c?.error || 'Não foi possível carregar as instalações.')
      return c
    },
    refetchInterval: 15_000, refetchIntervalInBackground: modoJanela, staleTime: 5_000,
  })
  const lista = q.data?.data ?? []

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-tema-tinta">Central de Instalações</h1>
          <p className="text-xs text-tema-suave">Cada chamado de instalação tem seu próprio mapa de acompanhamento, criado automaticamente quando o NOC abre o chamado.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!modoJanela && <button type="button" onClick={() => window.open('/painel-instalacao', 'gts-painel-instalacoes', 'popup=yes,width=1500,height=950')} className="gts-btn-secondary text-xs">Abrir em janela separada</button>}
          <div className="inline-flex rounded-lg border border-tema-linha p-0.5" role="group" aria-label="Situação">
            {SITUACOES.map(([v, t]) => <button key={v} type="button" aria-pressed={situacao === v} onClick={() => setSituacao(v)} className={cn('min-h-9 rounded-md px-3 text-xs font-medium', situacao === v ? 'bg-orange-500/10 text-orange-800' : 'text-tema-suave hover:text-tema-tinta')}>{t}</button>)}
          </div>
          <label className="relative"><span className="sr-only">Buscar por cliente, cidade ou código</span><Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-tema-apagado" aria-hidden />
            <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Cliente, cidade ou código" className="gts-input w-56 py-1.5 pl-8 text-xs" /></label>
        </div>
      </header>

      {q.error && <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-800">{(q.error as Error).message}</p>}
      {q.isLoading && <div className="card-orbia p-8 text-center text-sm text-tema-suave">Carregando…</div>}
      {!q.isLoading && !lista.length && !q.error && <div className="card-orbia p-10 text-center text-sm text-tema-suave">Nenhuma instalação {situacao === 'andamento' ? 'em andamento' : situacao === 'concluidas' ? 'concluída' : ''} encontrada.</div>}

      <ul className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {lista.map(i => {
          const v = i.statusEtapa ? VISUAL_STATUS[i.statusEtapa] : VISUAL_STATUS.CONCLUIDO
          const S = v.icone
          return (
            <li key={i.chamadoId}>
              <Link href={`${modoJanela ? '/painel-instalacao' : '/instalacoes'}/${i.chamadoId}`} className={cn('block rounded-2xl border bg-tema-superficie p-3 transition-colors hover:bg-tema-contraste/[0.03] focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-500', v.borda)}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0"><p className="truncate text-sm font-semibold text-tema-tinta">{i.cliente}</p><p className="truncate text-[11px] text-tema-suave">{i.codigo} · {i.cidade}</p></div>
                  <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold', v.chip)}><S className="h-3 w-3" aria-hidden />{i.atrasada ? 'Atrasado' : i.bloqueada ? 'Bloqueado' : v.nome}</span>
                </div>
                <p className={cn('mt-1.5 truncate text-xs font-medium', v.texto)}>{i.etapaAtualNome}</p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-tema-contraste/[0.08]" aria-hidden><div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.round((i.concluidas / i.total) * 100)}%` }} /></div>
                <p className="mt-1 flex justify-between text-[11px] text-tema-suave"><span>{i.concluidas} de {i.total} etapas</span><span className="truncate pl-2">{i.equipe ?? 'Sem equipe'}{i.agendadoPara ? ` · ${formatarDataHoraCompleta(i.agendadoPara)}` : ''}</span></p>
              </Link>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
