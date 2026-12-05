import type { Prisma } from "../generated/prisma/client";

/*
 * Trilha de auditoria de alterações sensíveis.
 *
 * Regras:
 * - nunca registrar CPF completo, senha, token ou segredo;
 * - registrar quem alterou, quando, o estado anterior e o posterior.
 */

export async function registrarAuditoria(
  db: Prisma.TransactionClient,
  dados: {
    entidade: string;
    entidadeId?: string | null;
    acao: string;
    usuarioId?: string | null;
    antes?: Prisma.InputJsonValue | null;
    depois?: Prisma.InputJsonValue | null;
    observacao?: string | null;
  },
): Promise<void> {
  await db.registroAuditoria.create({
    data: {
      entidade: dados.entidade,
      entidadeId: dados.entidadeId ?? null,
      acao: dados.acao,
      usuarioId: dados.usuarioId ?? null,
      antes: dados.antes ?? undefined,
      depois: dados.depois ?? undefined,
      observacao: dados.observacao ?? null,
    },
  });
}
