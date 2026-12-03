import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { auth } from '@/lib/auth'
import { z } from 'zod'
import { ativarChamadosAgendados } from '@/lib/ativarAgendados'
import { notificarACaminho } from '@/lib/telegram'
import { enviarWhatsApp } from '@/lib/whatsapp'
import { aplicarFiltrosListagem } from '@/lib/filtroChamados'
import { abrirAcompanhamento } from '@/lib/instalacoes/servico'

const createSchema = z.object({
  cliente:    z.string().min(1),
  endereco:   z.string().min(1),
  cidade:     z.string().min(1),
  telefone:   z.string().optional(),
  tipo:       z.enum(['INSTALACAO', 'MANUTENCAO', 'RETIRADA', 'SUPORTE', 'COBRANCA']),
  observacao: z.string().optional(),
  equipeId:   z.string().optional(),
  subCategoria: z.string().optional(),
  materiais:  z.array(z.object({
    itemId:     z.string(),
    quantidade: z.number().min(0.01),
  })).optional(),
})

export async function GET(request: NextRequest) {
  const session = await auth()
  if (!session) return NextResponse.json({ error: 'Nao autorizado' }, { status: 401 })

  await ativarChamadosAgendados()
  const { searchParams } = new URL(request.url)
  const status         = searchParams.get('status')         || undefined
  const equipeId       = searchParams.get('equipeId')       || undefined
  const reincidente    = searchParams.get('reincidente')    || undefined
  const statusRechamada = searchParams.get('statusRechamada') || undefined
  const feedbackEnviado = searchParams.get('feedbackEnviado') || undefined
  const eace           = searchParams.get('eace')            || undefined
  const dataInicio     = searchParams.get('dataInicio')     || undefined
  const dataFim        = searchParams.get('dataFim')        || undefined
  const page     = parseInt(searchParams.get('page')  || '1')
  const limit    = Math.min(parseInt(searchParams.get('limit') || '20') || 20, 200)
  const skip     = (page - 1) * limit

  const role      = (session.user as any)?.role
  const usuarioId = (session.user as any)?.id

  const where: any = {}
  if (status) {
    const STATUS_VALIDOS = ['AGENDADO', 'ABERTO', 'EM_ANDAMENTO', 'FINALIZADO', 'CANCELADO']
    const lista = status.split(',').map(s => s.trim()).filter(s => STATUS_VALIDOS.includes(s))
    if (lista.length === 1) where.status = lista[0]
    else if (lista.length > 1) where.status = { in: lista }
    else where.status = status
  }
  if (equipeId)     where.equipeId     = equipeId
  if (reincidente === 'true') where.reincidente = true
  if (statusRechamada && ['POSSIVEL', 'CONFIRMADA', 'DESCARTADA'].includes(statusRechamada)) {
    // Chamados reincidentes de antes desta regra nao tem statusRechamada -
    // continuam aparecendo como possiveis rechamadas ate o supervisor decidir.
    where.AND = [
      ...(where.AND ?? []),
      statusRechamada === 'POSSIVEL'
        ? { OR: [{ statusRechamada: 'POSSIVEL' }, { statusRechamada: null, reincidente: true }] }
        : { statusRechamada },
    ]
  }
  if (feedbackEnviado === 'true') where.feedbackEnviado = true
  if (eace === 'true') where.eace = true
  // eace=false, tipo, cidade e search (Central de Chamados)
  aplicarFiltrosListagem(where, searchParams)
  if (dataInicio || dataFim) {
    where.dataAbertura = {}
    if (dataInicio) where.dataAbertura.gte = new Date(`${dataInicio}T00:00:00`)
    if (dataFim) where.dataAbertura.lte = new Date(`${dataFim}T23:59:59`)
  }

  if (searchParams.get('excluirFechadoAdmin') === 'true') where.fechadoAdmin = { not: true }
  // TECNICO - filtrar apenas chamados da sua equipe
  if (role === 'TECNICO') {
    const funcionario = await prisma.funcionario.findUnique({
      where: { usuarioId },
      select: { equipeId: true },
    })

    if (funcionario?.equipeId) {
      where.equipeId = funcionario.equipeId
    } else {
      // Tecnico sem equipe vinculada - retorna vazio
      return NextResponse.json({ data: [], total: 0, page, limit, totalPages: 0 })
    }
  }

  const [chamados, total] = await Promise.all([
    prisma.chamado.findMany({
      where,
      include: {
        equipe: { include: { funcionarios: true } },
        materiaisReservados: { include: { item: true } },
        materiaisUtilizados: { include: { item: true } },
        diagnosticos: { where: { fase: 'REMOTO' }, orderBy: { iniciadoEm: 'desc' }, take: 1, include: { testes: true } },
        // Tecnico ve so as estrelas; o restante (resolvido, comentario) e' da
        // gestao. IPs e navegador ficam so em /api/tickets/[id]/avaliacao.
        avaliacao: {
          select: role === 'TECNICO'
            ? { nota: true, respondidoEm: true }
            : { nota: true, problemaResolvido: true, comentario: true, canal: true, respondidoEm: true, statusAnalise: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
    }),
    prisma.chamado.count({ where }),
  ])

  return NextResponse.json({
    data: chamados,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  })
}

export async function POST(request: NextRequest) {
  const session = await auth()
  if (!session) return NextResponse.json({ error: 'Nao autorizado' }, { status: 401 })

  const body   = await request.json()
  const parsed = createSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  const { materiais, ...chamadoData } = parsed.data

  const chamado = await prisma.$transaction(async (tx) => {
    const novoChamado = await tx.chamado.create({ data: chamadoData })

    if (materiais && materiais.length > 0) {
      await tx.materialReservado.createMany({
        data: materiais.map(m => ({
          chamadoId:  novoChamado.id,
          itemId:     m.itemId,
          quantidade: m.quantidade,
        })),
      })

      await tx.movimentacao.createMany({
        data: materiais.map(m => ({
          itemId:     m.itemId,
          tipo:       'RESERVA' as any,
          quantidade: m.quantidade,
          chamadoId:  novoChamado.id,
          motivo:     `Reserva para chamado ${novoChamado.id}`,
        })),
      })
    }

    return novoChamado
  })

  // Central de Instalacoes: o acompanhamento nasce com o chamado (so tipo INSTALACAO; melhor esforco).
  await abrirAcompanhamento(chamado, (session.user as any)?.name ?? null)

  return NextResponse.json(chamado, { status: 201 })
}