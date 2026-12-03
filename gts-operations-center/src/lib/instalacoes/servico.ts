// Central de Instalacoes: servico do servidor. Cria o acompanhamento automaticamente, grava eventos (historico imutavel),
// carrega o grafo derivado e executa as acoes que NAO existem em outro lugar (chegada, testes, ativacao, pendencias).
// Agendar e trocar equipe continuam nos endpoints existentes do chamado (as mesmas regras do Kanban); aqui so registramos o evento.

import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { registrarLog } from '@/lib/auditLog'
import { META_SLA_RESOLUCAO_MINUTOS } from '@/lib/slaMetas'
import { inicioSlaEfetivo } from '@/lib/sla'
import { derivarGrafo, type EntradaChamado, type EntradaEvento, type EntradaPendencia } from './derivar'
import { ORDEM } from './etapas'
import {
  ROTULO_PENDENCIA,
  type AcaoInstalacao, type ChaveEtapa, type GrafoInstalacao, type ResumoInstalacao, type TipoEvento, type TipoPendencia,
} from './tipos'

type Db = Prisma.TransactionClient | typeof prisma

export interface UsuarioCtx { id: string | null; nome: string; role: string; equipeId: string | null }
const PERFIS_VEEM = ['ADMIN', 'GESTOR', 'OPERADOR', 'TECNICO']

export class ErroInstalacao extends Error {
  constructor(public status: number, mensagem: string, public grafo?: GrafoInstalacao) { super(mensagem) }
}

/** Usuario da sessao + equipe do tecnico (so o tecnico da equipe do chamado enxerga e age). */
export async function contextoDoUsuario(sessionUser: { id?: string; name?: string | null; email?: string | null; role?: string } | null | undefined): Promise<UsuarioCtx | null> {
  if (!sessionUser?.id || !sessionUser.role) return null
  let equipeId: string | null = null
  if (sessionUser.role === 'TECNICO') {
    equipeId = (await prisma.funcionario.findUnique({ where: { usuarioId: sessionUser.id }, select: { equipeId: true } }))?.equipeId ?? null
  }
  return { id: sessionUser.id, nome: sessionUser.name || sessionUser.email || 'Usuário', role: sessionUser.role, equipeId }
}

// ------------------------------------------------------------------------------------------ criacao e eventos
/** Cria (uma vez) o acompanhamento do chamado de instalacao. Idempotente; chamados de outros tipos nao geram nada. */
export async function garantirInstalacao(db: Db, chamado: { id: string; tipo: string; dataAbertura: Date }, ator: string | null = null) {
  if (chamado.tipo !== 'INSTALACAO') return null
  const existente = await db.instalacao.findUnique({ where: { chamadoId: chamado.id } })
  if (existente) return existente
  try {
    return await db.instalacao.create({
      data: {
        chamadoId: chamado.id, criadoPor: ator,
        eventos: { create: { tipo: 'CHAMADO_ABERTO', em: chamado.dataAbertura, atorNome: ator, dados: { origem: 'abertura do chamado' } } },
      },
    })
  } catch (e) {
    if ((e as { code?: string }).code === 'P2002') return db.instalacao.findUnique({ where: { chamadoId: chamado.id } }) // corrida: outra requisicao criou
    throw e
  }
}

/**
 * Registra um evento no historico. MELHOR ESFORCO: nunca derruba a rota que a chamou (agendar, deslocamento, finalizar...).
 * Se o chamado nao e' de instalacao, nao faz nada.
 */
export async function registrarEventoInstalacao(chamadoId: string, tipo: TipoEvento, o: { ator?: string | null; atorId?: string | null; etapa?: ChaveEtapa; dados?: Prisma.InputJsonValue; em?: Date } = {}): Promise<void> {
  try {
    const ch = await prisma.chamado.findUnique({ where: { id: chamadoId }, select: { id: true, tipo: true, dataAbertura: true } })
    if (!ch || ch.tipo !== 'INSTALACAO') return
    const inst = await garantirInstalacao(prisma, ch, o.ator ?? null)
    if (!inst) return
    await prisma.$transaction([
      prisma.instalacaoEvento.create({ data: { instalacaoId: inst.id, tipo, etapa: o.etapa, em: o.em ?? new Date(), atorId: o.atorId ?? null, atorNome: o.ator ?? null, dados: o.dados } }),
      prisma.instalacao.update({ where: { id: inst.id }, data: { versao: { increment: 1 } } }),
    ])
  } catch (erro) {
    console.error('[instalacoes] falha ao registrar evento', tipo, erro)
  }
}

// ------------------------------------------------------------------------------------------ leitura
const incluirChamado = { equipe: { select: { id: true, nome: true, funcionarios: { where: { ativo: true }, select: { nome: true } } } } } as const

function paraEntradaChamado(c: Prisma.ChamadoGetPayload<{ include: typeof incluirChamado }>): EntradaChamado {
  let fotos: string[] = []
  try { const v = c.fotos ? JSON.parse(c.fotos) : []; if (Array.isArray(v)) fotos = v.filter((x): x is string => typeof x === 'string' && !!x) } catch { /* fotos invalidas: sem evidencia */ }
  return {
    id: c.id, cliente: c.cliente, endereco: c.endereco, numero: c.numero, bairro: c.bairro, cidade: c.cidade, status: c.status,
    equipeId: c.equipeId, equipeNome: c.equipe?.nome ?? null, tecnicos: c.equipe?.funcionarios.map(f => f.nome) ?? [], clienteId: c.clienteId,
    dataAbertura: c.dataAbertura, dataAgendada: c.dataAgendada, agendadoPor: c.agendadoPor, dataACaminho: c.dataACaminho, dataInicio: c.dataInicio,
    dataFim: c.dataFim, clienteAusente: c.clienteAusente, fechadoAdmin: c.fechadoAdmin, relato: c.relato, fotos, updatedAt: c.updatedAt,
  }
}

function slaDoChamado(c: Prisma.ChamadoGetPayload<{ include: typeof incluirChamado }>, agora: Date) {
  const limiteMin = META_SLA_RESOLUCAO_MINUTOS[c.tipo] ?? null
  if (c.status === 'FINALIZADO') return { limiteMin, decorridoMin: c.slaResolucaoMinutos, estourado: c.dentroSlaResolucao === null ? null : !c.dentroSlaResolucao, dentro: c.dentroSlaResolucao }
  const inicio = inicioSlaEfetivo(c)
  if (!inicio || limiteMin === null) return { limiteMin, decorridoMin: null, estourado: null, dentro: null }
  const decorrido = Math.max(0, Math.floor((agora.getTime() - inicio.getTime()) / 60000))
  return { limiteMin, decorridoMin: decorrido, estourado: decorrido >= limiteMin, dentro: null }
}

const eventosDe = (lista: { id: string; tipo: string; etapa: string | null; em: Date; atorNome: string | null; dados: Prisma.JsonValue }[]): EntradaEvento[] =>
  lista.map(x => ({ id: x.id, tipo: x.tipo, etapa: x.etapa, em: x.em, atorNome: x.atorNome, dados: x.dados && typeof x.dados === 'object' && !Array.isArray(x.dados) ? (x.dados as Record<string, unknown>) : null }))
const pendenciasDe = (lista: EntradaPendencia[]) => lista

/** Quem pode VER esta instalacao: perfis operacionais; o tecnico so a da propria equipe. */
function podeVer(u: UsuarioCtx, equipeDoChamado: string | null) {
  if (!PERFIS_VEEM.includes(u.role)) return false
  if (u.role === 'TECNICO') return !!u.equipeId && u.equipeId === equipeDoChamado
  return true
}

/** Grafo derivado de UM chamado. null = nao existe, nao e' instalacao ou o usuario nao pode ver. */
export async function carregarGrafo(chamadoId: string, u: UsuarioCtx, agora = new Date()): Promise<GrafoInstalacao | null> {
  const c = await prisma.chamado.findUnique({ where: { id: chamadoId }, include: incluirChamado })
  if (!c || c.tipo !== 'INSTALACAO' || !podeVer(u, c.equipeId)) return null
  const inst = await garantirInstalacao(prisma, c, null) // chamados anteriores a esta funcionalidade ganham o acompanhamento ao abrir
  if (!inst) return null
  const [eventos, pendencias, venda] = await Promise.all([
    prisma.instalacaoEvento.findMany({ where: { instalacaoId: inst.id }, orderBy: { em: 'asc' } }),
    prisma.instalacaoPendencia.findMany({ where: { instalacaoId: inst.id }, orderBy: { abertaEm: 'asc' } }),
    inst.vendaId ? prisma.venda.findUnique({ where: { id: inst.vendaId }, select: { data: true, planoVendido: true, clienteId: true, vendedor: { select: { nome: true } } } }) : null,
  ])
  return derivarGrafo({
    instalacao: { id: inst.id, vendaId: inst.vendaId, versao: inst.versao, criadaEm: inst.createdAt }, chamado: paraEntradaChamado(c),
    venda: venda ? { data: venda.data, vendedorNome: venda.vendedor?.nome ?? null, planoVendido: venda.planoVendido, clienteId: venda.clienteId } : null,
    eventos: eventosDe(eventos), pendencias: pendenciasDe(pendencias), sla: slaDoChamado(c, agora), usuario: { role: u.role, equipeId: u.equipeId },
  }, agora)
}

export type SituacaoLista = 'andamento' | 'concluidas' | 'todas'

/** Listagem da Central: um resumo por instalacao, derivado do mesmo calculo do grafo (um unico lugar com a regra). */
export async function listarResumos(u: UsuarioCtx, o: { situacao?: SituacaoLista; busca?: string; equipeId?: string } = {}, agora = new Date()): Promise<ResumoInstalacao[]> {
  if (!PERFIS_VEEM.includes(u.role)) return []
  if (u.role === 'TECNICO' && !u.equipeId) return []
  const where: Prisma.ChamadoWhereInput = { tipo: 'INSTALACAO' }
  if (u.role === 'TECNICO') where.equipeId = u.equipeId
  else if (o.equipeId) where.equipeId = o.equipeId
  if (o.busca?.trim()) where.OR = [{ cliente: { contains: o.busca.trim(), mode: 'insensitive' } }, { cidade: { contains: o.busca.trim(), mode: 'insensitive' } }, { id: { endsWith: o.busca.trim().toLowerCase() } }]
  const chamados = await prisma.chamado.findMany({ where, include: incluirChamado, orderBy: { dataAbertura: 'desc' }, take: 300 })
  if (!chamados.length) return []

  const existentes = await prisma.instalacao.findMany({ where: { chamadoId: { in: chamados.map(c => c.id) } } })
  const porChamado = new Map(existentes.map(i => [i.chamadoId, i]))
  for (const c of chamados) if (!porChamado.has(c.id)) { const i = await garantirInstalacao(prisma, c, null); if (i) porChamado.set(c.id, i) }
  const ids = [...porChamado.values()].map(i => i.id)
  const [eventos, pendencias] = await Promise.all([
    prisma.instalacaoEvento.findMany({ where: { instalacaoId: { in: ids } }, orderBy: { em: 'asc' } }),
    prisma.instalacaoPendencia.findMany({ where: { instalacaoId: { in: ids } }, orderBy: { abertaEm: 'asc' } }),
  ])
  const evPor = new Map<string, typeof eventos>(), pdPor = new Map<string, typeof pendencias>()
  for (const x of eventos) evPor.set(x.instalacaoId, [...(evPor.get(x.instalacaoId) ?? []), x])
  for (const x of pendencias) pdPor.set(x.instalacaoId, [...(pdPor.get(x.instalacaoId) ?? []), x])

  const lista: ResumoInstalacao[] = []
  for (const c of chamados) {
    const inst = porChamado.get(c.id)
    if (!inst) continue
    const g = derivarGrafo({
      instalacao: { id: inst.id, vendaId: inst.vendaId, versao: inst.versao, criadaEm: inst.createdAt }, chamado: paraEntradaChamado(c), venda: null,
      eventos: eventosDe(evPor.get(inst.id) ?? []), pendencias: pendenciasDe(pdPor.get(inst.id) ?? []), sla: null, usuario: { role: u.role, equipeId: u.equipeId },
    }, agora)
    const atual = g.etapas.find(e => e.chave === g.etapaAtual) ?? null
    const finalizada = !g.cancelado && g.etapaAtual === null
    const situacao: SituacaoLista = o.situacao ?? 'andamento'
    if (situacao === 'andamento' && (g.cancelado || finalizada)) continue
    if (situacao === 'concluidas' && !finalizada) continue
    lista.push({
      chamadoId: c.id, instalacaoId: inst.id, codigo: g.cabecalho.codigo, cliente: c.cliente, cidade: c.cidade, equipe: c.equipe?.nome ?? null,
      agendadoPara: g.cabecalho.agendadoPara, statusChamado: c.status, etapaAtual: g.etapaAtual, etapaAtualNome: atual ? `${String(atual.numero).padStart(2, '0')} · ${atual.nome}` : g.cancelado ? 'Cancelada' : 'Concluída',
      statusEtapa: atual?.status ?? null, concluidas: g.progresso.concluidas, total: g.progresso.total,
      atrasada: atual?.status === 'ATRASADO', bloqueada: atual?.status === 'BLOQUEADO', atualizadoEm: c.updatedAt.toISOString(),
    })
  }
  return lista
}

// ------------------------------------------------------------------------------------------ acoes
const TIPOS_PENDENCIA = Object.keys(ROTULO_PENDENCIA) as TipoPendencia[]
const limpa = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

export interface PedidoAcao { acao: AcaoInstalacao; versao: number; dados?: Record<string, unknown> }
const ACOES_DESTE_ENDPOINT: AcaoInstalacao[] = ['REGISTRAR_CHEGADA', 'REGISTRAR_TESTES', 'ATIVAR_ENCERRAR', 'ABRIR_PENDENCIA', 'RESOLVER_PENDENCIA']

function validarTestes(d: Record<string, unknown>) {
  const num = (v: unknown, min: number, max: number, nome: string) => {
    if (v === undefined || v === null || v === '') return null
    const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'))
    if (!Number.isFinite(n) || n < min || n > max) throw new ErroInstalacao(400, `${nome} fora do intervalo aceito (${min} a ${max}).`)
    return n
  }
  const resultado = d.resultado === 'REPROVADO' ? 'REPROVADO' : d.resultado === 'APROVADO' ? 'APROVADO' : null
  if (!resultado) throw new ErroInstalacao(400, 'Informe o resultado dos testes (aprovado ou reprovado).')
  const checklist = Array.isArray(d.checklist) ? d.checklist.slice(0, 12).map(x => ({ item: limpa((x as { item?: unknown })?.item, 60), ok: (x as { ok?: unknown })?.ok === true })).filter(x => x.item) : []
  const potenciaDbm = num(d.potenciaDbm, -60, 10, 'Potência óptica (dBm)')
  const downMbps = num(d.downMbps, 0, 100000, 'Download (Mbps)')
  const upMbps = num(d.upMbps, 0, 100000, 'Upload (Mbps)')
  if (resultado === 'APROVADO' && potenciaDbm === null && downMbps === null && !checklist.length) throw new ErroInstalacao(400, 'Para aprovar, informe ao menos a potência, a velocidade ou o checklist.')
  return { resultado, potenciaDbm, downMbps, upMbps, checklist, observacao: limpa(d.observacao, 300) || null }
}

/**
 * Executa uma acao operacional. TODA validacao e' do servidor: a acao precisa estar entre as permitidas para este
 * usuario neste momento (a mesma derivacao que alimenta a tela) e a versao precisa ser a que a tela viu (409 se mudou).
 */
export async function executarAcao(chamadoId: string, u: UsuarioCtx, pedido: PedidoAcao): Promise<GrafoInstalacao> {
  if (!ACOES_DESTE_ENDPOINT.includes(pedido.acao)) throw new ErroInstalacao(400, 'Ação não disponível neste endpoint.')
  const g = await carregarGrafo(chamadoId, u)
  if (!g) throw new ErroInstalacao(404, 'Instalação não encontrada.')
  const dados = pedido.dados ?? {}
  const noEtapa = g.etapas.find(e => e.acoes.includes(pedido.acao))
  const noPend = g.pendencias.find(p => p.pendenciaId === dados.pendenciaId && p.acoes.includes('RESOLVER_PENDENCIA'))
  if (pedido.acao === 'RESOLVER_PENDENCIA' ? !noPend : !noEtapa) throw new ErroInstalacao(403, 'Esta ação não está disponível agora para o seu perfil ou para o estado atual da instalação.', g)
  if (pedido.versao !== g.versao) throw new ErroInstalacao(409, 'A instalação foi atualizada por outra pessoa. Confira a tela e tente de novo.', g)

  const em = new Date()
  await prisma.$transaction(async tx => {
    // trava otimista: so avanca se ninguem mudou a instalacao desde que a tela a leu
    const ok = await tx.instalacao.updateMany({ where: { id: g.instalacaoId, versao: g.versao }, data: { versao: { increment: 1 } } })
    if (ok.count !== 1) throw new ErroInstalacao(409, 'A instalação foi atualizada por outra pessoa. Confira a tela e tente de novo.')
    const ev = (tipo: TipoEvento, etapa: ChaveEtapa | null, d?: Prisma.InputJsonValue) =>
      tx.instalacaoEvento.create({ data: { instalacaoId: g.instalacaoId, tipo, etapa, em, atorId: u.id, atorNome: u.nome, dados: d } })

    switch (pedido.acao) {
      case 'REGISTRAR_CHEGADA': await ev('CHEGADA', 'NO_LOCAL', { observacao: limpa(dados.observacao, 200) || null }); break
      case 'REGISTRAR_TESTES': {
        const t = validarTestes(dados)
        await ev('TESTES', 'TESTES', t as unknown as Prisma.InputJsonValue)
        if (t.resultado === 'REPROVADO' && !g.pendencias.some(p => !p.resolvida && p.tipo === 'TESTE_REPROVADO')) {
          const p = await tx.instalacaoPendencia.create({ data: { instalacaoId: g.instalacaoId, tipo: 'TESTE_REPROVADO', etapa: 'TESTES', motivo: t.observacao ?? 'Testes reprovados: refazer após o ajuste.', responsavel: g.cabecalho.equipe, abertaEm: em, abertaPor: u.nome } })
          await ev('PENDENCIA_ABERTA', 'TESTES', { pendenciaId: p.id, tipo: 'TESTE_REPROVADO', rotulo: ROTULO_PENDENCIA.TESTE_REPROVADO })
        }
        break
      }
      case 'ATIVAR_ENCERRAR': await ev('ATIVACAO', 'ATIVACAO', { observacao: limpa(dados.observacao, 300) || null }); break
      case 'ABRIR_PENDENCIA': {
        const tipo = TIPOS_PENDENCIA.find(x => x === dados.tipo)
        const motivo = limpa(dados.motivo, 300)
        if (!tipo) throw new ErroInstalacao(400, 'Escolha o tipo da pendência.')
        if (motivo.length < 3) throw new ErroInstalacao(400, 'Descreva o motivo da pendência.')
        if (g.pendencias.some(p => !p.resolvida && p.tipo === tipo)) throw new ErroInstalacao(409, 'Já existe uma pendência aberta desse tipo.', g)
        const etapa = (g.etapaAtual ?? noEtapa!.chave) as ChaveEtapa // a etapa vem do servidor, nunca do cliente
        const p = await tx.instalacaoPendencia.create({ data: { instalacaoId: g.instalacaoId, tipo, etapa, motivo, responsavel: limpa(dados.responsavel, 80) || u.nome, abertaEm: em, abertaPor: u.nome } })
        await ev('PENDENCIA_ABERTA', etapa, { pendenciaId: p.id, tipo, rotulo: ROTULO_PENDENCIA[tipo], motivo })
        break
      }
      case 'RESOLVER_PENDENCIA': {
        const resolucao = limpa(dados.resolucao, 300)
        if (resolucao.length < 3) throw new ErroInstalacao(400, 'Descreva como a pendência foi resolvida.')
        await tx.instalacaoPendencia.update({ where: { id: noPend!.pendenciaId! }, data: { resolvidaEm: em, resolvidaPor: u.nome, resolucao } })
        await ev('PENDENCIA_RESOLVIDA', noPend!.etapa, { pendenciaId: noPend!.pendenciaId, tipo: noPend!.tipo, rotulo: noPend!.rotulo, resolucao })
        break
      }
    }
  })

  await registrarLog({ usuarioId: u.id, acao: `INSTALACAO_${pedido.acao}`, entidade: 'chamado', entidadeId: chamadoId, detalhes: `Instalação ${g.cabecalho.codigo}: ${pedido.acao}` })
  const novo = await carregarGrafo(chamadoId, u)
  if (!novo) throw new ErroInstalacao(404, 'Instalação não encontrada.')
  return novo
}

export const ETAPAS_ORDEM = ORDEM

// ------------------------------------------------------------------------------------------ ganchos nas rotas existentes
const fmtData = (d: Date | null | undefined) => (d ? d.toLocaleString('pt-BR', { timeZone: 'America/Fortaleza', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : null)
const nomeDaEquipe = async (id: string | null | undefined) => (id ? (await prisma.equipe.findUnique({ where: { id }, select: { nome: true } }))?.nome ?? null : null)

async function gravarEventos(instalacaoId: string, itens: { tipo: TipoEvento; etapa?: ChaveEtapa; ator: string | null; dados?: Prisma.InputJsonValue; em?: Date }[]) {
  if (!itens.length) return
  await prisma.$transaction([
    prisma.instalacaoEvento.createMany({ data: itens.map(i => ({ instalacaoId, tipo: i.tipo, etapa: i.etapa ?? null, em: i.em ?? new Date(), atorNome: i.ator, dados: i.dados })) }),
    prisma.instalacao.update({ where: { id: instalacaoId }, data: { versao: { increment: 1 } } }),
  ])
}

/**
 * Chamada logo depois de o NOC abrir um chamado: cria o acompanhamento (so para o tipo INSTALACAO), registra a abertura e,
 * se ja nasceu com equipe e/ou data, o historico delas. Melhor esforco: nunca derruba a abertura do chamado.
 */
export async function abrirAcompanhamento(c: { id: string; tipo: string; dataAbertura: Date; equipeId: string | null; dataAgendada: Date | null }, ator: string | null): Promise<void> {
  try {
    if (c.tipo !== 'INSTALACAO') return
    const inst = await garantirInstalacao(prisma, c, ator)
    if (!inst) return
    const jaTem = await prisma.instalacaoEvento.count({ where: { instalacaoId: inst.id, tipo: { in: ['EQUIPE_DEFINIDA', 'AGENDADO'] } } })
    if (jaTem) return
    const itens: Parameters<typeof gravarEventos>[1] = []
    if (c.equipeId) itens.push({ tipo: 'EQUIPE_DEFINIDA', etapa: 'EQUIPE', ator, dados: { para: await nomeDaEquipe(c.equipeId) } })
    if (c.dataAgendada) itens.push({ tipo: 'AGENDADO', etapa: 'AGENDADO', ator, dados: { para: fmtData(c.dataAgendada) } })
    await gravarEventos(inst.id, itens)
  } catch (erro) {
    console.error('[instalacoes] falha ao abrir acompanhamento', erro)
  }
}

/** Depois de um PATCH do chamado (agendar, trocar equipe, deslocamento, inicio, fim, cancelamento): grava quem fez o que. */
export async function registrarMudancasDoChamado(
  c: { id: string; tipo: string; dataAbertura: Date; equipeId: string | null; dataAgendada: Date | null },
  antes: { equipeId: string | null; dataAgendada: Date | null; equipeNome: string | null } | null,
  pedido: { status?: string; equipeId?: string; dataAgendada?: string | Date; clienteAusente?: boolean; fechadoAdmin?: boolean },
  ator: string | null,
): Promise<void> {
  try {
    if (c.tipo !== 'INSTALACAO') return
    const inst = await garantirInstalacao(prisma, c, ator)
    if (!inst) return
    const itens: Parameters<typeof gravarEventos>[1] = []
    if (pedido.dataAgendada) {
      itens.push({ tipo: antes?.dataAgendada ? 'REAGENDADO' : 'AGENDADO', etapa: 'AGENDADO', ator, dados: { de: fmtData(antes?.dataAgendada), para: fmtData(c.dataAgendada) } })
    }
    if (pedido.equipeId && pedido.equipeId !== antes?.equipeId) {
      itens.push({ tipo: antes?.equipeId ? 'EQUIPE_ALTERADA' : 'EQUIPE_DEFINIDA', etapa: 'EQUIPE', ator, dados: { de: antes?.equipeNome ?? null, para: await nomeDaEquipe(pedido.equipeId) } })
    }
    if (pedido.status === 'ABERTO' && !pedido.clienteAusente) itens.push({ tipo: 'A_CAMINHO', etapa: 'A_CAMINHO', ator })
    if (pedido.status === 'EM_ANDAMENTO') itens.push({ tipo: 'INICIADA', etapa: 'INICIADA', ator })
    if (pedido.status === 'FINALIZADO') itens.push({ tipo: 'FINALIZADA', etapa: 'CONCLUIDA', ator, dados: { encerradoPelaGestao: pedido.fechadoAdmin === true } })
    if (pedido.status === 'CANCELADO') itens.push({ tipo: 'CANCELADA', ator })
    await gravarEventos(inst.id, itens)
  } catch (erro) {
    console.error('[instalacoes] falha ao registrar mudancas do chamado', erro)
  }
}
