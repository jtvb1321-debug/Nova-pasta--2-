// Central de Instalacoes com banco LOCAL de teste (isolado). Nada de producao.
import './ambiente'
import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { prisma } from '@/lib/prisma'
import { carregarGrafo, executarAcao, garantirInstalacao, listarResumos, registrarEventoInstalacao, ErroInstalacao, type UsuarioCtx } from '@/lib/instalacoes/servico'

const MARCA = '(TESTE INST)'
let EQ1: string, EQ2: string, CH: string, CH_MANUT: string
const noc: UsuarioCtx = { id: null, nome: 'Operadora Ana', role: 'OPERADOR', equipeId: null }
const tec = (equipeId: string): UsuarioCtx => ({ id: null, nome: 'Pedro', role: 'TECNICO', equipeId })

async function limpar() {
  await prisma.instalacao.deleteMany({ where: { chamado: { cliente: { contains: MARCA } } } })
  await prisma.chamado.deleteMany({ where: { cliente: { contains: MARCA } } })
  await prisma.funcionario.deleteMany({ where: { equipe: { nome: { contains: MARCA } } } })
  await prisma.equipe.deleteMany({ where: { nome: { contains: MARCA } } })
}

before(async () => {
  await limpar()
  EQ1 = (await prisma.equipe.create({ data: { nome: `Pedro e Heytor ${MARCA}` } })).id
  EQ2 = (await prisma.equipe.create({ data: { nome: `Alex e Bernardo ${MARCA}` } })).id
  await prisma.funcionario.createMany({ data: [{ nome: 'Pedro', equipeId: EQ1 }, { nome: 'Heytor', equipeId: EQ1 }] })
  CH = (await prisma.chamado.create({ data: { cliente: `Cliente ${MARCA}`, endereco: 'Rua A', cidade: 'Fortaleza', tipo: 'INSTALACAO', status: 'ABERTO', equipeId: EQ1, dataAgendada: new Date(Date.now() - 3600_000), dataACaminho: new Date(Date.now() - 1800_000) } })).id
  CH_MANUT = (await prisma.chamado.create({ data: { cliente: `Manut ${MARCA}`, endereco: 'Rua B', cidade: 'Fortaleza', tipo: 'MANUTENCAO', status: 'ABERTO', equipeId: EQ1 } })).id
})
after(async () => { await limpar(); await prisma.$disconnect() })

describe('instalacoes: criacao automatica', () => {
  it('chamado de instalacao ganha o acompanhamento (idempotente); outros tipos nao geram nada', async () => {
    const ch = await prisma.chamado.findUniqueOrThrow({ where: { id: CH } })
    const a = await garantirInstalacao(prisma, ch, 'Ana')
    const b = await garantirInstalacao(prisma, ch, 'Ana')
    assert.equal(a!.id, b!.id)
    assert.equal(await prisma.instalacao.count({ where: { chamadoId: CH } }), 1)
    const eventos = await prisma.instalacaoEvento.findMany({ where: { instalacaoId: a!.id } })
    assert.deepEqual(eventos.map(e => e.tipo), ['CHAMADO_ABERTO'], 'a abertura fica no historico')
    const manut = await prisma.chamado.findUniqueOrThrow({ where: { id: CH_MANUT } })
    assert.equal(await garantirInstalacao(prisma, manut, 'Ana'), null)
    assert.equal(await prisma.instalacao.count({ where: { chamadoId: CH_MANUT } }), 0)
    assert.equal(await carregarGrafo(CH_MANUT, noc), null, 'nao interfere nos demais tipos de chamado')
  })

  it('registrar evento de chamado que nao e de instalacao nao faz nada e nunca lanca erro', async () => {
    await registrarEventoInstalacao(CH_MANUT, 'A_CAMINHO', { ator: 'x' })
    await registrarEventoInstalacao('id-que-nao-existe', 'A_CAMINHO')
    assert.equal(await prisma.instalacao.count({ where: { chamadoId: CH_MANUT } }), 0)
  })
})

describe('instalacoes: grafo real do chamado e permissoes de leitura', () => {
  it('carrega os dados reais e a etapa atual; tecnico de outra equipe nao enxerga', async () => {
    const g = (await carregarGrafo(CH, noc))!
    assert.equal(g.cabecalho.cliente, `Cliente ${MARCA}`)
    assert.equal(g.cabecalho.equipe, `Pedro e Heytor ${MARCA}`)
    assert.deepEqual(g.cabecalho.tecnicos.sort(), ['Heytor', 'Pedro'])
    assert.equal(g.etapaAtual, 'A_CAMINHO')
    assert.equal(g.etapas.length, 12)
    assert.notEqual(await carregarGrafo(CH, tec(EQ1)), null)
    assert.equal(await carregarGrafo(CH, tec(EQ2)), null)
    assert.equal(await carregarGrafo(CH, { id: null, nome: 'V', role: 'VENDEDOR', equipeId: null }), null)
  })

  it('listagem traz so instalacoes em andamento por padrao e respeita a equipe do tecnico', async () => {
    const todas = await listarResumos(noc, { busca: MARCA })
    assert.equal(todas.length, 1)
    assert.equal(todas[0].etapaAtual, 'A_CAMINHO')
    assert.equal((await listarResumos(tec(EQ1), { busca: MARCA })).length, 1)
    assert.equal((await listarResumos(tec(EQ2), { busca: MARCA })).length, 0)
  })
})

describe('instalacoes: acoes validadas no servidor', () => {
  it('tecnico registra a chegada; evento no historico e versao incrementada', async () => {
    const g0 = (await carregarGrafo(CH, tec(EQ1)))!
    const g1 = await executarAcao(CH, tec(EQ1), { acao: 'REGISTRAR_CHEGADA', versao: g0.versao, dados: { observacao: 'Cheguei' } })
    assert.equal(g1.versao, g0.versao + 1)
    assert.equal(g1.etapas.find(e => e.chave === 'NO_LOCAL')!.status, 'CONCLUIDO')
    assert.ok(g1.etapas.find(e => e.chave === 'NO_LOCAL')!.historico.length === 1)
  })

  it('nao registra duas vezes, nao pula etapa e nao aceita versao antiga (409)', async () => {
    const g = (await carregarGrafo(CH, tec(EQ1)))!
    await assert.rejects(executarAcao(CH, tec(EQ1), { acao: 'REGISTRAR_CHEGADA', versao: g.versao }), (e: any) => e instanceof ErroInstalacao && e.status === 403)
    await assert.rejects(executarAcao(CH, tec(EQ1), { acao: 'REGISTRAR_TESTES', versao: g.versao, dados: { resultado: 'APROVADO', potenciaDbm: -20 } }), (e: any) => e.status === 403, 'testes so depois de iniciar a instalacao')
    await assert.rejects(executarAcao(CH, tec(EQ2), { acao: 'ABRIR_PENDENCIA', versao: g.versao, dados: { tipo: 'MATERIAL', motivo: 'x y z' } }), (e: any) => e.status === 404, 'outra equipe nem enxerga')
    await assert.rejects(executarAcao(CH, noc, { acao: 'ABRIR_PENDENCIA', versao: g.versao - 1, dados: { tipo: 'MATERIAL', motivo: 'Faltou conector' } }), (e: any) => e.status === 409 && !!e.grafo, 'devolve o grafo atual para a tela se atualizar')
  })

  it('abre pendencia (etapa definida pelo servidor), bloqueia a etapa e resolve depois', async () => {
    await prisma.chamado.update({ where: { id: CH }, data: { status: 'EM_ANDAMENTO', dataInicio: new Date() } })
    let g = (await carregarGrafo(CH, tec(EQ1)))!
    assert.equal(g.etapaAtual, 'INICIADA')
    g = await executarAcao(CH, tec(EQ1), { acao: 'ABRIR_PENDENCIA', versao: g.versao, dados: { tipo: 'MATERIAL', motivo: 'Faltou conector SC/APC', etapa: 'ATIVACAO' } })
    assert.equal(g.pendencias.length, 1)
    assert.equal(g.pendencias[0].etapa, 'INICIADA', 'a etapa enviada pelo cliente e ignorada')
    assert.equal(g.etapas.find(e => e.chave === 'INICIADA')!.status, 'BLOQUEADO')
    await assert.rejects(executarAcao(CH, tec(EQ1), { acao: 'ABRIR_PENDENCIA', versao: g.versao, dados: { tipo: 'MATERIAL', motivo: 'de novo aqui' } }), (e: any) => e.status === 409)
    g = await executarAcao(CH, tec(EQ1), { acao: 'RESOLVER_PENDENCIA', versao: g.versao, dados: { pendenciaId: g.pendencias[0].pendenciaId, resolucao: 'Material entregue pelo NOC' } })
    assert.equal(g.etapas.find(e => e.chave === 'INICIADA')!.status, 'ATUAL')
    assert.equal(g.pendencias[0].resolvida, true)
    assert.equal(await prisma.instalacaoPendencia.count({ where: { instalacao: { chamadoId: CH } } }), 1, 'a pendencia resolvida fica no historico')
  })

  it('testes: valida os numeros, reprovado abre pendencia, aprovado comprova a etapa', async () => {
    let g = (await carregarGrafo(CH, tec(EQ1)))!
    await assert.rejects(executarAcao(CH, tec(EQ1), { acao: 'REGISTRAR_TESTES', versao: g.versao, dados: { resultado: 'APROVADO', potenciaDbm: 99 } }), (e: any) => e.status === 400)
    await assert.rejects(executarAcao(CH, tec(EQ1), { acao: 'REGISTRAR_TESTES', versao: g.versao, dados: { potenciaDbm: -20 } }), (e: any) => e.status === 400, 'resultado e obrigatorio')
    g = await executarAcao(CH, tec(EQ1), { acao: 'REGISTRAR_TESTES', versao: g.versao, dados: { resultado: 'REPROVADO', potenciaDbm: -31, observacao: 'Atenuacao alta' } })
    assert.equal(g.etapas.find(e => e.chave === 'TESTES')!.status, 'BLOQUEADO')
    assert.ok(g.pendencias.some(p => p.tipo === 'TESTE_REPROVADO' && !p.resolvida))
    g = await executarAcao(CH, tec(EQ1), { acao: 'RESOLVER_PENDENCIA', versao: g.versao, dados: { pendenciaId: g.pendencias.find(p => !p.resolvida)!.pendenciaId, resolucao: 'Fusao refeita' } })
    g = await executarAcao(CH, tec(EQ1), { acao: 'REGISTRAR_TESTES', versao: g.versao, dados: { resultado: 'APROVADO', potenciaDbm: -21.4, downMbps: '480,5', upMbps: 470, checklist: [{ item: 'ONU sincronizada', ok: true }] } })
    const n = g.etapas.find(e => e.chave === 'TESTES')!
    assert.equal(n.status, 'CONCLUIDO')
    assert.ok(n.evidencias.some(x => x.valor === '-21.4 dBm') && n.evidencias.some(x => x.valor === '480.5 Mbps'))
  })

  it('ativacao so depois de a instalacao ser concluida, e so pelo NOC; o tecnico nao ativa', async () => {
    let g = (await carregarGrafo(CH, noc))!
    await assert.rejects(executarAcao(CH, noc, { acao: 'ATIVAR_ENCERRAR', versao: g.versao }), (e: any) => e.status === 403, 'ainda nao foi concluida')
    await prisma.chamado.update({ where: { id: CH }, data: { status: 'FINALIZADO', dataFim: new Date() } })
    g = (await carregarGrafo(CH, noc))!
    await assert.rejects(executarAcao(CH, tec(EQ1), { acao: 'ATIVAR_ENCERRAR', versao: g.versao }), (e: any) => e.status === 403)
    g = await executarAcao(CH, noc, { acao: 'ATIVAR_ENCERRAR', versao: g.versao, dados: { observacao: 'Ativado no IXC' } })
    assert.equal(g.progresso.concluidas >= 9, true)
    assert.equal(g.etapas.find(e => e.chave === 'ATIVACAO')!.status, 'CONCLUIDO')
    assert.equal(g.etapaAtual, null)
    assert.ok(await prisma.log.count({ where: { acao: 'INSTALACAO_ATIVAR_ENCERRAR', entidadeId: CH } }) >= 1, 'auditoria registrada')
  })

  it('o historico e imutavel: nenhum evento e apagado ao longo do fluxo', async () => {
    const inst = await prisma.instalacao.findUniqueOrThrow({ where: { chamadoId: CH } })
    const tipos = (await prisma.instalacaoEvento.findMany({ where: { instalacaoId: inst.id }, orderBy: { em: 'asc' } })).map(e => e.tipo)
    for (const esperado of ['CHAMADO_ABERTO', 'CHEGADA', 'PENDENCIA_ABERTA', 'PENDENCIA_RESOLVIDA', 'TESTES', 'ATIVACAO']) assert.ok(tipos.includes(esperado), esperado)
  })
})
