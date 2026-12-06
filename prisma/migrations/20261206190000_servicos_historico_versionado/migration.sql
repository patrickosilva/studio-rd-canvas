-- Preserva versões antigas do serviço, referenciadas por agendamentos.
-- Permite o mesmo nome em uma versão inativa e outra ativa.
-- Execute somente depois de backup e revisão do estado das migrações.
DROP INDEX IF EXISTS "Servico_nome_key";
CREATE UNIQUE INDEX "Servico_nome_ativo_unique"
  ON "Servico" (lower("nome")) WHERE "ativo" = true;
