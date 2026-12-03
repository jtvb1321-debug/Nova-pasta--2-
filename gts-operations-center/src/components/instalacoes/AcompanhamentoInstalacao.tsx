'use client'

// Central de Instalacoes: pagina de acompanhamento de UMA instalacao (cabecalho + mapa do processo + detalhes da etapa).
// Mesmo componente e mesma fonte de dados para a Central, o Kanban e o chamado original.

import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSession } from 'next-auth/react'
import { AppWindow, ArrowLeft, ExternalLink, List, Map as MapIcon, RefreshCw, WifiOff } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { GrafoInstalacao } from '@/lib/instalacoes/tipos'
import { PainelEtapa, type Selecao } from './PainelEtapa'
import { formatarDataHoraCompleta, formatarDuracao, ICONE_ETAPA, VISUAL_STATUS } from './visual'

// O React Flow so carrega quando a tela de instalacao abre (nao pesa nas demais telas do sistema).
const Mapa = dynamic(() => import('./installation-workflow-blueprint').then(m => m.InstallationWorkflowBlueprint), {
  ssr: false, loading: () => <div className="flex h-full items-center justify-center rounded-2xl border border-tema-linha text-xs text-tema-suave">Carregando o mapa do processo…</div>,
})

async function buscarGrafo(chamadoId: string): Promise<GrafoInstalacao> {
  const r = await fetch(`/api/instalacoes/${chamadoId}`, { cache: 'no-store' })
  const corpo = await r.json().catch(() => null)
  if (!r.ok) throw new Error(corpo?.error || 'Não foi possível carregar a instalação agora.')
  return corpo as GrafoInstalacao
}

/** Atualizacao automatica: o servidor e' a fonte; a tela so reconsulta (10 s com a aba visivel, mais devagar se houver erro) e preserva zoom, posicao e selecao. */
export function useGrafoInstalacao(chamadoId: string, emSegundoPlano = false) {
  const qc = useQueryClient()
  const q = useQuery<GrafoInstalacao>({
    queryKey: ['instalacao', chamadoId], queryFn: () => buscarGrafo(chamadoId),
    refetchInterval: query => (query.state.status === 'error' ? 30_000 : 10_000), refetchIntervalInBackground: emSegundoPlano, refetchOnWindowFocus: true, refetchOnReconnect: true,
    retry: (n, e) => n < 3 && !/n[aã]o encontrada|permiss/i.test((e as Error).message), staleTime: 5_000,
  })
  const definir = useCallback((g: GrafoInstalacao) => qc.setQueryData(['instalacao', chamadoId], g), [qc, chamadoId])
  return { ...q, definir }
}

export function AcompanhamentoInstalacao({ chamadoId, voltarHref = '/instalacoes', modoJanela = false }: { chamadoId: string; voltarHref?: string; modoJanela?: boolean }) {
  const { data: sessao } = useSession()
  const perfil = (sessao?.user as { role?: string } | undefined)?.role
  const { data: grafo, error, isLoading, isFetching, refetch, definir } = useGrafoInstalacao(chamadoId, modoJanela) // janela separada: continua atualizando mesmo escondida atras de outra
  const [selecionadoId, setSelecionadoId] = useState<string | null>(null)
  const [painelAberto, setPainelAberto] = useState(true)
  const [visao, setVisao] = useState<'mapa' | 'lista'>('mapa')
  const [telaCheia, setTelaCheia] = useState(false)
  const raiz = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const aoMudar = () => setTelaCheia(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', aoMudar)
    return () => document.removeEventListener('fullscreenchange', aoMudar)
  }, [])
  const alternarTelaCheia = useCallback(async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await raiz.current?.requestFullscreen()
    } catch { setTelaCheia(v => !v) } // sem API de tela cheia: modo expandido por CSS
  }, [])

  const selecao = useMemo<Selecao | null>(() => {
    if (!grafo || !selecionadoId) return null
    const no = grafo.etapas.find(e => e.id === selecionadoId)
    if (no) return { tipo: 'etapa', no }
    const p = grafo.pendencias.find(x => x.id === selecionadoId)
    return p ? { tipo: 'pendencia', p } : null
  }, [grafo, selecionadoId])

  if (isLoading) return <div className="card-orbia p-10 text-center text-sm text-tema-suave">Carregando a instalação…</div>
  if (error && !grafo) {
    return (
      <div className="card-orbia space-y-3 p-8 text-center" role="alert">
        <p className="text-sm text-tema-tinta">{(error as Error).message}</p>
        <div className="flex justify-center gap-2"><button type="button" onClick={() => refetch()} className="gts-btn-primary text-xs">Tentar de novo</button><Link href={voltarHref} className="gts-btn-secondary text-xs">Voltar</Link></div>
      </div>
    )
  }
  if (!grafo) return null

  const h = grafo.cabecalho
  const sla = h.sla
  const atual = grafo.etapas.find(e => e.chave === grafo.etapaAtual) ?? null

  return (
    <div ref={raiz} className={cn('flex flex-col gap-3', telaCheia && 'h-screen overflow-auto bg-tema-fundo p-3')}>
      {/* ---------------------------------------------------------------- cabecalho compacto */}
      <section aria-label="Resumo da instalação" className="card-orbia space-y-2.5 p-3 sm:p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <Link href={voltarHref} className="mb-1 inline-flex items-center gap-1 text-[11px] font-medium text-tema-suave hover:text-tema-tinta"><ArrowLeft className="h-3 w-3" aria-hidden />{modoJanela && voltarHref === '/meus-chamados' ? 'Meus chamados' : 'Central de Instalações'}</Link>
            <h1 className="truncate text-base font-semibold text-tema-tinta sm:text-lg">{h.cliente}</h1>
            <p className="truncate text-xs text-tema-suave">{h.codigo}{h.plano ? ` · ${h.plano}` : ''} · {h.enderecoResumo}</p>
          </div>
          <div className="flex items-center gap-2">
            <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold', grafo.cancelado ? VISUAL_STATUS.CANCELADO.chip : atual ? VISUAL_STATUS[atual.status].chip : VISUAL_STATUS.CONCLUIDO.chip)}>{h.statusAtual}</span>
            {!modoJanela && <button type="button" onClick={() => window.open(`/painel-instalacao/${grafo.chamadoId}`, `gts-inst-${grafo.chamadoId}`, 'popup=yes,width=1500,height=950')} className="gts-btn-secondary inline-flex items-center gap-1 text-xs"><AppWindow className="h-3.5 w-3.5" aria-hidden />Abrir em janela separada</button>}
            {perfil && perfil !== 'TECNICO' && <Link href={`/agenda?chamadoId=${grafo.chamadoId}`} className="gts-btn-secondary inline-flex items-center gap-1 text-xs"><ExternalLink className="h-3.5 w-3.5" aria-hidden />Chamado original</Link>}
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs sm:grid-cols-3 lg:grid-cols-5">
          <Info k="Equipe" v={h.equipe ?? 'Não definida'} />
          <Info k="Técnicos" v={h.tecnicos.join(', ') || '—'} />
          <Info k="Agendado para" v={h.agendadoPara ? formatarDataHoraCompleta(h.agendadoPara) : 'Sem agendamento'} />
          <Info k="SLA" v={sla && sla.limiteMin ? (sla.dentro === true ? `Dentro do prazo (${formatarDuracao(sla.decorridoMin)} de ${formatarDuracao(sla.limiteMin)})` : sla.dentro === false || sla.estourado ? `Estourado (${formatarDuracao(sla.decorridoMin)} de ${formatarDuracao(sla.limiteMin)})` : sla.decorridoMin !== null ? `${formatarDuracao(sla.decorridoMin)} de ${formatarDuracao(sla.limiteMin)}` : 'Aguardando início') : '—'} alerta={!!sla?.estourado} />
          <Info k="Última atualização" v={formatarDataHoraCompleta(h.atualizadoEm)} />
        </dl>
        <div>
          <div className="mb-1 flex items-center justify-between text-[11px] text-tema-suave"><span>Progresso: etapas efetivamente concluídas</span><span className="font-semibold tabular-nums text-tema-tinta">{grafo.progresso.concluidas} de {grafo.progresso.total}</span></div>
          <div role="progressbar" aria-valuemin={0} aria-valuemax={grafo.progresso.total} aria-valuenow={grafo.progresso.concluidas} aria-label="Etapas concluídas" className="h-2 overflow-hidden rounded-full bg-tema-contraste/[0.08]"><div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${grafo.progresso.pct}%` }} /></div>
        </div>
      </section>

      {/* ---------------------------------------------------------------- estado da conexao e alternancia de visao */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border border-tema-linha p-0.5" role="group" aria-label="Forma de visualização">
          {([['mapa', 'Mapa', MapIcon], ['lista', 'Lista', List]] as const).map(([v, t, I]) => (
            <button key={v} type="button" aria-pressed={visao === v} onClick={() => setVisao(v)} className={cn('inline-flex min-h-9 items-center gap-1.5 rounded-md px-3 text-xs font-medium', visao === v ? 'bg-orange-500/10 text-orange-800' : 'text-tema-suave hover:text-tema-tinta')}><I className="h-3.5 w-3.5" aria-hidden />{t}</button>
          ))}
        </div>
        <div className="flex items-center gap-2 text-[11px] text-tema-suave" aria-live="polite">
          {error ? <span className="inline-flex items-center gap-1 text-orange-700"><WifiOff className="h-3.5 w-3.5" aria-hidden />Sem conexão com o servidor: mostrando os últimos dados. Tentando de novo…</span>
            : <span className="inline-flex items-center gap-1"><RefreshCw className={cn('h-3.5 w-3.5', isFetching && 'animate-spin')} aria-hidden />Atualização automática</span>}
          <button type="button" onClick={() => refetch()} className="rounded-md border border-tema-linha px-2 py-1 hover:bg-tema-contraste/[0.05]">Atualizar agora</button>
        </div>
      </div>

      {/* ---------------------------------------------------------------- mapa + painel */}
      <div className={cn('grid min-h-0 gap-3', painelAberto && selecao ? 'lg:grid-cols-[minmax(0,1fr)_22rem]' : 'lg:grid-cols-[minmax(0,1fr)]')}>
        <div className={cn(telaCheia ? 'h-[calc(100vh-14rem)] min-h-[420px]' : modoJanela ? 'h-[68vh] min-h-[420px] lg:h-[calc(100vh-17rem)] lg:min-h-[520px]' : 'h-[68vh] min-h-[420px] lg:h-[calc(100vh-22rem)] lg:min-h-[520px]')}>
          {visao === 'mapa'
            ? <Mapa grafo={grafo} selecionadoId={selecionadoId} onSelecionar={id => { setSelecionadoId(id); if (id) setPainelAberto(true) }}
                painelAberto={painelAberto} onAlternarPainel={() => setPainelAberto(a => !a)} telaCheia={telaCheia} onTelaCheia={alternarTelaCheia} />
            : <ListaCompacta grafo={grafo} selecionadoId={selecionadoId} onSelecionar={id => { setSelecionadoId(id); setPainelAberto(true) }} />}
        </div>

        {/* desktop: coluna lateral; tablet/celular: gaveta na parte de baixo */}
        {selecao && painelAberto && (
          <div className={cn('hidden min-h-[520px] lg:block', modoJanela ? 'h-[calc(100vh-17rem)]' : 'h-[calc(100vh-22rem)]')}><PainelEtapa grafo={grafo} selecao={selecao} onFechar={() => setSelecionadoId(null)} onGrafo={definir} onAtualizar={() => refetch()} /></div>
        )}
      </div>
      {selecao && painelAberto && (
        <div className="fixed inset-x-0 bottom-0 z-40 max-h-[72vh] p-2 lg:hidden" role="dialog" aria-label="Detalhes da etapa">
          <div className="h-[70vh] max-h-[70vh]"><PainelEtapa grafo={grafo} selecao={selecao} onFechar={() => setSelecionadoId(null)} onGrafo={definir} onAtualizar={() => refetch()} /></div>
        </div>
      )}
      {!selecao && <div className="lg:hidden"><p className="text-center text-[11px] text-tema-apagado">Toque em uma etapa para ver os detalhes.</p></div>}
    </div>
  )
}

function Info({ k, v, alerta }: { k: string; v: string; alerta?: boolean }) {
  return <div className="min-w-0"><dt className="text-[11px] text-tema-apagado">{k}</dt><dd className={cn('truncate font-medium text-tema-tinta', alerta && 'text-orange-700')} title={v}>{v}</dd></div>
}

/** Visualizacao compacta (alternativa para o celular): as mesmas etapas, mesma fonte de dados, sem canvas. */
function ListaCompacta({ grafo, selecionadoId, onSelecionar }: { grafo: GrafoInstalacao; selecionadoId: string | null; onSelecionar: (id: string) => void }) {
  return (
    <ol className="h-full space-y-1.5 overflow-y-auto rounded-2xl border border-tema-linha bg-tema-superficie p-2" aria-label="Etapas da instalação">
      {grafo.etapas.map(no => {
        const v = VISUAL_STATUS[no.status]; const S = v.icone; const I = ICONE_ETAPA[no.chave]
        return (
          <li key={no.id}>
            <button type="button" onClick={() => onSelecionar(no.id)} aria-current={selecionadoId === no.id}
              className={cn('flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-left', v.borda, v.fundo, selecionadoId === no.id && 'ring-2 ring-orange-500')}>
              <I className={cn('h-4 w-4 shrink-0', v.texto)} aria-hidden />
              <span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold text-tema-tinta">{String(no.numero).padStart(2, '0')} — {no.nome}</span><span className={cn('block truncate text-[11px]', v.texto)}>{no.statusRotulo}{no.minutosNaEtapa !== null ? ` · ${formatarDuracao(no.minutosNaEtapa)}` : ''}</span></span>
              <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold', v.chip)}><S className="h-3 w-3" aria-hidden />{v.nome}</span>
            </button>
          </li>
        )
      })}
    </ol>
  )
}
