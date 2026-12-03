// Central de Instalacoes: posicionamento AUTOMATICO dos cards em zigue-zague (serpentina), sem sobreposicao.
// Funcao pura e deterministica: a posicao nao e' gravada nem editavel; so o status vem do servidor.

export const LARGURA_CARD = 232
export const ALTURA_CARD = 128
const VAO_X = 44
/** Espaco entre linhas: comporta o card de pendencia (ramo) pendurado abaixo da etapa. */
const VAO_Y = 150

export interface PosicaoCard { x: number; y: number; linha: number; coluna: number; sentido: 'D' | 'E' }

/** Quantas colunas cabem na largura do canvas (px). */
export const colunasPara = (largura: number) => (largura >= 1080 ? 4 : largura >= 780 ? 3 : largura >= 520 ? 2 : 1)

export function posicoesSerpentina(total: number, colunas: number): PosicaoCard[] {
  return Array.from({ length: total }, (_, i) => {
    const linha = Math.floor(i / colunas)
    const k = i % colunas
    const sentido: 'D' | 'E' = linha % 2 === 0 ? 'D' : 'E'
    const coluna = sentido === 'D' ? k : colunas - 1 - k
    return { x: coluna * (LARGURA_CARD + VAO_X), y: linha * (ALTURA_CARD + VAO_Y), linha, coluna, sentido }
  })
}

/** Ids dos pontos de conexao de cada aresta principal i -> i+1 (cada card tem pontos nos 4 lados). */
export function pontosDaAresta(i: number, colunas: number): { origem: string; destino: string } {
  const mesmaLinha = Math.floor(i / colunas) === Math.floor((i + 1) / colunas)
  if (!mesmaLinha) return { origem: 'sb', destino: 'tt' }
  return Math.floor(i / colunas) % 2 === 0 ? { origem: 'sr', destino: 'tl' } : { origem: 'sl', destino: 'tr' }
}

/** Card de pendencia: logo abaixo da etapa, deslocado para o lado livre. Com 1 coluna vai para a direita. */
export function posicaoPendencia(pai: PosicaoCard, colunas: number, indice: number): { x: number; y: number } {
  if (colunas === 1) return { x: pai.x + LARGURA_CARD + VAO_X, y: pai.y + indice * 112 }
  const desloc = pai.sentido === 'D' ? 120 : -120
  return { x: pai.x + desloc, y: pai.y + ALTURA_CARD + 16 + indice * 104 }
}
