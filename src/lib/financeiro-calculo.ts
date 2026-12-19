/*
 * Regras de cálculo de comissões e distribuição financeira.
 *
 * Arquivo puro (sem banco, sem React), usado:
 * - no backend, para o cálculo definitivo (fonte de verdade);
 * - na tela de configuração, somente para pré-visualização.
 *
 * Convenções:
 * - valores monetários SEMPRE em centavos inteiros (sem ponto flutuante);
 * - percentuais SEMPRE em basis points inteiros (1 bps = 0,01%; 10000 = 100%);
 * - arredondamento pelo método do maior resto: cada parte recebe o piso do
 *   valor exato e os centavos que sobram vão para as partes com maior fração
 *   (desempate pela ordem informada). A soma das partes é sempre exatamente
 *   igual à base, e nenhuma parte difere mais de 1 centavo do valor exato.
 */

export const BPS_TOTAL = 10000;

/** Base de cálculo padrão: valor efetivamente cobrado, após descontos comerciais. */
export const BASE_CALCULO_PADRAO = "VALOR_EFETIVO_APOS_DESCONTOS";

export const DESCRICAO_BASE_CALCULO =
  "Valor efetivo da operação (valor original menos descontos comerciais, como cupons). Não é o lucro: taxas, impostos e custos são registrados separadamente.";

export type TipoItemFinanceiro = "SERVICO" | "PRODUTO";

// ---------------------------------------------------------------------------
// Percentuais
// ---------------------------------------------------------------------------

export function bpsValido(valor: unknown): valor is number {
  return (
    typeof valor === "number" &&
    Number.isInteger(valor) &&
    valor >= 0 &&
    valor <= BPS_TOTAL
  );
}

/**
 * Converte texto digitado ("40", "40,5", "12.25", "7,5%") em basis points.
 * Aceita no máximo 2 casas decimais. Retorna null quando inválido.
 */
export function percentualTextoParaBps(texto: string): number | null {
  const limpo = texto.trim().replace("%", "").trim().replace(",", ".");

  if (!/^\d{1,3}(\.\d{1,2})?$/.test(limpo)) {
    return null;
  }

  const [inteiro, decimal = ""] = limpo.split(".");
  const bps = Number(inteiro) * 100 + Number(decimal.padEnd(2, "0"));

  return bpsValido(bps) ? bps : null;
}

export function formatarBps(bps: number): string {
  const inteiro = Math.trunc(bps / 100);
  const decimal = Math.abs(bps % 100);

  if (decimal === 0) {
    return `${inteiro}%`;
  }

  const casas = decimal % 10 === 0 ? String(decimal / 10) : String(decimal).padStart(2, "0");

  return `${inteiro},${casas}%`;
}

// ---------------------------------------------------------------------------
// Rateio exato em centavos
// ---------------------------------------------------------------------------

/**
 * Divide `totalCentavos` proporcionalmente aos `pesos` (inteiros >= 0), com
 * soma exata. Se todos os pesos forem zero, retorna zeros.
 */
export function ratearPorPesos(totalCentavos: number, pesos: number[]): number[] {
  if (!Number.isInteger(totalCentavos) || totalCentavos < 0) {
    throw new Error("O total do rateio precisa ser um inteiro não negativo (centavos).");
  }

  for (const peso of pesos) {
    if (!Number.isInteger(peso) || peso < 0) {
      throw new Error("Os pesos do rateio precisam ser inteiros não negativos.");
    }
  }

  const somaPesos = pesos.reduce((soma, peso) => soma + peso, 0);

  if (somaPesos === 0) {
    return pesos.map(() => 0);
  }

  // BigInt evita perda de precisão em total * peso.
  const total = BigInt(totalCentavos);
  const soma = BigInt(somaPesos);

  const partes = pesos.map((peso, indice) => {
    const exato = total * BigInt(peso);

    return {
      indice,
      piso: Number(exato / soma),
      resto: exato % soma,
    };
  });

  let sobra = totalCentavos - partes.reduce((acumulado, parte) => acumulado + parte.piso, 0);

  const ordem = [...partes].sort((a, b) => {
    if (a.resto === b.resto) {
      return a.indice - b.indice;
    }

    return a.resto > b.resto ? -1 : 1;
  });

  const resultado = partes.map((parte) => parte.piso);

  for (const parte of ordem) {
    if (sobra <= 0) {
      break;
    }

    if (parte.resto > 0n) {
      resultado[parte.indice] += 1;
      sobra -= 1;
    }
  }

  return resultado;
}

/**
 * Distribui um desconto total entre itens proporcionalmente ao subtotal de
 * cada item. Nunca gera desconto maior que o subtotal do item.
 */
export function alocarDescontoEntreItens(
  subtotaisCentavos: number[],
  descontoTotalCentavos: number,
): number[] {
  const somaSubtotais = subtotaisCentavos.reduce((soma, valor) => soma + valor, 0);

  if (!Number.isInteger(descontoTotalCentavos) || descontoTotalCentavos < 0) {
    throw new Error("Desconto inválido.");
  }

  if (descontoTotalCentavos > somaSubtotais) {
    throw new Error("O desconto não pode ser maior que o subtotal.");
  }

  return ratearPorPesos(descontoTotalCentavos, subtotaisCentavos);
}

// ---------------------------------------------------------------------------
// Regras
// ---------------------------------------------------------------------------

export type RegraComissaoResumo = {
  id: string;
  tipoItem: TipoItemFinanceiro;
  servicoId: string | null;
  produtoId: string | null;
  percentualBps: number;
};

/**
 * Escolhe a regra de comissão aplicável a um item.
 * Regra específica do serviço/produto prevalece sobre a regra padrão do tipo.
 */
export function resolverRegraComissao<T extends RegraComissaoResumo>(
  regras: T[],
  item: { tipoItem: TipoItemFinanceiro; servicoId?: string | null; produtoId?: string | null },
): { regra: T; especifica: boolean } | null {
  const doTipo = regras.filter((regra) => regra.tipoItem === item.tipoItem);

  const especifica = doTipo.find((regra) =>
    item.tipoItem === "SERVICO"
      ? Boolean(item.servicoId) && regra.servicoId === item.servicoId
      : Boolean(item.produtoId) && regra.produtoId === item.produtoId,
  );

  if (especifica) {
    return { regra: especifica, especifica: true };
  }

  const padrao = doTipo.find((regra) => !regra.servicoId && !regra.produtoId);

  return padrao ? { regra: padrao, especifica: false } : null;
}

export type ParcelaDistribuicao = {
  beneficiarioId: string;
  nome: string;
  percentualBps: number;
};

export type ValidacaoRegraDistribuicao = {
  valida: boolean;
  completa: boolean;
  erros: string[];
  /** Soma das parcelas fixas (sem a comissão do profissional). */
  percentualParcelasBps: number;
  /** Máximo de comissão de profissional que a regra comporta. */
  comissaoMaximaComportadaBps: number;
};

/**
 * Valida as parcelas fixas de uma regra de distribuição.
 * A regra só é "completa" quando existe um beneficiário explícito para o
 * valor restante (o que sobra após a comissão e as parcelas).
 */
export function validarRegraDistribuicao(
  parcelas: { beneficiarioId: string; percentualBps: number }[],
  beneficiarioRestanteId: string | null | undefined,
): ValidacaoRegraDistribuicao {
  const erros: string[] = [];
  const vistos = new Set<string>();

  for (const parcela of parcelas) {
    if (!bpsValido(parcela.percentualBps)) {
      erros.push("Cada percentual precisa estar entre 0% e 100%.");
    }

    if (vistos.has(parcela.beneficiarioId)) {
      erros.push("Um mesmo beneficiário não pode aparecer duas vezes nas parcelas.");
    }

    vistos.add(parcela.beneficiarioId);
  }

  const soma = parcelas.reduce(
    (total, parcela) => total + (bpsValido(parcela.percentualBps) ? parcela.percentualBps : 0),
    0,
  );

  if (soma > BPS_TOTAL) {
    erros.push(`As parcelas somam ${formatarBps(soma)}, acima de 100%.`);
  }

  if (!beneficiarioRestanteId) {
    erros.push("Defina quem recebe o valor restante.");
  }

  return {
    valida: erros.length === 0,
    completa: erros.length === 0 && Boolean(beneficiarioRestanteId),
    erros: [...new Set(erros)],
    percentualParcelasBps: soma,
    comissaoMaximaComportadaBps: Math.max(0, BPS_TOTAL - soma),
  };
}

export type LinhaDistribuicao = {
  papel: "COMISSAO_PROFISSIONAL" | "PARTICIPACAO" | "RESTANTE";
  beneficiarioId: string | null;
  profissionalId: string | null;
  nome: string;
  percentualBps: number;
  valorCentavos: number;
};

export type ResultadoDistribuicao =
  | { ok: true; linhas: LinhaDistribuicao[]; percentualRestanteBps: number }
  | { ok: false; motivo: string };

/**
 * Calcula a distribuição de um item.
 *
 * Ordem: comissão do profissional, parcelas fixas e, por último, o restante
 * (100% − comissão − parcelas) para o beneficiário do restante.
 * Soma dos valores = base, exatamente.
 */
export function calcularDistribuicao(params: {
  baseCentavos: number;
  profissional: { id: string; nome: string };
  comissaoBps: number;
  parcelas: ParcelaDistribuicao[];
  restante: { beneficiarioId: string; nome: string };
}): ResultadoDistribuicao {
  const { baseCentavos, profissional, comissaoBps, parcelas, restante } = params;

  if (!Number.isInteger(baseCentavos) || baseCentavos < 0) {
    return { ok: false, motivo: "Base de cálculo inválida." };
  }

  if (!bpsValido(comissaoBps)) {
    return { ok: false, motivo: "Percentual de comissão inválido." };
  }

  const validacao = validarRegraDistribuicao(parcelas, restante.beneficiarioId);

  if (!validacao.valida) {
    return { ok: false, motivo: validacao.erros.join(" ") };
  }

  const comprometido = comissaoBps + validacao.percentualParcelasBps;

  if (comprometido > BPS_TOTAL) {
    return {
      ok: false,
      motivo: `Comissão de ${formatarBps(comissaoBps)} + parcelas de ${formatarBps(
        validacao.percentualParcelasBps,
      )} ultrapassam 100%. Ajuste a comissão do profissional ou a regra de distribuição.`,
    };
  }

  const percentualRestanteBps = BPS_TOTAL - comprometido;

  const definicoes: Omit<LinhaDistribuicao, "valorCentavos">[] = [
    {
      papel: "COMISSAO_PROFISSIONAL",
      beneficiarioId: null,
      profissionalId: profissional.id,
      nome: profissional.nome,
      percentualBps: comissaoBps,
    },
    ...parcelas.map((parcela) => ({
      papel: "PARTICIPACAO" as const,
      beneficiarioId: parcela.beneficiarioId,
      profissionalId: null,
      nome: parcela.nome,
      percentualBps: parcela.percentualBps,
    })),
    {
      papel: "RESTANTE",
      beneficiarioId: restante.beneficiarioId,
      profissionalId: null,
      nome: restante.nome,
      percentualBps: percentualRestanteBps,
    },
  ];

  const valores = ratearPorPesos(
    baseCentavos,
    definicoes.map((definicao) => definicao.percentualBps),
  );

  // Quando a base é zero (ex.: atendimento coberto por assinatura), todas as
  // linhas ficam com zero, preservando o registro dos percentuais aplicados.
  const linhas = definicoes.map((definicao, indice) => ({
    ...definicao,
    valorCentavos: valores[indice],
  }));

  return { ok: true, linhas, percentualRestanteBps };
}

// ---------------------------------------------------------------------------
// Valores de uma transação
// ---------------------------------------------------------------------------

export type ValoresTransacao = {
  valorOriginalCentavos: number;
  descontoCentavos: number;
  valorEfetivoCentavos: number;
  baseCalculoCentavos: number;
};

/**
 * Valores de um atendimento concluído.
 * - original: preço registrado no agendamento (ou preço atual do serviço);
 * - efetivo: valor efetivamente recebido;
 * - desconto: diferença positiva entre original e efetivo (cupons e descontos
 *   comerciais). Se o recebido for maior que o original, desconto = 0.
 */
export function calcularValoresAtendimento(params: {
  precoOriginalCentavos: number;
  valorPagoCentavos: number;
}): ValoresTransacao {
  const original = Math.max(0, Math.trunc(params.precoOriginalCentavos));
  const efetivo = Math.max(0, Math.trunc(params.valorPagoCentavos));

  return {
    valorOriginalCentavos: Math.max(original, efetivo),
    descontoCentavos: Math.max(0, original - efetivo),
    valorEfetivoCentavos: efetivo,
    baseCalculoCentavos: efetivo,
  };
}

// ---------------------------------------------------------------------------
// Reapuração (ajustes de transações já apuradas)
// ---------------------------------------------------------------------------

/**
 * Instante cujas regras devem ser usadas ao reapurar uma transação.
 *
 * Preserva a referência temporal da apuração anterior: `regrasVigentesEm`
 * gravado no snapshot (que, numa regularização, é a data da regularização) e,
 * para registros sem essa informação, `efetivadoEm`. Usar sempre
 * `efetivadoEm` transformaria uma apuração regularizada com regras
 * posteriores em pendente no primeiro ajuste.
 */
export function referenciaTemporalRegras(
  snapshotRegras: unknown,
  efetivadoEm: Date,
): Date {
  if (snapshotRegras && typeof snapshotRegras === "object" && !Array.isArray(snapshotRegras)) {
    const valor = (snapshotRegras as Record<string, unknown>).regrasVigentesEm;

    if (typeof valor === "string") {
      const data = new Date(valor);

      if (!Number.isNaN(data.getTime())) {
        return data;
      }
    }
  }

  return efetivadoEm;
}

/**
 * Horário informado em minutos (tela) comparado ao instante gravado: no mesmo
 * minuto, devolve o instante gravado (com segundos/milissegundos), para que
 * abrir e salvar um atendimento sem alterar o horário não mude a competência.
 */
export function preservarInstanteNoMesmoMinuto(informado: Date, gravado: Date): Date {
  const minuto = 60_000;

  return Math.floor(informado.getTime() / minuto) === Math.floor(gravado.getTime() / minuto)
    ? gravado
    : informado;
}

/** Campos que, se iguais, tornam uma reapuração desnecessária. */
export type BaseFinanceiraApuracao = {
  tipoItem: string;
  profissionalId: string;
  clienteId: string | null;
  servicoId: string | null;
  produtoId: string | null;
  itemAtendimentoId: string | null;
  quantidade: number;
  valorOriginalCentavos: number;
  descontoCentavos: number;
  valorEfetivoCentavos: number;
  baseCalculoCentavos: number;
  custoDiretoCentavos: number | null;
  formaPagamento: string | null;
  dataCompetencia: Date;
};

/**
 * true quando nada que afete o cálculo financeiro mudou. Edições sem impacto
 * financeiro (observações, horário de término etc.) não geram nova versão,
 * estornos nem compensações.
 */
export function mesmaBaseFinanceira(a: BaseFinanceiraApuracao, b: BaseFinanceiraApuracao): boolean {
  return (
    a.tipoItem === b.tipoItem &&
    a.profissionalId === b.profissionalId &&
    (a.clienteId ?? null) === (b.clienteId ?? null) &&
    (a.servicoId ?? null) === (b.servicoId ?? null) &&
    (a.produtoId ?? null) === (b.produtoId ?? null) &&
    (a.itemAtendimentoId ?? null) === (b.itemAtendimentoId ?? null) &&
    a.quantidade === b.quantidade &&
    a.valorOriginalCentavos === b.valorOriginalCentavos &&
    a.descontoCentavos === b.descontoCentavos &&
    a.valorEfetivoCentavos === b.valorEfetivoCentavos &&
    a.baseCalculoCentavos === b.baseCalculoCentavos &&
    (a.custoDiretoCentavos ?? null) === (b.custoDiretoCentavos ?? null) &&
    (a.formaPagamento ?? null) === (b.formaPagamento ?? null) &&
    a.dataCompetencia.getTime() === b.dataCompetencia.getTime()
  );
}

// ---------------------------------------------------------------------------
// Diagnóstico de regras
// ---------------------------------------------------------------------------

export type CodigoPendencia =
  | "SEM_COMISSAO"
  | "SEM_DISTRIBUICAO"
  | "PERCENTUAIS_INCOMPATIVEIS"
  | "DISTRIBUICAO_INVALIDA"
  | "BASE_INVALIDA";

/**
 * `profissionalId` acompanha os motivos ligados à comissão de um profissional,
 * para que o atalho de correção abra diretamente a configuração dele.
 */
export type PendenciaRegra = { codigo: CodigoPendencia; mensagem: string; profissionalId?: string };

/**
 * Diagnóstico puro das regras aplicáveis a um item (mesmo critério da
 * apuração). Comissão de 0% configurada é válida; ausência de regra não.
 */
export function diagnosticarRegrasItem(params: {
  tipoItem: TipoItemFinanceiro;
  servicoId?: string | null;
  produtoId?: string | null;
  profissional: { id: string; nome: string };
  baseCalculoCentavos: number;
  regrasComissao: RegraComissaoResumo[];
  distribuicao: {
    parcelas: ParcelaDistribuicao[];
    restante: { beneficiarioId: string; nome: string } | null;
  } | null;
}): {
  pendencias: PendenciaRegra[];
  comissao: { regra: RegraComissaoResumo; especifica: boolean } | null;
  distribuicao: ResultadoDistribuicao | null;
} {
  const rotuloTipo = params.tipoItem === "SERVICO" ? "serviços" : "produtos";
  const comissao = resolverRegraComissao(params.regrasComissao, params);
  const pendencias: PendenciaRegra[] = [];

  if (!comissao) {
    pendencias.push({
      codigo: "SEM_COMISSAO",
      mensagem: `${params.profissional.nome} não possui comissão de ${rotuloTipo} configurada (nem padrão nem específica para este item).`,
      profissionalId: params.profissional.id,
    });
  }

  if (!params.distribuicao) {
    pendencias.push({
      codigo: "SEM_DISTRIBUICAO",
      mensagem: `Não há regra de distribuição de ${rotuloTipo} configurada.`,
    });
  }

  let distribuicao: ResultadoDistribuicao | null = null;

  if (comissao && params.distribuicao) {
    if (!params.distribuicao.restante) {
      pendencias.push({
        codigo: "DISTRIBUICAO_INVALIDA",
        mensagem: `A regra de distribuição de ${rotuloTipo} não define quem recebe o valor restante.`,
      });
    } else {
      distribuicao = calcularDistribuicao({
        baseCentavos: params.baseCalculoCentavos,
        profissional: params.profissional,
        comissaoBps: comissao.regra.percentualBps,
        parcelas: params.distribuicao.parcelas,
        restante: params.distribuicao.restante,
      });

      if (!distribuicao.ok) {
        const comprometido =
          comissao.regra.percentualBps +
          params.distribuicao.parcelas.reduce((s, p) => s + p.percentualBps, 0);

        const codigo: CodigoPendencia =
          !Number.isInteger(params.baseCalculoCentavos) || params.baseCalculoCentavos < 0
            ? "BASE_INVALIDA"
            : comprometido > BPS_TOTAL
              ? "PERCENTUAIS_INCOMPATIVEIS"
              : "DISTRIBUICAO_INVALIDA";

        pendencias.push({
          codigo,
          mensagem:
            codigo === "PERCENTUAIS_INCOMPATIVEIS"
              ? `${params.profissional.nome}: ${distribuicao.motivo}`
              : distribuicao.motivo,
          ...(codigo === "PERCENTUAIS_INCOMPATIVEIS" ? { profissionalId: params.profissional.id } : {}),
        });
      }
    }
  }

  return { pendencias, comissao, distribuicao };
}

export type ItemVendaCalculado = {
  quantidade: number;
  precoUnitarioCentavos: number;
  subtotalCentavos: number;
  descontoCentavos: number;
  totalCentavos: number;
};

/** Calcula os itens de uma venda com o desconto global já distribuído. */
export function calcularItensVenda(
  itens: { quantidade: number; precoUnitarioCentavos: number }[],
  descontoTotalCentavos: number,
): { itens: ItemVendaCalculado[]; subtotalCentavos: number; totalCentavos: number } {
  for (const item of itens) {
    if (!Number.isInteger(item.quantidade) || item.quantidade <= 0) {
      throw new Error("Quantidade inválida.");
    }

    if (!Number.isInteger(item.precoUnitarioCentavos) || item.precoUnitarioCentavos < 0) {
      throw new Error("Preço inválido.");
    }
  }

  const subtotais = itens.map((item) => item.quantidade * item.precoUnitarioCentavos);
  const descontos = alocarDescontoEntreItens(subtotais, descontoTotalCentavos);

  const calculados = itens.map((item, indice) => ({
    quantidade: item.quantidade,
    precoUnitarioCentavos: item.precoUnitarioCentavos,
    subtotalCentavos: subtotais[indice],
    descontoCentavos: descontos[indice],
    totalCentavos: subtotais[indice] - descontos[indice],
  }));

  const subtotalCentavos = subtotais.reduce((soma, valor) => soma + valor, 0);

  return {
    itens: calculados,
    subtotalCentavos,
    totalCentavos: subtotalCentavos - descontoTotalCentavos,
  };
}
