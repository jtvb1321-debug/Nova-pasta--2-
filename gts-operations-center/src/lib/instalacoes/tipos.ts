// Central de Instalacoes: tipos compartilhados entre servidor (derivacao, API) e tela (canvas).
// O servidor e' a UNICA fonte do estado das etapas; a tela so desenha o que recebe.

export type ChaveEtapa =
  | 'VENDA' | 'CADASTRO' | 'LIBERADO' | 'AGENDADO' | 'EQUIPE' | 'NOTIFICADA'
  | 'A_CAMINHO' | 'NO_LOCAL' | 'INICIADA' | 'TESTES' | 'CONCLUIDA' | 'ATIVACAO'

export type StatusEtapa = 'CONCLUIDO' | 'ATUAL' | 'PENDENTE' | 'ATRASADO' | 'BLOQUEADO' | 'PAUSADO' | 'CANCELADO' | 'NAO_REGISTRADO'

export type TipoPendencia =
  | 'MATERIAL' | 'CLIENTE_AUSENTE' | 'PROBLEMA_TECNICO' | 'REAGENDAMENTO' | 'EQUIPAMENTO'
  | 'TESTE_REPROVADO' | 'RETORNO_TECNICO' | 'AGUARDANDO_LIBERACAO'

export type AcaoInstalacao =
  | 'AGENDAR' | 'ALTERAR_EQUIPE' | 'REGISTRAR_CHEGADA' | 'REGISTRAR_TESTES'
  | 'ATIVAR_ENCERRAR' | 'ABRIR_PENDENCIA' | 'RESOLVER_PENDENCIA'

export type TipoEvento =
  | 'CHAMADO_ABERTO' | 'AGENDADO' | 'REAGENDADO' | 'EQUIPE_DEFINIDA' | 'EQUIPE_ALTERADA' | 'EQUIPE_NOTIFICADA'
  | 'A_CAMINHO' | 'CHEGADA' | 'INICIADA' | 'TESTES' | 'FINALIZADA' | 'ATIVACAO'
  | 'PENDENCIA_ABERTA' | 'PENDENCIA_RESOLVIDA' | 'CANCELADA'

export const ROTULO_PENDENCIA: Record<TipoPendencia, string> = {
  MATERIAL: 'Aguardando material', CLIENTE_AUSENTE: 'Cliente ausente', PROBLEMA_TECNICO: 'Problema técnico',
  REAGENDAMENTO: 'Reagendamento', EQUIPAMENTO: 'Falta de equipamento', TESTE_REPROVADO: 'Teste reprovado',
  RETORNO_TECNICO: 'Retorno técnico', AGUARDANDO_LIBERACAO: 'Aguardando liberação',
}
/** Pausa (espera externa, sem culpa de ninguem) x bloqueio (algo precisa ser resolvido para seguir). */
export const PENDENCIA_PAUSA: TipoPendencia[] = ['CLIENTE_AUSENTE', 'REAGENDAMENTO']

export interface EvidenciaNo { tipo: 'FOTO' | 'TEXTO' | 'MEDIDA'; rotulo: string; valor?: string; url?: string }
export interface HistoricoNo { em: string; tipo: string; ator: string | null; resumo: string }

export interface NoEtapa {
  /** Estavel: o mesmo no tem sempre o mesmo id entre atualizacoes (o canvas nao remonta). */
  id: string
  instalacaoId: string
  chave: ChaveEtapa
  numero: number
  nome: string
  status: StatusEtapa
  /** Texto do status, mostrado junto do icone (o estado nunca depende so da cor). */
  statusRotulo: string
  responsavel: string | null
  equipe: string | null
  tecnicos: string[]
  inicioEm: string | null
  concluidoEm: string | null
  minutosNaEtapa: number | null
  atrasoMin: number | null
  observacoes: string | null
  pendenciaIds: string[]
  evidencias: EvidenciaNo[]
  acoes: AcaoInstalacao[]
  proximaAcao: string | null
  historico: HistoricoNo[]
  /** Pares rotulo/valor especificos da etapa (agendada para, potencia, velocidade...). */
  detalhes: { rotulo: string; valor: string }[]
}

export interface NoPendencia {
  id: string
  instalacaoId: string
  /** Id do registro (null quando vem de um sinal do proprio chamado, como "cliente ausente"). */
  pendenciaId: string | null
  etapa: ChaveEtapa
  tipo: TipoPendencia
  rotulo: string
  motivo: string
  responsavel: string | null
  abertaEm: string
  resolvidaEm: string | null
  resolucao: string | null
  minutosBloqueado: number
  resolvida: boolean
  origem: 'REGISTRO' | 'CHAMADO'
  acoes: AcaoInstalacao[]
}

export interface ArestaGrafo {
  id: string
  de: string
  ate: string
  /** CONCLUIDA verde; ATUAL azul animada (so a que leva a etapa atual); FUTURA cinza tracejada; BLOQUEIO destaque de atencao. */
  estado: 'CONCLUIDA' | 'ATUAL' | 'FUTURA' | 'BLOQUEIO'
  tipo: 'PRINCIPAL' | 'EXCECAO'
}

export interface CabecalhoInstalacao {
  cliente: string
  codigo: string
  plano: string | null
  enderecoResumo: string
  equipe: string | null
  tecnicos: string[]
  agendadoPara: string | null
  statusAtual: string
  sla: { limiteMin: number | null; decorridoMin: number | null; estourado: boolean | null; dentro: boolean | null } | null
  atualizadoEm: string
}

export interface GrafoInstalacao {
  instalacaoId: string
  chamadoId: string
  versao: number
  geradoEm: string
  cabecalho: CabecalhoInstalacao
  etapas: NoEtapa[]
  pendencias: NoPendencia[]
  arestas: ArestaGrafo[]
  progresso: { concluidas: number; total: number; pct: number }
  cancelado: boolean
  etapaAtual: ChaveEtapa | null
}

export interface ResumoInstalacao {
  chamadoId: string
  instalacaoId: string
  codigo: string
  cliente: string
  cidade: string
  equipe: string | null
  agendadoPara: string | null
  statusChamado: string
  etapaAtual: ChaveEtapa | null
  etapaAtualNome: string | null
  statusEtapa: StatusEtapa | null
  concluidas: number
  total: number
  atrasada: boolean
  bloqueada: boolean
  atualizadoEm: string
}
