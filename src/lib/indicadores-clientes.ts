/*
 * Indicadores de LTV (Lifetime Value) e CAC (Customer Acquisition Cost).
 *
 * Arquivo puro: recebe transações já filtradas do banco e calcula os
 * indicadores. Nenhum valor é estimado sem informar; quando faltam dados o
 * resultado traz `disponivel: false` e o motivo.
 *
 * Definições (exibidas também na tela):
 * - Transação válida: atendimento CONCLUÍDO, venda de produto CONCLUÍDA
 *   (canceladas/estornadas ficam fora) ou pagamento de assinatura.
 * - Cliente adquirido: cliente cuja PRIMEIRA transação válida ocorreu no
 *   período (cadastro sem transação não conta).
 * - LTV histórico (receita): soma das receitas válidas do cliente.
 * - LTV histórico (margem de contribuição): receita − comissões de
 *   profissionais − custo dos produtos vendidos − custo variável dos
 *   serviços − custos diretos atribuídos ao cliente (taxas, tributos e
 *   insumos lançados como despesa do cliente). Repasses à barbearia ou ao
 *   proprietário NÃO são custos: são distribuição de resultado.
 * - CAC = investimento em aquisição no período ÷ clientes adquiridos no período.
 */

export const DIA_MS = 24 * 60 * 60 * 1000;

/** Sem transação há mais que isso, o cliente é considerado inativo (somente para a projeção). */
export const DIAS_INATIVIDADE = 90;

/** Janela usada para comparar coortes de idades diferentes. */
export const JANELA_COMPARAVEL_DIAS = 90;

/** Mínimo de clientes inativos para estimar tempo de vida (projeção). */
export const MINIMO_INATIVOS_PROJECAO = 10;

export type TipoTransacaoCliente = "SERVICO" | "PRODUTO" | "ASSINATURA";

export type TransacaoCliente = {
  clienteId: string;
  data: Date;
  tipo: TipoTransacaoCliente;
  receitaCentavos: number;
  /** Comissões de profissionais apuradas para a transação. null = sem apuração. */
  comissaoCentavos: number | null;
  /** Custo direto (CMV do produto / custo variável do serviço). null = não informado. */
  custoDiretoCentavos: number | null;
  /** Quantidade de unidades (produtos) ou 1. */
  quantidade?: number;
};

export type CustoDiretoCliente = {
  clienteId: string;
  data: Date;
  valorCentavos: number;
};

export type LtvCliente = {
  clienteId: string;
  primeiraTransacao: Date;
  ultimaTransacao: Date;
  receitaTotalCentavos: number;
  receitaServicosCentavos: number;
  receitaProdutosCentavos: number;
  receitaAssinaturasCentavos: number;
  quantidadeServicos: number;
  quantidadeCompras: number;
  quantidadeTransacoes: number;
  ticketMedioCentavos: number;
  /** Intervalo médio entre visitas (dias), null com menos de 2 visitas. */
  frequenciaMediaDias: number | null;
  comissoesCentavos: number;
  custosDiretosCentavos: number;
  margemContribuicaoCentavos: number;
  /** true quando alguma transação não tem comissão apurada ou custo informado. */
  margemParcial: boolean;
  /** Margem gerada nos primeiros JANELA_COMPARAVEL_DIAS dias de relacionamento. */
  margemJanelaComparavelCentavos: number;
  receitaJanelaComparavelCentavos: number;
};

function somar(valores: number[]): number {
  return valores.reduce((total, valor) => total + valor, 0);
}

function dataMaisRecente(a: Date, b: Date): Date {
  return a.getTime() >= b.getTime() ? a : b;
}

/** Calcula o LTV histórico de cada cliente que possui ao menos uma transação válida. */
export function calcularLtvPorCliente(
  transacoes: TransacaoCliente[],
  custosDiretos: CustoDiretoCliente[] = [],
): Map<string, LtvCliente> {
  const porCliente = new Map<string, TransacaoCliente[]>();

  for (const transacao of transacoes) {
    const lista = porCliente.get(transacao.clienteId) ?? [];
    lista.push(transacao);
    porCliente.set(transacao.clienteId, lista);
  }

  const custosPorCliente = new Map<string, CustoDiretoCliente[]>();

  for (const custo of custosDiretos) {
    const lista = custosPorCliente.get(custo.clienteId) ?? [];
    lista.push(custo);
    custosPorCliente.set(custo.clienteId, lista);
  }

  const resultado = new Map<string, LtvCliente>();

  for (const [clienteId, lista] of porCliente) {
    const ordenadas = [...lista].sort((a, b) => a.data.getTime() - b.data.getTime());
    const primeira = ordenadas[0].data;
    const ultima = ordenadas.reduce((maior, t) => dataMaisRecente(maior, t.data), primeira);
    const limiteJanela = primeira.getTime() + JANELA_COMPARAVEL_DIAS * DIA_MS;

    const servicos = ordenadas.filter((t) => t.tipo === "SERVICO");
    const produtos = ordenadas.filter((t) => t.tipo === "PRODUTO");
    const assinaturas = ordenadas.filter((t) => t.tipo === "ASSINATURA");

    const receitaTotal = somar(ordenadas.map((t) => t.receitaCentavos));
    const comissoes = somar(ordenadas.map((t) => t.comissaoCentavos ?? 0));
    const custosTransacoes = somar(ordenadas.map((t) => t.custoDiretoCentavos ?? 0));
    const custosLancados = custosPorCliente.get(clienteId) ?? [];
    const custosAvulsos = somar(custosLancados.map((c) => c.valorCentavos));

    // Assinaturas não têm comissão nem custo direto por pagamento.
    const margemParcial = ordenadas.some(
      (t) =>
        t.tipo !== "ASSINATURA" &&
        t.receitaCentavos > 0 &&
        (t.comissaoCentavos === null || t.custoDiretoCentavos === null),
    );

    const dentroJanela = ordenadas.filter((t) => t.data.getTime() < limiteJanela);
    const custosJanela = custosLancados.filter((c) => c.data.getTime() < limiteJanela);
    const receitaJanela = somar(dentroJanela.map((t) => t.receitaCentavos));
    const margemJanela =
      receitaJanela -
      somar(dentroJanela.map((t) => (t.comissaoCentavos ?? 0) + (t.custoDiretoCentavos ?? 0))) -
      somar(custosJanela.map((c) => c.valorCentavos));

    // Visitas = dias distintos com transação (serviço e produto no mesmo dia = 1 visita).
    const diasVisita = [
      ...new Set(
        ordenadas
          .filter((t) => t.tipo !== "ASSINATURA")
          .map((t) => Math.floor(t.data.getTime() / DIA_MS)),
      ),
    ].sort((a, b) => a - b);

    const frequencia =
      diasVisita.length >= 2
        ? (diasVisita[diasVisita.length - 1] - diasVisita[0]) / (diasVisita.length - 1)
        : null;

    const transacoesComValor = ordenadas.length;

    resultado.set(clienteId, {
      clienteId,
      primeiraTransacao: primeira,
      ultimaTransacao: ultima,
      receitaTotalCentavos: receitaTotal,
      receitaServicosCentavos: somar(servicos.map((t) => t.receitaCentavos)),
      receitaProdutosCentavos: somar(produtos.map((t) => t.receitaCentavos)),
      receitaAssinaturasCentavos: somar(assinaturas.map((t) => t.receitaCentavos)),
      quantidadeServicos: servicos.length,
      quantidadeCompras: produtos.length,
      quantidadeTransacoes: transacoesComValor,
      ticketMedioCentavos:
        transacoesComValor > 0 ? Math.round(receitaTotal / transacoesComValor) : 0,
      frequenciaMediaDias: frequencia === null ? null : Math.round(frequencia * 10) / 10,
      comissoesCentavos: comissoes,
      custosDiretosCentavos: custosTransacoes + custosAvulsos,
      margemContribuicaoCentavos: receitaTotal - comissoes - custosTransacoes - custosAvulsos,
      margemParcial,
      margemJanelaComparavelCentavos: margemJanela,
      receitaJanelaComparavelCentavos: receitaJanela,
    });
  }

  return resultado;
}

export type IndicadorIndisponivel = { disponivel: false; motivo: string };

export type ResultadoCac =
  | { disponivel: true; cacCentavos: number; investimentoCentavos: number; novosClientes: number }
  | (IndicadorIndisponivel & { investimentoCentavos: number | null; novosClientes: number });

/**
 * CAC = investimento ÷ novos clientes.
 * `investimentoCentavos = null` significa "nenhuma despesa de aquisição
 * registrada" (ausência de informação), diferente de investimento zero.
 */
export function calcularCac(params: {
  investimentoCentavos: number | null;
  novosClientes: number;
}): ResultadoCac {
  const { investimentoCentavos, novosClientes } = params;

  if (investimentoCentavos === null) {
    return {
      disponivel: false,
      motivo: "Nenhum investimento em aquisição registrado no período.",
      investimentoCentavos,
      novosClientes,
    };
  }

  if (novosClientes <= 0) {
    return {
      disponivel: false,
      motivo: "Nenhum cliente novo no período (divisão por zero).",
      investimentoCentavos,
      novosClientes,
    };
  }

  return {
    disponivel: true,
    cacCentavos: Math.round(investimentoCentavos / novosClientes),
    investimentoCentavos,
    novosClientes,
  };
}

export type ResultadoRelacao =
  | { disponivel: true; relacao: number }
  | IndicadorIndisponivel;

/** LTV ÷ CAC com duas casas decimais. */
export function calcularRelacaoLtvCac(
  ltvCentavos: number | null,
  cac: ResultadoCac,
): ResultadoRelacao {
  if (!cac.disponivel) {
    return { disponivel: false, motivo: `CAC indisponível: ${cac.motivo}` };
  }

  if (ltvCentavos === null) {
    return { disponivel: false, motivo: "LTV indisponível para a mesma população." };
  }

  if (cac.cacCentavos === 0) {
    return {
      disponivel: false,
      motivo: "Investimento registrado igual a zero: a relação não é calculável.",
    };
  }

  return { disponivel: true, relacao: Math.round((ltvCentavos / cac.cacCentavos) * 100) / 100 };
}

export function media(valores: number[]): number | null {
  if (valores.length === 0) {
    return null;
  }

  return Math.round(somar(valores) / valores.length);
}

export type ResultadoProjecao =
  | {
      disponivel: true;
      ltvProjetadoCentavos: number;
      margemMensalMediaCentavos: number;
      tempoVidaMedioMeses: number;
      clientesInativosBase: number;
    }
  | IndicadorIndisponivel;

/**
 * LTV projetado (ESTIMATIVA), calculado somente com dados suficientes.
 *
 * Fórmula: margem de contribuição média por cliente por mês de relacionamento
 * × tempo médio de vida observado nos clientes já inativos.
 * Premissas: inativo = sem transação há mais de DIAS_INATIVIDADE dias;
 * exige ao menos MINIMO_INATIVOS_PROJECAO clientes inativos.
 */
export function calcularLtvProjetado(
  clientes: LtvCliente[],
  agora: Date,
): ResultadoProjecao {
  const limiteInatividade = agora.getTime() - DIAS_INATIVIDADE * DIA_MS;

  const inativos = clientes.filter((c) => c.ultimaTransacao.getTime() < limiteInatividade);

  if (inativos.length < MINIMO_INATIVOS_PROJECAO) {
    return {
      disponivel: false,
      motivo: `A projeção exige ao menos ${MINIMO_INATIVOS_PROJECAO} clientes inativos (sem transação há mais de ${DIAS_INATIVIDADE} dias) para estimar o tempo de vida. Há ${inativos.length}.`,
    };
  }

  const mes = 30 * DIA_MS;

  // Tempo de vida = da primeira à última transação + 1 mês (o mês da última visita conta).
  const tempos = inativos.map(
    (c) => (c.ultimaTransacao.getTime() - c.primeiraTransacao.getTime()) / mes + 1,
  );
  const tempoVidaMedioMeses = somar(tempos) / tempos.length;

  const mesesRelacionamento = clientes.map(
    (c) =>
      (Math.min(agora.getTime(), c.ultimaTransacao.getTime()) - c.primeiraTransacao.getTime()) /
        mes +
      1,
  );
  const margemTotal = somar(clientes.map((c) => c.margemContribuicaoCentavos));
  const margemMensalMedia = margemTotal / somar(mesesRelacionamento);

  return {
    disponivel: true,
    ltvProjetadoCentavos: Math.round(margemMensalMedia * tempoVidaMedioMeses),
    margemMensalMediaCentavos: Math.round(margemMensalMedia),
    tempoVidaMedioMeses: Math.round(tempoVidaMedioMeses * 10) / 10,
    clientesInativosBase: inativos.length,
  };
}
