// Central de Instalacoes: definicao UNICA das 12 etapas obrigatorias (compartilhada, controlada pelo backend).
// Nao existe tabela de etapas por instalacao: o fluxo e' este e so muda por codigo.

import type { ChaveEtapa } from './tipos'

export interface DefEtapa {
  chave: ChaveEtapa
  numero: number
  nome: string
  /** Nome do icone Lucide usado pela tela. */
  icone: string
  /** PONTUAL: concluida quando o fato acontece. EM_CURSO: fica "em andamento" desde o inicio ate a etapa seguinte acontecer. */
  modo: 'PONTUAL' | 'EM_CURSO'
  /**
   * Prazo (minutos) para a etapa ficar parada como etapa atual antes de ser marcada como atrasada.
   * Valores INICIAIS, a confirmar pela operacao; centralizados aqui para ajuste.
   */
  limiteMin: number
  /** Quem normalmente executa (so para a tela dizer "responsavel" quando o registro nao traz o autor). */
  papel: string
}

export const ETAPAS: DefEtapa[] = [
  { chave: 'VENDA', numero: 1, nome: 'Venda realizada', icone: 'ShoppingCart', modo: 'PONTUAL', limiteMin: 1440, papel: 'Vendas' },
  { chave: 'CADASTRO', numero: 2, nome: 'Cadastro concluído', icone: 'UserCheck', modo: 'PONTUAL', limiteMin: 1440, papel: 'Recepção' },
  { chave: 'LIBERADO', numero: 3, nome: 'Liberado para agendamento', icone: 'Unlock', modo: 'PONTUAL', limiteMin: 1440, papel: 'NOC' },
  { chave: 'AGENDADO', numero: 4, nome: 'Dia e horário agendados', icone: 'CalendarClock', modo: 'PONTUAL', limiteMin: 1440, papel: 'Recepção/NOC' },
  { chave: 'EQUIPE', numero: 5, nome: 'Equipe selecionada', icone: 'Users', modo: 'PONTUAL', limiteMin: 240, papel: 'Gestor/NOC' },
  { chave: 'NOTIFICADA', numero: 6, nome: 'Equipe notificada', icone: 'BellRing', modo: 'PONTUAL', limiteMin: 30, papel: 'Sistema' },
  { chave: 'A_CAMINHO', numero: 7, nome: 'Equipe a caminho', icone: 'Truck', modo: 'EM_CURSO', limiteMin: 90, papel: 'Equipe' },
  { chave: 'NO_LOCAL', numero: 8, nome: 'Equipe no local', icone: 'MapPin', modo: 'PONTUAL', limiteMin: 30, papel: 'Equipe' },
  { chave: 'INICIADA', numero: 9, nome: 'Instalação iniciada', icone: 'Wrench', modo: 'EM_CURSO', limiteMin: 240, papel: 'Equipe' },
  { chave: 'TESTES', numero: 10, nome: 'Testes realizados', icone: 'Gauge', modo: 'PONTUAL', limiteMin: 60, papel: 'Equipe' },
  { chave: 'CONCLUIDA', numero: 11, nome: 'Instalação concluída', icone: 'PackageCheck', modo: 'PONTUAL', limiteMin: 60, papel: 'Equipe' },
  { chave: 'ATIVACAO', numero: 12, nome: 'Ativação e encerramento', icone: 'Power', modo: 'PONTUAL', limiteMin: 480, papel: 'NOC' },
]

export const ORDEM: ChaveEtapa[] = ETAPAS.map(e => e.chave)
export const ETAPA_POR_CHAVE = Object.fromEntries(ETAPAS.map(e => [e.chave, e])) as Record<ChaveEtapa, DefEtapa>
export const idEtapa = (instalacaoId: string, chave: ChaveEtapa) => `${instalacaoId}:${chave}`
