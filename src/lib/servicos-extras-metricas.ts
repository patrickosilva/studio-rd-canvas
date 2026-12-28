/*
 * Métricas gerenciais de Serviços Extras (arquivo puro, sem banco nem React).
 *
 * NÃO é um segundo motor financeiro: usa os mesmos registros e as mesmas
 * regras dos indicadores oficiais (financeiro-profissional.ts).
 *
 * Definições:
 * - Serviço extra = ItemAtendimento com origem EXTRA. O principal (AGENDADO,
 *   ou implícito em registros antigos) nunca entra. Nenhum nome de serviço é
 *   usado para decidir o que é extra.
 * - Realizado = item ATIVO de um atendimento CONCLUIDO, na data do atendimento.
 * - Receita líquida (= faturamento dos indicadores oficiais) = valor recebido
 *   alocado ao item, já sem descontos e estornos.
 * - Faturamento bruto = receita líquida + descontos comerciais.
 * - Comissão, custo e margem vêm do snapshot da apuração ATIVA do item.
 * - Extras em aberto, cancelados ou removidos ficam fora dos resultados e são
 *   informados à parte.
 *
 * Valores em centavos inteiros; datas no calendário de São Paulo.
 */

import {
  type GranularidadeFinanceira,
  type IntervaloDatasFinanceiro,
  chaveAgrupamento,
  contarDiasInclusivos,
  criarAgrupamentos,
  dataSaoPaulo,
  definirGranularidade,
  somarDias,
} from "./financeiro-periodo.ts";
import { STATUS_EM_ABERTO, STATUS_PERDIDOS, descontoItens } from "./financeiro-profissional.ts";

// ---------------------------------------------------------------------------
// Entrada
// ---------------------------------------------------------------------------

export type ApuracaoExtra = {
  status: string;
  custoDiretoCentavos: number | null;
  /** Lançamentos COMISSAO_PROFISSIONAL não estornados. */
  comissoes: { valorCentavos: number; status: string }[];
};

export type ItemExtraMetricas = {
  id: string;
  agendamentoId: string;
  data: Date | string;
  statusAtendimento: string;
  profissionalId: string;
  servicoId: string;
  status: "ATIVO" | "REMOVIDO" | string;
  quantidade: number;
  precoUnitarioCentavos: number;
  valorFinalCentavos: number;
  valorRecebidoCentavos: number | null;
  cobertoAssinatura: boolean;
  tratamentoRemocao: string | null;
  /** Apuração ativa do item (null = ainda não apurado). */
  apuracao: ApuracaoExtra | null;
};

export type ServicoCatalogo = {
  id: string;
  nome: string;
  ativo: boolean;
  criadoEm: Date | string;
};

export type EntradaMetricasExtras = {
  /** Denominadores: atendimentos concluídos e receita de serviços (principal + extras). */
  atendimentos: { profissionalId: string; concluidos: number; receitaServicosCentavos: number }[];
  receitaProdutosCentavos: number;
  /** Pagamentos de assinatura (zero no recorte por profissional). */
  receitaAssinaturasCentavos: number;
  itens: ItemExtraMetricas[];
};

// ---------------------------------------------------------------------------
// Tipos de serviço (versões do catálogo)
// ---------------------------------------------------------------------------

export type TipoServico = { id: string; nome: string; ativo: boolean; servicoIds: string[] };

/**
 * Editar um serviço cria uma nova versão no catálogo (outro id) e desativa a
 * anterior, sem vínculo gravado entre elas. As versões são reunidas pelo nome
 * do catálogo (único entre os serviços ativos), só para não dividir o mesmo
 * serviço em duas linhas. Os valores continuam sendo os de cada item.
 */
export function agruparTiposServico(servicos: ServicoCatalogo[]): Map<string, TipoServico> {
  const grupos = new Map<string, ServicoCatalogo[]>();

  for (const servico of servicos) {
    const chave = servico.nome.trim().toLocaleLowerCase("pt-BR");
    grupos.set(chave, [...(grupos.get(chave) ?? []), servico]);
  }

  const porServico = new Map<string, TipoServico>();

  for (const versoes of grupos.values()) {
    const atual = [...versoes].sort(
      (a, b) =>
        Number(b.ativo) - Number(a.ativo) ||
        new Date(b.criadoEm).getTime() - new Date(a.criadoEm).getTime(),
    )[0];
    const tipo: TipoServico = {
      id: atual.id,
      nome: atual.nome,
      ativo: atual.ativo,
      servicoIds: versoes.map((v) => v.id),
    };
    for (const versao of versoes) porServico.set(versao.id, tipo);
  }

  return porServico;
}

// ---------------------------------------------------------------------------
// Período anterior equivalente
// ---------------------------------------------------------------------------

function ultimoDiaDoMes(data: string): string {
  const [ano, mes] = data.split("-").map(Number);
  return new Date(Date.UTC(ano, mes, 0)).toISOString().slice(0, 10);
}

/**
 * Período de comparação, com a mesma quantidade de dias já decorridos:
 * - mês do calendário completo: mês anterior completo;
 * - mês em andamento: do dia 1 ao mesmo dia do mês anterior;
 * - demais intervalos: os N dias imediatamente anteriores.
 */
export function periodoAnteriorEquivalente(
  intervalo: IntervaloDatasFinanceiro,
  hoje: string,
): IntervaloDatasFinanceiro {
  const { dataInicial, dataFinal } = intervalo;
  const decorridoAte = dataFinal > hoje && dataInicial <= hoje ? hoje : dataFinal;
  const fimDoMes = ultimoDiaDoMes(dataInicial);

  if (dataInicial.endsWith("-01") && dataFinal === fimDoMes) {
    const ultimoAnterior = somarDias(dataInicial, -1);
    const primeiroAnterior = `${ultimoAnterior.slice(0, 8)}01`;
    const mesmoDia = `${ultimoAnterior.slice(0, 8)}${decorridoAte.slice(8)}`;

    return {
      dataInicial: primeiroAnterior,
      dataFinal: decorridoAte === fimDoMes || mesmoDia > ultimoAnterior ? ultimoAnterior : mesmoDia,
    };
  }

  const dias = contarDiasInclusivos(dataInicial, decorridoAte);

  return { dataInicial: somarDias(dataInicial, -dias), dataFinal: somarDias(dataInicial, -1) };
}

// ---------------------------------------------------------------------------
// Cálculo
// ---------------------------------------------------------------------------

/** Fração segura: null quando não há base (evita 0% ou infinito enganosos). */
export function fracao(parte: number, total: number): number | null {
  return total > 0 ? parte / total : null;
}

type Acumulado = {
  quantidade: number;
  pagos: number;
  atendimentos: Set<string>;
  brutoCentavos: number;
  descontosCentavos: number;
  liquidoCentavos: number;
  comissoesCentavos: number;
  comissoesPagasCentavos: number;
  comissoesPendentesCentavos: number;
  custosCentavos: number;
  semCusto: number;
  semApuracao: number;
  pendentesConfiguracao: number;
  semValorRegistrado: number;
};

function acumuladoVazio(): Acumulado {
  return {
    quantidade: 0,
    pagos: 0,
    atendimentos: new Set(),
    brutoCentavos: 0,
    descontosCentavos: 0,
    liquidoCentavos: 0,
    comissoesCentavos: 0,
    comissoesPagasCentavos: 0,
    comissoesPendentesCentavos: 0,
    custosCentavos: 0,
    semCusto: 0,
    semApuracao: 0,
    pendentesConfiguracao: 0,
    semValorRegistrado: 0,
  };
}

/** Desconto comercial do item, pela mesma regra dos indicadores oficiais. */
export function descontoItemExtra(
  item: Pick<
    ItemExtraMetricas,
    | "precoUnitarioCentavos"
    | "quantidade"
    | "valorFinalCentavos"
    | "valorRecebidoCentavos"
    | "cobertoAssinatura"
  >,
): number {
  // Sem valor registrado não há como afirmar que houve desconto.
  if (item.valorRecebidoCentavos === null) return 0;

  return descontoItens([
    {
      servicoId: "",
      nome: "",
      valorOriginalCentavos: item.precoUnitarioCentavos * item.quantidade,
      valorFinalCentavos: item.valorFinalCentavos,
      valorRecebidoCentavos: item.valorRecebidoCentavos,
      cobertoAssinatura: item.cobertoAssinatura,
    },
  ]);
}

function acumular(a: Acumulado, item: ItemExtraMetricas): void {
  const recebido = item.valorRecebidoCentavos ?? 0;
  const desconto = descontoItemExtra(item);

  a.quantidade += item.quantidade;
  a.atendimentos.add(item.agendamentoId);
  a.liquidoCentavos += recebido;
  a.descontosCentavos += desconto;
  a.brutoCentavos += recebido + desconto;
  if (recebido > 0) a.pagos += item.quantidade;
  if (item.valorRecebidoCentavos === null) a.semValorRegistrado += 1;

  if (!item.apuracao) {
    a.semApuracao += 1;
    return;
  }

  if (item.apuracao.status === "PENDENTE_CONFIGURACAO") a.pendentesConfiguracao += 1;

  if (item.apuracao.custoDiretoCentavos !== null) {
    a.custosCentavos += item.apuracao.custoDiretoCentavos;
  } else if (recebido > 0) {
    a.semCusto += 1;
  }

  for (const comissao of item.apuracao.comissoes) {
    if (comissao.status === "ESTORNADO") continue;
    a.comissoesCentavos += comissao.valorCentavos;
    if (comissao.status === "PAGO") a.comissoesPagasCentavos += comissao.valorCentavos;
    if (comissao.status === "PENDENTE") a.comissoesPendentesCentavos += comissao.valorCentavos;
  }
}

export type MargemExtras = {
  /** Receita líquida − comissões − custos diretos. Null = dados insuficientes. */
  valorCentavos: number | null;
  fracao: number | null;
  motivoIndisponivel: string | null;
};

function calcularMargem(a: Acumulado): MargemExtras {
  const motivos: string[] = [];

  if (a.semCusto > 0) motivos.push(`${a.semCusto} serviço(s) sem custo informado`);
  if (a.pendentesConfiguracao > 0)
    motivos.push(`${a.pendentesConfiguracao} comissão(ões) pendente(s) de configuração`);
  if (a.semApuracao > 0) motivos.push(`${a.semApuracao} serviço(s) sem apuração`);
  if (a.quantidade === 0) motivos.push("nenhum serviço extra realizado");

  if (motivos.length > 0) {
    return {
      valorCentavos: null,
      fracao: null,
      motivoIndisponivel: `Dados insuficientes: ${motivos.join(", ")}.`,
    };
  }

  const valorCentavos = a.liquidoCentavos - a.comissoesCentavos - a.custosCentavos;

  return {
    valorCentavos,
    fracao: fracao(valorCentavos, a.liquidoCentavos),
    motivoIndisponivel: null,
  };
}

export type ResumoExtras = {
  quantidade: number;
  /** Realizados com valor recebido maior que zero. */
  quantidadePaga: number;
  /** Realizados sem cobrança (cortesia, desconto total ou cobertos). */
  quantidadeSemCobranca: number;
  brutoCentavos: number;
  descontosCentavos: number;
  liquidoCentavos: number;
  atendimentosConcluidos: number;
  atendimentosComExtras: number;
  adesao: number | null;
  mediaPorAtendimento: number | null;
  mediaPorAtendimentoComExtras: number | null;
  ticketMedioCentavos: number | null;
  faturamentoTotalCentavos: number;
  participacaoFaturamento: number | null;
  comissoesCentavos: number;
  comissoesPagasCentavos: number;
  comissoesPendentesCentavos: number;
  custosCentavos: number;
  margem: MargemExtras;
  pendencias: { semApuracao: number; pendentesConfiguracao: number; semValorRegistrado: number };
};

function montarResumo(
  a: Acumulado,
  base: { concluidos: number; faturamentoTotalCentavos: number },
): ResumoExtras {
  const comExtras = a.atendimentos.size;

  return {
    quantidade: a.quantidade,
    quantidadePaga: a.pagos,
    quantidadeSemCobranca: a.quantidade - a.pagos,
    brutoCentavos: a.brutoCentavos,
    descontosCentavos: a.descontosCentavos,
    liquidoCentavos: a.liquidoCentavos,
    atendimentosConcluidos: base.concluidos,
    atendimentosComExtras: comExtras,
    adesao: fracao(comExtras, base.concluidos),
    mediaPorAtendimento: fracao(a.quantidade, base.concluidos),
    mediaPorAtendimentoComExtras: fracao(a.quantidade, comExtras),
    ticketMedioCentavos: comExtras > 0 ? Math.round(a.liquidoCentavos / comExtras) : null,
    faturamentoTotalCentavos: base.faturamentoTotalCentavos,
    participacaoFaturamento: fracao(a.liquidoCentavos, base.faturamentoTotalCentavos),
    comissoesCentavos: a.comissoesCentavos,
    comissoesPagasCentavos: a.comissoesPagasCentavos,
    comissoesPendentesCentavos: a.comissoesPendentesCentavos,
    custosCentavos: a.custosCentavos,
    margem: calcularMargem(a),
    pendencias: {
      semApuracao: a.semApuracao,
      pendentesConfiguracao: a.pendentesConfiguracao,
      semValorRegistrado: a.semValorRegistrado,
    },
  };
}

export type LinhaServicoExtra = {
  tipoId: string;
  nome: string;
  ativo: boolean;
  quantidade: number;
  atendimentos: number;
  brutoCentavos: number;
  descontosCentavos: number;
  liquidoCentavos: number;
  fracaoQuantidade: number | null;
  fracaoFaturamento: number | null;
  comissoesCentavos: number;
  margem: MargemExtras;
};

export type LinhaProfissionalExtras = {
  profissionalId: string;
  nome: string;
  ativo: boolean;
  quantidade: number;
  liquidoCentavos: number;
  atendimentosConcluidos: number;
  atendimentosComExtras: number;
  adesao: number | null;
  ticketMedioCentavos: number | null;
  comissoesCentavos: number;
};

export type PontoEvolucaoExtras = {
  chave: string;
  rotulo: string;
  rotuloCurto: string;
  quantidade: number;
  liquidoCentavos: number;
};

export type CombinacaoExtras = {
  chave: string;
  servicos: string[];
  atendimentos: number;
  /** Sobre os atendimentos com dois ou mais tipos de extra. */
  fracao: number;
  liquidoCentavos: number;
};

export type MetricasExtras = {
  resumo: ResumoExtras;
  servicos: LinhaServicoExtra[];
  profissionais: LinhaProfissionalExtras[];
  evolucao: { granularidade: GranularidadeFinanceira; pontos: PontoEvolucaoExtras[] };
  combinacoes: CombinacaoExtras[];
  atendimentosComCombinacao: number;
  /** Não entram em nenhum indicador acima. */
  foraDosResultados: {
    emAberto: { quantidade: number; previstoCentavos: number };
    cancelados: { quantidade: number; previstoCentavos: number };
    devolvidos: { quantidade: number; valorCentavos: number };
    naoRecebidos: { quantidade: number; valorCentavos: number };
  };
};

export function calcularMetricasExtras(params: {
  entrada: EntradaMetricasExtras;
  intervalo: IntervaloDatasFinanceiro;
  tipos: Map<string, TipoServico>;
  profissionais: { id: string; nome: string; ativo: boolean }[];
  /** Tipo de serviço filtrado (qualquer versão). Null = todos. */
  servicoIds?: string[] | null;
}): MetricasExtras {
  const { entrada, intervalo, tipos } = params;
  const filtro = params.servicoIds ? new Set(params.servicoIds) : null;
  const tipoDe = (servicoId: string): TipoServico =>
    tipos.get(servicoId) ?? {
      id: servicoId,
      nome: "Serviço removido",
      ativo: false,
      servicoIds: [servicoId],
    };

  const realizadosTodos = entrada.itens.filter(
    (i) => i.status === "ATIVO" && i.statusAtendimento === "CONCLUIDO",
  );
  const itens = filtro ? entrada.itens.filter((i) => filtro.has(i.servicoId)) : entrada.itens;
  const realizados = filtro
    ? realizadosTodos.filter((i) => filtro.has(i.servicoId))
    : realizadosTodos;

  // Totais, por serviço e por profissional.
  const total = acumuladoVazio();
  const porTipo = new Map<string, { tipo: TipoServico; dados: Acumulado }>();
  const porProfissional = new Map<string, Acumulado>();

  for (const item of realizados) {
    acumular(total, item);

    const tipo = tipoDe(item.servicoId);
    const registro = porTipo.get(tipo.id) ?? { tipo, dados: acumuladoVazio() };
    acumular(registro.dados, item);
    porTipo.set(tipo.id, registro);

    const doProfissional = porProfissional.get(item.profissionalId) ?? acumuladoVazio();
    acumular(doProfissional, item);
    porProfissional.set(item.profissionalId, doProfissional);
  }

  const concluidos = entrada.atendimentos.reduce((s, a) => s + a.concluidos, 0);
  const faturamentoTotalCentavos =
    entrada.atendimentos.reduce((s, a) => s + a.receitaServicosCentavos, 0) +
    entrada.receitaProdutosCentavos +
    entrada.receitaAssinaturasCentavos;

  const servicos = [...porTipo.values()]
    .map(({ tipo, dados }): LinhaServicoExtra => ({
      tipoId: tipo.id,
      nome: tipo.nome,
      ativo: tipo.ativo,
      quantidade: dados.quantidade,
      atendimentos: dados.atendimentos.size,
      brutoCentavos: dados.brutoCentavos,
      descontosCentavos: dados.descontosCentavos,
      liquidoCentavos: dados.liquidoCentavos,
      fracaoQuantidade: fracao(dados.quantidade, total.quantidade),
      fracaoFaturamento: fracao(dados.liquidoCentavos, total.liquidoCentavos),
      comissoesCentavos: dados.comissoesCentavos,
      margem: calcularMargem(dados),
    }))
    .sort(compararPor("quantidade"));

  // Quem atendeu no período aparece mesmo sem extras (adesão de 0%).
  const nomes = new Map(params.profissionais.map((p) => [p.id, p]));
  const concluidosPor = new Map(entrada.atendimentos.map((a) => [a.profissionalId, a.concluidos]));
  const profissionais = [...new Set([...concluidosPor.keys(), ...porProfissional.keys()])]
    .map((id): LinhaProfissionalExtras => {
      const dados = porProfissional.get(id) ?? acumuladoVazio();
      const atendidos = concluidosPor.get(id) ?? 0;
      const comExtras = dados.atendimentos.size;

      return {
        profissionalId: id,
        nome: nomes.get(id)?.nome ?? "Profissional removido",
        ativo: nomes.get(id)?.ativo ?? false,
        quantidade: dados.quantidade,
        liquidoCentavos: dados.liquidoCentavos,
        atendimentosConcluidos: atendidos,
        atendimentosComExtras: comExtras,
        adesao: fracao(comExtras, atendidos),
        ticketMedioCentavos: comExtras > 0 ? Math.round(dados.liquidoCentavos / comExtras) : null,
        comissoesCentavos: dados.comissoesCentavos,
      };
    })
    .filter((p) => p.atendimentosConcluidos > 0 || p.quantidade > 0)
    .sort(compararPor("quantidade"));

  // Evolução.
  const granularidade = definirGranularidade(
    contarDiasInclusivos(intervalo.dataInicial, intervalo.dataFinal),
  );
  const pontos = criarAgrupamentos(intervalo, granularidade).map((g): PontoEvolucaoExtras => ({
    chave: g.chave,
    rotulo: g.rotulo,
    rotuloCurto: g.rotuloCurto,
    quantidade: 0,
    liquidoCentavos: 0,
  }));
  const porChave = new Map(pontos.map((p) => [p.chave, p]));

  for (const item of realizados) {
    const ponto = porChave.get(
      chaveAgrupamento(dataSaoPaulo(item.data), granularidade, intervalo.dataInicial),
    );
    if (!ponto) continue;
    ponto.quantidade += item.quantidade;
    ponto.liquidoCentavos += item.valorRecebidoCentavos ?? 0;
  }

  // Combinações: conjunto completo de tipos de extra de cada atendimento. Com
  // filtro de serviço, só as combinações que contêm o serviço filtrado.
  const porVisita = new Map<string, ItemExtraMetricas[]>();
  for (const item of realizadosTodos) {
    porVisita.set(item.agendamentoId, [...(porVisita.get(item.agendamentoId) ?? []), item]);
  }

  const combinacoes = new Map<string, Omit<CombinacaoExtras, "fracao">>();
  let atendimentosComCombinacao = 0;

  for (const daVisita of porVisita.values()) {
    if (filtro && !daVisita.some((i) => filtro.has(i.servicoId))) continue;
    const tiposVisita = new Map(
      daVisita.map((i) => {
        const tipo = tipoDe(i.servicoId);
        return [tipo.id, tipo.nome] as const;
      }),
    );
    if (tiposVisita.size < 2) continue;

    atendimentosComCombinacao += 1;
    const chave = [...tiposVisita.keys()].sort().join("|");
    const registro = combinacoes.get(chave) ?? {
      chave,
      servicos: [...tiposVisita.values()].sort((a, b) => a.localeCompare(b, "pt-BR")),
      atendimentos: 0,
      liquidoCentavos: 0,
    };
    registro.atendimentos += 1;
    registro.liquidoCentavos += daVisita.reduce((s, i) => s + (i.valorRecebidoCentavos ?? 0), 0);
    combinacoes.set(chave, registro);
  }

  const somar = (lista: ItemExtraMetricas[], valor: (i: ItemExtraMetricas) => number) =>
    lista.reduce((s, i) => s + valor(i), 0);
  const previsto = (i: ItemExtraMetricas) => (i.cobertoAssinatura ? 0 : i.valorFinalCentavos);
  const ativos = itens.filter((i) => i.status === "ATIVO");
  const emAberto = ativos.filter((i) => STATUS_EM_ABERTO.includes(i.statusAtendimento));
  const cancelados = ativos.filter((i) => STATUS_PERDIDOS.includes(i.statusAtendimento));
  const removidos = (tratamento: string) => {
    const lista = itens.filter(
      (i) => i.status === "REMOVIDO" && i.tratamentoRemocao === tratamento,
    );
    return {
      quantidade: somar(lista, (i) => i.quantidade),
      valorCentavos: somar(lista, (i) => i.valorRecebidoCentavos ?? 0),
    };
  };

  return {
    resumo: montarResumo(total, { concluidos, faturamentoTotalCentavos }),
    servicos,
    profissionais,
    evolucao: { granularidade, pontos },
    combinacoes: [...combinacoes.values()]
      .map((c) => ({ ...c, fracao: c.atendimentos / atendimentosComCombinacao }))
      .sort(
        (a, b) =>
          b.atendimentos - a.atendimentos ||
          b.liquidoCentavos - a.liquidoCentavos ||
          a.chave.localeCompare(b.chave),
      ),
    atendimentosComCombinacao,
    foraDosResultados: {
      emAberto: {
        quantidade: somar(emAberto, (i) => i.quantidade),
        previstoCentavos: somar(emAberto, previsto),
      },
      cancelados: {
        quantidade: somar(cancelados, (i) => i.quantidade),
        previstoCentavos: somar(cancelados, previsto),
      },
      devolvidos: removidos("DEVOLVIDO_AO_CLIENTE"),
      naoRecebidos: removidos("NAO_RECEBIDO"),
    },
  };
}

export type CriterioRanking = "quantidade" | "faturamento";

/** Ordem dos rankings; empates pelo outro critério e, por fim, pelo nome. */
export function compararPor(criterio: CriterioRanking) {
  return (
    a: { nome: string; quantidade: number; liquidoCentavos: number },
    b: { nome: string; quantidade: number; liquidoCentavos: number },
  ): number => {
    const quantidade = b.quantidade - a.quantidade;
    const faturamento = b.liquidoCentavos - a.liquidoCentavos;

    return (
      (criterio === "quantidade" ? quantidade || faturamento : faturamento || quantidade) ||
      a.nome.localeCompare(b.nome, "pt-BR")
    );
  };
}

// ---------------------------------------------------------------------------
// Comparação
// ---------------------------------------------------------------------------

export type Comparacao = {
  atual: number | null;
  anterior: number | null;
  diferenca: number | null;
  /** Variação relativa. Null sem base (período anterior zerado ou sem dados). */
  variacao: number | null;
};

export function comparar(atual: number | null, anterior: number | null): Comparacao {
  return {
    atual,
    anterior,
    diferenca: atual !== null && anterior !== null ? atual - anterior : null,
    variacao:
      atual !== null && anterior !== null && anterior > 0 ? (atual - anterior) / anterior : null,
  };
}

export function compararResumos(atual: ResumoExtras, anterior: ResumoExtras) {
  const c = (campo: (r: ResumoExtras) => number | null) => comparar(campo(atual), campo(anterior));

  return {
    quantidade: c((r) => r.quantidade),
    brutoCentavos: c((r) => r.brutoCentavos),
    liquidoCentavos: c((r) => r.liquidoCentavos),
    atendimentosComExtras: c((r) => r.atendimentosComExtras),
    adesao: c((r) => r.adesao),
    mediaPorAtendimento: c((r) => r.mediaPorAtendimento),
    ticketMedioCentavos: c((r) => r.ticketMedioCentavos),
    participacaoFaturamento: c((r) => r.participacaoFaturamento),
    comissoesCentavos: c((r) => r.comissoesCentavos),
  };
}
