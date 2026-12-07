// Seleção da agenda exibida ao administrador (arquivo puro, testável).

export const VISAO_GERAL = "geral";

export type AgendaProfissional = {
  id: string;
  nome: string;
  fotoUrl: string | null;
  agendamentoPublico: boolean;
  agendaInterna: boolean;
};

/**
 * Agenda efetivamente exibida a partir do pedido (parâmetro da URL).
 * Pedido inválido ou ausente cai na primeira agenda individual, nunca na
 * visão geral, que só abre quando pedida explicitamente.
 */
export function resolverAgendaSelecionada(
  agendas: AgendaProfissional[],
  pedido: string | undefined,
  permitirVisaoGeral: boolean,
): string | null {
  if (pedido === VISAO_GERAL && permitirVisaoGeral) {
    return VISAO_GERAL;
  }

  if (pedido && agendas.some((agenda) => agenda.id === pedido)) {
    return pedido;
  }

  return agendas[0]?.id ?? (permitirVisaoGeral ? VISAO_GERAL : null);
}

export function descreverAgenda(agenda: AgendaProfissional): string {
  if (agenda.agendaInterna) {
    return "Agenda interna";
  }

  return agenda.agendamentoPublico
    ? "Profissional"
    : "Fora do agendamento online";
}
