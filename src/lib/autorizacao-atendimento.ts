/*
 * Regras de isolamento entre profissionais (arquivo puro, testável).
 *
 * - DONO: gerencia qualquer atendimento (escopo administrativo).
 * - FUNCIONARIO: somente atendimentos do próprio perfil profissional
 *   (vinculado à conta pela sessão no servidor). Sem perfil vinculado, nenhum.
 * - Qualquer outro papel: nenhum.
 *
 * O id do profissional NUNCA vem do frontend como prova de autorização: o
 * escopo é derivado da identidade autenticada e comparado com o
 * profissionalId gravado no próprio atendimento.
 */

export type PapelOperador = "CLIENTE" | "FUNCIONARIO" | "DONO" | string;

export type EscopoOperador =
  | { tipo: "ADMINISTRATIVO" }
  | { tipo: "PROPRIO"; profissionalId: string }
  | { tipo: "NENHUM"; motivo: string };

export function resolverEscopoOperador(
  papel: PapelOperador,
  profissionalDoUsuario: { id: string } | null,
): EscopoOperador {
  if (papel === "DONO") {
    return { tipo: "ADMINISTRATIVO" };
  }

  if (papel === "FUNCIONARIO") {
    return profissionalDoUsuario
      ? { tipo: "PROPRIO", profissionalId: profissionalDoUsuario.id }
      : {
          tipo: "NENHUM",
          motivo: "Sua conta não está vinculada a um perfil profissional.",
        };
  }

  return { tipo: "NENHUM", motivo: "Acesso negado." };
}

export const MENSAGEM_ATENDIMENTO_DE_OUTRO_PROFISSIONAL =
  "Você só pode acessar ou alterar atendimentos da sua própria agenda.";

/** O escopo permite operar um atendimento (ou criar um) deste profissional? */
export function escopoPermiteProfissional(escopo: EscopoOperador, profissionalId: string): boolean {
  if (escopo.tipo === "ADMINISTRATIVO") {
    return true;
  }

  if (escopo.tipo === "PROPRIO") {
    return escopo.profissionalId === profissionalId;
  }

  return false;
}

/** Filtro Prisma por profissional para listagens (undefined = sem filtro). */
export function filtroProfissionalDoEscopo(escopo: EscopoOperador): {
  profissionalId?: string;
  id?: { in: string[] };
} {
  if (escopo.tipo === "ADMINISTRATIVO") {
    return {};
  }

  if (escopo.tipo === "PROPRIO") {
    return { profissionalId: escopo.profissionalId };
  }

  // Nenhum resultado possível.
  return { id: { in: [] } };
}
