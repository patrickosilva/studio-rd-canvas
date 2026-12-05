-- Studio RD V3.1 - Disponibilidade pública por profissional e agendamento sem conta.
--
-- Migration ADITIVA. Não remove tabelas, colunas ou registros e não altera
-- identificadores. Agendamentos, clientes, assinaturas e registros
-- financeiros existentes permanecem intactos.
--
-- 1) Usuario.email passa a aceitar nulo: um cliente pode existir apenas como
--    registro comercial (nome, CPF, telefone) criado pelo agendamento sem
--    conta. Registros existentes não mudam (todos continuam com e-mail). Sem
--    e-mail e sem senha não existe forma de login.
-- 2) Profissional.agendamentoPublico controla quem aparece no agendamento
--    online. Valor inicial: habilitado para todos, exceto perfis vinculados a
--    contas DONO (perfis criados automaticamente para a conta administrativa).
--    Esses perfis continuam ATIVOS: agenda interna, agendamentos da equipe,
--    histórico, financeiro e permissões não mudam. A configuração pode ser
--    alterada pelo administrador em Configurações > Profissionais.
-- 3) Agendamento recebe campos de origem, pendência de identificação,
--    idempotência e link de gestão (hash). Todos anuláveis ou com default.

-- CreateEnum
CREATE TYPE "OrigemAgendamento" AS ENUM ('CLIENTE_CONTA', 'VISITANTE', 'EQUIPE');

-- AlterEnum
ALTER TYPE "CanalCadastroCliente" ADD VALUE 'AGENDAMENTO_ONLINE';

-- AlterTable
ALTER TABLE "Usuario" ALTER COLUMN "email" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Profissional" ADD COLUMN     "agendamentoPublico" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Agendamento" ADD COLUMN     "chaveIdempotencia" TEXT,
ADD COLUMN     "contatoNomeInformado" TEXT,
ADD COLUMN     "contatoTelefoneInformado" TEXT,
ADD COLUMN     "identificacaoPendente" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "motivoPendenciaIdentificacao" TEXT,
ADD COLUMN     "origem" "OrigemAgendamento",
ADD COLUMN     "tokenGestaoExpiraEm" TIMESTAMP(3),
ADD COLUMN     "tokenGestaoHash" TEXT;

-- CreateIndex
CREATE INDEX "Profissional_ativo_agendamentoPublico_idx" ON "Profissional"("ativo", "agendamentoPublico");

-- CreateIndex
CREATE UNIQUE INDEX "Agendamento_chaveIdempotencia_key" ON "Agendamento"("chaveIdempotencia");

-- CreateIndex
CREATE UNIQUE INDEX "Agendamento_tokenGestaoHash_key" ON "Agendamento"("tokenGestaoHash");

-- CreateIndex
CREATE INDEX "Agendamento_identificacaoPendente_inicio_idx" ON "Agendamento"("identificacaoPendente", "inicio");

-- Configuração inicial da disponibilidade pública (somente a nova coluna).
-- Perfis profissionais da conta administrativa (papel DONO) deixam de aparecer
-- no agendamento online. Nada além de "agendamentoPublico" é alterado.
UPDATE "Profissional" AS p
SET "agendamentoPublico" = false
FROM "Usuario" AS u
WHERE p."usuarioId" = u."id"
  AND u."papel" = 'DONO';
