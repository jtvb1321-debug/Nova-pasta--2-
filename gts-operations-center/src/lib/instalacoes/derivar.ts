// Central de Instalacoes: DERIVACAO do estado das 12 etapas. Funcao PURA (sem banco, sem relogio global): recebe o chamado,
// os eventos e as pendencias e devolve o grafo que a tela desenha. Nada aqui grava; o que nao tem comprovacao fica
// "Nao registrado" (nunca e' inventado) e nao conta no progresso.

import { ETAPAS, ETAPA_POR_CHAVE, idEtapa } from './etapas'
import {
  PENDENCIA_PAUSA, ROTULO_PENDENCIA,
  type AcaoInstalacao, type ArestaGrafo, type ChaveEtapa, type EvidenciaNo, type GrafoInstalacao, type HistoricoNo,
  type NoEtapa, type NoPendencia, type StatusEtapa, type TipoPendencia,
} from './tipos'

export interface EntradaChamado {
  id: string
  cliente: string
  endereco: string
  numero: string | null
  bairro: string | null
  cidade: string
  status: 'AGENDADO' | 'ABERTO' | 'EM_ANDAMENTO' | 'FINALIZADO' | 'CANCELADO'
  equipeId: string | null
  equipeNome: string | null
  tecnicos: string[]
  clienteId: string | null
  dataAbertura: Date
  dataAgendada: Date | null
  agendadoPor: string | null
  dataACaminho: Date | null
  dataInicio: Date | null
  dataFim: Date | null
  clienteAusente: boolean
  fechadoAdmin: boolean
  relato: string | null
  fotos: string[]
  updatedAt: Date
}
export interface EntradaEvento { id: string; tipo: string; etapa: string | null; em: Date; atorNome: string | null; dados: Record<string, unknown> | null }
export interface EntradaPendencia {
  id: string; tipo: string; etapa: string; motivo: string; responsavel: string | null; abertaEm: Date; abertaPor: string | null
  resolvidaEm: Date | null; resolvidaPor: string | null; resolucao: string | null
}
export interface EntradaGrafo {
  /** criadaEm: quando o acompanhamento nasceu (para reconhecer instalacoes HISTORICAS, finalizadas antes de ele existir). */
  instalacao: { id: string; vendaId: string | null; versao: number; criadaEm?: Date }
  chamado: EntradaChamado
  venda: { data: Date; vendedorNome: string | null; planoVendido: string; clienteId: string | null } | null
  eventos: EntradaEvento[]
  pendencias: EntradaPendencia[]
  sla: { limiteMin: number | null; decorridoMin: number | null; estourado: boolean | null; dentro: boolean | null } | null
  usuario: { role: string; equipeId: string | null }
}

const NOC = ['ADMIN', 'GESTOR', 'OPERADOR']
const minutosEntre = (a: Date, b: Date) => Math.max(0, Math.floor((b.getTime() - a.getTime()) / 60000))
const iso = (d: Date | null) => (d ? d.toISOString() : null)
const fmt = (d: Date) => d.toLocaleString('pt-BR', { timeZone: 'America/Fortaleza', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const txt = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)

interface Ev { ok: boolean; em: Date | null; por: string | null }
const SEM: Ev = { ok: false, em: null, por: null }

const EVENTOS_DA_ETAPA: Record<ChaveEtapa, string[]> = {
  VENDA: [], CADASTRO: [], LIBERADO: ['CHAMADO_ABERTO'], AGENDADO: ['AGENDADO', 'REAGENDADO'], EQUIPE: ['EQUIPE_DEFINIDA', 'EQUIPE_ALTERADA'],
  NOTIFICADA: ['EQUIPE_NOTIFICADA'], A_CAMINHO: ['A_CAMINHO'], NO_LOCAL: ['CHEGADA'], INICIADA: ['INICIADA'], TESTES: ['TESTES'],
  CONCLUIDA: ['FINALIZADA'], ATIVACAO: ['ATIVACAO'],
}

const ROTULO_STATUS: Record<StatusEtapa, string> = {
  CONCLUIDO: 'Concluído', ATUAL: 'Etapa atual', PENDENTE: 'Etapa futura', ATRASADO: 'Atrasado', BLOQUEADO: 'Bloqueado',
  PAUSADO: 'Pausado', CANCELADO: 'Cancelado', NAO_REGISTRADO: 'Não registrado',
}

const PROXIMA_ACAO: Record<ChaveEtapa, string> = {
  VENDA: 'Concluir a venda', CADASTRO: 'Concluir o cadastro do cliente', LIBERADO: 'Liberar o chamado para agendamento',
  AGENDADO: 'Agendar dia e horário', EQUIPE: 'Selecionar a equipe', NOTIFICADA: 'Aguardar a notificação à equipe',
  A_CAMINHO: 'Equipe iniciar o deslocamento', NO_LOCAL: 'Registrar a chegada ao local', INICIADA: 'Iniciar a instalação',
  TESTES: 'Registrar os testes', CONCLUIDA: 'Finalizar o chamado', ATIVACAO: 'NOC ativar e encerrar',
}

function resumoEvento(e: EntradaEvento): string {
  const d = e.dados ?? {}
  switch (e.tipo) {
    case 'CHAMADO_ABERTO': return 'Chamado de instalação aberto'
    case 'AGENDADO': return `Agendado para ${txt(d.para) ?? '—'}`
    case 'REAGENDADO': return `Reagendado de ${txt(d.de) ?? '—'} para ${txt(d.para) ?? '—'}`
    case 'EQUIPE_DEFINIDA': return `Equipe definida: ${txt(d.para) ?? '—'}`
    case 'EQUIPE_ALTERADA': return `Equipe alterada de ${txt(d.de) ?? '—'} para ${txt(d.para) ?? '—'}`
    case 'EQUIPE_NOTIFICADA': return d.ok === false ? 'Falha ao notificar a equipe' : `Equipe notificada (${txt(d.canal) ?? 'Telegram'})`
    case 'A_CAMINHO': return 'Equipe saiu a caminho'
    case 'CHEGADA': return 'Equipe registrou a chegada ao local'
    case 'INICIADA': return 'Instalação iniciada'
    case 'TESTES': return `Testes registrados: ${d.resultado === 'REPROVADO' ? 'reprovados' : 'aprovados'}`
    case 'FINALIZADA': return 'Instalação finalizada'
    case 'ATIVACAO': return 'Ativação e encerramento pelo NOC'
    case 'PENDENCIA_ABERTA': return `Pendência aberta: ${txt(d.rotulo) ?? ''}`.trim()
    case 'PENDENCIA_RESOLVIDA': return `Pendência resolvida: ${txt(d.rotulo) ?? ''}`.trim()
    case 'CANCELADA': return 'Chamado cancelado'
    default: return e.tipo
  }
}

export function derivarGrafo(e: EntradaGrafo, agora: Date): GrafoInstalacao {
  const c = e.chamado
  const instId = e.instalacao.id
  const evs = [...e.eventos].sort((a, b) => a.em.getTime() - b.em.getTime())
  const ultimo = (...tipos: string[]) => [...evs].reverse().find(x => tipos.includes(x.tipo)) ?? null
  const cancelado = c.status === 'CANCELADO'
  const podeNOC = NOC.includes(e.usuario.role)
  const tecnicoDaEquipe = e.usuario.role === 'TECNICO' && !!e.usuario.equipeId && e.usuario.equipeId === c.equipeId
  const podeCampo = podeNOC || tecnicoDaEquipe

  // ---------------------------------------------------------------- comprovacao de cada etapa
  const evAbertura = ultimo('CHAMADO_ABERTO')
  const evAgenda = ultimo('AGENDADO', 'REAGENDADO')
  const evEquipe = ultimo('EQUIPE_DEFINIDA', 'EQUIPE_ALTERADA')
  const evNotif = ultimo('EQUIPE_NOTIFICADA')
  const evCaminho = ultimo('A_CAMINHO')
  const evChegada = ultimo('CHEGADA')
  const evInicio = ultimo('INICIADA')
  const evTestes = ultimo('TESTES')
  const evFim = ultimo('FINALIZADA')
  const evAtiva = ultimo('ATIVACAO')
  const testesAprovados = !!evTestes && (evTestes.dados?.resultado ?? 'APROVADO') !== 'REPROVADO'
  const imediato = !c.dataAgendada && !!c.equipeId // despacho imediato: nao ha agendamento a comprovar

  const ev: Record<ChaveEtapa, Ev> = {
    VENDA: e.venda ? { ok: true, em: e.venda.data, por: e.venda.vendedorNome } : SEM,
    CADASTRO: e.venda?.clienteId || c.clienteId ? { ok: true, em: null, por: null } : SEM,
    LIBERADO: { ok: true, em: c.dataAbertura, por: evAbertura?.atorNome ?? null },
    AGENDADO: c.dataAgendada ? { ok: true, em: evAgenda?.em ?? null, por: c.agendadoPor ?? evAgenda?.atorNome ?? null }
      : imediato ? { ok: true, em: c.dataAbertura, por: 'Despacho imediato' } : SEM,
    EQUIPE: c.equipeId ? { ok: true, em: evEquipe?.em ?? null, por: evEquipe?.atorNome ?? null } : SEM,
    NOTIFICADA: evNotif && evNotif.dados?.ok !== false ? { ok: true, em: evNotif.em, por: 'Sistema' } : SEM,
    A_CAMINHO: c.dataACaminho ? { ok: true, em: c.dataACaminho, por: evCaminho?.atorNome ?? null } : SEM,
    NO_LOCAL: evChegada ? { ok: true, em: evChegada.em, por: evChegada.atorNome } : SEM,
    INICIADA: c.dataInicio ? { ok: true, em: c.dataInicio, por: evInicio?.atorNome ?? null } : SEM,
    TESTES: evTestes && testesAprovados ? { ok: true, em: evTestes.em, por: evTestes.atorNome } : SEM,
    CONCLUIDA: c.status === 'FINALIZADO' && c.dataFim ? { ok: true, em: c.dataFim, por: evFim?.atorNome ?? null } : SEM,
    ATIVACAO: evAtiva ? { ok: true, em: evAtiva.em, por: evAtiva.atorNome } : SEM,
  }

  const ordem = ETAPAS.map(d => d.chave)
  const lastEv = ordem.reduce((acc, k, i) => (ev[k].ok ? i : acc), -1)
  // Teste reprovado encerra a execucao: a etapa de testes volta a ser a atual (refazer), em vez de seguir 'em andamento'.
  const testesReprovados = !!evTestes && !testesAprovados
  const emCurso = lastEv >= 0 && ETAPAS[lastEv].modo === 'EM_CURSO' && !(ordem[lastEv] === 'INICIADA' && testesReprovados)
  // Instalacao HISTORICA: ja estava finalizada quando o acompanhamento foi criado (chamados anteriores a esta funcionalidade).
  // Nao ha como comprovar a ativacao: a etapa fica "Nao registrado" e a instalacao nao entra na fila de pendencias do NOC.
  const historica = c.status === 'FINALIZADO' && !!c.dataFim && !!e.instalacao.criadaEm && e.instalacao.criadaEm > c.dataFim && !ev.ATIVACAO.ok
  const idxAtual = historica || lastEv >= ordem.length - 1 ? -1 : emCurso ? lastEv : lastEv + 1
  const chaveAtual = idxAtual >= 0 ? ordem[idxAtual] : null

  // ---------------------------------------------------------------- pendencias (registros reais + sinal do chamado)
  const pends: NoPendencia[] = e.pendencias.map(p => {
    const tipo = p.tipo as TipoPendencia
    const resolvida = !!p.resolvidaEm
    return {
      id: `${instId}:p:${p.id}`, instalacaoId: instId, pendenciaId: p.id, etapa: p.etapa as ChaveEtapa, tipo,
      rotulo: ROTULO_PENDENCIA[tipo] ?? p.tipo, motivo: p.motivo, responsavel: p.responsavel ?? p.abertaPor,
      abertaEm: p.abertaEm.toISOString(), resolvidaEm: iso(p.resolvidaEm), resolucao: p.resolucao,
      minutosBloqueado: minutosEntre(p.abertaEm, p.resolvidaEm ?? agora), resolvida, origem: 'REGISTRO' as const,
      acoes: !resolvida && podeCampo ? ['RESOLVER_PENDENCIA' as AcaoInstalacao] : [],
    }
  })
  const jaTemAusente = e.pendencias.some(p => p.tipo === 'CLIENTE_AUSENTE' && !p.resolvidaEm)
  if (c.clienteAusente && !jaTemAusente && c.status !== 'FINALIZADO' && !cancelado) {
    pends.push({
      id: `${instId}:p:chamado-cliente-ausente`, instalacaoId: instId, pendenciaId: null, etapa: chaveAtual ?? 'NO_LOCAL', tipo: 'CLIENTE_AUSENTE',
      rotulo: ROTULO_PENDENCIA.CLIENTE_AUSENTE, motivo: 'Cliente ausente informado pela equipe no chamado.', responsavel: c.equipeNome,
      abertaEm: (c.dataACaminho ?? c.updatedAt).toISOString(), resolvidaEm: null, resolucao: null,
      minutosBloqueado: minutosEntre(c.dataACaminho ?? c.updatedAt, agora), resolvida: false, origem: 'CHAMADO', acoes: [],
    })
  }
  const abertas = pends.filter(p => !p.resolvida)

  // ---------------------------------------------------------------- tempo na etapa atual
  let minutosAtual: number | null = null
  let inicioAtual: Date | null = null
  if (idxAtual >= 0) {
    if (emCurso) inicioAtual = ev[ordem[idxAtual]].em
    else {
      const datas = ordem.slice(0, lastEv + 1).map(k => ev[k].em).filter((d): d is Date => !!d)
      if (testesReprovados && evTestes) datas.push(evTestes.em) // refazer os testes: o relogio recomeca na reprovacao
      let base = datas.length ? new Date(Math.max(...datas.map(d => d.getTime()))) : c.dataAbertura
      if (idxAtual >= ordem.indexOf('A_CAMINHO') && c.dataAgendada && c.dataAgendada > base) base = c.dataAgendada
      inicioAtual = base
    }
    minutosAtual = inicioAtual && inicioAtual <= agora ? minutosEntre(inicioAtual, agora) : 0
  }

  // ---------------------------------------------------------------- nos
  const historicoDe = (k: ChaveEtapa): HistoricoNo[] => [
    ...evs.filter(x => EVENTOS_DA_ETAPA[k].includes(x.tipo) || ((x.tipo === 'PENDENCIA_ABERTA' || x.tipo === 'PENDENCIA_RESOLVIDA') && x.etapa === k)),
  ].map(x => ({ em: x.em.toISOString(), tipo: x.tipo, ator: x.atorNome, resumo: resumoEvento(x) }))

  const etapas: NoEtapa[] = ETAPAS.map((def, i) => {
    const k = def.chave
    let status: StatusEtapa
    if (idxAtual === -1) status = ev[k].ok ? 'CONCLUIDO' : 'NAO_REGISTRADO'
    else if (i < idxAtual) status = ev[k].ok ? 'CONCLUIDO' : 'NAO_REGISTRADO'
    else if (i === idxAtual) status = 'ATUAL'
    else status = 'PENDENTE'
    if (cancelado && (status === 'ATUAL' || status === 'PENDENTE')) status = 'CANCELADO'

    const atual = k === chaveAtual && !cancelado
    const pendDaEtapa = abertas.filter(p => p.etapa === k)
    let atraso: number | null = null
    if (atual) {
      const bloq = pendDaEtapa.find(p => !PENDENCIA_PAUSA.includes(p.tipo))
      if (bloq) status = 'BLOQUEADO'
      else if (pendDaEtapa.length) status = 'PAUSADO'
      else if ((minutosAtual ?? 0) > def.limiteMin) { atraso = (minutosAtual ?? 0) - def.limiteMin; status = 'ATRASADO' }
    }

    const emAndamento = atual && emCurso
    let rotulo = ROTULO_STATUS[status]
    if (status === 'ATUAL') rotulo = emAndamento ? 'Em andamento' : 'Aguardando início'
    if (status === 'ATRASADO') rotulo = emAndamento ? 'Em andamento · atrasado' : 'Aguardando · atrasado'

    // fim de uma etapa EM_CURSO = o momento da proxima etapa comprovada
    const proximaComprovada = def.modo === 'EM_CURSO' ? ordem.slice(i + 1).map(x => ev[x]).find(x => x.ok && x.em) : null
    const concluidoEm = status === 'CONCLUIDO' ? (def.modo === 'EM_CURSO' ? proximaComprovada?.em ?? null : ev[k].em) : null
    const inicioEm = def.modo === 'EM_CURSO' ? ev[k].em : atual ? inicioAtual : ev[k].em

    const detalhes: NoEtapa['detalhes'] = []
    const evidencias: EvidenciaNo[] = []
    if (k === 'VENDA' && e.venda) detalhes.push({ rotulo: 'Plano vendido', valor: e.venda.planoVendido }, { rotulo: 'Vendedor', valor: e.venda.vendedorNome ?? '—' })
    if (k === 'CADASTRO' && ev.CADASTRO.ok) detalhes.push({ rotulo: 'Cadastro', valor: 'Cliente vinculado ao cadastro' })
    if (k === 'AGENDADO') {
      detalhes.push({ rotulo: 'Agendado para', valor: c.dataAgendada ? fmt(c.dataAgendada) : imediato ? 'Despacho imediato (sem agendamento)' : '—' })
      if (c.agendadoPor) detalhes.push({ rotulo: 'Agendado por', valor: c.agendadoPor })
      const reag = evs.filter(x => x.tipo === 'REAGENDADO').length
      if (reag) detalhes.push({ rotulo: 'Reagendamentos', valor: String(reag) })
    }
    if (k === 'EQUIPE' && c.equipeNome) detalhes.push({ rotulo: 'Equipe', valor: c.equipeNome }, { rotulo: 'Técnicos', valor: c.tecnicos.join(', ') || '—' })
    if (k === 'NOTIFICADA' && evNotif) detalhes.push({ rotulo: 'Canal', valor: txt(evNotif.dados?.canal) ?? 'Telegram' }, { rotulo: 'Resultado', valor: evNotif.dados?.ok === false ? 'Falhou' : 'Enviada' })
    if (k === 'TESTES' && evTestes) {
      const d = evTestes.dados ?? {}
      const pot = num(d.potenciaDbm), dn = num(d.downMbps), up = num(d.upMbps)
      if (pot !== null) { detalhes.push({ rotulo: 'Potência óptica', valor: `${pot} dBm` }); evidencias.push({ tipo: 'MEDIDA', rotulo: 'Potência óptica', valor: `${pot} dBm` }) }
      if (dn !== null) { detalhes.push({ rotulo: 'Download', valor: `${dn} Mbps` }); evidencias.push({ tipo: 'MEDIDA', rotulo: 'Download', valor: `${dn} Mbps` }) }
      if (up !== null) { detalhes.push({ rotulo: 'Upload', valor: `${up} Mbps` }); evidencias.push({ tipo: 'MEDIDA', rotulo: 'Upload', valor: `${up} Mbps` }) }
      detalhes.push({ rotulo: 'Resultado', valor: d.resultado === 'REPROVADO' ? 'Reprovado' : 'Aprovado' })
      const lista = Array.isArray(d.checklist) ? (d.checklist as { item: string; ok: boolean }[]) : []
      for (const it of lista) detalhes.push({ rotulo: it.item, valor: it.ok ? 'Sim' : 'Não' })
    }
    if (k === 'CONCLUIDA') {
      if (c.fechadoAdmin) detalhes.push({ rotulo: 'Encerramento', valor: 'Encerrado pela gestão (sem execução da equipe)' })
      if (c.relato) evidencias.push({ tipo: 'TEXTO', rotulo: 'Relato do técnico', valor: c.relato })
      for (const [n, url] of c.fotos.slice(0, 8).entries()) evidencias.push({ tipo: 'FOTO', rotulo: `Foto ${n + 1}`, url })
    }

    // acoes permitidas (o backend revalida cada uma; aqui so decide o que a tela oferece)
    const acoes: AcaoInstalacao[] = []
    const vivo = !cancelado && c.status !== 'FINALIZADO'
    if (k === 'AGENDADO' && podeNOC && vivo && !c.dataInicio) acoes.push('AGENDAR')
    if (k === 'EQUIPE' && podeNOC && vivo && !c.dataInicio) acoes.push('ALTERAR_EQUIPE')
    if (k === 'NO_LOCAL' && podeCampo && !cancelado && ev.A_CAMINHO.ok && !ev.NO_LOCAL.ok && c.status !== 'FINALIZADO' && !abertas.some(p => !PENDENCIA_PAUSA.includes(p.tipo))) acoes.push('REGISTRAR_CHEGADA')
    if (k === 'TESTES' && podeCampo && !cancelado && !historica && ev.INICIADA.ok && !ev.TESTES.ok) acoes.push('REGISTRAR_TESTES')
    if (k === 'ATIVACAO' && podeNOC && !cancelado && !historica && ev.CONCLUIDA.ok && !ev.ATIVACAO.ok) acoes.push('ATIVAR_ENCERRAR')
    if (atual && vivo && (podeNOC || (tecnicoDaEquipe && idxAtual >= ordem.indexOf('A_CAMINHO')))) acoes.push('ABRIR_PENDENCIA')

    let proxima: string | null = null
    if (atual) {
      const bloq = pendDaEtapa[0]
      if (bloq) proxima = `Resolver: ${bloq.rotulo}`
      else if (k === 'A_CAMINHO' && emCurso) proxima = PROXIMA_ACAO.NO_LOCAL
      else if (k === 'INICIADA' && emCurso) proxima = PROXIMA_ACAO.TESTES
      else proxima = PROXIMA_ACAO[k]
    }

    const resp = ev[k].por ?? (['A_CAMINHO', 'NO_LOCAL', 'INICIADA', 'TESTES', 'CONCLUIDA'].includes(k) ? c.equipeNome : null)
    return {
      id: idEtapa(instId, k), instalacaoId: instId, chave: k, numero: def.numero, nome: def.nome, status, statusRotulo: rotulo,
      responsavel: resp, equipe: ['EQUIPE', 'NOTIFICADA', 'A_CAMINHO', 'NO_LOCAL', 'INICIADA', 'TESTES', 'CONCLUIDA'].includes(k) ? c.equipeNome : null,
      tecnicos: ['EQUIPE', 'A_CAMINHO', 'NO_LOCAL', 'INICIADA', 'TESTES', 'CONCLUIDA'].includes(k) ? c.tecnicos : [],
      inicioEm: iso(inicioEm), concluidoEm: iso(concluidoEm),
      minutosNaEtapa: atual ? minutosAtual : null, atrasoMin: atraso, observacoes: k === 'TESTES' ? txt(evTestes?.dados?.observacao) : k === 'ATIVACAO' ? txt(evAtiva?.dados?.observacao) : k === 'NO_LOCAL' ? txt(evChegada?.dados?.observacao) : null,
      pendenciaIds: pendDaEtapa.map(p => p.id), evidencias, acoes, proximaAcao: proxima, historico: historicoDe(k), detalhes,
    }
  })

  // ---------------------------------------------------------------- arestas
  const arestas: ArestaGrafo[] = []
  for (let i = 0; i < etapas.length - 1; i++) {
    const a = etapas[i], b = etapas[i + 1]
    const reg = (s: StatusEtapa) => s === 'CONCLUIDO' || s === 'NAO_REGISTRADO'
    let estado: ArestaGrafo['estado'] = 'FUTURA'
    if (reg(a.status) && reg(b.status)) estado = 'CONCLUIDA'
    else if (b.chave === chaveAtual && !cancelado) estado = b.status === 'BLOQUEADO' ? 'BLOQUEIO' : 'ATUAL' // so a conexao que leva a etapa atual anima
    arestas.push({ id: `${instId}:e:${a.chave}-${b.chave}`, de: a.id, ate: b.id, estado, tipo: 'PRINCIPAL' })
  }
  for (const p of pends) arestas.push({ id: `${instId}:x:${p.id}`, de: idEtapa(instId, p.etapa), ate: p.id, estado: p.resolvida ? 'CONCLUIDA' : 'BLOQUEIO', tipo: 'EXCECAO' })

  const concluidas = etapas.filter(x => x.status === 'CONCLUIDO').length
  const atualNo = etapas.find(x => x.chave === chaveAtual)
  const statusAtual = cancelado ? 'Cancelada' : idxAtual === -1 ? 'Concluída' : `${String(atualNo!.numero).padStart(2, '0')} · ${atualNo!.nome}`
  const agendadoPara = c.dataAgendada ? c.dataAgendada.toISOString() : null
  const endereco = [c.endereco, c.numero, c.bairro, c.cidade].filter(Boolean).join(', ')

  return {
    instalacaoId: instId, chamadoId: c.id, versao: e.instalacao.versao, geradoEm: agora.toISOString(),
    cabecalho: {
      cliente: c.cliente, codigo: `OS-${c.id.slice(-8).toUpperCase()}`, plano: e.venda?.planoVendido ?? null, enderecoResumo: endereco,
      equipe: c.equipeNome, tecnicos: c.tecnicos, agendadoPara, statusAtual, sla: e.sla, atualizadoEm: c.updatedAt.toISOString(),
    },
    etapas, pendencias: pends, arestas, cancelado, etapaAtual: cancelado ? null : chaveAtual,
    progresso: { concluidas, total: etapas.length, pct: Math.round((concluidas / etapas.length) * 100) },
  }
}

export const defEtapa = (k: ChaveEtapa) => ETAPA_POR_CHAVE[k]
