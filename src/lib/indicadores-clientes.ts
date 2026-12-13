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

import { dataSaoPaulo } from "./financeiro-periodo.ts";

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
  /** Serviços: id do atendimento concluído (1 visita, mesmo com vários serviços). */
  visitaId?: string;
  /** true quando não há valor recebido registrado e foi usado o preço de tabela. */
  receitaEstimada?: boolean;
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

// ===========================================================================
// Indicadores do período (definições revisadas)
//
// - Visita = atendimento concluído (id do agendamento). Um atendimento com
//   corte, sobrancelha e limpeza é 1 visita. Produto e assinatura não são
//   visitas.
// - Novos na base = clientes cuja PRIMEIRA transação válida registrada está
//   no período. Antes da implantação do sistema não há registro: um cliente
//   antigo pode aparecer como novo na primeira transação registrada. Não há
//   data de corte inventada para "corrigir" isso.
// - Clientes antigos que retornaram = clientes com transação no período cuja
//   primeira transação é anterior ao período.
// - Ticket médio = receita de serviços das visitas ÷ visitas.
// - Frequência = intervalo médio entre visitas de um mesmo cliente no
//   período, em dias do calendário de São Paulo.
// - LTV receita (novos) = receita dos novos ÷ novos, em duas leituras:
//   somente dentro do período, e acumulada até a data de referência.
// - LTV margem = receita − comissões de profissionais − custos diretos
//   conhecidos. Participações (barbearia, sócios) não são custo. Margem com
//   custo ou comissão desconhecidos é ESTIMATIVA PARCIAL (superestimada).
// - CAC = investimento em aquisição (Despesas, categoria de aquisição) ÷
//   novos na base. Aproximação observacional: não há atribuição individual
//   de cada cliente a uma despesa.
// - LTV/CAC só é calculado quando LTV e CAC se referem à mesma população e
//   a margem está completa.
// ===========================================================================

export type SituacaoMargem = "COMPLETA" | "PARCIAL" | "INDISPONIVEL";

export type IndicadoresPeriodo = {
  clientesUnicos: number;
  novosNaBase: number;
  clientesAntigosRetornaram: number;
  visitas: number;
  clientesComDuasOuMaisVisitas: number;
  novosQueRetornaram: number;
  /** novosQueRetornaram ÷ novosNaBase (0–1); null sem novos. */
  taxaRetornoNovos: number | null;
  receitaPeriodoCentavos: number;
  receitaServicosPeriodoCentavos: number;
  /** Parte da receita sem valor recebido registrado (preço de tabela). */
  receitaEstimadaPeriodoCentavos: number;
  ticketMedioVisitaCentavos: number | null;
  frequenciaMediaDias: number | null;
  ltvReceita: {
    novosNoPeriodoCentavos: number | null;
    novosAcumuladoCentavos: number | null;
    baseHistoricoCentavos: number | null;
  };
  margem: {
    situacao: SituacaoMargem;
    motivo: string | null;
    /** % da receita (dos novos no período) com comissão e custo conhecidos. */
    coberturaPercentual: number | null;
    receitaNovosCentavos: number;
    custosConhecidosCentavos: number;
    margemNovosCentavos: number;
    ltvMargemNovosCentavos: number | null;
  };
  cac: ResultadoCac;
  relacaoLtvCac: ResultadoRelacao;
  ltv90: {
    ltvMargemCentavos: number | null;
    coorteCompleta: boolean;
    maturados: number;
    total: number;
  };
  relacaoLtv90Cac: ResultadoRelacao;
};

function diaSaoPauloNumero(data: Date): number {
  return Math.round(new Date(`${dataSaoPaulo(data)}T00:00:00Z`).getTime() / DIA_MS);
}

function custoConhecido(t: TransacaoCliente): boolean {
  return t.tipo === "ASSINATURA" || (t.comissaoCentavos !== null && t.custoDiretoCentavos !== null);
}

export function calcularIndicadoresPeriodo(params: {
  /** Histórico completo de transações válidas (para primeira transação e acumulados). */
  transacoes: TransacaoCliente[];
  custosDiretos?: CustoDiretoCliente[];
  inicio: Date;
  fimExclusivo: Date;
  /** Data de referência (agora). */
  referencia: Date;
  /** null = nenhuma despesa de aquisição registrada no período. */
  investimentoCentavos: number | null;
}): IndicadoresPeriodo {
  const { transacoes, inicio, fimExclusivo, referencia } = params;
  const custosDiretos = params.custosDiretos ?? [];
  const noPeriodo = (d: Date) => d.getTime() >= inicio.getTime() && d.getTime() < fimExclusivo.getTime();

  const primeira = new Map<string, Date>();
  for (const t of transacoes) {
    const atual = primeira.get(t.clienteId);
    if (!atual || t.data.getTime() < atual.getTime()) primeira.set(t.clienteId, t.data);
  }

  const doPeriodo = transacoes.filter((t) => noPeriodo(t.data));
  const ativos = new Set(doPeriodo.map((t) => t.clienteId));
  const novos = new Set([...ativos].filter((id) => noPeriodo(primeira.get(id) as Date)));
  const antigos = [...ativos].filter((id) => !novos.has(id)).length;

  // Visitas (atendimentos concluídos) por cliente no período.
  const visitasPorCliente = new Map<string, Map<string, Date>>();
  let receitaServicos = 0;
  for (const t of doPeriodo) {
    if (t.tipo !== "SERVICO") continue;
    receitaServicos += t.receitaCentavos;
    const mapa = visitasPorCliente.get(t.clienteId) ?? new Map<string, Date>();
    const chave = t.visitaId ?? `${t.clienteId}:${t.data.toISOString()}`;
    if (!mapa.has(chave)) mapa.set(chave, t.data);
    visitasPorCliente.set(t.clienteId, mapa);
  }

  const visitas = [...visitasPorCliente.values()].reduce((s, m) => s + m.size, 0);
  const comDuasOuMais = [...visitasPorCliente.values()].filter((m) => m.size >= 2).length;
  const novosQueRetornaram = [...novos].filter((id) => (visitasPorCliente.get(id)?.size ?? 0) >= 2).length;

  const intervalos: number[] = [];
  for (const mapa of visitasPorCliente.values()) {
    if (mapa.size < 2) continue;
    const dias = [...mapa.values()].map(diaSaoPauloNumero).sort((a, b) => a - b);
    intervalos.push((dias[dias.length - 1] - dias[0]) / (dias.length - 1));
  }

  const receitaPeriodo = somar(doPeriodo.map((t) => t.receitaCentavos));
  const receitaEstimada = somar(doPeriodo.filter((t) => t.receitaEstimada).map((t) => t.receitaCentavos));

  // LTV receita
  const receitaNovosPeriodo = somar(doPeriodo.filter((t) => novos.has(t.clienteId)).map((t) => t.receitaCentavos));
  const receitaNovosAcumulada = somar(
    transacoes
      .filter((t) => novos.has(t.clienteId) && t.data.getTime() <= referencia.getTime())
      .map((t) => t.receitaCentavos),
  );
  const ltvBase = calcularLtvPorCliente(
    transacoes.filter((t) => t.data.getTime() <= referencia.getTime()),
    custosDiretos,
  );

  // Margem dos novos dentro do período.
  const transNovos = doPeriodo.filter((t) => novos.has(t.clienteId));
  const custosAvulsosNovos = somar(
    custosDiretos.filter((c) => novos.has(c.clienteId) && noPeriodo(c.data)).map((c) => c.valorCentavos),
  );
  const custosConhecidos =
    somar(transNovos.map((t) => (t.comissaoCentavos ?? 0) + (t.custoDiretoCentavos ?? 0))) + custosAvulsosNovos;
  const receitaComCusto = somar(transNovos.filter(custoConhecido).map((t) => t.receitaCentavos));
  const cobertura = receitaNovosPeriodo > 0 ? Math.round((receitaComCusto / receitaNovosPeriodo) * 1000) / 10 : null;

  let situacao: SituacaoMargem;
  let motivo: string | null = null;

  if (novos.size === 0 || receitaNovosPeriodo === 0) {
    situacao = "INDISPONIVEL";
    motivo = "Nenhum cliente novo com receita no período.";
  } else if (receitaComCusto === 0) {
    situacao = "INDISPONIVEL";
    motivo = "Nenhuma transação dos novos clientes tem comissão apurada e custo informado.";
  } else if (receitaComCusto < receitaNovosPeriodo) {
    situacao = "PARCIAL";
    motivo =
      "Parte das transações não tem comissão apurada ou custo informado: a margem é uma estimativa parcial e tende a estar superestimada.";
  } else {
    situacao = "COMPLETA";
  }

  const margemNovos = receitaNovosPeriodo - custosConhecidos;
  const ltvMargemNovos = situacao === "INDISPONIVEL" ? null : Math.round(margemNovos / novos.size);

  const cac = calcularCac({ investimentoCentavos: params.investimentoCentavos, novosClientes: novos.size });
  const relacaoLtvCac: ResultadoRelacao =
    situacao === "COMPLETA"
      ? calcularRelacaoLtvCac(ltvMargemNovos, cac)
      : {
          disponivel: false,
          motivo: `LTV de margem ${situacao === "PARCIAL" ? "parcial" : "indisponível"}: a relação exige comissões e custos conhecidos de todas as transações dos novos clientes.`,
        };

  // LTV 90 dias: somente com a coorte inteira observada por 90 dias.
  const novosLista = [...novos].map((id) => ltvBase.get(id)).filter((c): c is LtvCliente => Boolean(c));
  const maturados = novosLista.filter(
    (c) => referencia.getTime() - c.primeiraTransacao.getTime() >= JANELA_COMPARAVEL_DIAS * DIA_MS,
  );
  const coorteCompleta = novosLista.length > 0 && maturados.length === novosLista.length;
  const margemCompletaNovos = novosLista.every((c) => !c.margemParcial);
  const ltv90 = coorteCompleta ? media(maturados.map((c) => c.margemJanelaComparavelCentavos)) : null;
  const relacaoLtv90Cac: ResultadoRelacao = !coorteCompleta
    ? {
        disponivel: false,
        motivo: `Coorte incompleta: ${maturados.length} de ${novosLista.length} novos clientes já têm ${JANELA_COMPARAVEL_DIAS} dias de relacionamento.`,
      }
    : !margemCompletaNovos
      ? { disponivel: false, motivo: "Margem dos 90 dias parcial (comissão ou custo desconhecidos)." }
      : calcularRelacaoLtvCac(ltv90, cac);

  return {
    clientesUnicos: ativos.size,
    novosNaBase: novos.size,
    clientesAntigosRetornaram: antigos,
    visitas,
    clientesComDuasOuMaisVisitas: comDuasOuMais,
    novosQueRetornaram,
    taxaRetornoNovos: novos.size > 0 ? novosQueRetornaram / novos.size : null,
    receitaPeriodoCentavos: receitaPeriodo,
    receitaServicosPeriodoCentavos: receitaServicos,
    receitaEstimadaPeriodoCentavos: receitaEstimada,
    ticketMedioVisitaCentavos: visitas > 0 ? Math.round(receitaServicos / visitas) : null,
    frequenciaMediaDias:
      intervalos.length > 0 ? Math.round((somar(intervalos) / intervalos.length) * 10) / 10 : null,
    ltvReceita: {
      novosNoPeriodoCentavos: novos.size > 0 ? Math.round(receitaNovosPeriodo / novos.size) : null,
      novosAcumuladoCentavos: novos.size > 0 ? Math.round(receitaNovosAcumulada / novos.size) : null,
      baseHistoricoCentavos: media([...ltvBase.values()].map((c) => c.receitaTotalCentavos)),
    },
    margem: {
      situacao,
      motivo,
      coberturaPercentual: cobertura,
      receitaNovosCentavos: receitaNovosPeriodo,
      custosConhecidosCentavos: custosConhecidos,
      margemNovosCentavos: margemNovos,
      ltvMargemNovosCentavos: ltvMargemNovos,
    },
    cac,
    relacaoLtvCac,
    ltv90: { ltvMargemCentavos: ltv90, coorteCompleta, maturados: maturados.length, total: novosLista.length },
    relacaoLtv90Cac,
  };
}
