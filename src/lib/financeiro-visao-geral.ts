/*
 * Visão gerencial de Comissões e repasses.
 *
 * Arquivo puro (sem banco, sem React). NÃO é um segundo motor de cálculo:
 * recebe a MESMA entrada dos indicadores oficiais (financeiro-profissional.ts)
 * e apenas reorganiza os números para a evolução no tempo e para a
 * distribuição. Cada valor usa a mesma regra do indicador correspondente:
 * - faturamento: valorRealizadoAtendimento (atendimentos concluídos, data do
 *   atendimento), itens de vendas concluídas (data da venda) e pagamentos de
 *   assinatura (data do pagamento);
 * - comissões: lançamentos COMISSAO_PROFISSIONAL não estornados das apurações
 *   ativas, pela data de competência.
 *
 * Datas sempre no calendário de São Paulo (financeiro-periodo.ts).
 */

import {
  type GranularidadeFinanceira,
  type IntervaloDatasFinanceiro,
  chaveAgrupamento,
  contarDiasInclusivos,
  criarAgrupamentos,
  dataSaoPaulo,
  definirGranularidade,
} from "./financeiro-periodo.ts";
import { type EntradaIndicadores, valorRealizadoAtendimento } from "./financeiro-profissional.ts";

export type PontoEvolucao = {
  chave: string;
  dataInicial: string;
  dataFinal: string;
  rotulo: string;
  rotuloCurto: string;
  faturamentoCentavos: number;
  comissoesCentavos: number;
};

export type EvolucaoPeriodo = {
  granularidade: GranularidadeFinanceira;
  pontos: PontoEvolucao[];
  /**
   * Valores sem data ou fora do intervalo (não deveriam existir: as consultas
   * já filtram pelo período). Expostos para que nada seja descartado em
   * silêncio e para a conferência com os totais.
   */
  foraDoIntervalo: { faturamentoCentavos: number; comissoesCentavos: number };
};

/** Evolução do faturamento e das comissões ao longo do período (dia, semana ou mês). */
export function montarEvolucao(
  entrada: EntradaIndicadores,
  intervalo: IntervaloDatasFinanceiro,
): EvolucaoPeriodo {
  const granularidade = definirGranularidade(
    contarDiasInclusivos(intervalo.dataInicial, intervalo.dataFinal),
  );
  const pontos: PontoEvolucao[] = criarAgrupamentos(intervalo, granularidade).map((g) => ({
    ...g,
    faturamentoCentavos: 0,
    comissoesCentavos: 0,
  }));
  const porChave = new Map(pontos.map((p) => [p.chave, p]));
  const fora = { faturamentoCentavos: 0, comissoesCentavos: 0 };

  function ponto(data: Date | string | undefined): PontoEvolucao | null {
    if (!data) return null;
    const dia = dataSaoPaulo(data);
    if (dia < intervalo.dataInicial || dia > intervalo.dataFinal) return null;
    return porChave.get(chaveAgrupamento(dia, granularidade, intervalo.dataInicial)) ?? null;
  }

  function somarFaturamento(data: Date | string | undefined, valor: number) {
    const p = ponto(data);
    if (p) p.faturamentoCentavos += valor;
    else fora.faturamentoCentavos += valor;
  }

  for (const a of entrada.atendimentos) {
    if (a.status === "CONCLUIDO") somarFaturamento(a.data, valorRealizadoAtendimento(a));
  }

  for (const item of entrada.itensVenda) {
    if (item.statusVenda === "CONCLUIDA") somarFaturamento(item.data, item.totalCentavos);
  }

  if (entrada.incluirNaoAtribuido) {
    for (const pagamento of entrada.pagamentosAssinatura) {
      somarFaturamento(pagamento.data, pagamento.valorCentavos);
    }
  }

  for (const ap of entrada.apuracoes) {
    const comissao = ap.lancamentos
      .filter((l) => l.papel === "COMISSAO_PROFISSIONAL" && l.status !== "ESTORNADO")
      .reduce((s, l) => s + l.valorCentavos, 0);

    if (comissao === 0) continue;

    const p = ponto(ap.dataCompetencia);
    if (p) p.comissoesCentavos += comissao;
    else fora.comissoesCentavos += comissao;
  }

  return { granularidade, pontos, foraDoIntervalo: fora };
}

export type FatiaDistribuicao = {
  chave: "COMISSOES" | "BARBEARIA" | "DEMAIS" | "SEM_DEFINICAO";
  rotulo: string;
  valorCentavos: number;
  /** Fração (0–1) do total apurado. */
  fracao: number;
};

export type DistribuicaoValores = {
  fatias: FatiaDistribuicao[];
  /** Soma das fatias: valor das transações apuradas no período. */
  totalApuradoCentavos: number;
  /**
   * Faturamento que não passou pela apuração (assinaturas pagas, atendimentos
   * anteriores ao sistema de comissões). Nulo quando não é positivo: valores
   * de naturezas diferentes não são forçados a fechar.
   */
  foraDaApuracaoCentavos: number | null;
};

/**
 * Para onde foi o valor apurado: comissões dos profissionais, parte da
 * barbearia, demais beneficiários e transações ainda sem regra.
 */
export function montarDistribuicao(valores: {
  faturamentoCentavos: number;
  comissoesCentavos: number;
  barbeariaCentavos: number;
  demaisCentavos: number;
  semDefinicaoCentavos: number;
}): DistribuicaoValores {
  const base = [
    {
      chave: "COMISSOES" as const,
      rotulo: "Comissões dos profissionais",
      valorCentavos: valores.comissoesCentavos,
    },
    { chave: "BARBEARIA" as const, rotulo: "Barbearia", valorCentavos: valores.barbeariaCentavos },
    {
      chave: "DEMAIS" as const,
      rotulo: "Demais beneficiários",
      valorCentavos: valores.demaisCentavos,
    },
    {
      chave: "SEM_DEFINICAO" as const,
      rotulo: "Sem definição financeira",
      valorCentavos: valores.semDefinicaoCentavos,
    },
  ];
  const total = base.reduce((s, f) => s + f.valorCentavos, 0);
  const fora = valores.faturamentoCentavos - total;

  return {
    fatias: base.map((f) => ({ ...f, fracao: total > 0 ? f.valorCentavos / total : 0 })),
    totalApuradoCentavos: total,
    foraDaApuracaoCentavos: fora > 0 ? fora : null,
  };
}

export type SaldoRepasse = {
  chave: string;
  profissionalId: string | null;
  beneficiarioId: string | null;
  nome: string;
  tipo: string;
  pendenteCentavos: number;
  quantidade: number;
  aCompensarCentavos: number;
  liquidoCentavos: number;
};

/**
 * Agrupa saldos pendentes e valores a compensar por beneficiário (mesma regra
 * do registro de pagamento: líquido = pendente − a compensar). A parte da
 * barbearia nunca é repassada e fica de fora.
 */
export function montarSaldosRepasse(params: {
  pendentes: {
    profissionalId: string | null;
    beneficiarioId: string | null;
    valorCentavos: number;
    quantidade: number;
  }[];
  aCompensar: {
    profissionalId: string | null;
    beneficiarioId: string | null;
    valorCentavos: number;
  }[];
  nomesProfissionais: Map<string, string>;
  beneficiarios: Map<string, { nome: string; tipo: string }>;
}): SaldoRepasse[] {
  const saldos = new Map<string, Omit<SaldoRepasse, "liquidoCentavos">>();

  const garantir = (p: string | null, b: string | null) => {
    const chave = p ? `P:${p}` : `B:${b}`;
    const atual = saldos.get(chave) ?? {
      chave,
      profissionalId: p,
      beneficiarioId: b,
      nome: p
        ? (params.nomesProfissionais.get(p) ?? "Profissional")
        : (params.beneficiarios.get(b ?? "")?.nome ?? "Beneficiário"),
      tipo: p ? "PROFISSIONAL" : (params.beneficiarios.get(b ?? "")?.tipo ?? "OUTRO"),
      pendenteCentavos: 0,
      quantidade: 0,
      aCompensarCentavos: 0,
    };
    saldos.set(chave, atual);
    return atual;
  };

  for (const g of params.pendentes) {
    const s = garantir(g.profissionalId, g.beneficiarioId);
    s.pendenteCentavos += g.valorCentavos;
    s.quantidade += g.quantidade;
  }

  for (const g of params.aCompensar) {
    garantir(g.profissionalId, g.beneficiarioId).aCompensarCentavos += g.valorCentavos;
  }

  return [...saldos.values()]
    .filter((s) => s.tipo !== "BARBEARIA")
    .map((s) => ({ ...s, liquidoCentavos: s.pendenteCentavos - s.aCompensarCentavos }))
    .sort((a, b) => b.liquidoCentavos - a.liquidoCentavos);
}

export type LinhaResumoLancamentos = {
  chave: string;
  nome: string;
  tipo: "PROFISSIONAL" | "BENEFICIARIO";
  apurado: number;
  pendente: number;
  pago: number;
  retido: number;
  estornado: number;
  aCompensar: number;
};

/**
 * Resumo por beneficiário a partir de somas agrupadas no banco (situação ×
 * beneficiário). Recebe somente os lançamentos que atendem aos filtros: a
 * soma não depende de quantos registros a lista detalhada exibe.
 */
export function montarResumoLancamentos(params: {
  grupos: {
    profissionalId: string | null;
    beneficiarioId: string | null;
    status: string;
    valorCentavos: number;
  }[];
  aCompensar: {
    profissionalId: string | null;
    beneficiarioId: string | null;
    valorCentavos: number;
  }[];
  nomesProfissionais: Map<string, string>;
  nomesBeneficiarios: Map<string, string>;
}): LinhaResumoLancamentos[] {
  const linhas = new Map<string, LinhaResumoLancamentos>();

  const garantir = (p: string | null, b: string | null) => {
    const chave = p ? `P:${p}` : `B:${b}`;
    const atual = linhas.get(chave) ?? {
      chave,
      nome: p
        ? (params.nomesProfissionais.get(p) ?? "Profissional")
        : (params.nomesBeneficiarios.get(b ?? "") ?? "Beneficiário"),
      tipo: p ? ("PROFISSIONAL" as const) : ("BENEFICIARIO" as const),
      apurado: 0,
      pendente: 0,
      pago: 0,
      retido: 0,
      estornado: 0,
      aCompensar: 0,
    };
    linhas.set(chave, atual);
    return atual;
  };

  for (const g of params.grupos) {
    const r = garantir(g.profissionalId, g.beneficiarioId);

    if (g.status === "ESTORNADO") {
      r.estornado += g.valorCentavos;
      continue;
    }

    r.apurado += g.valorCentavos;
    if (g.status === "PENDENTE") r.pendente += g.valorCentavos;
    if (g.status === "PAGO") r.pago += g.valorCentavos;
    if (g.status === "RETIDO") r.retido += g.valorCentavos;
  }

  for (const g of params.aCompensar) {
    garantir(g.profissionalId, g.beneficiarioId).aCompensar += g.valorCentavos;
  }

  return [...linhas.values()].sort((a, b) => b.apurado - a.apurado);
}

/**
 * Profissionais exibidos no resumo: ativos sempre; inativos somente quando
 * têm movimento no período (receita, atendimento, comissão, valor a
 * compensar ou repasse recebido). Mesmo critério do Financeiro, ampliado aos
 * valores de repasse.
 */
export function profissionaisVisiveis<
  T extends {
    profissional: { ativo: boolean };
    receita: { liquidoCentavos: number };
    atendimentos: { realizados: number };
    comissoes: {
      geradasCentavos: number;
      aCompensarCentavos: number;
      repassesPagosNoPeriodoCentavos: number;
    };
    pendencias: { valorSemDefinicaoCentavos: number };
  },
>(lista: T[]): T[] {
  return lista.filter(
    (p) =>
      p.profissional.ativo ||
      p.receita.liquidoCentavos > 0 ||
      p.atendimentos.realizados > 0 ||
      p.comissoes.geradasCentavos > 0 ||
      p.comissoes.aCompensarCentavos > 0 ||
      p.comissoes.repassesPagosNoPeriodoCentavos > 0 ||
      p.pendencias.valorSemDefinicaoCentavos > 0,
  );
}
