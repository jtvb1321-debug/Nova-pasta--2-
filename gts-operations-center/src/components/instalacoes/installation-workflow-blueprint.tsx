'use client'

// Central de Instalacoes: mapa de processos interativo (conceito do WorkflowBlueprint: canvas pontilhado, cards, conexoes Bezier
// animadas, zoom, minimapa, selecao e painel lateral), adaptado a um acompanhamento REAL:
//  - o grafo vem do servidor (derivado do chamado); nada aqui altera status;
//  - o estado local do React Flow controla so o visual (zoom, posicao, selecao);
//  - nodes/edges nao sao arrastaveis, conectaveis, selecionaveis em lote nem apagaveis.

import '@xyflow/react/dist/style.css'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Background, BackgroundVariant, BaseEdge, getBezierPath, Handle, MiniMap, Position, ReactFlow, ReactFlowProvider, useReactFlow,
  type Edge, type EdgeProps, type Node, type NodeProps,
} from '@xyflow/react'
import { Ban, Crosshair, Maximize2, Minimize2, PanelRightClose, PanelRightOpen, Pause, Play, ZoomIn, ZoomOut, Scan } from 'lucide-react'
import { cn } from '@/lib/utils'
import { colunasPara, LARGURA_CARD, posicaoPendencia, posicoesSerpentina, pontosDaAresta } from '@/lib/instalacoes/layout'
import { ORDEM } from '@/lib/instalacoes/etapas'
import type { GrafoInstalacao, NoEtapa, NoPendencia } from '@/lib/instalacoes/tipos'
import { COR_ARESTA, formatarDataHora, formatarDuracao, ICONE_ETAPA, VISUAL_STATUS } from './visual'

// ------------------------------------------------------------------------------------------ estilos de animacao (so onde ha sentido operacional)
const ESTILO = `
@keyframes gts-fluxo { to { stroke-dashoffset: -28 } }
@keyframes gts-pulso { 0%,100% { box-shadow: 0 0 0 0 rgba(14,165,233,.38) } 50% { box-shadow: 0 0 0 7px rgba(14,165,233,0) } }
.gts-aresta-fluxo { stroke-dasharray: 8 6; animation: gts-fluxo 1.1s linear infinite }
.gts-pulso { animation: gts-pulso 2.6s ease-in-out infinite }
.gts-mapa-pausado .gts-aresta-fluxo, .gts-mapa-pausado .gts-pulso { animation-play-state: paused }
@media (prefers-reduced-motion: reduce) { .gts-aresta-fluxo, .gts-pulso { animation: none } }
.gts-mapa .react-flow__attribution { background: transparent }
`

// ------------------------------------------------------------------------------------------ nodes
type DadoEtapa = { no: NoEtapa } & Record<string, unknown>
type DadoPendencia = { p: NoPendencia } & Record<string, unknown>

const pontos = (
  <>
    <Handle id="tl" type="target" position={Position.Left} className="!h-1.5 !w-1.5 !border-0 !bg-transparent" isConnectable={false} />
    <Handle id="tr" type="target" position={Position.Right} className="!h-1.5 !w-1.5 !border-0 !bg-transparent" isConnectable={false} />
    <Handle id="tt" type="target" position={Position.Top} className="!h-1.5 !w-1.5 !border-0 !bg-transparent" isConnectable={false} />
    <Handle id="sl" type="source" position={Position.Left} className="!h-1.5 !w-1.5 !border-0 !bg-transparent" isConnectable={false} />
    <Handle id="sr" type="source" position={Position.Right} className="!h-1.5 !w-1.5 !border-0 !bg-transparent" isConnectable={false} />
    <Handle id="sb" type="source" position={Position.Bottom} className="!h-1.5 !w-1.5 !border-0 !bg-transparent" isConnectable={false} />
    <Handle id="xb" type="source" position={Position.Bottom} className="!left-[30%] !h-1.5 !w-1.5 !border-0 !bg-transparent" isConnectable={false} />
  </>
)

const NoEtapaCard = memo(function NoEtapaCard({ data, selected }: NodeProps<Node<DadoEtapa, 'etapa'>>) {
  const no = data.no
  const v = VISUAL_STATUS[no.status]
  const Icone = ICONE_ETAPA[no.chave]
  const StatusIcone = v.icone
  const atual = no.status === 'ATUAL' || no.status === 'ATRASADO' || no.status === 'BLOQUEADO' || no.status === 'PAUSADO'
  const quando = no.status === 'CONCLUIDO' ? formatarDataHora(no.concluidoEm) : no.status === 'ATUAL' || no.status === 'ATRASADO' ? formatarDataHora(no.inicioEm) : null
  return (
    <div
      role="button" tabIndex={0}
      aria-label={`Etapa ${no.numero}, ${no.nome}. ${v.nome}${no.atrasoMin ? `, atraso de ${formatarDuracao(no.atrasoMin)}` : ''}.`}
      className={cn(
        'relative cursor-pointer rounded-2xl border bg-tema-superficie px-3 py-2.5 text-left shadow-sm transition-shadow hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-500',
        v.borda, v.fundo, no.status === 'ATUAL' && 'gts-pulso', selected && 'ring-2 ring-orange-500 ring-offset-2 ring-offset-transparent',
      )}
      style={{ width: LARGURA_CARD, minHeight: 116 }}
    >
      {pontos}
      <div className="flex items-center gap-2">
        <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-lg', v.chip)}><Icone className="h-4 w-4" aria-hidden /></span>
        <span className="text-[11px] font-bold tabular-nums text-tema-apagado">{String(no.numero).padStart(2, '0')}</span>
        <span className={cn('ml-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold', v.chip)}><StatusIcone className="h-3 w-3" aria-hidden />{no.status === 'ATUAL' || no.status === 'ATRASADO' ? 'Atual' : v.nome}</span>
      </div>
      <p className={cn('mt-1.5 truncate text-[13px] font-semibold leading-tight text-tema-tinta', no.status === 'CANCELADO' && 'line-through')} title={no.nome}>{no.nome}</p>
      <p className={cn('truncate text-[11px] font-medium', v.texto)}>{no.statusRotulo}</p>
      <div className="mt-1 space-y-0.5 text-[11px] leading-snug text-tema-suave">
        {no.responsavel && <p className="truncate">{no.status === 'PENDENTE' ? 'Prevista:' : 'Resp.:'} {no.responsavel}</p>}
        {quando && <p className="truncate tabular-nums">{no.status === 'CONCLUIDO' ? 'Concluído' : 'Início'}: {quando}</p>}
        {atual && no.minutosNaEtapa !== null && <p className="truncate tabular-nums">Na etapa: {formatarDuracao(no.minutosNaEtapa)}</p>}
        {no.atrasoMin ? <p className="truncate font-semibold text-orange-700 tabular-nums">Atraso: {formatarDuracao(no.atrasoMin)}</p> : null}
        {atual && no.proximaAcao && <p className="truncate text-sky-800">Próx.: {no.proximaAcao}</p>}
      </div>
    </div>
  )
})

const NoPendenciaCard = memo(function NoPendenciaCard({ data, selected }: NodeProps<Node<DadoPendencia, 'pendencia'>>) {
  const p = data.p
  const pausa = p.tipo === 'CLIENTE_AUSENTE' || p.tipo === 'REAGENDAMENTO'
  const Icone = p.resolvida ? VISUAL_STATUS.CONCLUIDO.icone : pausa ? Pause : Ban
  const classe = p.resolvida ? 'border-emerald-400 bg-emerald-500/[0.06] text-emerald-800' : pausa ? 'border-amber-400 bg-amber-400/[0.12] text-amber-800' : 'border-red-500 bg-red-500/[0.08] text-red-800'
  return (
    <div role="button" tabIndex={0} aria-label={`${p.resolvida ? 'Pendência resolvida' : 'Pendência'}: ${p.rotulo}`}
      className={cn('relative cursor-pointer rounded-xl border-2 border-dashed px-3 py-2 text-left shadow-sm', classe, selected && 'ring-2 ring-orange-500')}
      style={{ width: LARGURA_CARD - 28 }}>
      {pontos}
      <div className="flex items-center gap-1.5 text-[12px] font-bold"><Icone className="h-3.5 w-3.5" aria-hidden />{p.rotulo}<span className="ml-auto text-[10px] font-semibold">{p.resolvida ? 'Resolvida' : pausa ? 'Pausada' : 'Bloqueio'}</span></div>
      <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-tema-texto">{p.motivo}</p>
      <p className="mt-0.5 truncate text-[10.5px] tabular-nums text-tema-suave">{p.responsavel ? `${p.responsavel} · ` : ''}{p.resolvida ? `durou ${formatarDuracao(p.minutosBloqueado)}` : `há ${formatarDuracao(p.minutosBloqueado)}`}</p>
    </div>
  )
})

// ------------------------------------------------------------------------------------------ aresta (BlueprintEdge adaptada)
type DadoAresta = { estado: keyof typeof COR_ARESTA; excecao: boolean } & Record<string, unknown>
const ArestaBlueprint = memo(function ArestaBlueprint(p: EdgeProps<Edge<DadoAresta, 'fluxo'>>) {
  const [caminho] = getBezierPath({ sourceX: p.sourceX, sourceY: p.sourceY, sourcePosition: p.sourcePosition, targetX: p.targetX, targetY: p.targetY, targetPosition: p.targetPosition })
  const estado = p.data?.estado ?? 'FUTURA'
  const cor = COR_ARESTA[estado]
  return (
    <>
      <BaseEdge id={p.id} path={caminho} style={{ stroke: cor, strokeWidth: estado === 'FUTURA' ? 2 : 2.75, strokeDasharray: estado === 'FUTURA' ? '6 7' : estado === 'BLOQUEIO' ? '3 5' : undefined, strokeLinecap: 'round' }} />
      {estado === 'ATUAL' && <path d={caminho} fill="none" stroke={cor} strokeWidth={3.5} strokeLinecap="round" className="gts-aresta-fluxo" aria-hidden />}
    </>
  )
})

const nodeTypes = { etapa: NoEtapaCard, pendencia: NoPendenciaCard }
const edgeTypes = { fluxo: ArestaBlueprint }

// ------------------------------------------------------------------------------------------ canvas
export interface BlueprintProps {
  grafo: GrafoInstalacao
  selecionadoId: string | null
  onSelecionar: (id: string | null) => void
  painelAberto: boolean
  onAlternarPainel: () => void
  telaCheia: boolean
  onTelaCheia: () => void
  className?: string
}

function Botao({ rotulo, onClick, children, ativo }: { rotulo: string; onClick: () => void; children: React.ReactNode; ativo?: boolean }) {
  return (
    <button type="button" onClick={onClick} aria-label={rotulo} title={rotulo} aria-pressed={ativo}
      className={cn('flex h-10 w-10 items-center justify-center rounded-lg border bg-tema-superficie text-tema-tinta shadow-sm transition-colors hover:bg-tema-contraste/[0.06] focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-500 sm:h-9 sm:w-9', ativo ? 'border-orange-500/50 text-orange-700' : 'border-tema-linha')}>
      {children}
    </button>
  )
}

function Canvas({ grafo, selecionadoId, onSelecionar, painelAberto, onAlternarPainel, telaCheia, onTelaCheia, className }: BlueprintProps) {
  const rf = useReactFlow()
  const caixa = useRef<HTMLDivElement>(null)
  const [largura, setLargura] = useState(1200)
  const [medido, setMedido] = useState(false)
  const [animar, setAnimar] = useState(true)
  const colunas = colunasPara(largura)
  const iniciou = useRef(false)

  useEffect(() => {
    // respeita prefers-reduced-motion: o usuario pode religar pelo botao
    try { if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) setAnimar(false) } catch { /* sem matchMedia */ }
  }, [])
  useEffect(() => {
    const el = caixa.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([e]) => { setLargura(Math.round(e.contentRect.width)); setMedido(true) })
    ro.observe(el)
    setLargura(Math.round(el.getBoundingClientRect().width) || 1200); setMedido(true)
    return () => ro.disconnect()
  }, [])

  const posicoes = useMemo(() => posicoesSerpentina(ORDEM.length, colunas), [colunas])

  const nodes = useMemo<Node[]>(() => {
    const etapas: Node[] = grafo.etapas.map((no, i) => ({
      id: no.id, type: 'etapa', position: { x: posicoes[i].x, y: posicoes[i].y }, data: { no }, selected: selecionadoId === no.id,
      draggable: false, connectable: false, deletable: false,
    }))
    const contagem = new Map<string, number>()
    const pend: Node[] = grafo.pendencias.map(p => {
      const i = ORDEM.indexOf(p.etapa)
      const k = contagem.get(p.etapa) ?? 0
      contagem.set(p.etapa, k + 1)
      const pos = posicaoPendencia(posicoes[i], colunas, k)
      return { id: p.id, type: 'pendencia', position: pos, data: { p }, selected: selecionadoId === p.id, draggable: false, connectable: false, deletable: false }
    })
    return [...etapas, ...pend]
  }, [grafo.etapas, grafo.pendencias, posicoes, colunas, selecionadoId])

  const edges = useMemo<Edge[]>(() => grafo.arestas.map(a => {
    const i = grafo.etapas.findIndex(e => e.id === a.de)
    const pts = a.tipo === 'EXCECAO' ? (colunas === 1 ? { origem: 'sr', destino: 'tl' } : { origem: 'xb', destino: 'tt' }) : pontosDaAresta(i, colunas)
    // so a conexao da etapa atual anima (a pausa e' feita por CSS, tambem com prefers-reduced-motion)
    const estado = a.estado
    return { id: a.id, source: a.de, target: a.ate, sourceHandle: pts.origem, targetHandle: pts.destino, type: 'fluxo', data: { estado, excecao: a.tipo === 'EXCECAO' }, selectable: false, focusable: false, deletable: false, reconnectable: false }
  }), [grafo.arestas, grafo.etapas, colunas])

  const etapaAtualId = grafo.etapaAtual ? grafo.etapas.find(e => e.chave === grafo.etapaAtual)?.id ?? null : null
  const centralizarAtual = useCallback(() => {
    if (etapaAtualId) rf.fitView({ nodes: [{ id: etapaAtualId }], duration: 450, maxZoom: 1, padding: 0.6 })
    else rf.fitView({ duration: 450, padding: 0.1 })
  }, [rf, etapaAtualId])
  const ajustarTudo = useCallback(() => rf.fitView({ duration: 450, padding: 0.1 }), [rf])

  // Primeira vista (depois de medir a largura real): tela larga mostra o fluxo todo; tela pequena abre na etapa atual.
  // Depois disso zoom e posicao sao do usuario.
  useEffect(() => {
    if (!medido || iniciou.current) return
    iniciou.current = true
    const t = setTimeout(() => (colunas <= 2 ? centralizarAtual() : ajustarTudo()), 80)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [medido])
  // Mudou a quantidade de colunas (girou o aparelho, abriu o painel): reenquadra.
  const colunasAntes = useRef(colunas)
  useEffect(() => {
    if (colunasAntes.current === colunas) return
    colunasAntes.current = colunas
    const t = setTimeout(() => (colunas <= 2 ? centralizarAtual() : ajustarTudo()), 90)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colunas])

  return (
    <div ref={caixa} className={cn('gts-mapa relative h-full w-full overflow-hidden rounded-2xl border border-tema-linha bg-tema-fundo', !animar && 'gts-mapa-pausado', className)}>
      <style>{ESTILO}</style>
      <ReactFlow
        nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
        nodesDraggable={false} nodesConnectable={false} edgesFocusable={false} elementsSelectable
        selectNodesOnDrag={false} deleteKeyCode={null} selectionKeyCode={null} multiSelectionKeyCode={null} disableKeyboardA11y={false}
        minZoom={0.25} maxZoom={1.6} zoomOnDoubleClick={false} panOnScroll={false} proOptions={{ hideAttribution: false }}
        onNodeClick={(_, n) => onSelecionar(n.id)} onPaneClick={() => onSelecionar(null)}
        aria-label="Mapa do processo de instalação"
      >
        <Background variant={BackgroundVariant.Dots} gap={18} size={1.4} className="!bg-transparent" />
        {largura >= 700 && <MiniMap pannable zoomable ariaLabel="Minimapa do fluxo" className="!bottom-9 !right-2 !h-24 !w-36 !rounded-lg !border !border-tema-linha"
          nodeColor={n => (n.type === 'pendencia' ? '#f97316' : n.data && (n.data as DadoEtapa).no ? ({ CONCLUIDO: '#10b981', ATUAL: '#0ea5e9', ATRASADO: '#f97316', BLOQUEADO: '#ef4444', PAUSADO: '#f59e0b' } as Record<string, string>)[(n.data as DadoEtapa).no.status] ?? '#cbd5e1' : '#cbd5e1')} />}
      </ReactFlow>

      <div className="absolute left-2 top-2 z-10 flex flex-row flex-wrap gap-1.5 sm:flex-col" role="toolbar" aria-label="Controles do mapa">
        <Botao rotulo="Aumentar zoom" onClick={() => rf.zoomIn({ duration: 200 })}><ZoomIn className="h-4 w-4" aria-hidden /></Botao>
        <Botao rotulo="Diminuir zoom" onClick={() => rf.zoomOut({ duration: 200 })}><ZoomOut className="h-4 w-4" aria-hidden /></Botao>
        <Botao rotulo="Ajustar todas as etapas à tela" onClick={ajustarTudo}><Scan className="h-4 w-4" aria-hidden /></Botao>
        <Botao rotulo="Centralizar a etapa atual" onClick={centralizarAtual}><Crosshair className="h-4 w-4" aria-hidden /></Botao>
        <Botao rotulo={animar ? 'Pausar animações' : 'Retomar animações'} onClick={() => setAnimar(a => !a)} ativo={!animar}>{animar ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}</Botao>
        <Botao rotulo={telaCheia ? 'Sair da tela cheia' : 'Expandir para tela cheia'} onClick={onTelaCheia}>{telaCheia ? <Minimize2 className="h-4 w-4" aria-hidden /> : <Maximize2 className="h-4 w-4" aria-hidden />}</Botao>
        <Botao rotulo={painelAberto ? 'Recolher o painel de detalhes' : 'Abrir o painel de detalhes'} onClick={onAlternarPainel}>{painelAberto ? <PanelRightClose className="h-4 w-4" aria-hidden /> : <PanelRightOpen className="h-4 w-4" aria-hidden />}</Botao>
      </div>
    </div>
  )
}

export function InstallationWorkflowBlueprint(props: BlueprintProps) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  )
}
