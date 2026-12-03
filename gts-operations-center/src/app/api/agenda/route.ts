
import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { auth } from '@/lib/auth'
import { z } from 'zod'
import { notificarNovoChamado } from '@/lib/telegram'
import { abrirAcompanhamento, registrarEventoInstalacao } from '@/lib/instalacoes/servico'
import { ativarChamadosAgendados } from '@/lib/ativarAgendados'
import { detectarReincidencia, calcularInicioSla } from '@/lib/sla'
import { extrairCoordenadasDeLinkMaps } from '@/lib/googleMaps'

const createSchema = z.object({
  cliente:      z.string().min(1),
  telefone:     z.string().optional(),
  cep:          z.string().min(1),
  endereco:     z.string().min(1),
  numero:       z.string().min(1),
  complemento:  z.string().optional(),
  condominio:   z.string().optional(),
  bloco:        z.string().optional(),
  apartamento:  z.string().optional(),
  bairro:       z.string().min(1),
  cidade:       z.string().min(1),
  uf:           z.string().optional(),
  tipo:         z.enum(['INSTALACAO', 'MANUTENCAO', 'RETIRADA', 'SUPORTE', 'COBRANCA']),
  observacao:   z.string().optional(),
  subCategoria: z.string().optional(),
  equipeId:     z.string().min(1, 'Equipe obrigatoria'),
  prioridade:   z.enum(['NORMAL', 'URGENTE', 'CRITICO']).default('NORMAL'),
  dataAgendada: z.string().optional(),
  horaAgendada: z.string().optional(),
  materiais:    z.array(z.object({
    itemId:     z.string(),
    quantidade: z.number().min(0.01),
  })).optional(),
  // Chamados EACE (escolas) - mesmo fluxo, campos extras opcionais.
  eace:              z.boolean().optional(),
  escolaResponsavel: z.string().optional(),
  escolaCodigoInep:  z.string().optional(),
  localizacaoLink:   z.string().optional(),
  // Cadastro de cliente (IXC) selecionado no autocomplete do despacho, se
  // houver - permite depois cruzar o chamado com plano/status/diagnostico.
  clienteId:         z.string().optional(),
})

export async function GET() {
  const session = await auth()
  if (!session) return NextResponse.json([], { status: 401 })

  await ativarChamadosAgendados()

  // Inclui AGENDADO tambem - operador/admin precisa poder ver e corrigir o
  // tipo de um chamado agendado antes da equipe iniciar, nao so os abertos.
  const chamados = await prisma.chamado.findMany({
    where: { status: { in: ['ABERTO', 'EM_ANDAMENTO', 'AGENDADO'] } },
    include: {
      equipe: { include: { funcionarios: true, veiculo: true } },
      materiaisReservados: { include: { item: true } },
      diagnosticos: { where: { fase: 'REMOTO' }, orderBy: { iniciadoEm: 'desc' }, take: 1, include: { testes: true } },
    },
    orderBy: { createdAt: 'desc' },
  })

  return NextResponse.json(chamados)
}
const EMAILS_AUTORIZADOS_AGENDAR = ['kawan@gtsnet.com.br', 'melke@gtsnet.com.br']

export async function POST(request: NextRequest) {
  const session = await auth()
  if (!session) return NextResponse.json({ error: 'Nao autorizado' }, { status: 401 })

  const usuarioEmail = (session.user as any)?.email?.toLowerCase()
  const usuarioRole  = (session.user as any)?.role

  const body = await request.json()
  const parsed = createSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  const { materiais, prioridade, dataAgendada, horaAgendada, ...chamadoData } = parsed.data

  const agora = new Date()
  const HORA_LIMITE_PLANTAO = 18 // apos esse horario, solicitacao vira agenda automatica
  const INICIO_PLANTAO_ALMOCO = 12 // plantao do almoco: 12h as 14h
  const FIM_PLANTAO_ALMOCO = 14

  // Verifica se e um agendamento para data futura
  let dataAgendadaCompleta: Date | null = null
  let origemAgendamentoAutomatico: 'apos18h' | 'almoco' | null = null

  if (dataAgendada) {
    const horario = horaAgendada || '08:00'
    dataAgendadaCompleta = new Date(`${dataAgendada}T${horario}:00`)

    const ehFuturo = dataAgendadaCompleta.getTime() > agora.getTime() + 60000 // margem de 1 min

    if (ehFuturo) {
      const podeAgendar = EMAILS_AUTORIZADOS_AGENDAR.includes(usuarioEmail) || usuarioRole === 'OPERADOR' || usuarioRole === 'ADMIN'
      if (!podeAgendar) {
        return NextResponse.json(
          { error: 'Apenas Kawan, Melke ou usuarios Operador podem agendar chamados para datas futuras' },
          { status: 403 }
        )
      }
    }
  } else if (agora.getHours() >= HORA_LIMITE_PLANTAO) {
    // Plantao (ate as 21h): solicitacao sem data explicita apos as 18h cai
    // automaticamente para a agenda do dia seguinte, 07:30, sem exigir a
    // permissao de agendamento manual (regra do sistema, nao escolha do
    // usuario). A equipe ja definida no despacho recebe o chamado nesse
    // horario, e o resumo do dia e enviado ao Telegram as 21h.
    // Excecao: nao ha expediente aos domingos, entao se o "dia seguinte"
    // cair num domingo (ex: sabado apos as 18h), acumula para segunda-feira.
    const proximoDiaUtil = new Date(agora)
    proximoDiaUtil.setDate(proximoDiaUtil.getDate() + 1)
    if (proximoDiaUtil.getDay() === 0) proximoDiaUtil.setDate(proximoDiaUtil.getDate() + 1)
    dataAgendadaCompleta = new Date(proximoDiaUtil.getFullYear(), proximoDiaUtil.getMonth(), proximoDiaUtil.getDate(), 7, 30, 0)
    origemAgendamentoAutomatico = 'apos18h'
  } else if (agora.getHours() >= INICIO_PLANTAO_ALMOCO && agora.getHours() < FIM_PLANTAO_ALMOCO) {
    // Plantao do almoco (12h as 14h): a equipe titular esta em horario de
    // almoco, entao o chamado aberto sem data explicita fica retido e cai
    // automaticamente para o dia corrente as 14h, quando a equipe volta.
    dataAgendadaCompleta = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate(), FIM_PLANTAO_ALMOCO, 0, 0)
    origemAgendamentoAutomatico = 'almoco'
  }

  const observacaoFinal = [
    `[${prioridade}]`,
    chamadoData.observacao || '',
  ].filter(Boolean).join(' — ')

  const dataAbertura = agora
  const { reincidente, chamadoOrigemReincidenciaId, statusRechamada } = await detectarReincidencia({
    cliente: chamadoData.cliente,
    telefone: chamadoData.telefone,
    tipo: chamadoData.tipo,
    dataAbertura,
  })

  // Chamado EACE (escola) - resolve as coordenadas do link colado antes de
  // abrir a transacao (fetch externo nao deve segurar a transacao aberta).
  let coordenadas: { lat: number; lng: number } | null = null
  if (chamadoData.eace && chamadoData.localizacaoLink) {
    coordenadas = await extrairCoordenadasDeLinkMaps(chamadoData.localizacaoLink)
  }

  try {
    const chamado = await prisma.$transaction(async (tx) => {

   const ehAgendamentoFuturo = dataAgendadaCompleta && dataAgendadaCompleta.getTime() > Date.now() + 60000

      const novo = await tx.chamado.create({
        data: {
          cliente:      chamadoData.cliente,
          cep:          chamadoData.cep,
          endereco:     chamadoData.endereco,
          numero:       chamadoData.numero,
          complemento:  chamadoData.complemento,
          condominio:   chamadoData.condominio,
          bloco:        chamadoData.bloco,
          apartamento:  chamadoData.apartamento,
          bairro:       chamadoData.bairro,
          cidade:       chamadoData.cidade,
          uf:           chamadoData.uf,
          telefone:     chamadoData.telefone,
          tipo:         chamadoData.tipo,
          equipeId:     chamadoData.equipeId,
          status:       ehAgendamentoFuturo ? 'AGENDADO' : 'ABERTO',
          observacao:   observacaoFinal,
          dataAbertura,
          dataAgendada: dataAgendadaCompleta ?? undefined,
          agendadoPor:  ehAgendamentoFuturo
            ? (origemAgendamentoAutomatico === 'apos18h' ? 'Plantao (automatico apos 18h)'
              : origemAgendamentoAutomatico === 'almoco' ? 'Plantao (automatico 12h-14h)'
              : ((session.user as any)?.name || usuarioEmail))
            : undefined,
          reincidente,
          chamadoOrigemReincidenciaId,
          statusRechamada,
          inicioSla:    calcularInicioSla(dataAbertura, dataAgendadaCompleta),
          clienteId:         chamadoData.clienteId,
          eace:              chamadoData.eace ?? false,
          escolaResponsavel: chamadoData.escolaResponsavel,
          escolaCodigoInep:  chamadoData.escolaCodigoInep,
          localizacaoLink:   chamadoData.localizacaoLink,
          latitude:          coordenadas?.lat,
          longitude:         coordenadas?.lng,
        },
        include: { equipe: { include: { funcionarios: true } } },
      })

      if (materiais && materiais.length > 0) {
        await tx.materialReservado.createMany({
          data: materiais.map(m => ({
            chamadoId:  novo.id,
            itemId:     m.itemId,
            quantidade: m.quantidade,
          })),
        })
        await tx.movimentacao.createMany({
          data: materiais.map(m => ({
            itemId:     m.itemId,
            tipo:       'RESERVA' as any,
            quantidade: m.quantidade,
            chamadoId:  novo.id,
            operadorId: (session.user as any).id,
            motivo:     `Reserva NOC — chamado ${novo.id}`,
          })),
        })
      }



      return novo
    })

    // Central de Instalacoes: o acompanhamento nasce com o chamado (so tipo INSTALACAO; melhor esforco).
    await abrirAcompanhamento(chamado, ((session.user as any)?.name || usuarioEmail) ?? null)

    // Notificar Telegram — Novo chamado despachado
   if (chamado.status !== 'AGENDADO') {
      notificarNovoChamado({
        cliente:     chamado.cliente,
        endereco:    chamado.endereco,
        numero:      chamado.numero,
        complemento: chamado.complemento,
        condominio:  chamado.condominio,
        bloco:       chamado.bloco,
        apartamento: chamado.apartamento,
        bairro:      chamado.bairro,
        cidade:      chamado.cidade,
        uf:          chamado.uf,
        cep:         chamado.cep,
        tipo:        chamado.tipo,
        equipe:      chamado.equipe?.nome,
        prioridade:  prioridade,
        eace:              chamado.eace,
        escolaResponsavel: chamado.escolaResponsavel,
        escolaCodigoInep:  chamado.escolaCodigoInep,
        latitude:          chamado.latitude,
        longitude:         chamado.longitude,
      }).then(r => { if (chamado.tipo === 'INSTALACAO') return registrarEventoInstalacao(chamado.id, 'EQUIPE_NOTIFICADA', { ator: 'Sistema', etapa: 'NOTIFICADA', dados: { canal: 'Telegram', ok: r?.ok === true } }) }).catch(() => {})
    }
    return NextResponse.json(chamado, { status: 201 })
  } catch (error) {
    console.error('Erro ao criar chamado:', error)
    return NextResponse.json({ error: 'Erro interno ao criar chamado' }, { status: 500 })
  }
}