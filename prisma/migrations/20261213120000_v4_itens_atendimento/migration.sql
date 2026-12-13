-- Studio RD V4 - Serviços extras no atendimento (ItemAtendimento).
--
-- Migration ADITIVA e retrocompatível:
-- - cria 3 enums, a tabela "ItemAtendimento", uma coluna anulável em
--   "ApuracaoFinanceira" ("itemAtendimentoId"), índices, FKs e CHECKs;
-- - NÃO altera nem remove dados existentes e NÃO faz backfill: atendimentos
--   antigos continuam sem itens e são lidos com o serviço principal implícito
--   (Agendamento."servicoId" e valores do agendamento);
-- - as chaves de apuração existentes ("ATENDIMENTO:{agendamentoId}") não mudam.
-- Reverter o código NÃO desfaz esta migration (ela é inerte para o código
-- anterior: tabela nova e coluna anulável não lidas por ele).

-- CreateEnum
CREATE TYPE "OrigemItemAtendimento" AS ENUM ('AGENDADO', 'EXTRA');

-- CreateEnum
CREATE TYPE "StatusItemAtendimento" AS ENUM ('ATIVO', 'REMOVIDO');

-- CreateEnum
CREATE TYPE "TratamentoRemocaoItem" AS ENUM ('SEM_VALOR', 'DEVOLVIDO_AO_CLIENTE', 'NAO_RECEBIDO');

-- AlterTable
ALTER TABLE "ApuracaoFinanceira" ADD COLUMN     "itemAtendimentoId" TEXT;

-- CreateTable
CREATE TABLE "ItemAtendimento" (
    "id" TEXT NOT NULL,
    "agendamentoId" TEXT NOT NULL,
    "servicoId" TEXT NOT NULL,
    "profissionalId" TEXT NOT NULL,
    "origem" "OrigemItemAtendimento" NOT NULL,
    "status" "StatusItemAtendimento" NOT NULL DEFAULT 'ATIVO',
    "nomeServico" TEXT NOT NULL,
    "precoUnitarioCentavos" INTEGER NOT NULL,
    "duracaoMinutos" INTEGER NOT NULL,
    "custoVariavelCentavos" INTEGER,
    "quantidade" INTEGER NOT NULL DEFAULT 1,
    "descontoCentavos" INTEGER NOT NULL DEFAULT 0,
    "valorFinalCentavos" INTEGER NOT NULL,
    "valorRecebidoCentavos" INTEGER,
    "cobertoAssinatura" BOOLEAN NOT NULL DEFAULT false,
    "formaPagamento" "FormaPagamento",
    "pagoEm" TIMESTAMP(3),
    "minutosAgendaAdicionados" INTEGER NOT NULL DEFAULT 0,
    "incluidoPorUsuarioId" TEXT,
    "incluidoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "incluidoAposConclusao" BOOLEAN NOT NULL DEFAULT false,
    "motivoInclusao" TEXT,
    "removidoPorUsuarioId" TEXT,
    "removidoEm" TIMESTAMP(3),
    "motivoRemocao" TEXT,
    "tratamentoRemocao" "TratamentoRemocaoItem",
    "chaveIdempotencia" TEXT,
    "chavePrincipal" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ItemAtendimento_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ItemAtendimento_chaveIdempotencia_key" ON "ItemAtendimento"("chaveIdempotencia");

-- CreateIndex
CREATE UNIQUE INDEX "ItemAtendimento_chavePrincipal_key" ON "ItemAtendimento"("chavePrincipal");

-- CreateIndex
CREATE INDEX "ItemAtendimento_agendamentoId_status_idx" ON "ItemAtendimento"("agendamentoId", "status");

-- CreateIndex
CREATE INDEX "ItemAtendimento_servicoId_idx" ON "ItemAtendimento"("servicoId");

-- CreateIndex
CREATE INDEX "ItemAtendimento_profissionalId_idx" ON "ItemAtendimento"("profissionalId");

-- CreateIndex
CREATE INDEX "ApuracaoFinanceira_itemAtendimentoId_idx" ON "ApuracaoFinanceira"("itemAtendimentoId");

-- CreateIndex
CREATE INDEX "ApuracaoFinanceira_status_id_idx" ON "ApuracaoFinanceira"("status", "id");

-- AddForeignKey
ALTER TABLE "ItemAtendimento" ADD CONSTRAINT "ItemAtendimento_agendamentoId_fkey" FOREIGN KEY ("agendamentoId") REFERENCES "Agendamento"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemAtendimento" ADD CONSTRAINT "ItemAtendimento_servicoId_fkey" FOREIGN KEY ("servicoId") REFERENCES "Servico"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemAtendimento" ADD CONSTRAINT "ItemAtendimento_profissionalId_fkey" FOREIGN KEY ("profissionalId") REFERENCES "Profissional"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApuracaoFinanceira" ADD CONSTRAINT "ApuracaoFinanceira_itemAtendimentoId_fkey" FOREIGN KEY ("itemAtendimentoId") REFERENCES "ItemAtendimento"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Integridade dos valores (centavos inteiros não negativos).
ALTER TABLE "ItemAtendimento"
  ADD CONSTRAINT "ItemAtendimento_valores_check" CHECK (
    "quantidade" > 0
    AND "precoUnitarioCentavos" >= 0
    AND "duracaoMinutos" >= 0
    AND "descontoCentavos" >= 0
    AND "valorFinalCentavos" >= 0
    AND ("valorRecebidoCentavos" IS NULL OR "valorRecebidoCentavos" >= 0)
    AND ("custoVariavelCentavos" IS NULL OR "custoVariavelCentavos" >= 0)
    AND "minutosAgendaAdicionados" >= 0
  );

-- Um único principal materializado por atendimento: somente o item AGENDADO
-- tem "chavePrincipal", sempre igual ao próprio "agendamentoId".
ALTER TABLE "ItemAtendimento"
  ADD CONSTRAINT "ItemAtendimento_chave_principal_check" CHECK (
    ("origem" = 'AGENDADO' AND "chavePrincipal" = "agendamentoId")
    OR ("origem" = 'EXTRA' AND "chavePrincipal" IS NULL)
  );

-- Remoção lógica sempre com autoria e data.
ALTER TABLE "ItemAtendimento"
  ADD CONSTRAINT "ItemAtendimento_remocao_check" CHECK (
    "status" = 'ATIVO' OR ("removidoEm" IS NOT NULL AND "tratamentoRemocao" IS NOT NULL)
  );
