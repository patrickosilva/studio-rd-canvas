-- Studio RD V3 - Comissões, distribuição financeira, produtos, CPF, LTV/CAC.
--
-- Migration ADITIVA: somente cria tabelas, enums, colunas anuláveis, índices,
-- constraints e opções iniciais editáveis. Nenhum dado existente é alterado
-- ou removido. Clientes antigos permanecem sem CPF (cadastro incompleto) e
-- transações antigas permanecem sem apuração de comissão (não há cálculo
-- retroativo).

-- CreateEnum
CREATE TYPE "CanalCadastroCliente" AS ENUM ('AUTOCADASTRO', 'GOOGLE', 'ADMINISTRADOR', 'FUNCIONARIO');

-- CreateEnum
CREATE TYPE "StatusVendaProduto" AS ENUM ('CONCLUIDA', 'CANCELADA', 'ESTORNADA');

-- CreateEnum
CREATE TYPE "TipoItemFinanceiro" AS ENUM ('SERVICO', 'PRODUTO');

-- CreateEnum
CREATE TYPE "TipoBeneficiario" AS ENUM ('BARBEARIA', 'PROPRIETARIO', 'ADMINISTRADOR', 'SOCIO', 'OUTRO');

-- CreateEnum
CREATE TYPE "OrigemApuracao" AS ENUM ('ATENDIMENTO', 'VENDA_PRODUTO');

-- CreateEnum
CREATE TYPE "StatusApuracao" AS ENUM ('APURADA', 'PENDENTE_CONFIGURACAO', 'ESTORNADA', 'SUBSTITUIDA');

-- CreateEnum
CREATE TYPE "PapelLancamento" AS ENUM ('COMISSAO_PROFISSIONAL', 'PARTICIPACAO', 'RESTANTE');

-- CreateEnum
CREATE TYPE "StatusLancamento" AS ENUM ('PENDENTE', 'PAGO', 'RETIDO', 'ESTORNADO');

-- CreateEnum
CREATE TYPE "TipoCategoriaDespesa" AS ENUM ('AQUISICAO_CLIENTES', 'CUSTO_VARIAVEL', 'TAXA_TRANSACAO', 'TRIBUTO', 'DESPESA_OPERACIONAL', 'OUTRO');

-- CreateEnum
CREATE TYPE "StatusDespesa" AS ENUM ('ATIVA', 'CANCELADA');

-- AlterTable
ALTER TABLE "Usuario" ADD COLUMN     "cadastradoPorUsuarioId" TEXT,
ADD COLUMN     "canalCadastro" "CanalCadastroCliente",
ADD COLUMN     "cpfAtualizadoEm" TIMESTAMP(3),
ADD COLUMN     "cpfCriptografado" TEXT,
ADD COLUMN     "cpfFinal" VARCHAR(4),
ADD COLUMN     "cpfHash" TEXT,
ADD COLUMN     "origemAquisicaoId" TEXT;

-- AlterTable
ALTER TABLE "Servico" ADD COLUMN     "custoVariavelCentavos" INTEGER;

-- CreateTable
CREATE TABLE "Produto" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "descricao" TEXT,
    "precoCentavos" INTEGER NOT NULL,
    "custoCentavos" INTEGER,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Produto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendaProduto" (
    "id" TEXT NOT NULL,
    "clienteId" TEXT,
    "registradoPorUsuarioId" TEXT NOT NULL,
    "status" "StatusVendaProduto" NOT NULL DEFAULT 'CONCLUIDA',
    "formaPagamento" "FormaPagamento" NOT NULL,
    "subtotalCentavos" INTEGER NOT NULL,
    "descontoCentavos" INTEGER NOT NULL DEFAULT 0,
    "totalCentavos" INTEGER NOT NULL,
    "vendidoEm" TIMESTAMP(3) NOT NULL,
    "observacao" TEXT,
    "chaveIdempotencia" TEXT NOT NULL,
    "canceladoEm" TIMESTAMP(3),
    "canceladoPorUsuarioId" TEXT,
    "motivoCancelamento" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VendaProduto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ItemVendaProduto" (
    "id" TEXT NOT NULL,
    "vendaId" TEXT NOT NULL,
    "produtoId" TEXT NOT NULL,
    "profissionalId" TEXT NOT NULL,
    "nomeProduto" TEXT NOT NULL,
    "quantidade" INTEGER NOT NULL,
    "precoUnitarioCentavos" INTEGER NOT NULL,
    "subtotalCentavos" INTEGER NOT NULL,
    "descontoCentavos" INTEGER NOT NULL DEFAULT 0,
    "totalCentavos" INTEGER NOT NULL,
    "custoUnitarioCentavos" INTEGER,

    CONSTRAINT "ItemVendaProduto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegraComissao" (
    "id" TEXT NOT NULL,
    "profissionalId" TEXT NOT NULL,
    "tipoItem" "TipoItemFinanceiro" NOT NULL,
    "servicoId" TEXT,
    "produtoId" TEXT,
    "percentualBps" INTEGER NOT NULL,
    "vigenteDesde" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "vigenteAte" TIMESTAMP(3),
    "chaveAtiva" TEXT,
    "criadoPorUsuarioId" TEXT NOT NULL,
    "encerradoPorUsuarioId" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RegraComissao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BeneficiarioFinanceiro" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "tipo" "TipoBeneficiario" NOT NULL,
    "usuarioId" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BeneficiarioFinanceiro_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegraDistribuicao" (
    "id" TEXT NOT NULL,
    "tipoItem" "TipoItemFinanceiro" NOT NULL,
    "versao" INTEGER NOT NULL,
    "beneficiarioRestanteId" TEXT NOT NULL,
    "vigenteDesde" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "vigenteAte" TIMESTAMP(3),
    "chaveAtiva" TEXT,
    "observacao" TEXT,
    "criadoPorUsuarioId" TEXT NOT NULL,
    "encerradoPorUsuarioId" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RegraDistribuicao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ParcelaRegraDistribuicao" (
    "id" TEXT NOT NULL,
    "regraId" TEXT NOT NULL,
    "beneficiarioId" TEXT NOT NULL,
    "percentualBps" INTEGER NOT NULL,

    CONSTRAINT "ParcelaRegraDistribuicao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApuracaoFinanceira" (
    "id" TEXT NOT NULL,
    "origem" "OrigemApuracao" NOT NULL,
    "agendamentoId" TEXT,
    "itemVendaId" TEXT,
    "tipoItem" "TipoItemFinanceiro" NOT NULL,
    "servicoId" TEXT,
    "produtoId" TEXT,
    "profissionalId" TEXT NOT NULL,
    "clienteId" TEXT,
    "descricaoItem" TEXT NOT NULL,
    "quantidade" INTEGER NOT NULL DEFAULT 1,
    "valorOriginalCentavos" INTEGER NOT NULL,
    "descontoCentavos" INTEGER NOT NULL,
    "valorEfetivoCentavos" INTEGER NOT NULL,
    "baseCalculoCentavos" INTEGER NOT NULL,
    "baseCalculo" TEXT NOT NULL,
    "custoDiretoCentavos" INTEGER,
    "formaPagamento" "FormaPagamento",
    "dataCompetencia" TIMESTAMP(3) NOT NULL,
    "efetivadoEm" TIMESTAMP(3) NOT NULL,
    "calculadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "StatusApuracao" NOT NULL,
    "motivoPendencia" TEXT,
    "regraComissaoId" TEXT,
    "percentualComissaoBps" INTEGER,
    "regraDistribuicaoId" TEXT,
    "snapshotRegras" JSONB,
    "versao" INTEGER NOT NULL DEFAULT 1,
    "chaveAtiva" TEXT,
    "substituidaPorId" TEXT,
    "estornadoEm" TIMESTAMP(3),
    "motivoEstorno" TEXT,
    "criadoPorUsuarioId" TEXT,

    CONSTRAINT "ApuracaoFinanceira_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LancamentoDistribuicao" (
    "id" TEXT NOT NULL,
    "apuracaoId" TEXT NOT NULL,
    "papel" "PapelLancamento" NOT NULL,
    "profissionalId" TEXT,
    "beneficiarioId" TEXT,
    "nomeBeneficiario" TEXT NOT NULL,
    "percentualBps" INTEGER NOT NULL,
    "valorCentavos" INTEGER NOT NULL,
    "status" "StatusLancamento" NOT NULL,
    "dataCompetencia" TIMESTAMP(3) NOT NULL,
    "pagamentoId" TEXT,
    "pagoEm" TIMESTAMP(3),
    "estornadoEm" TIMESTAMP(3),
    "motivoEstorno" TEXT,
    "compensadoEm" TIMESTAMP(3),
    "compensadoPagamentoId" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LancamentoDistribuicao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PagamentoRepasse" (
    "id" TEXT NOT NULL,
    "profissionalId" TEXT,
    "beneficiarioId" TEXT,
    "valorCentavos" INTEGER NOT NULL,
    "valorLancamentosCentavos" INTEGER NOT NULL DEFAULT 0,
    "valorCompensadoCentavos" INTEGER NOT NULL DEFAULT 0,
    "pagoEm" TIMESTAMP(3) NOT NULL,
    "formaPagamento" "FormaPagamento",
    "observacao" TEXT,
    "registradoPorUsuarioId" TEXT NOT NULL,
    "chaveIdempotencia" TEXT NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PagamentoRepasse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegistroAuditoria" (
    "id" TEXT NOT NULL,
    "entidade" TEXT NOT NULL,
    "entidadeId" TEXT,
    "acao" TEXT NOT NULL,
    "usuarioId" TEXT,
    "antes" JSONB,
    "depois" JSONB,
    "observacao" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RegistroAuditoria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrigemAquisicao" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "ordem" INTEGER NOT NULL DEFAULT 0,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrigemAquisicao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CategoriaDespesa" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "tipo" "TipoCategoriaDespesa" NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CategoriaDespesa_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DespesaFinanceira" (
    "id" TEXT NOT NULL,
    "descricao" TEXT NOT NULL,
    "valorCentavos" INTEGER NOT NULL,
    "pagoEm" TIMESTAMP(3) NOT NULL,
    "competenciaEm" TIMESTAMP(3) NOT NULL,
    "categoriaId" TEXT NOT NULL,
    "origemAquisicaoId" TEXT,
    "campanha" TEXT,
    "clienteId" TEXT,
    "observacao" TEXT,
    "status" "StatusDespesa" NOT NULL DEFAULT 'ATIVA',
    "registradoPorUsuarioId" TEXT NOT NULL,
    "canceladoEm" TIMESTAMP(3),
    "canceladoPorUsuarioId" TEXT,
    "motivoCancelamento" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DespesaFinanceira_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Produto_nome_key" ON "Produto"("nome");

-- CreateIndex
CREATE INDEX "Produto_ativo_idx" ON "Produto"("ativo");

-- CreateIndex
CREATE UNIQUE INDEX "VendaProduto_chaveIdempotencia_key" ON "VendaProduto"("chaveIdempotencia");

-- CreateIndex
CREATE INDEX "VendaProduto_vendidoEm_idx" ON "VendaProduto"("vendidoEm");

-- CreateIndex
CREATE INDEX "VendaProduto_clienteId_idx" ON "VendaProduto"("clienteId");

-- CreateIndex
CREATE INDEX "VendaProduto_status_vendidoEm_idx" ON "VendaProduto"("status", "vendidoEm");

-- CreateIndex
CREATE INDEX "ItemVendaProduto_vendaId_idx" ON "ItemVendaProduto"("vendaId");

-- CreateIndex
CREATE INDEX "ItemVendaProduto_produtoId_idx" ON "ItemVendaProduto"("produtoId");

-- CreateIndex
CREATE INDEX "ItemVendaProduto_profissionalId_idx" ON "ItemVendaProduto"("profissionalId");

-- CreateIndex
CREATE UNIQUE INDEX "RegraComissao_chaveAtiva_key" ON "RegraComissao"("chaveAtiva");

-- CreateIndex
CREATE INDEX "RegraComissao_profissionalId_tipoItem_vigenteDesde_idx" ON "RegraComissao"("profissionalId", "tipoItem", "vigenteDesde");

-- CreateIndex
CREATE INDEX "RegraComissao_servicoId_idx" ON "RegraComissao"("servicoId");

-- CreateIndex
CREATE INDEX "RegraComissao_produtoId_idx" ON "RegraComissao"("produtoId");

-- CreateIndex
CREATE INDEX "BeneficiarioFinanceiro_ativo_idx" ON "BeneficiarioFinanceiro"("ativo");

-- CreateIndex
CREATE UNIQUE INDEX "RegraDistribuicao_chaveAtiva_key" ON "RegraDistribuicao"("chaveAtiva");

-- CreateIndex
CREATE INDEX "RegraDistribuicao_tipoItem_vigenteDesde_idx" ON "RegraDistribuicao"("tipoItem", "vigenteDesde");

-- CreateIndex
CREATE UNIQUE INDEX "RegraDistribuicao_tipoItem_versao_key" ON "RegraDistribuicao"("tipoItem", "versao");

-- CreateIndex
CREATE UNIQUE INDEX "ParcelaRegraDistribuicao_regraId_beneficiarioId_key" ON "ParcelaRegraDistribuicao"("regraId", "beneficiarioId");

-- CreateIndex
CREATE UNIQUE INDEX "ApuracaoFinanceira_chaveAtiva_key" ON "ApuracaoFinanceira"("chaveAtiva");

-- CreateIndex
CREATE INDEX "ApuracaoFinanceira_dataCompetencia_idx" ON "ApuracaoFinanceira"("dataCompetencia");

-- CreateIndex
CREATE INDEX "ApuracaoFinanceira_status_dataCompetencia_idx" ON "ApuracaoFinanceira"("status", "dataCompetencia");

-- CreateIndex
CREATE INDEX "ApuracaoFinanceira_profissionalId_dataCompetencia_idx" ON "ApuracaoFinanceira"("profissionalId", "dataCompetencia");

-- CreateIndex
CREATE INDEX "ApuracaoFinanceira_clienteId_idx" ON "ApuracaoFinanceira"("clienteId");

-- CreateIndex
CREATE INDEX "ApuracaoFinanceira_agendamentoId_idx" ON "ApuracaoFinanceira"("agendamentoId");

-- CreateIndex
CREATE INDEX "ApuracaoFinanceira_itemVendaId_idx" ON "ApuracaoFinanceira"("itemVendaId");

-- CreateIndex
CREATE INDEX "LancamentoDistribuicao_apuracaoId_idx" ON "LancamentoDistribuicao"("apuracaoId");

-- CreateIndex
CREATE INDEX "LancamentoDistribuicao_status_dataCompetencia_idx" ON "LancamentoDistribuicao"("status", "dataCompetencia");

-- CreateIndex
CREATE INDEX "LancamentoDistribuicao_profissionalId_status_idx" ON "LancamentoDistribuicao"("profissionalId", "status");

-- CreateIndex
CREATE INDEX "LancamentoDistribuicao_beneficiarioId_status_idx" ON "LancamentoDistribuicao"("beneficiarioId", "status");

-- CreateIndex
CREATE INDEX "LancamentoDistribuicao_pagamentoId_idx" ON "LancamentoDistribuicao"("pagamentoId");

-- CreateIndex
CREATE INDEX "LancamentoDistribuicao_compensadoPagamentoId_idx" ON "LancamentoDistribuicao"("compensadoPagamentoId");

-- CreateIndex
CREATE UNIQUE INDEX "PagamentoRepasse_chaveIdempotencia_key" ON "PagamentoRepasse"("chaveIdempotencia");

-- CreateIndex
CREATE INDEX "PagamentoRepasse_pagoEm_idx" ON "PagamentoRepasse"("pagoEm");

-- CreateIndex
CREATE INDEX "PagamentoRepasse_profissionalId_idx" ON "PagamentoRepasse"("profissionalId");

-- CreateIndex
CREATE INDEX "PagamentoRepasse_beneficiarioId_idx" ON "PagamentoRepasse"("beneficiarioId");

-- CreateIndex
CREATE INDEX "RegistroAuditoria_entidade_entidadeId_idx" ON "RegistroAuditoria"("entidade", "entidadeId");

-- CreateIndex
CREATE INDEX "RegistroAuditoria_criadoEm_idx" ON "RegistroAuditoria"("criadoEm");

-- CreateIndex
CREATE UNIQUE INDEX "OrigemAquisicao_nome_key" ON "OrigemAquisicao"("nome");

-- CreateIndex
CREATE UNIQUE INDEX "CategoriaDespesa_nome_key" ON "CategoriaDespesa"("nome");

-- CreateIndex
CREATE INDEX "DespesaFinanceira_competenciaEm_idx" ON "DespesaFinanceira"("competenciaEm");

-- CreateIndex
CREATE INDEX "DespesaFinanceira_status_competenciaEm_idx" ON "DespesaFinanceira"("status", "competenciaEm");

-- CreateIndex
CREATE INDEX "DespesaFinanceira_categoriaId_idx" ON "DespesaFinanceira"("categoriaId");

-- CreateIndex
CREATE INDEX "DespesaFinanceira_origemAquisicaoId_idx" ON "DespesaFinanceira"("origemAquisicaoId");

-- CreateIndex
CREATE INDEX "DespesaFinanceira_clienteId_idx" ON "DespesaFinanceira"("clienteId");

-- CreateIndex
CREATE UNIQUE INDEX "Usuario_cpfHash_key" ON "Usuario"("cpfHash");

-- CreateIndex
CREATE INDEX "Usuario_papel_criadoEm_idx" ON "Usuario"("papel", "criadoEm");

-- CreateIndex
CREATE INDEX "Usuario_origemAquisicaoId_idx" ON "Usuario"("origemAquisicaoId");

-- AddForeignKey
ALTER TABLE "Usuario" ADD CONSTRAINT "Usuario_origemAquisicaoId_fkey" FOREIGN KEY ("origemAquisicaoId") REFERENCES "OrigemAquisicao"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Usuario" ADD CONSTRAINT "Usuario_cadastradoPorUsuarioId_fkey" FOREIGN KEY ("cadastradoPorUsuarioId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendaProduto" ADD CONSTRAINT "VendaProduto_clienteId_fkey" FOREIGN KEY ("clienteId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemVendaProduto" ADD CONSTRAINT "ItemVendaProduto_vendaId_fkey" FOREIGN KEY ("vendaId") REFERENCES "VendaProduto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemVendaProduto" ADD CONSTRAINT "ItemVendaProduto_produtoId_fkey" FOREIGN KEY ("produtoId") REFERENCES "Produto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemVendaProduto" ADD CONSTRAINT "ItemVendaProduto_profissionalId_fkey" FOREIGN KEY ("profissionalId") REFERENCES "Profissional"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegraComissao" ADD CONSTRAINT "RegraComissao_profissionalId_fkey" FOREIGN KEY ("profissionalId") REFERENCES "Profissional"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegraComissao" ADD CONSTRAINT "RegraComissao_servicoId_fkey" FOREIGN KEY ("servicoId") REFERENCES "Servico"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegraComissao" ADD CONSTRAINT "RegraComissao_produtoId_fkey" FOREIGN KEY ("produtoId") REFERENCES "Produto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegraDistribuicao" ADD CONSTRAINT "RegraDistribuicao_beneficiarioRestanteId_fkey" FOREIGN KEY ("beneficiarioRestanteId") REFERENCES "BeneficiarioFinanceiro"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParcelaRegraDistribuicao" ADD CONSTRAINT "ParcelaRegraDistribuicao_regraId_fkey" FOREIGN KEY ("regraId") REFERENCES "RegraDistribuicao"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParcelaRegraDistribuicao" ADD CONSTRAINT "ParcelaRegraDistribuicao_beneficiarioId_fkey" FOREIGN KEY ("beneficiarioId") REFERENCES "BeneficiarioFinanceiro"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApuracaoFinanceira" ADD CONSTRAINT "ApuracaoFinanceira_agendamentoId_fkey" FOREIGN KEY ("agendamentoId") REFERENCES "Agendamento"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApuracaoFinanceira" ADD CONSTRAINT "ApuracaoFinanceira_itemVendaId_fkey" FOREIGN KEY ("itemVendaId") REFERENCES "ItemVendaProduto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApuracaoFinanceira" ADD CONSTRAINT "ApuracaoFinanceira_profissionalId_fkey" FOREIGN KEY ("profissionalId") REFERENCES "Profissional"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApuracaoFinanceira" ADD CONSTRAINT "ApuracaoFinanceira_clienteId_fkey" FOREIGN KEY ("clienteId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LancamentoDistribuicao" ADD CONSTRAINT "LancamentoDistribuicao_apuracaoId_fkey" FOREIGN KEY ("apuracaoId") REFERENCES "ApuracaoFinanceira"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LancamentoDistribuicao" ADD CONSTRAINT "LancamentoDistribuicao_profissionalId_fkey" FOREIGN KEY ("profissionalId") REFERENCES "Profissional"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LancamentoDistribuicao" ADD CONSTRAINT "LancamentoDistribuicao_beneficiarioId_fkey" FOREIGN KEY ("beneficiarioId") REFERENCES "BeneficiarioFinanceiro"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LancamentoDistribuicao" ADD CONSTRAINT "LancamentoDistribuicao_pagamentoId_fkey" FOREIGN KEY ("pagamentoId") REFERENCES "PagamentoRepasse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LancamentoDistribuicao" ADD CONSTRAINT "LancamentoDistribuicao_compensadoPagamentoId_fkey" FOREIGN KEY ("compensadoPagamentoId") REFERENCES "PagamentoRepasse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PagamentoRepasse" ADD CONSTRAINT "PagamentoRepasse_profissionalId_fkey" FOREIGN KEY ("profissionalId") REFERENCES "Profissional"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PagamentoRepasse" ADD CONSTRAINT "PagamentoRepasse_beneficiarioId_fkey" FOREIGN KEY ("beneficiarioId") REFERENCES "BeneficiarioFinanceiro"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DespesaFinanceira" ADD CONSTRAINT "DespesaFinanceira_categoriaId_fkey" FOREIGN KEY ("categoriaId") REFERENCES "CategoriaDespesa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DespesaFinanceira" ADD CONSTRAINT "DespesaFinanceira_origemAquisicaoId_fkey" FOREIGN KEY ("origemAquisicaoId") REFERENCES "OrigemAquisicao"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DespesaFinanceira" ADD CONSTRAINT "DespesaFinanceira_clienteId_fkey" FOREIGN KEY ("clienteId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Integridade financeira (também validada no backend)
-- ---------------------------------------------------------------------------
ALTER TABLE "RegraComissao" ADD CONSTRAINT "RegraComissao_percentual_check" CHECK ("percentualBps" >= 0 AND "percentualBps" <= 10000);
ALTER TABLE "RegraComissao" ADD CONSTRAINT "RegraComissao_item_check" CHECK (
  ("tipoItem" = 'SERVICO' AND "produtoId" IS NULL) OR ("tipoItem" = 'PRODUTO' AND "servicoId" IS NULL)
);
ALTER TABLE "ParcelaRegraDistribuicao" ADD CONSTRAINT "ParcelaRegraDistribuicao_percentual_check" CHECK ("percentualBps" >= 0 AND "percentualBps" <= 10000);
ALTER TABLE "LancamentoDistribuicao" ADD CONSTRAINT "LancamentoDistribuicao_valores_check" CHECK ("percentualBps" >= 0 AND "percentualBps" <= 10000 AND "valorCentavos" >= 0);
ALTER TABLE "ApuracaoFinanceira" ADD CONSTRAINT "ApuracaoFinanceira_valores_check" CHECK (
  "valorOriginalCentavos" >= 0 AND "descontoCentavos" >= 0 AND "valorEfetivoCentavos" >= 0 AND "baseCalculoCentavos" >= 0
  AND ("agendamentoId" IS NOT NULL OR "itemVendaId" IS NOT NULL)
);
ALTER TABLE "Produto" ADD CONSTRAINT "Produto_valores_check" CHECK ("precoCentavos" >= 0 AND ("custoCentavos" IS NULL OR "custoCentavos" >= 0));
ALTER TABLE "Servico" ADD CONSTRAINT "Servico_custo_variavel_check" CHECK ("custoVariavelCentavos" IS NULL OR "custoVariavelCentavos" >= 0);
ALTER TABLE "VendaProduto" ADD CONSTRAINT "VendaProduto_valores_check" CHECK (
  "subtotalCentavos" >= 0 AND "descontoCentavos" >= 0 AND "totalCentavos" >= 0 AND "totalCentavos" = "subtotalCentavos" - "descontoCentavos"
);
ALTER TABLE "ItemVendaProduto" ADD CONSTRAINT "ItemVendaProduto_valores_check" CHECK (
  "quantidade" > 0 AND "precoUnitarioCentavos" >= 0 AND "descontoCentavos" >= 0 AND "totalCentavos" >= 0
  AND "subtotalCentavos" = "quantidade" * "precoUnitarioCentavos" AND "totalCentavos" = "subtotalCentavos" - "descontoCentavos"
);
ALTER TABLE "PagamentoRepasse" ADD CONSTRAINT "PagamentoRepasse_valor_check" CHECK ("valorCentavos" > 0 AND ("profissionalId" IS NOT NULL OR "beneficiarioId" IS NOT NULL));
ALTER TABLE "DespesaFinanceira" ADD CONSTRAINT "DespesaFinanceira_valor_check" CHECK ("valorCentavos" > 0);
ALTER TABLE "Usuario" ADD CONSTRAINT "Usuario_cpf_final_check" CHECK ("cpfFinal" IS NULL OR "cpfFinal" ~ '^[0-9]{4}$');

-- ---------------------------------------------------------------------------
-- Opções iniciais (somente rótulos, editáveis/desativáveis pelo administrador)
-- ---------------------------------------------------------------------------
INSERT INTO "OrigemAquisicao" ("id", "nome", "ordem", "atualizadoEm") VALUES
  (gen_random_uuid()::text, 'Instagram', 10, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Google', 20, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'WhatsApp', 30, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Indicação', 40, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Tráfego pago', 50, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Atendimento presencial', 60, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Outros', 90, CURRENT_TIMESTAMP)
ON CONFLICT ("nome") DO NOTHING;

INSERT INTO "CategoriaDespesa" ("id", "nome", "tipo", "atualizadoEm") VALUES
  (gen_random_uuid()::text, 'Anúncios e tráfego pago', 'AQUISICAO_CLIENTES', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Campanhas de marketing', 'AQUISICAO_CLIENTES', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Divulgação', 'AQUISICAO_CLIENTES', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Agência de marketing', 'AQUISICAO_CLIENTES', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Materiais publicitários', 'AQUISICAO_CLIENTES', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Ações promocionais', 'AQUISICAO_CLIENTES', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Outros custos de aquisição', 'AQUISICAO_CLIENTES', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Insumos de atendimento', 'CUSTO_VARIAVEL', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Taxas de meios de pagamento', 'TAXA_TRANSACAO', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Tributos', 'TRIBUTO', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'Despesas operacionais', 'DESPESA_OPERACIONAL', CURRENT_TIMESTAMP)
ON CONFLICT ("nome") DO NOTHING;
