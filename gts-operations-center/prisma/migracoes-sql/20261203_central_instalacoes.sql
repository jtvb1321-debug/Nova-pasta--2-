-- Central de Instalacoes: 3 tabelas NOVAS (instalacoes, instalacao_eventos, instalacao_pendencias). Nenhuma tabela existente e' alterada
-- (so chaves estrangeiras DAS novas PARA "chamados"). Nada e' apagado ou modificado.
-- Tudo ou nada (BEGIN/COMMIT). Aplicar APENAS depois de backup e com aprovacao, ANTES de subir o app.
-- Arquivo em UTF-8: aplicar com  psql -f  (nao por pipe do PowerShell 5.1).

BEGIN;

-- CreateTable
CREATE TABLE "instalacoes" (
    "id" TEXT NOT NULL,
    "chamadoId" TEXT NOT NULL,
    "vendaId" TEXT,
    "versao" INTEGER NOT NULL DEFAULT 1,
    "criadoPor" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "instalacoes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "instalacao_eventos" (
    "id" TEXT NOT NULL,
    "instalacaoId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "etapa" TEXT,
    "em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atorId" TEXT,
    "atorNome" TEXT,
    "dados" JSONB,

    CONSTRAINT "instalacao_eventos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "instalacao_pendencias" (
    "id" TEXT NOT NULL,
    "instalacaoId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "etapa" TEXT NOT NULL,
    "motivo" TEXT NOT NULL,
    "responsavel" TEXT,
    "abertaEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "abertaPor" TEXT,
    "resolvidaEm" TIMESTAMP(3),
    "resolvidaPor" TEXT,
    "resolucao" TEXT,

    CONSTRAINT "instalacao_pendencias_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "instalacoes_chamadoId_key" ON "instalacoes"("chamadoId");

-- CreateIndex
CREATE INDEX "instalacao_eventos_instalacaoId_em_idx" ON "instalacao_eventos"("instalacaoId", "em");

-- CreateIndex
CREATE INDEX "instalacao_pendencias_instalacaoId_abertaEm_idx" ON "instalacao_pendencias"("instalacaoId", "abertaEm");

-- AddForeignKey
ALTER TABLE "instalacoes" ADD CONSTRAINT "instalacoes_chamadoId_fkey" FOREIGN KEY ("chamadoId") REFERENCES "chamados"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instalacao_eventos" ADD CONSTRAINT "instalacao_eventos_instalacaoId_fkey" FOREIGN KEY ("instalacaoId") REFERENCES "instalacoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "instalacao_pendencias" ADD CONSTRAINT "instalacao_pendencias_instalacaoId_fkey" FOREIGN KEY ("instalacaoId") REFERENCES "instalacoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;


COMMIT;
