import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { auth } from '@/lib/auth'
import { registrarMudancasDoChamado } from '@/lib/instalacoes/servico'
import { abaterTermos } from '@/lib/termoEstoque'
import { registrarLog } from '@/lib/auditLog'
import {
  notificarACaminho,
  notificarInicioAtendimento,
  notificarFinalizacao,
  notificarReagendamento,
} from '@/lib/telegram'
import { enviarWhatsApp } from '@/lib/whatsapp'
import { calcularSlaResposta, calcularSlaResolucao, calcularInicioSla, inicioSlaEfetivo } from '@/lib/sla'
import { garantirAvaliacao } from '@/lib/avaliacao'
import { getClientIp } from '@/lib/getClientIp'
import { ACAO_EVIDENCIAS, detalheEvidencias } from '@/lib/relatorioEace'

// Aceita o JSON (string) ou o array de URLs das evidencias.
function listaDeFotos(valor: unknown): string[] {
  if (!valor) return []
  try {
    const v = typeof valor === 'string' ? JSON.parse(valor) : valor
    return Array.isArray(v) ? v.filter((u): u is string => typeof u === 'string' && u.length > 0) : []
  } catch {
    return []
  }
}

export async function GET(
  _: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth()
  if (!session) return NextResponse.json({ error: 'Nao autorizado' }, { status: 401 })

  const { id } = await params

  const chamado = await prisma.chamado.findUnique({
    where: { id },
    include: {
      equipe: { include: { funcionarios: true } },
      materiaisReservados: { include: { item: true } },
      materiaisUtilizados: { include: { item: true } },
      materiaisDevolvidos: { include: { item: true } },
      avaliacao: {
        select: (session.user as any)?.role === 'TECNICO'
          ? { nota: true, respondidoEm: true }
          : { nota: true, problemaResolvido: true, comentario: true, canal: true, respondidoEm: true, statusAnalise: true },
      },
    },
  })

  if (!chamado) return NextResponse.json({ error: 'Chamado nao encontrado' }, { status: 404 })
  return NextResponse.json(chamado)
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth()
  if (!session) return NextResponse.json({ error: 'Nao autorizado' }, { status: 401 })

  const { id } = await params
  const body = await request.json()
  const { status, equipeId, materiaisUtilizados, materiaisDevolvidos, equipamentosUtilizadosIds, relato, fotos, legendasFotos, clienteAusente, dataAgendada, fechadoAdmin, tipo } = body

  const role = (session.user as any)?.role
  if (tipo && role !== 'OPERADOR' && role !== 'ADMIN') {
    return NextResponse.json({ error: 'Apenas o operador pode alterar o tipo do chamado' }, { status: 403 })
  }
  // Tecnico so pode empurrar a data para frente (reagendamento automatico de cliente ausente).
  // Reverter para hoje ou remarcar manualmente e restrito a Admin/Operador.
  if (dataAgendada && role === 'TECNICO') {
    const novaData = new Date(dataAgendada)
    const amanhaMinimo = new Date()
    amanhaMinimo.setHours(0, 0, 0, 0)
    amanhaMinimo.setDate(amanhaMinimo.getDate() + 1)
    const ehReagendamentoValido = clienteAusente === true && novaData.getTime() >= amanhaMinimo.getTime()
    if (!ehReagendamentoValido) {
      return NextResponse.json({ error: 'Apenas Admin ou Operador podem remarcar chamados' }, { status: 403 })
    }
  }

  // Evidencia minima: o tecnico so finaliza com pelo menos 1 foto (enviada agora ou
  // ja salva no chamado). Admin/Operador encerrando pelo painel nao passam por aqui.
  if (status === 'FINALIZADO' && role === 'TECNICO' && fechadoAdmin !== true) {
    const doPayload = listaDeFotos(fotos)
    let total = doPayload.length
    if (total < 1) {
      const salvo = await prisma.chamado.findUnique({ where: { id }, select: { fotos: true } })
      total = listaDeFotos(salvo?.fotos).length
    }
    if (total < 1) {
      return NextResponse.json({ error: 'Adicione pelo menos 1 foto para finalizar o chamado.' }, { status: 400 })
    }
  }

  let antesInstalacao: { equipeId: string | null; dataAgendada: Date | null; equipeNome: string | null } | null = null
  const chamado = await prisma.$transaction(async (tx) => {
    const chamadoAtual = await tx.chamado.findUnique({
      where: { id },
      include: { equipe: true },
    })
    antesInstalacao = chamadoAtual ? { equipeId: chamadoAtual.equipeId, dataAgendada: chamadoAtual.dataAgendada, equipeNome: chamadoAtual.equipe?.nome ?? null } : null

    const dataUpdate: any = {}
    if (status)   dataUpdate.status   = status
    if (equipeId) dataUpdate.equipeId = equipeId
    if (tipo)     dataUpdate.tipo     = tipo
    if (relato)   dataUpdate.relato   = relato
    // Une com as evidencias ja salvas: foto antiga nunca e' apagada por um envio novo.
    if (fotos) {
      const unidas = Array.from(new Set([...listaDeFotos(chamadoAtual?.fotos), ...listaDeFotos(fotos)]))
      dataUpdate.fotos = JSON.stringify(unidas)
    }
    // Observacoes opcionais por foto: so de fotos que existem no chamado, texto curto.
    if (legendasFotos && typeof legendasFotos === 'object' && !Array.isArray(legendasFotos)) {
      const fotosDoChamado = new Set(dataUpdate.fotos ? listaDeFotos(dataUpdate.fotos) : listaDeFotos(chamadoAtual?.fotos))
      const atuais = chamadoAtual?.legendasFotos && typeof chamadoAtual.legendasFotos === 'object' && !Array.isArray(chamadoAtual.legendasFotos)
        ? (chamadoAtual.legendasFotos as Record<string, string>) : {}
      const novas: Record<string, string> = { ...atuais }
      for (const [url, texto] of Object.entries(legendasFotos as Record<string, unknown>)) {
        if (!fotosDoChamado.has(url) || typeof texto !== 'string') continue
        const t = texto.trim().slice(0, 200)
        if (t) novas[url] = t
        else delete novas[url]
      }
      dataUpdate.legendasFotos = novas
    }
    if (clienteAusente !== undefined) dataUpdate.clienteAusente = clienteAusente
    if (fechadoAdmin === true) dataUpdate.fechadoAdmin = true

    if (dataAgendada) {
      dataUpdate.dataAgendada = new Date(dataAgendada)
      dataUpdate.horarioRedisparo = new Date()
      dataUpdate.agendadoPor = (session.user as any)?.name || (session.user as any)?.email
      if (!dataUpdate.status) dataUpdate.status = 'AGENDADO'
      // Reagendado antes de comecar o atendimento: o SLA passa a contar da
      // nova data (mesma regra do agendamento na abertura).
      if (chamadoAtual && !chamadoAtual.dataInicio) {
        dataUpdate.inicioSla = calcularInicioSla(new Date(), dataUpdate.dataAgendada)
      }
    }

    if (status === 'ABERTO' && !clienteAusente) dataUpdate.dataACaminho = new Date()

    if (status === 'EM_ANDAMENTO' && chamadoAtual && !chamadoAtual.dataInicio) {
      dataUpdate.dataInicio = new Date()
      // EACE: o SLA comeca agora, no inicio do atendimento (deslocamento entre cidades nao conta).
      if (chamadoAtual.eace) dataUpdate.inicioSla = dataUpdate.dataInicio
      const { slaRespostaMinutos, dentroSlaResposta } = calcularSlaResposta(
        dataUpdate.inicioSla ?? inicioSlaEfetivo(chamadoAtual) ?? dataUpdate.dataInicio, dataUpdate.dataInicio
      )
      dataUpdate.slaRespostaMinutos = slaRespostaMinutos
      dataUpdate.dentroSlaResposta  = dentroSlaResposta
    }

    if (status === 'FINALIZADO' && chamadoAtual) {
      dataUpdate.dataFim = new Date()
      // EACE finalizado sem passar por "em atendimento" (ex.: encerrado pelo painel): sem tempo de SLA.
      const inicioResolucao = inicioSlaEfetivo({ ...chamadoAtual, dataInicio: chamadoAtual.dataInicio ?? dataUpdate.dataInicio }) ?? dataUpdate.dataFim
      const { slaResolucaoMinutos, dentroSlaResolucao } = calcularSlaResolucao(
        inicioResolucao, dataUpdate.dataFim, dataUpdate.tipo || chamadoAtual.tipo
      )
      dataUpdate.slaResolucaoMinutos = slaResolucaoMinutos
      dataUpdate.dentroSlaResolucao  = dentroSlaResolucao
    }

    const updated = await tx.chamado.update({ where: { id }, data: dataUpdate })

    if (dataAgendada) {
      notificarReagendamento({
        cliente: updated.cliente,
        cidade:  updated.cidade,
        tipo:    updated.tipo,
        equipe:  chamadoAtual?.equipe?.nome,
        novaData: updated.dataAgendada!,
      }).catch(() => {})
    }

    const equipeAlvo = equipeId || chamadoAtual?.equipeId

    if (equipeAlvo) {
      if (clienteAusente) {
        // Cliente ausente: libera a equipe e volta o chamado para a fila, sem notificar "a caminho"
        await tx.equipe.update({
          where: { id: equipeAlvo },
          data: { status: 'AGUARDANDO', horaInicio: null },
        })
      } else {
        if (status === 'ABERTO') {
          await tx.equipe.update({
            where: { id: equipeAlvo },
            data: { status: 'DESLOCAMENTO', horaInicio: new Date() },
          })
          notificarACaminho({
            cliente: updated.cliente,
            cidade:  updated.cidade,
            equipe:  chamadoAtual?.equipe?.nome,
          }).catch(() => {})
          enviarWhatsApp(
            updated.telefone,
            `Ola, ${updated.cliente}! A equipe especializada da GTSNET esta a caminho da sua residencia para realizar o atendimento. Ate ja!`
          ).catch(() => {})
        }

        if (status === 'EM_ANDAMENTO') {
          await tx.equipe.update({
            where: { id: equipeAlvo },
            data: { status: 'ATIVIDADE', horaInicio: new Date() },
          })
          notificarInicioAtendimento({
            cliente: updated.cliente,
            cidade:  updated.cidade,
            tipo:    updated.tipo,
            equipe:  chamadoAtual?.equipe?.nome,
          }).catch(() => {})
        }

        if (status === 'FINALIZADO' || status === 'CANCELADO') {
          await tx.equipe.update({
            where: { id: equipeAlvo },
            data: { status: 'AGUARDANDO', horaInicio: null },
          })
        }
      }
    }

    // Materiais utilizados
    if (status === 'FINALIZADO' && materiaisUtilizados?.length) {
      await tx.materialUtilizado.createMany({
        data: materiaisUtilizados.map((m: any) => ({
          chamadoId:  id,
          itemId:     m.itemId,
          quantidade: m.quantidade,
          observacao: m.observacao || null,
        })),
      })
      // Item controlado por serial: a baixa e so pelo serial escolhido (abaixo),
      // para nao descontar o mesmo equipamento duas vezes.
      const comSerial = new Set((await tx.itemEstoque.findMany({
        where: { id: { in: materiaisUtilizados.map((m: any) => m.itemId) }, controlaSerial: true },
        select: { id: true },
      })).map(i => i.id))
      for (const m of materiaisUtilizados) {
        if (comSerial.has(m.itemId)) continue
        // Desconta do estoque da equipe (o material ja saiu do central quando foi carregado no carro)
        if (equipeAlvo) {
          await tx.estoqueEquipe.upsert({
            where: { equipeId_itemId: { equipeId: equipeAlvo, itemId: m.itemId } },
            update: { quantidade: { decrement: m.quantidade } },
            create: { equipeId: equipeAlvo, itemId: m.itemId, quantidade: -m.quantidade },
          })
        }
        // So aqui o total da empresa realmente diminui - material foi de fato consumido
        await tx.itemEstoque.update({
          where: { id: m.itemId },
          data: {
            quantidadeAtual: { decrement: m.quantidade },
            ultimaMovimento: new Date(),
          },
        })
        await tx.movimentacao.create({
          data: {
            itemId:     m.itemId,
            tipo:       'SAIDA',
            quantidade: m.quantidade,
            chamadoId:  id,
            operadorId: (session.user as any).id,
            motivo:     `Utilizado no chamado (baixa do estoque da equipe)`,
          },
        })
        if (equipeAlvo) {
          await abaterTermos(tx, { equipeId: equipeAlvo, itemId: m.itemId, quantidade: m.quantidade, tipo: 'USO', chamadoId: id, usuarioNome: (session.user as any)?.name || (session.user as any)?.email || 'desconhecido' })
        }
      }
    }

    // Equipamentos com MAC utilizados - mesma baixa dupla (equipe + geral) dos
    // materiais acima, so que por unidade rastreada em vez de quantidade.
    if (status === 'FINALIZADO' && equipamentosUtilizadosIds?.length) {
      // So unidades que estao num carro (as do estoque central nao tem equipe).
      const unidades = await tx.unidadeEquipamento.findMany({
        where: { id: { in: equipamentosUtilizadosIds }, status: 'EM_ESTOQUE', equipeId: { not: null } },
      })
      for (const u of unidades) {
        if (!u.equipeId) continue
        await tx.unidadeEquipamento.update({
          where: { id: u.id },
          data: {
            status:    'UTILIZADA',
            chamadoId: id,
            usadoPor:  (session.user as any)?.name || (session.user as any)?.email,
            usadoEm:   new Date(),
          },
        })
        await tx.estoqueEquipe.upsert({
          where: { equipeId_itemId: { equipeId: u.equipeId, itemId: u.itemId } },
          update: { quantidade: { decrement: 1 } },
          create: { equipeId: u.equipeId, itemId: u.itemId, quantidade: -1 },
        })
        // So aqui o total da empresa realmente diminui - equipamento foi de fato consumido
        await tx.itemEstoque.update({
          where: { id: u.itemId },
          data: {
            quantidadeAtual: { decrement: 1 },
            ultimaMovimento: new Date(),
          },
        })
        await tx.movimentacao.create({
          data: {
            itemId:     u.itemId,
            tipo:       'SAIDA',
            quantidade: 1,
            chamadoId:  id,
            operadorId: (session.user as any).id,
            motivo:     `Equipamento ${u.macAddress} utilizado no chamado (baixa do estoque da equipe)`,
          },
        })
        await abaterTermos(tx, { equipeId: u.equipeId, itemId: u.itemId, quantidade: 1, tipo: 'USO', chamadoId: id, detalhe: `Serial ${u.macAddress}`, usuarioNome: (session.user as any)?.name || (session.user as any)?.email || 'desconhecido' })
      }
    }

    // Materiais devolvidos
    if (status === 'FINALIZADO' && materiaisDevolvidos?.length) {
      await tx.materialDevolvido.createMany({
        data: materiaisDevolvidos.map((m: any) => ({
          chamadoId:  id,
          itemId:     m.itemId,
          quantidade: m.quantidade,
          observacao: m.observacao || null,
        })),
      })
    }

    return updated
  })

  // Central de Instalacoes: registra no historico quem agendou, trocou a equipe, saiu a caminho, iniciou, finalizou ou cancelou
  // (so tipo INSTALACAO; melhor esforco: nunca derruba a atualizacao do chamado).
  await registrarMudancasDoChamado(chamado, antesInstalacao, { status, equipeId, dataAgendada, clienteAusente, fechadoAdmin }, ((session.user as any)?.name || (session.user as any)?.email) ?? null)

  // Avaliacao do cliente nasce na finalizacao - o tecnico mostra o QR code
  // na hora e o job de feedback manda o mesmo link por WhatsApp. O IP de quem
  // finalizou fica guardado para a auditoria comparar com o IP de quem avaliou.
  let avaliacaoToken: string | null = null
  if (status === 'FINALIZADO') {
    try {
      const avaliacao = await garantirAvaliacao(id, getClientIp(request))
      avaliacaoToken = avaliacao.token
    } catch (err) {
      console.error('Erro ao criar avaliacao do chamado:', err)
    }
  }

  // Notificar finalizacao com fotos e tecnico - NUNCA quando encerrado diretamente pelo admin
  if (status === 'FINALIZADO' && !fechadoAdmin) {
    try {
      const chamadoCompleto = await prisma.chamado.findUnique({
        where: { id },
        include: {
          equipe: true,
          materiaisUtilizados: { include: { item: true } },
        },
      })

      // Calcular tempo de atendimento
      let tempoMinutos = 0
      if (chamadoCompleto?.dataInicio && chamadoCompleto?.dataFim) {
        tempoMinutos = Math.round(
          (new Date(chamadoCompleto.dataFim).getTime() - new Date(chamadoCompleto.dataInicio).getTime()) / 60000
        )
      }

      // Parsear fotos
      let fotosArray: string[] = []
      if (fotos) {
        try {
          fotosArray = typeof fotos === 'string' ? JSON.parse(fotos) : fotos
        } catch {
          fotosArray = []
        }
      }

      // Se o tecnico rodou um Diagnostico Tecnico nessa OS, manda o
      // resultado completo (classificacao, metricas, recomendacoes,
      // antes/depois) junto na mesma mensagem de fechamento. So considera
      // ANTES/DEPOIS (diagnostico de campo do tecnico) - nunca um REMOTO do
      // NOC, que e uma trilha separada sem os campos de fechamento abaixo.
      const ultimoDiagnostico = await prisma.diagnostico.findFirst({
        where: { chamadoId: id, status: 'CONCLUIDO', fase: { in: ['ANTES', 'DEPOIS'] } },
        orderBy: { createdAt: 'desc' },
        include: { diagnosticoAnterior: true },
      })

      notificarFinalizacao({
        cliente:  chamadoCompleto?.cliente || '',
        cidade:   chamadoCompleto?.cidade  || '',
        tipo:     chamadoCompleto?.tipo    || '',
        equipe:   chamadoCompleto?.equipe?.nome,
        tecnico:  (session.user as any)?.name,
        relato:   relato || undefined,
        tempoMinutos,
        fotos:    fotosArray,
        materiaisUtilizados: chamadoCompleto?.materiaisUtilizados?.map((m: any) => ({
          descricao:  m.item.descricao,
          quantidade: m.quantidade,
          unidade:    m.item.unidade,
        })) || [],
        diagnostico: ultimoDiagnostico ? {
          fase: ultimoDiagnostico.fase as 'ANTES' | 'DEPOIS',
          classificacao: ultimoDiagnostico.classificacao as any,
          origemProvavel: ultimoDiagnostico.origemProvavel as any,
          recomendacoes: ultimoDiagnostico.recomendacoes as any,
          resumo: ultimoDiagnostico.resumo as any,
          problemaEncontrado: ultimoDiagnostico.problemaEncontrado,
          acaoRealizada: ultimoDiagnostico.acaoRealizada,
          resultadoFinal: ultimoDiagnostico.resultadoFinal,
          resumoAnterior: ultimoDiagnostico.diagnosticoAnterior?.resumo as any,
        } : undefined,
      }).then(r => {
        // Resultado das fotos de evidencia no grupo: e' o que o relatorio EACE usa para dizer "enviadas".
        if (r.evidencias) {
          registrarLog({ usuarioId: (session.user as any)?.id, acao: ACAO_EVIDENCIAS, entidade: 'Chamado', entidadeId: id, detalhes: detalheEvidencias(r.evidencias.enviadas, r.evidencias.total) }).catch(() => {})
        }
        if (!r.ok) {
          console.error('[Telegram] finalizacao do chamado', id, 'nao foi enviada:', r.erro)
          registrarLog({ usuarioId: (session.user as any)?.id, acao: 'TELEGRAM_FALHA', entidade: 'Chamado', entidadeId: id, detalhes: `Aviso de finalização não enviado ao Telegram: ${r.erro ?? 'motivo desconhecido'}`.slice(0, 300) }).catch(() => {})
        }
      }).catch(err => {
        console.error('[Telegram] erro ao montar/enviar a finalizacao do chamado', id, String(err?.message ?? err).slice(0, 200))
        registrarLog({ usuarioId: (session.user as any)?.id, acao: 'TELEGRAM_FALHA', entidade: 'Chamado', entidadeId: id, detalhes: `Erro ao enviar a finalização ao Telegram: ${String(err?.message ?? err)}`.slice(0, 300) }).catch(() => {})
      })
    } catch (err) {
      console.error('Erro ao notificar finalizacao:', err)
    }
  }

  return NextResponse.json({ ...chamado, avaliacaoToken })
}