import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { derivarGrafo, type EntradaChamado, type EntradaEvento, type EntradaGrafo, type EntradaPendencia } from '@/lib/instalacoes/derivar'
import { colunasPara, posicoesSerpentina, pontosDaAresta, LARGURA_CARD, ALTURA_CARD } from '@/lib/instalacoes/layout'

const t = (s: string) => new Date(`${s}-03:00`)
const AGORA = t('2026-12-03T10:00:00')

const chamado = (o: Partial<EntradaChamado> = {}): EntradaChamado => ({
  id: 'ch1234567890', cliente: 'Maria Silva', endereco: 'Rua A', numero: '10', bairro: 'Centro', cidade: 'Fortaleza', status: 'ABERTO',
  equipeId: null, equipeNome: null, tecnicos: [], clienteId: null, dataAbertura: t('2026-12-03T07:00:00'), dataAgendada: null, agendadoPor: null,
  dataACaminho: null, dataInicio: null, dataFim: null, clienteAusente: false, fechadoAdmin: false, relato: null, fotos: [], updatedAt: t('2026-12-03T07:00:00'), ...o,
})
const evento = (tipo: string, em: string, o: Partial<EntradaEvento> = {}): EntradaEvento => ({ id: `e-${tipo}-${em}`, tipo, etapa: null, em: t(em), atorNome: 'Ana', dados: null, ...o })
const grafo = (c: Partial<EntradaChamado>, eventos: EntradaEvento[] = [], pendencias: EntradaPendencia[] = [], o: Partial<EntradaGrafo> = {}, agora = AGORA) =>
  derivarGrafo({ instalacao: { id: 'i1', vendaId: null, versao: 3 }, chamado: chamado(c), venda: null, eventos, pendencias, sla: null, usuario: { role: 'ADMIN', equipeId: null }, ...o }, agora)
const st = (g: ReturnType<typeof grafo>) => Object.fromEntries(g.etapas.map(e => [e.chave, e.status]))

const EQ = { equipeId: 'eq1', equipeNome: 'Pedro e Heytor', tecnicos: ['Pedro', 'Heytor'] }

describe('instalacoes: derivacao das 12 etapas', () => {
  it('tem as 12 etapas obrigatorias, numeradas, com ids estaveis', () => {
    const g = grafo({})
    assert.equal(g.etapas.length, 12)
    assert.deepEqual(g.etapas.map(e => e.numero), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    assert.equal(g.etapas[6].id, 'i1:A_CAMINHO')
    assert.equal(grafo({}, [], [], {}, t('2026-12-03T11:00:00')).etapas[6].id, g.etapas[6].id, 'o id nao muda entre atualizacoes')
    assert.equal(g.versao, 3)
  })

  it('chamado recem-aberto sem equipe: so "Liberado" comprovado; venda e cadastro sem vinculo ficam "Nao registrado"', () => {
    const s = st(grafo({}))
    assert.equal(s.LIBERADO, 'CONCLUIDO')
    assert.equal(s.AGENDADO, 'ATUAL', 'a proxima etapa sem comprovacao e a atual')
    assert.equal(s.EQUIPE, 'PENDENTE')
    assert.equal(s.VENDA, 'NAO_REGISTRADO', 'venda sem vinculo: nao ha como comprovar (nunca inventa)')
    assert.equal(s.CADASTRO, 'NAO_REGISTRADO')
  })

  it('progresso conta so etapas comprovadas, nunca as "Nao registrado"', () => {
    const g = grafo({ ...EQ, dataAgendada: t('2026-12-04T08:00:00') }, [evento('EQUIPE_NOTIFICADA', '2026-12-03T07:05:00', { dados: { ok: true, canal: 'Telegram' } })])
    // liberado, agendado, equipe, notificada comprovadas (4); venda/cadastro nao
    assert.equal(g.progresso.concluidas, 4)
    assert.equal(g.progresso.total, 12)
    assert.equal(g.progresso.pct, 33)
  })

  it('a caminho = EM ANDAMENTO com tempo na etapa e proxima acao "registrar chegada"', () => {
    const g = grafo({ ...EQ, dataAgendada: t('2026-12-03T08:00:00'), dataACaminho: t('2026-12-03T09:40:00') }, [evento('EQUIPE_NOTIFICADA', '2026-12-03T07:05:00', { dados: { ok: true } })])
    const n = g.etapas.find(e => e.chave === 'A_CAMINHO')!
    assert.equal(n.status, 'ATUAL')
    assert.equal(n.statusRotulo, 'Em andamento')
    assert.equal(n.minutosNaEtapa, 20)
    assert.equal(n.proximaAcao, 'Registrar a chegada ao local')
    assert.equal(g.etapaAtual, 'A_CAMINHO')
    assert.equal(st(g).NO_LOCAL, 'PENDENTE')
  })

  it('etapa atual parada alem do prazo vira ATRASADO, com o tempo de atraso', () => {
    const g = grafo({ ...EQ, dataAgendada: t('2026-12-03T08:00:00'), dataACaminho: t('2026-12-03T08:10:00') }, [evento('EQUIPE_NOTIFICADA', '2026-12-03T07:05:00', { dados: { ok: true } })])
    const n = g.etapas.find(e => e.chave === 'A_CAMINHO')!
    assert.equal(n.status, 'ATRASADO')
    assert.equal(n.minutosNaEtapa, 110)
    assert.equal(n.atrasoMin, 20, '110 min de viagem - prazo de 90')
  })

  it('antes do horario agendado nao ha atraso (a espera pelo dia marcado nao conta)', () => {
    const g = grafo({ ...EQ, dataAgendada: t('2026-12-05T08:00:00') }, [evento('EQUIPE_NOTIFICADA', '2026-12-03T07:05:00', { dados: { ok: true } })])
    const n = g.etapas.find(e => e.chave === 'A_CAMINHO')!
    assert.equal(n.status, 'ATUAL'); assert.equal(n.minutosNaEtapa, 0)
  })

  it('fluxo completo: tudo concluido, progresso 100% so com as comprovadas', () => {
    const g = grafo({ ...EQ, status: 'FINALIZADO', clienteId: 'cli', dataAgendada: t('2026-12-03T08:00:00'), dataACaminho: t('2026-12-03T08:05:00'), dataInicio: t('2026-12-03T08:50:00'), dataFim: t('2026-12-03T10:30:00') }, [
      evento('EQUIPE_NOTIFICADA', '2026-12-03T07:05:00', { dados: { ok: true } }),
      evento('CHEGADA', '2026-12-03T08:40:00'),
      evento('TESTES', '2026-12-03T10:00:00', { dados: { potenciaDbm: -21.5, downMbps: 480, upMbps: 470, resultado: 'APROVADO' } }),
      evento('ATIVACAO', '2026-12-03T11:00:00'),
    ], [], { venda: { data: t('2026-11-30T15:00:00'), vendedorNome: 'Carla', planoVendido: '500 Mega', clienteId: 'cli' } }, t('2026-12-03T12:00:00'))
    assert.equal(g.progresso.concluidas, 12)
    assert.equal(g.etapaAtual, null)
    assert.equal(g.cabecalho.statusAtual, 'Concluída')
    assert.equal(g.cabecalho.plano, '500 Mega')
    const testes = g.etapas.find(e => e.chave === 'TESTES')!
    assert.ok(testes.evidencias.some(x => x.valor === '-21.5 dBm'))
    assert.equal(g.etapas.find(e => e.chave === 'INICIADA')!.concluidoEm, t('2026-12-03T10:00:00').toISOString(), 'etapa em curso termina quando a seguinte acontece')
  })

  it('etapa anterior sem comprovacao (ex.: testes nao registrados) aparece "Nao registrado" e nao conta', () => {
    const g = grafo({ ...EQ, status: 'FINALIZADO', dataAgendada: t('2026-12-03T08:00:00'), dataACaminho: t('2026-12-03T08:05:00'), dataInicio: t('2026-12-03T08:50:00'), dataFim: t('2026-12-03T10:30:00') }, [])
    assert.equal(st(g).TESTES, 'NAO_REGISTRADO')
    assert.equal(st(g).NO_LOCAL, 'NAO_REGISTRADO')
    assert.equal(st(g).CONCLUIDA, 'CONCLUIDO')
    assert.equal(st(g).ATIVACAO, 'ATUAL', 'falta o NOC ativar e encerrar')
  })

  it('cancelado preserva as etapas anteriores e marca as demais como CANCELADO', () => {
    const g = grafo({ ...EQ, status: 'CANCELADO', dataAgendada: t('2026-12-03T08:00:00') }, [evento('EQUIPE_NOTIFICADA', '2026-12-03T07:05:00', { dados: { ok: true } })])
    assert.equal(g.cancelado, true)
    assert.equal(st(g).NOTIFICADA, 'CONCLUIDO')
    assert.equal(st(g).A_CAMINHO, 'CANCELADO')
    assert.equal(st(g).ATIVACAO, 'CANCELADO')
    assert.equal(g.etapaAtual, null)
    assert.equal(g.cabecalho.statusAtual, 'Cancelada')
    assert.ok(g.arestas.every(a => a.estado !== 'ATUAL'), 'nada anima quando cancelado')
  })

  it('despacho imediato (sem data) comprova a etapa de agendamento com a propria abertura', () => {
    const g = grafo({ ...EQ })
    assert.equal(st(g).AGENDADO, 'CONCLUIDO')
    assert.match(g.etapas.find(e => e.chave === 'AGENDADO')!.detalhes[0].valor, /imediato/i)
  })
})

describe('instalacoes: pendencias e excecoes', () => {
  const base = { ...EQ, dataAgendada: t('2026-12-03T08:00:00'), dataACaminho: t('2026-12-03T08:05:00'), dataInicio: t('2026-12-03T08:50:00') }
  const evs = [evento('EQUIPE_NOTIFICADA', '2026-12-03T07:05:00', { dados: { ok: true } }), evento('CHEGADA', '2026-12-03T08:40:00')]
  const pend = (o: Partial<EntradaPendencia> = {}): EntradaPendencia => ({ id: 'p1', tipo: 'MATERIAL', etapa: 'INICIADA', motivo: 'Faltou conector', responsavel: 'Pedro', abertaEm: t('2026-12-03T09:00:00'), abertaPor: 'Pedro', resolvidaEm: null, resolvidaPor: null, resolucao: null, ...o })

  it('pendencia aberta bloqueia a etapa principal (que continua sendo a atual) e gera no complementar + aresta de excecao', () => {
    const g = grafo(base, evs, [pend()])
    assert.equal(st(g).INICIADA, 'BLOQUEADO')
    assert.equal(g.etapaAtual, 'INICIADA')
    assert.equal(g.pendencias.length, 1)
    assert.equal(g.pendencias[0].rotulo, 'Aguardando material')
    assert.equal(g.pendencias[0].minutosBloqueado, 60)
    const ex = g.arestas.find(a => a.tipo === 'EXCECAO')!
    assert.equal(ex.de, 'i1:INICIADA'); assert.equal(ex.ate, g.pendencias[0].id); assert.equal(ex.estado, 'BLOQUEIO')
    assert.equal(g.etapas.find(e => e.chave === 'INICIADA')!.proximaAcao, 'Resolver: Aguardando material')
    assert.ok(g.arestas.filter(a => a.tipo === 'PRINCIPAL').length === 11, 'o grafo principal segue linear (sem ciclos)')
  })

  it('pendencia resolvida retoma a etapa e fica no historico', () => {
    const g = grafo(base, evs, [pend({ resolvidaEm: t('2026-12-03T09:20:00'), resolucao: 'Material entregue' })])
    assert.equal(st(g).INICIADA, 'ATUAL')
    assert.equal(g.pendencias[0].resolvida, true)
    assert.equal(g.pendencias[0].minutosBloqueado, 20)
    assert.equal(g.arestas.find(a => a.tipo === 'EXCECAO')!.estado, 'CONCLUIDA')
  })

  it('cliente ausente no chamado vira no complementar automaticamente e PAUSA a etapa', () => {
    const g = grafo({ ...EQ, dataAgendada: t('2026-12-03T08:00:00'), dataACaminho: t('2026-12-03T08:05:00'), clienteAusente: true }, [evento('EQUIPE_NOTIFICADA', '2026-12-03T07:05:00', { dados: { ok: true } })])
    assert.equal(g.pendencias[0].tipo, 'CLIENTE_AUSENTE')
    assert.equal(g.pendencias[0].origem, 'CHAMADO')
    assert.equal(st(g).A_CAMINHO, 'PAUSADO')
  })

  it('teste reprovado nao comprova a etapa de testes', () => {
    const g = grafo({ ...base }, [...evs, evento('TESTES', '2026-12-03T09:30:00', { dados: { resultado: 'REPROVADO', potenciaDbm: -31 } })])
    assert.equal(st(g).TESTES, 'ATUAL')
    assert.equal(g.progresso.concluidas < 9, true)
  })
})

describe('instalacoes: aresta animada e acoes por perfil', () => {
  const emCaminho = { ...EQ, dataAgendada: t('2026-12-03T08:00:00'), dataACaminho: t('2026-12-03T09:40:00') }
  const evs = [evento('EQUIPE_NOTIFICADA', '2026-12-03T07:05:00', { dados: { ok: true } })]

  it('so UMA conexao e' + "'" + ' azul/animada: a que leva a etapa atual; as concluidas verdes; as futuras tracejadas', () => {
    const g = grafo(emCaminho, evs)
    const estados = g.arestas.filter(a => a.tipo === 'PRINCIPAL').map(a => a.estado)
    assert.equal(estados.filter(x => x === 'ATUAL').length, 1)
    assert.equal(g.arestas.find(a => a.estado === 'ATUAL')!.ate, 'i1:A_CAMINHO')
    assert.ok(estados.slice(-4).every(x => x === 'FUTURA'))
    assert.ok(estados.includes('CONCLUIDA'))
  })

  it('NOC pode agendar e trocar equipe; tecnico da equipe registra chegada; ninguem marca etapa so clicando', () => {
    const noc = grafo({ ...emCaminho }, evs)
    assert.deepEqual(noc.etapas.find(e => e.chave === 'AGENDADO')!.acoes, ['AGENDAR'])
    assert.deepEqual(noc.etapas.find(e => e.chave === 'EQUIPE')!.acoes, ['ALTERAR_EQUIPE'])
    const tec = grafo({ ...emCaminho }, evs, [], { usuario: { role: 'TECNICO', equipeId: 'eq1' } })
    assert.deepEqual(tec.etapas.find(e => e.chave === 'NO_LOCAL')!.acoes, ['REGISTRAR_CHEGADA'])
    assert.deepEqual(tec.etapas.find(e => e.chave === 'AGENDADO')!.acoes, [], 'tecnico nao agenda')
    const outro = grafo({ ...emCaminho }, evs, [], { usuario: { role: 'TECNICO', equipeId: 'outra' } })
    assert.deepEqual(outro.etapas.flatMap(e => e.acoes), [], 'tecnico de outra equipe nao tem nenhuma acao')
    const vend = grafo({ ...emCaminho }, evs, [], { usuario: { role: 'VENDEDOR', equipeId: null } })
    assert.deepEqual(vend.etapas.flatMap(e => e.acoes), [])
    // nao existe acao "concluir etapa": o conjunto de acoes e' fechado
    const todas = new Set(grafo({ ...emCaminho }, evs).etapas.flatMap(e => e.acoes))
    for (const a of todas) assert.ok(['AGENDAR', 'ALTERAR_EQUIPE', 'REGISTRAR_CHEGADA', 'REGISTRAR_TESTES', 'ATIVAR_ENCERRAR', 'ABRIR_PENDENCIA', 'RESOLVER_PENDENCIA'].includes(a))
  })

  it('etapa ja concluida nao oferece nenhuma acao de alteracao', () => {
    const g = grafo({ ...emCaminho, status: 'EM_ANDAMENTO', dataInicio: t('2026-12-03T09:55:00') }, [...evs, evento('CHEGADA', '2026-12-03T09:50:00')])
    assert.deepEqual(g.etapas.find(e => e.chave === 'NO_LOCAL')!.acoes, [])
  })
})

describe('instalacoes: layout em zigue-zague', () => {
  it('colunas conforme a largura', () => {
    assert.deepEqual([1400, 900, 600, 375].map(colunasPara), [4, 3, 2, 1])
  })

  it('12 cards sem sobreposicao em qualquer numero de colunas, percurso continuo', () => {
    for (const cols of [1, 2, 3, 4]) {
      const p = posicoesSerpentina(12, cols)
      for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) {
        const sobrepoe = Math.abs(p[i].x - p[j].x) < LARGURA_CARD && Math.abs(p[i].y - p[j].y) < ALTURA_CARD
        assert.equal(sobrepoe, false, `cards ${i + 1} e ${j + 1} com ${cols} colunas`)
      }
      // cada passo vai para um card vizinho (mesma linha ao lado, ou a linha de baixo na mesma coluna)
      for (let i = 0; i < 11; i++) {
        const dx = Math.abs(p[i].x - p[i + 1].x), dy = p[i + 1].y - p[i].y
        assert.ok((dy === 0 && dx === LARGURA_CARD + 44) || (dy > 0 && dx === 0), `passo ${i + 1} -> ${i + 2} com ${cols} colunas`)
      }
    }
  })

  it('4 colunas: tres linhas, as linhas pares da direita para a esquerda; conexoes usam os lados certos', () => {
    const p = posicoesSerpentina(12, 4)
    assert.equal(Math.max(...p.map(x => x.linha)), 2)
    assert.ok(p[4].x > p[5].x, 'linha 2 anda para a esquerda')
    assert.deepEqual(pontosDaAresta(0, 4), { origem: 'sr', destino: 'tl' })
    assert.deepEqual(pontosDaAresta(3, 4), { origem: 'sb', destino: 'tt' })
    assert.deepEqual(pontosDaAresta(4, 4), { origem: 'sl', destino: 'tr' })
  })
})

describe('instalacoes: chamados historicos', () => {
  it('finalizado ANTES de o acompanhamento existir nao fica eternamente "aguardando ativacao": ativacao "Nao registrado" e fora da fila', () => {
    const g = derivarGrafo({
      instalacao: { id: 'i1', vendaId: null, versao: 1, criadaEm: t('2026-12-03T09:00:00') },
      chamado: chamado({ ...EQ, status: 'FINALIZADO', dataAgendada: t('2026-11-01T08:00:00'), dataACaminho: t('2026-11-01T08:05:00'), dataInicio: t('2026-11-01T08:50:00'), dataFim: t('2026-11-01T10:30:00') }),
      venda: null, eventos: [], pendencias: [], sla: null, usuario: { role: 'ADMIN', equipeId: null },
    }, AGORA)
    assert.equal(g.etapaAtual, null)
    assert.equal(st(g).ATIVACAO, 'NAO_REGISTRADO')
    assert.equal(g.cabecalho.statusAtual, 'Concluída')
    assert.ok(g.etapas.every(e => e.acoes.length === 0), 'nenhuma acao sobre historico')
  })

  it('finalizado DEPOIS de o acompanhamento existir segue aguardando a ativacao do NOC', () => {
    const g = derivarGrafo({
      instalacao: { id: 'i1', vendaId: null, versao: 1, criadaEm: t('2026-12-03T07:00:00') },
      chamado: chamado({ ...EQ, status: 'FINALIZADO', dataAgendada: t('2026-12-03T08:00:00'), dataACaminho: t('2026-12-03T08:05:00'), dataInicio: t('2026-12-03T08:50:00'), dataFim: t('2026-12-03T09:30:00') }),
      venda: null, eventos: [], pendencias: [], sla: null, usuario: { role: 'ADMIN', equipeId: null },
    }, AGORA)
    assert.equal(g.etapaAtual, 'ATIVACAO')
  })
})
