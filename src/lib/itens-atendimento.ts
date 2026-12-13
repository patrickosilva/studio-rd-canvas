import { ratearPorPesos } from "./financeiro-calculo.ts";

/*
 * Serviços de um atendimento (arquivo puro, sem banco nem React).
 *
 * Conceitos:
 * - Visita = Agendamento. Um atendimento com corte, sobrancelha e limpeza é
 *   1 visita e 3 serviços.
 * - Item principal (AGENDADO) = Agendamento.servicoId. Em registros sem itens
 *   ele é implícito (lido dos campos do agendamento).
 * - Extras (EXTRA) são executados pelo mesmo profissional, com preço do
 *   catálogo congelado na inclusão.
 * - Valor previsto = soma do valor final dos itens não cobertos pela
 *   assinatura. O cupom permanece no principal.
 * - O valor recebido é alocado aos itens proporcionalmente ao valor final
 *   (método do maior resto: soma exata em centavos).
 */

export type OrigemItem = "AGENDADO" | "EXTRA";

export type ItemFinanceiroAtendimento = {
  /** null = principal implícito (atendimento sem itens materializados). */
  id: string | null;
  origem: OrigemItem;
  servicoId: string;
  nomeServico: string;
  precoUnitarioCentavos: number;
  quantidade: number;
  duracaoMinutos: number;
  descontoCentavos: number;
  valorFinalCentavos: number;
  valorRecebidoCentavos: number | null;
  cobertoAssinatura: boolean;
  formaPagamento: string | null;
  custoVariavelCentavos: number | null;
  minutosAgendaAdicionados: number;
  incluidoAposConclusao: boolean;
};

export const STATUS_INCLUSAO_DIRETA = ["SOLICITADO", "CONFIRMADO"] as const;
export const STATUS_BLOQUEADOS_EXTRAS = [
  "RECUSADO",
  "CANCELADO_CLIENTE",
  "CANCELADO_FUNCIONARIO",
  "FALTOU",
] as const;

export function chaveApuracaoExtra(itemId: string): string {
  return `ATENDIMENTO_EXTRA:${itemId}`;
}

export function valorOriginalItem(
  item: Pick<ItemFinanceiroAtendimento, "precoUnitarioCentavos" | "quantidade">,
): number {
  return item.precoUnitarioCentavos * item.quantidade;
}

/** Total a cobrar do cliente (itens cobertos pela assinatura ficam fora). */
export function totalPrevistoItens(
  itens: Pick<ItemFinanceiroAtendimento, "valorFinalCentavos" | "cobertoAssinatura">[],
): number {
  return itens.reduce(
    (soma, item) => soma + (item.cobertoAssinatura ? 0 : item.valorFinalCentavos),
    0,
  );
}

/** Total dos extras (o que um assinante paga à parte). */
export function totalExtras(
  itens: Pick<ItemFinanceiroAtendimento, "valorFinalCentavos" | "cobertoAssinatura" | "origem">[],
): number {
  return itens
    .filter((item) => item.origem === "EXTRA" && !item.cobertoAssinatura)
    .reduce((soma, item) => soma + item.valorFinalCentavos, 0);
}

/**
 * Distribui o valor recebido entre os itens. Itens cobertos pela assinatura
 * recebem zero. Pesos = valor final de cada item; se todos forem zero e
 * houver valor recebido, ele vai para o primeiro item não coberto (ou para o
 * primeiro item). Soma exata = total recebido.
 */
export function alocarRecebimento(
  itens: Pick<ItemFinanceiroAtendimento, "valorFinalCentavos" | "cobertoAssinatura">[],
  totalRecebidoCentavos: number,
): number[] {
  if (!Number.isInteger(totalRecebidoCentavos) || totalRecebidoCentavos < 0) {
    throw new Error("O valor recebido precisa ser um inteiro não negativo (centavos).");
  }

  if (itens.length === 0) {
    return [];
  }

  const pesos = itens.map((item) => (item.cobertoAssinatura ? 0 : item.valorFinalCentavos));
  const somaPesos = pesos.reduce((s, p) => s + p, 0);

  if (somaPesos === 0) {
    const resultado = itens.map(() => 0);
    const indice = Math.max(
      0,
      itens.findIndex((item) => !item.cobertoAssinatura),
    );
    resultado[indice] = totalRecebidoCentavos;
    return resultado;
  }

  return ratearPorPesos(totalRecebidoCentavos, pesos);
}

/**
 * Como redistribuir o total recebido da visita entre os itens:
 * - AJUSTE_GERAL: o total da visita mudou sem correção de um serviço
 *   específico; a diferença é rateada entre os itens do pagamento principal.
 * - CORRECAO_PRINCIPAL: só o serviço principal foi corrigido; os extras
 *   mantêm o que receberam e o principal absorve a diferença.
 * Em ambos, extras incluídos após a conclusão (pagamento complementar
 * próprio) nunca têm o recebido alterado.
 */
export type ModoRealocacao = "AJUSTE_GERAL" | "CORRECAO_PRINCIPAL";

export class ErroRealocacaoRecebimento extends Error {}

export function realocarRecebimentoItens(
  itens: Pick<
    ItemFinanceiroAtendimento,
    | "origem"
    | "valorFinalCentavos"
    | "cobertoAssinatura"
    | "incluidoAposConclusao"
    | "valorRecebidoCentavos"
  >[],
  totalRecebidoCentavos: number,
  modo: ModoRealocacao,
): number[] {
  if (!Number.isInteger(totalRecebidoCentavos) || totalRecebidoCentavos < 0) {
    throw new ErroRealocacaoRecebimento(
      "O valor recebido precisa ser um inteiro não negativo (centavos).",
    );
  }

  const fixo = itens.map(
    (item) =>
      item.origem === "EXTRA" &&
      (item.incluidoAposConclusao ||
        (modo === "CORRECAO_PRINCIPAL" && item.valorRecebidoCentavos !== null)),
  );
  const somaFixos = itens.reduce(
    (soma, item, i) => soma + (fixo[i] ? (item.valorRecebidoCentavos ?? 0) : 0),
    0,
  );
  const restante = totalRecebidoCentavos - somaFixos;

  if (restante < 0) {
    throw new ErroRealocacaoRecebimento(
      "O total informado é menor que o já recebido pelos serviços que não podem ser alterados neste ajuste (" +
        (somaFixos / 100).toFixed(2).replace(".", ",") +
        "). Remova ou corrija esses serviços pelo painel de serviços do atendimento.",
    );
  }

  const livres = itens.filter((_, i) => !fixo[i]);
  const recebeLivre = livres.some((item) => !item.cobertoAssinatura);

  if (restante > 0 && !recebeLivre) {
    throw new ErroRealocacaoRecebimento(
      "O total informado não corresponde ao recebido pelos serviços da visita: não há serviço pago para absorver a diferença.",
    );
  }

  const alocacaoLivres = alocarRecebimento(livres, restante);
  let j = 0;

  return itens.map((item, i) =>
    fixo[i] ? (item.valorRecebidoCentavos ?? 0) : alocacaoLivres[j++],
  );
}

/** Duração total prevista (somente para exibição/sugestão). */
export function duracaoTotalItens(
  itens: Pick<ItemFinanceiroAtendimento, "duracaoMinutos" | "quantidade">[],
): number {
  return itens.reduce((soma, item) => soma + item.duracaoMinutos * item.quantidade, 0);
}

export type ModoInclusaoExtra =
  | { permitido: true; modo: "DIRETO" | "AJUSTE_POS_CONCLUSAO" }
  | { permitido: false; motivo: string };

/** Em que condição um extra pode ser incluído, conforme o status do atendimento. */
export function avaliarInclusaoExtra(params: {
  status: string;
  dentroJanelaAjuste: boolean;
}): ModoInclusaoExtra {
  if ((STATUS_INCLUSAO_DIRETA as readonly string[]).includes(params.status)) {
    return { permitido: true, modo: "DIRETO" };
  }

  if (params.status === "CONCLUIDO") {
    return params.dentroJanelaAjuste
      ? { permitido: true, modo: "AJUSTE_POS_CONCLUSAO" }
      : {
          permitido: false,
          motivo: "Este atendimento ultrapassou a janela de 7 dias para ajustes.",
        };
  }

  return {
    permitido: false,
    motivo: "Atendimentos cancelados, recusados ou com falta não aceitam novos serviços.",
  };
}

export type ModoRemocaoExtra =
  | { permitido: true; modo: "ANTES_DA_CONCLUSAO" | "APOS_CONCLUSAO" }
  | { permitido: false; motivo: string };

/** Remoção de extra: livre antes da conclusão; depois, somente o administrador. */
export function avaliarRemocaoExtra(params: {
  status: string;
  papel: string;
  dentroJanelaAjuste: boolean;
}): ModoRemocaoExtra {
  if ((STATUS_INCLUSAO_DIRETA as readonly string[]).includes(params.status)) {
    return { permitido: true, modo: "ANTES_DA_CONCLUSAO" };
  }

  if (params.status === "CONCLUIDO") {
    if (params.papel !== "DONO") {
      return {
        permitido: false,
        motivo: "Após a conclusão, somente o administrador pode remover serviços.",
      };
    }

    return params.dentroJanelaAjuste
      ? { permitido: true, modo: "APOS_CONCLUSAO" }
      : {
          permitido: false,
          motivo: "Este atendimento ultrapassou a janela de 7 dias para ajustes.",
        };
  }

  return { permitido: false, motivo: "Este atendimento não aceita alterações de serviços." };
}
