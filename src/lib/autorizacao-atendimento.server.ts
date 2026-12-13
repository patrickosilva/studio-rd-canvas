import type { Prisma } from "../generated/prisma/client";
import {
  MENSAGEM_ATENDIMENTO_DE_OUTRO_PROFISSIONAL,
  escopoPermiteProfissional,
  resolverEscopoOperador,
  type EscopoOperador,
} from "./autorizacao-atendimento";

/*
 * Validação centralizada de acesso a atendimentos (server functions).
 * Ver regras em autorizacao-atendimento.ts.
 */

type Db = Pick<Prisma.TransactionClient, "profissional" | "agendamento">;

export type OperadorAutenticado = { id: string; papel: string };

export async function obterEscopoOperador(
  db: Db,
  operador: OperadorAutenticado,
): Promise<EscopoOperador> {
  const profissional =
    operador.papel === "FUNCIONARIO"
      ? await db.profissional.findUnique({
          where: { usuarioId: operador.id },
          select: { id: true },
        })
      : null;

  return resolverEscopoOperador(operador.papel, profissional);
}

export type ResultadoAcessoAtendimento =
  | { permitido: true; escopo: EscopoOperador; profissionalId: string }
  | { permitido: false; mensagem: string; naoEncontrado: boolean };

/**
 * Confere se o operador autenticado pode operar o atendimento informado.
 * A resposta para "não existe" e "é de outro profissional" é distinta apenas
 * no campo `naoEncontrado` (mensagens diferentes), sem expor dados do outro
 * atendimento.
 */
export async function verificarAcessoAtendimento(
  db: Db,
  operador: OperadorAutenticado,
  agendamentoId: string,
): Promise<ResultadoAcessoAtendimento> {
  const escopo = await obterEscopoOperador(db, operador);

  if (escopo.tipo === "NENHUM") {
    return { permitido: false, mensagem: escopo.motivo, naoEncontrado: false };
  }

  const agendamento = await db.agendamento.findUnique({
    where: { id: agendamentoId },
    select: { profissionalId: true },
  });

  if (!agendamento) {
    return { permitido: false, mensagem: "Atendimento não encontrado.", naoEncontrado: true };
  }

  if (!escopoPermiteProfissional(escopo, agendamento.profissionalId)) {
    return {
      permitido: false,
      mensagem: MENSAGEM_ATENDIMENTO_DE_OUTRO_PROFISSIONAL,
      naoEncontrado: false,
    };
  }

  return { permitido: true, escopo, profissionalId: agendamento.profissionalId };
}
