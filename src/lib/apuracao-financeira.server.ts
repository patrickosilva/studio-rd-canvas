import type {
  FormaPagamento,
  OrigemApuracao,
  Prisma,
  StatusLancamento,
  TipoBeneficiario,
  TipoItemFinanceiro,
} from "../generated/prisma/client";
import {
  BASE_CALCULO_PADRAO,
  DESCRICAO_BASE_CALCULO,
  calcularValoresAtendimento,
  diagnosticarRegrasItem,
  formatarBps,
  mesmaBaseFinanceira,
  referenciaTemporalRegras,
  type PendenciaRegra,
} from "./financeiro-calculo";
import { chaveApuracaoExtra, valorOriginalItem } from "./itens-atendimento";
import { carregarItensFinanceiros } from "./itens-atendimento.server";

/*
 * Motor de apuração financeira (fonte de verdade de comissões e distribuição).
 *
 * Princípios:
 * - Cada item (serviço de um atendimento concluído ou item de venda) gera
 *   uma ApuracaoFinanceira com snapshot dos valores e percentuais aplicados.
 *   Num atendimento com extras, o principal usa a chave ATENDIMENTO:{id} e
 *   cada extra ATENDIMENTO_EXTRA:{itemId}; o principal nunca absorve o valor
 *   dos extras.
 * - Na primeira apuração valem as regras vigentes na efetivação. Em ajustes,
 *   preserva-se a referência temporal da versão anterior
 *   (snapshotRegras.regrasVigentesEm; na falta dela, efetivadoEm), inclusive
 *   depois de uma regularização feita com regras posteriores.
 * - Ajustes sem alteração financeira NÃO geram nova versão (nem estornos ou
 *   compensações). Com alteração, a versão anterior fica SUBSTITUIDA e seus
 *   lançamentos ESTORNADOS (os PAGOS viram "a compensar"); a nova versão gera
 *   os novos lançamentos, de modo que o saldo líquido do beneficiário reflete
 *   somente a diferença legítima.
 * - Sem regra configurada: PENDENTE_CONFIGURACAO, sem lançamentos e sem
 *   inventar percentuais. Comissão de 0% configurada é regra válida.
 * - `chaveAtiva` (única) e o encerramento condicional impedem duas apurações
 *   ativas para o mesmo item, inclusive em requisições concorrentes.
 * - Todas as funções recebem o client da transação do chamador.
 */

type Tx = Prisma.TransactionClient;

export function chaveApuracaoAtendimento(agendamentoId: string): string {
  return `ATENDIMENTO:${agendamentoId}`;
}

export function chaveApuracaoItemVenda(itemVendaId: string): string {
  return `VENDA_ITEM:${itemVendaId}`;
}

export { chaveApuracaoExtra };

function filtroVigente(instante: Date) {
  return {
    vigenteDesde: { lte: instante },
    OR: [{ vigenteAte: null }, { vigenteAte: { gt: instante } }],
  };
}

export async function buscarRegrasComissaoVigentes(
  tx: Tx,
  profissionalId: string,
  instante: Date,
) {
  return tx.regraComissao.findMany({
    where: { profissionalId, ...filtroVigente(instante) },
    select: {
      id: true,
      tipoItem: true,
      servicoId: true,
      produtoId: true,
      percentualBps: true,
    },
  });
}

export async function buscarRegraDistribuicaoVigente(
  tx: Tx,
  tipoItem: TipoItemFinanceiro,
  instante: Date,
) {
  return tx.regraDistribuicao.findFirst({
    where: { tipoItem, ...filtroVigente(instante) },
    orderBy: { vigenteDesde: "desc" },
    select: {
      id: true,
      versao: true,
      beneficiarioRestante: { select: { id: true, nome: true, tipo: true } },
      parcelas: {
        orderBy: { percentualBps: "desc" },
        select: {
          percentualBps: true,
          beneficiario: { select: { id: true, nome: true, tipo: true } },
        },
      },
    },
  });
}

/**
 * Resolve as regras aplicáveis a um item num instante, sem gravar nada.
 * Usado pela apuração e, antes, pela regularização (para não substituir a
 * versão ativa quando continuaria pendente).
 */
export async function resolverRegrasApuracao(
  tx: Tx,
  params: {
    profissional: { id: string; nome: string };
    tipoItem: TipoItemFinanceiro;
    servicoId?: string | null;
    produtoId?: string | null;
    baseCalculoCentavos: number;
    regrasEm: Date;
  },
) {
  const [regrasComissao, regraDistribuicao] = await Promise.all([
    buscarRegrasComissaoVigentes(tx, params.profissional.id, params.regrasEm),
    buscarRegraDistribuicaoVigente(tx, params.tipoItem, params.regrasEm),
  ]);

  const diagnostico = diagnosticarRegrasItem({
    tipoItem: params.tipoItem,
    servicoId: params.servicoId,
    produtoId: params.produtoId,
    profissional: params.profissional,
    baseCalculoCentavos: params.baseCalculoCentavos,
    regrasComissao,
    distribuicao: regraDistribuicao
      ? {
          parcelas: regraDistribuicao.parcelas.map((parcela) => ({
            beneficiarioId: parcela.beneficiario.id,
            nome: parcela.beneficiario.nome,
            percentualBps: parcela.percentualBps,
          })),
          restante: {
            beneficiarioId: regraDistribuicao.beneficiarioRestante.id,
            nome: regraDistribuicao.beneficiarioRestante.nome,
          },
        }
      : null,
  });

  const tipoPorBeneficiario = new Map<string, TipoBeneficiario>();

  if (regraDistribuicao) {
    for (const parcela of regraDistribuicao.parcelas) {
      tipoPorBeneficiario.set(parcela.beneficiario.id, parcela.beneficiario.tipo);
    }

    tipoPorBeneficiario.set(
      regraDistribuicao.beneficiarioRestante.id,
      regraDistribuicao.beneficiarioRestante.tipo,
    );
  }

  return {
    ...diagnostico,
    regraDistribuicao,
    tipoPorBeneficiario,
    apurada:
      diagnostico.pendencias.length === 0 && diagnostico.distribuicao?.ok === true,
  };
}

type ItemParaApurar = {
  origem: OrigemApuracao;
  agendamentoId?: string | null;
  itemAtendimentoId?: string | null;
  itemVendaId?: string | null;
  tipoItem: TipoItemFinanceiro;
  servicoId?: string | null;
  produtoId?: string | null;
  profissional: { id: string; nome: string };
  clienteId: string | null;
  descricaoItem: string;
  quantidade: number;
  valorOriginalCentavos: number;
  descontoCentavos: number;
  valorEfetivoCentavos: number;
  baseCalculoCentavos: number;
  custoDiretoCentavos: number | null;
  formaPagamento: FormaPagamento | null;
  dataCompetencia: Date;
  efetivadoEm: Date;
  /** Instante cujas regras vigentes serão aplicadas. */
  regrasEm: Date;
  chaveAtiva: string;
  versao: number;
  criadoPorUsuarioId: string | null;
  observacao?: string;
};

function statusLinha(
  papel: "COMISSAO_PROFISSIONAL" | "PARTICIPACAO" | "RESTANTE",
  tipoBeneficiario: TipoBeneficiario | null,
): StatusLancamento {
  // A parte da barbearia não é "paga" a ninguém: permanece no caixa.
  if (papel !== "COMISSAO_PROFISSIONAL" && tipoBeneficiario === "BARBEARIA") {
    return "RETIDO";
  }

  return "PENDENTE";
}

async function criarApuracao(tx: Tx, item: ItemParaApurar) {
  const regras = await resolverRegrasApuracao(tx, {
    profissional: item.profissional,
    tipoItem: item.tipoItem,
    servicoId: item.servicoId,
    produtoId: item.produtoId,
    baseCalculoCentavos: item.baseCalculoCentavos,
    regrasEm: item.regrasEm,
  });

  const { comissao, regraDistribuicao, distribuicao, apurada, tipoPorBeneficiario } = regras;

  const snapshotRegras: Prisma.InputJsonValue = {
    baseCalculo: DESCRICAO_BASE_CALCULO,
    regrasVigentesEm: item.regrasEm.toISOString(),
    comissao: comissao
      ? {
          regraId: comissao.regra.id,
          percentualBps: comissao.regra.percentualBps,
          percentual: formatarBps(comissao.regra.percentualBps),
          especifica: comissao.especifica,
        }
      : null,
    distribuicao: regraDistribuicao
      ? {
          regraId: regraDistribuicao.id,
          versao: regraDistribuicao.versao,
          parcelas: regraDistribuicao.parcelas.map((parcela) => ({
            beneficiarioId: parcela.beneficiario.id,
            nome: parcela.beneficiario.nome,
            percentualBps: parcela.percentualBps,
          })),
          restante: {
            beneficiarioId: regraDistribuicao.beneficiarioRestante.id,
            nome: regraDistribuicao.beneficiarioRestante.nome,
          },
        }
      : null,
    ...(regras.pendencias.length > 0
      ? { pendencias: regras.pendencias.map((p) => ({ codigo: p.codigo, mensagem: p.mensagem })) }
      : {}),
    ...(item.observacao ? { observacao: item.observacao } : {}),
  };

  const lancamentos =
    apurada && distribuicao?.ok
      ? distribuicao.linhas
          // Linhas de valor zero (ex.: atendimento por assinatura, comissão de
          // 0%) não geram lançamento; os percentuais ficam no snapshot.
          .filter((linha) => linha.valorCentavos > 0)
          .map((linha) => ({
            papel: linha.papel,
            profissionalId: linha.profissionalId,
            beneficiarioId: linha.beneficiarioId,
            nomeBeneficiario: linha.nome,
            percentualBps: linha.percentualBps,
            valorCentavos: linha.valorCentavos,
            dataCompetencia: item.dataCompetencia,
            status: statusLinha(
              linha.papel,
              linha.beneficiarioId ? (tipoPorBeneficiario.get(linha.beneficiarioId) ?? null) : null,
            ),
          }))
      : [];

  return tx.apuracaoFinanceira.create({
    data: {
      origem: item.origem,
      agendamentoId: item.agendamentoId ?? null,
      itemAtendimentoId: item.itemAtendimentoId ?? null,
      itemVendaId: item.itemVendaId ?? null,
      tipoItem: item.tipoItem,
      servicoId: item.servicoId ?? null,
      produtoId: item.produtoId ?? null,
      profissionalId: item.profissional.id,
      clienteId: item.clienteId,
      descricaoItem: item.descricaoItem,
      quantidade: item.quantidade,
      valorOriginalCentavos: item.valorOriginalCentavos,
      descontoCentavos: item.descontoCentavos,
      valorEfetivoCentavos: item.valorEfetivoCentavos,
      baseCalculoCentavos: item.baseCalculoCentavos,
      baseCalculo: BASE_CALCULO_PADRAO,
      custoDiretoCentavos: item.custoDiretoCentavos,
      formaPagamento: item.formaPagamento,
      dataCompetencia: item.dataCompetencia,
      efetivadoEm: item.efetivadoEm,
      status: apurada ? "APURADA" : "PENDENTE_CONFIGURACAO",
      motivoPendencia: apurada ? null : regras.pendencias.map((p) => p.mensagem).join(" "),
      regraComissaoId: comissao?.regra.id ?? null,
      percentualComissaoBps: comissao?.regra.percentualBps ?? null,
      regraDistribuicaoId: regraDistribuicao?.id ?? null,
      snapshotRegras,
      versao: item.versao,
      chaveAtiva: item.chaveAtiva,
      criadoPorUsuarioId: item.criadoPorUsuarioId,
      lancamentos: { create: lancamentos },
    },
    select: { id: true, status: true, motivoPendencia: true },
  });
}

const selectApuracaoAtiva = {
  id: true,
  versao: true,
  status: true,
  efetivadoEm: true,
  snapshotRegras: true,
  tipoItem: true,
  profissionalId: true,
  clienteId: true,
  servicoId: true,
  produtoId: true,
  itemAtendimentoId: true,
  quantidade: true,
  valorOriginalCentavos: true,
  descontoCentavos: true,
  valorEfetivoCentavos: true,
  baseCalculoCentavos: true,
  custoDiretoCentavos: true,
  formaPagamento: true,
  dataCompetencia: true,
} as const;

/**
 * Encerra a apuração ativa de um item.
 * - SUBSTITUIDA: haverá nova versão (ajuste/regularização).
 * - ESTORNADA: a transação deixou de existir (cancelamento/estorno/remoção).
 * Lançamentos PENDENTE/RETIDO viram ESTORNADO. Lançamentos PAGO também viram
 * ESTORNADO, mantendo `pagoEm`: o valor passa a ser "a compensar" no próximo
 * repasse ao mesmo beneficiário.
 *
 * O encerramento é condicional (id + chaveAtiva): se outra operação já
 * encerrou a mesma versão, lança APURACAO_CONCORRENTE e a transação inteira
 * é desfeita.
 */
async function encerrarApuracaoAtiva(
  tx: Tx,
  chaveAtiva: string,
  novoStatus: "SUBSTITUIDA" | "ESTORNADA",
  motivo: string,
) {
  const atual = await tx.apuracaoFinanceira.findUnique({
    where: { chaveAtiva },
    select: selectApuracaoAtiva,
  });

  if (!atual) {
    return null;
  }

  const agora = new Date();

  const { count } = await tx.apuracaoFinanceira.updateMany({
    where: { id: atual.id, chaveAtiva },
    data: {
      status: novoStatus,
      chaveAtiva: null,
      estornadoEm: agora,
      motivoEstorno: motivo,
    },
  });

  if (count !== 1) {
    throw new Error("APURACAO_CONCORRENTE");
  }

  await tx.lancamentoDistribuicao.updateMany({
    where: { apuracaoId: atual.id, status: { in: ["PENDENTE", "RETIDO", "PAGO"] } },
    data: { status: "ESTORNADO", estornadoEm: agora, motivoEstorno: motivo },
  });

  return atual;
}

type DadosVersionaveis = Omit<
  ItemParaApurar,
  "efetivadoEm" | "regrasEm" | "versao" | "observacao"
> & { motivoAjuste?: string };

export type ResultadoApuracaoItem = {
  id: string;
  status: string;
  motivoPendencia: string | null;
  /** true quando nada financeiro mudou e a versão ativa foi mantida. */
  inalterada: boolean;
};

/**
 * Apura um item ou, se já houver apuração ativa, reapura somente quando a
 * base financeira mudou, preservando a referência temporal das regras.
 */
async function apurarComVersionamento(tx: Tx, dados: DadosVersionaveis): Promise<ResultadoApuracaoItem> {
  const anterior = await tx.apuracaoFinanceira.findUnique({
    where: { chaveAtiva: dados.chaveAtiva },
    select: { ...selectApuracaoAtiva, motivoPendencia: true },
  });

  if (
    anterior &&
    mesmaBaseFinanceira(anterior, {
      tipoItem: dados.tipoItem,
      profissionalId: dados.profissional.id,
      clienteId: dados.clienteId,
      servicoId: dados.servicoId ?? null,
      produtoId: dados.produtoId ?? null,
      itemAtendimentoId: dados.itemAtendimentoId ?? null,
      quantidade: dados.quantidade,
      valorOriginalCentavos: dados.valorOriginalCentavos,
      descontoCentavos: dados.descontoCentavos,
      valorEfetivoCentavos: dados.valorEfetivoCentavos,
      baseCalculoCentavos: dados.baseCalculoCentavos,
      custoDiretoCentavos: dados.custoDiretoCentavos,
      formaPagamento: dados.formaPagamento,
      dataCompetencia: dados.dataCompetencia,
    })
  ) {
    return {
      id: anterior.id,
      status: anterior.status,
      motivoPendencia: anterior.motivoPendencia,
      inalterada: true,
    };
  }

  const agora = new Date();

  if (anterior) {
    await encerrarApuracaoAtiva(
      tx,
      dados.chaveAtiva,
      "SUBSTITUIDA",
      dados.motivoAjuste ?? "Atendimento ajustado.",
    );
  }

  const { motivoAjuste, ...item } = dados;
  const nova = await criarApuracao(tx, {
    ...item,
    efetivadoEm: anterior?.efetivadoEm ?? agora,
    regrasEm: anterior ? referenciaTemporalRegras(anterior.snapshotRegras, anterior.efetivadoEm) : agora,
    versao: (anterior?.versao ?? 0) + 1,
    observacao: anterior ? motivoAjuste : undefined,
  });

  if (anterior) {
    await tx.apuracaoFinanceira.update({
      where: { id: anterior.id },
      data: { substituidaPorId: nova.id },
    });
  }

  return { ...nova, inalterada: false };
}

/**
 * Apura (ou reapura, após ajuste) um atendimento CONCLUIDO: um registro por
 * serviço ativo. Deve ser chamada dentro da mesma transação que
 * concluiu/ajustou o atendimento. Usa as alocações de valor já gravadas nos
 * itens (ver realocarRecebimentoAtendimento); apurações de extras removidos
 * são estornadas.
 */
export async function apurarAtendimentoConcluido(
  tx: Tx,
  params: {
    agendamentoId: string;
    usuarioId: string | null;
    motivoAjuste?: string;
    /**
     * Apura somente este item (inclusão de extra após a conclusão): os demais
     * serviços não são reprocessados, o que também evita criar apuração
     * retroativa para atendimentos anteriores ao módulo de comissões.
     */
    somenteItemAtendimentoId?: string;
  },
) {
  const agendamento = await tx.agendamento.findUnique({
    where: { id: params.agendamentoId },
    select: {
      id: true,
      status: true,
      inicio: true,
      clienteId: true,
      formaPagamento: true,
      valorPagoCentavos: true,
      precoOriginalCentavos: true,
      servico: {
        select: { id: true, nome: true, precoCentavos: true, custoVariavelCentavos: true },
      },
      profissional: { select: { id: true, nome: true } },
    },
  });

  if (!agendamento || agendamento.status !== "CONCLUIDO") {
    throw new Error("Somente atendimentos concluídos podem ser apurados.");
  }

  const { explicitos, itens: todosItens } = await carregarItensFinanceiros(tx, agendamento.id);
  const itens = params.somenteItemAtendimentoId
    ? todosItens.filter((item) => item.id === params.somenteItemAtendimentoId)
    : todosItens;
  const resultados: ResultadoApuracaoItem[] = [];

  for (const item of itens) {
    const principal = item.origem === "AGENDADO";
    const chave = principal ? chaveApuracaoAtendimento(agendamento.id) : chaveApuracaoExtra(item.id as string);

    let precoOriginal = valorOriginalItem(item);
    let custo = item.custoVariavelCentavos;

    if (!explicitos) {
      // Principal implícito (atendimento sem extras): mesmo critério anterior.
      // Se o serviço foi corrigido, usa-se o preço de tabela do novo serviço e
      // o custo do novo serviço; senão, o preço e o custo já registrados.
      const ativa = await tx.apuracaoFinanceira.findUnique({
        where: { chaveAtiva: chave },
        select: { servicoId: true, custoDiretoCentavos: true },
      });
      const mesmoServico = !ativa || ativa.servicoId === agendamento.servico.id;

      precoOriginal =
        mesmoServico && agendamento.precoOriginalCentavos !== null
          ? agendamento.precoOriginalCentavos
          : agendamento.servico.precoCentavos;
      custo = ativa && mesmoServico ? ativa.custoDiretoCentavos : agendamento.servico.custoVariavelCentavos;
    }

    const valores = calcularValoresAtendimento({
      precoOriginalCentavos: precoOriginal,
      valorPagoCentavos: explicitos ? (item.valorRecebidoCentavos ?? 0) : (agendamento.valorPagoCentavos ?? 0),
    });

    resultados.push(
      await apurarComVersionamento(tx, {
        origem: "ATENDIMENTO",
        agendamentoId: agendamento.id,
        itemAtendimentoId: principal ? null : item.id,
        tipoItem: "SERVICO",
        servicoId: item.servicoId,
        profissional: agendamento.profissional,
        clienteId: agendamento.clienteId,
        descricaoItem: principal ? item.nomeServico : `${item.nomeServico} (extra)`,
        quantidade: item.quantidade,
        ...valores,
        custoDiretoCentavos: custo === null ? null : custo * (explicitos ? item.quantidade : 1),
        formaPagamento: (item.formaPagamento as FormaPagamento | null) ?? agendamento.formaPagamento,
        dataCompetencia: agendamento.inicio,
        chaveAtiva: chave,
        criadoPorUsuarioId: params.usuarioId,
        motivoAjuste: params.motivoAjuste,
      }),
    );
  }

  // Extras removidos que ainda têm apuração ativa: estorno (não substituição).
  const removidos = await tx.itemAtendimento.findMany({
    where: {
      agendamentoId: agendamento.id,
      status: "REMOVIDO",
      origem: "EXTRA",
      ...(params.somenteItemAtendimentoId ? { id: params.somenteItemAtendimentoId } : {}),
    },
    select: { id: true, motivoRemocao: true },
  });

  for (const removido of removidos) {
    await encerrarApuracaoAtiva(
      tx,
      chaveApuracaoExtra(removido.id),
      "ESTORNADA",
      `Serviço extra removido: ${removido.motivoRemocao ?? "sem motivo informado"}`,
    );
  }

  const principal = resultados[0];

  // Compatível com os chamadores anteriores (status da apuração principal).
  return {
    id: principal?.id ?? "",
    status: principal?.status ?? "",
    motivoPendencia: principal?.motivoPendencia ?? null,
    itens: resultados,
  };
}

/** Estorna a apuração de um extra removido (chamada na própria remoção). */
export async function estornarApuracaoItemAtendimento(
  tx: Tx,
  params: { itemAtendimentoId: string; motivo: string },
) {
  return encerrarApuracaoAtiva(tx, chaveApuracaoExtra(params.itemAtendimentoId), "ESTORNADA", params.motivo);
}

/** Apura todos os itens de uma venda recém-registrada. */
export async function apurarVendaProduto(
  tx: Tx,
  params: { vendaId: string; usuarioId: string | null },
) {
  const venda = await tx.vendaProduto.findUnique({
    where: { id: params.vendaId },
    select: {
      id: true,
      status: true,
      clienteId: true,
      formaPagamento: true,
      vendidoEm: true,
      itens: {
        select: {
          id: true,
          produtoId: true,
          nomeProduto: true,
          quantidade: true,
          subtotalCentavos: true,
          descontoCentavos: true,
          totalCentavos: true,
          custoUnitarioCentavos: true,
          profissional: { select: { id: true, nome: true } },
        },
      },
    },
  });

  if (!venda || venda.status !== "CONCLUIDA") {
    throw new Error("Somente vendas concluídas podem ser apuradas.");
  }

  const efetivadoEm = new Date();
  const resultados = [];

  for (const item of venda.itens) {
    resultados.push(
      await criarApuracao(tx, {
        origem: "VENDA_PRODUTO",
        itemVendaId: item.id,
        tipoItem: "PRODUTO",
        produtoId: item.produtoId,
        profissional: item.profissional,
        clienteId: venda.clienteId,
        descricaoItem: item.quantidade > 1 ? `${item.nomeProduto} (${item.quantidade} un.)` : item.nomeProduto,
        quantidade: item.quantidade,
        valorOriginalCentavos: item.subtotalCentavos,
        descontoCentavos: item.descontoCentavos,
        valorEfetivoCentavos: item.totalCentavos,
        baseCalculoCentavos: item.totalCentavos,
        custoDiretoCentavos:
          item.custoUnitarioCentavos === null ? null : item.custoUnitarioCentavos * item.quantidade,
        formaPagamento: venda.formaPagamento,
        dataCompetencia: venda.vendidoEm,
        efetivadoEm,
        regrasEm: efetivadoEm,
        chaveAtiva: chaveApuracaoItemVenda(item.id),
        versao: 1,
        criadoPorUsuarioId: params.usuarioId,
      }),
    );
  }

  return resultados;
}

/** Estorna as apurações de uma venda cancelada/estornada. */
export async function estornarApuracoesVenda(
  tx: Tx,
  params: { vendaId: string; motivo: string },
) {
  const itens = await tx.itemVendaProduto.findMany({
    where: { vendaId: params.vendaId },
    select: { id: true },
  });

  for (const item of itens) {
    await encerrarApuracaoAtiva(tx, chaveApuracaoItemVenda(item.id), "ESTORNADA", params.motivo);
  }
}

const selectPendente = {
  id: true,
  status: true,
  chaveAtiva: true,
  origem: true,
  agendamentoId: true,
  itemAtendimentoId: true,
  itemVendaId: true,
  tipoItem: true,
  servicoId: true,
  produtoId: true,
  clienteId: true,
  descricaoItem: true,
  quantidade: true,
  valorOriginalCentavos: true,
  descontoCentavos: true,
  valorEfetivoCentavos: true,
  baseCalculoCentavos: true,
  custoDiretoCentavos: true,
  formaPagamento: true,
  dataCompetencia: true,
  efetivadoEm: true,
  versao: true,
  profissional: { select: { id: true, nome: true } },
} as const;

export type ResultadoRegularizacao =
  | { resultado: "REGULARIZADA"; sucesso: true; apuracao: { id: string; status: string }; mensagem: string }
  | {
      resultado: "AINDA_PENDENTE";
      sucesso: false;
      pendencias: PendenciaRegra[];
      mensagem: string;
    }
  | { resultado: "NAO_PENDENTE"; sucesso: false; mensagem: string };

/**
 * Verifica, sem gravar, se uma apuração pendente pode ser regularizada agora.
 */
export async function diagnosticarApuracaoPendente(tx: Tx, apuracaoId: string, agora = new Date()) {
  const pendente = await tx.apuracaoFinanceira.findUnique({
    where: { id: apuracaoId },
    select: selectPendente,
  });

  if (!pendente || pendente.status !== "PENDENTE_CONFIGURACAO" || !pendente.chaveAtiva) {
    return { pendente: null, regras: null };
  }

  const regras = await resolverRegrasApuracao(tx, {
    profissional: pendente.profissional,
    tipoItem: pendente.tipoItem,
    servicoId: pendente.servicoId,
    produtoId: pendente.produtoId,
    baseCalculoCentavos: pendente.baseCalculoCentavos,
    regrasEm: agora,
  });

  return { pendente, regras };
}

/**
 * Regulariza uma apuração PENDENTE_CONFIGURACAO usando as regras vigentes
 * AGORA (não existiam regras aplicáveis no momento da efetivação).
 *
 * Se as regras atuais ainda não bastam, NADA é gravado: a versão ativa é
 * mantida, nenhuma nova versão pendente é criada e o motivo exato volta ao
 * chamador. Regularizada, a pendente fica SUBSTITUIDA e a nova versão grava
 * `regrasVigentesEm` = data da regularização (referência preservada em
 * ajustes futuros).
 */
export async function regularizarApuracaoPendente(
  tx: Tx,
  params: { apuracaoId: string; usuarioId: string },
): Promise<ResultadoRegularizacao> {
  const agora = new Date();
  const { pendente, regras } = await diagnosticarApuracaoPendente(tx, params.apuracaoId, agora);

  if (!pendente || !regras || !pendente.chaveAtiva) {
    return { resultado: "NAO_PENDENTE", sucesso: false, mensagem: "Esta apuração não está pendente." };
  }

  if (!regras.apurada) {
    return {
      resultado: "AINDA_PENDENTE",
      sucesso: false,
      pendencias: regras.pendencias,
      mensagem: regras.pendencias.map((p) => p.mensagem).join(" "),
    };
  }

  const chave = pendente.chaveAtiva;

  await encerrarApuracaoAtiva(
    tx,
    chave,
    "SUBSTITUIDA",
    `Regularizada em ${agora.toISOString()} com as regras vigentes nessa data.`,
  );

  const nova = await criarApuracao(tx, {
    origem: pendente.origem,
    agendamentoId: pendente.agendamentoId,
    itemAtendimentoId: pendente.itemAtendimentoId,
    itemVendaId: pendente.itemVendaId,
    tipoItem: pendente.tipoItem,
    servicoId: pendente.servicoId,
    produtoId: pendente.produtoId,
    profissional: pendente.profissional,
    clienteId: pendente.clienteId,
    descricaoItem: pendente.descricaoItem,
    quantidade: pendente.quantidade,
    valorOriginalCentavos: pendente.valorOriginalCentavos,
    descontoCentavos: pendente.descontoCentavos,
    valorEfetivoCentavos: pendente.valorEfetivoCentavos,
    baseCalculoCentavos: pendente.baseCalculoCentavos,
    custoDiretoCentavos: pendente.custoDiretoCentavos,
    formaPagamento: pendente.formaPagamento,
    dataCompetencia: pendente.dataCompetencia,
    efetivadoEm: pendente.efetivadoEm,
    regrasEm: agora,
    chaveAtiva: chave,
    versao: pendente.versao + 1,
    criadoPorUsuarioId: params.usuarioId,
    observacao: "Regularização de pendência: regras vigentes na data da regularização.",
  });

  await tx.apuracaoFinanceira.update({
    where: { id: pendente.id },
    data: { substituidaPorId: nova.id },
  });

  if (nova.status !== "APURADA") {
    // Não deveria ocorrer (diagnóstico prévio com as mesmas regras): desfaz.
    throw new Error("REGULARIZACAO_INCONSISTENTE");
  }

  return { resultado: "REGULARIZADA", sucesso: true, apuracao: nova, mensagem: "" };
}

// ---------------------------------------------------------------------------
// Repasses (pagamento de comissões e participações)
// ---------------------------------------------------------------------------

export type AlvoRepasse =
  | { profissionalId: string; beneficiarioId?: undefined }
  | { beneficiarioId: string; profissionalId?: undefined };

function filtroAlvo(alvo: AlvoRepasse) {
  return alvo.profissionalId
    ? { profissionalId: alvo.profissionalId, papel: "COMISSAO_PROFISSIONAL" as const }
    : { beneficiarioId: alvo.beneficiarioId };
}

/**
 * Saldo a repassar a um beneficiário:
 * lançamentos PENDENTES com competência até `ateExclusivo`, menos valores
 * PAGOS e depois estornados ainda não compensados (de qualquer data).
 */
export async function calcularSaldoRepasse(tx: Tx, alvo: AlvoRepasse, ateExclusivo: Date) {
  const [pendentes, aCompensar] = await Promise.all([
    tx.lancamentoDistribuicao.findMany({
      where: { ...filtroAlvo(alvo), status: "PENDENTE", dataCompetencia: { lt: ateExclusivo } },
      select: { id: true, valorCentavos: true },
    }),
    tx.lancamentoDistribuicao.findMany({
      where: {
        ...filtroAlvo(alvo),
        status: "ESTORNADO",
        pagoEm: { not: null },
        compensadoEm: null,
      },
      select: { id: true, valorCentavos: true },
    }),
  ]);

  const totalPendente = pendentes.reduce((soma, l) => soma + l.valorCentavos, 0);
  const totalACompensar = aCompensar.reduce((soma, l) => soma + l.valorCentavos, 0);

  return {
    pendentes,
    aCompensar,
    totalPendenteCentavos: totalPendente,
    totalACompensarCentavos: totalACompensar,
    liquidoCentavos: totalPendente - totalACompensar,
  };
}

export async function registrarPagamentoRepasse(
  tx: Tx,
  params: {
    alvo: AlvoRepasse;
    ateExclusivo: Date;
    formaPagamento: FormaPagamento | null;
    observacao: string | null;
    chaveIdempotencia: string;
    usuarioId: string;
  },
) {
  const existente = await tx.pagamentoRepasse.findUnique({
    where: { chaveIdempotencia: params.chaveIdempotencia },
    select: { id: true, valorCentavos: true },
  });

  if (existente) {
    return { sucesso: true as const, pagamento: existente, repetido: true };
  }

  const saldo = await calcularSaldoRepasse(tx, params.alvo, params.ateExclusivo);

  if (saldo.pendentes.length === 0) {
    return { sucesso: false as const, mensagem: "Não há valores pendentes para este beneficiário no período." };
  }

  if (saldo.liquidoCentavos <= 0) {
    return {
      sucesso: false as const,
      mensagem:
        "Os valores a compensar (comissões pagas e depois estornadas) são maiores ou iguais ao pendente. Nada a pagar agora.",
    };
  }

  const agora = new Date();

  const pagamento = await tx.pagamentoRepasse.create({
    data: {
      profissionalId: params.alvo.profissionalId ?? null,
      beneficiarioId: params.alvo.beneficiarioId ?? null,
      valorCentavos: saldo.liquidoCentavos,
      valorLancamentosCentavos: saldo.totalPendenteCentavos,
      valorCompensadoCentavos: saldo.totalACompensarCentavos,
      pagoEm: agora,
      formaPagamento: params.formaPagamento,
      observacao: params.observacao,
      registradoPorUsuarioId: params.usuarioId,
      chaveIdempotencia: params.chaveIdempotencia,
    },
    select: { id: true, valorCentavos: true },
  });

  // Atualizações condicionais: se outro pagamento concorrente já consumiu
  // algum lançamento, a contagem não bate e a transação inteira é desfeita.
  const pagos = await tx.lancamentoDistribuicao.updateMany({
    where: { id: { in: saldo.pendentes.map((l) => l.id) }, status: "PENDENTE" },
    data: { status: "PAGO", pagoEm: agora, pagamentoId: pagamento.id },
  });

  if (pagos.count !== saldo.pendentes.length) {
    throw new Error("REPASSE_CONCORRENTE");
  }

  if (saldo.aCompensar.length > 0) {
    const compensados = await tx.lancamentoDistribuicao.updateMany({
      where: { id: { in: saldo.aCompensar.map((l) => l.id) }, compensadoEm: null },
      data: { compensadoEm: agora, compensadoPagamentoId: pagamento.id },
    });

    if (compensados.count !== saldo.aCompensar.length) {
      throw new Error("REPASSE_CONCORRENTE");
    }
  }

  return { sucesso: true as const, pagamento, repetido: false };
}
