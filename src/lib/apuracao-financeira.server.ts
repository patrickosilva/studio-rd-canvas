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
  calcularDistribuicao,
  calcularValoresAtendimento,
  formatarBps,
  resolverRegraComissao,
} from "./financeiro-calculo";

/*
 * Motor de apuração financeira (fonte de verdade de comissões e distribuição).
 *
 * Princípios:
 * - Cada item (atendimento concluído ou item de venda) gera uma
 *   ApuracaoFinanceira com snapshot dos valores e percentuais aplicados.
 * - As regras usadas são as vigentes no instante `efetivadoEm` (primeira
 *   efetivação). Alterar regras depois não muda transações já efetivadas.
 * - Ajustes geram nova versão da apuração; a anterior fica SUBSTITUIDA e
 *   seus lançamentos ESTORNADOS. Nada é apagado.
 * - Sem regra configurada: a apuração fica PENDENTE_CONFIGURACAO, sem
 *   lançamentos e sem inventar percentuais. A operação da barbearia continua.
 * - `chaveAtiva` (única) impede duas apurações ativas para o mesmo item,
 *   inclusive em requisições concorrentes.
 * - Todas as funções recebem o client da transação do chamador: a apuração
 *   é gravada atomicamente com a operação que a originou.
 */

type Tx = Prisma.TransactionClient;

export function chaveApuracaoAtendimento(agendamentoId: string): string {
  return `ATENDIMENTO:${agendamentoId}`;
}

export function chaveApuracaoItemVenda(itemVendaId: string): string {
  return `VENDA_ITEM:${itemVendaId}`;
}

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

type ItemParaApurar = {
  origem: OrigemApuracao;
  agendamentoId?: string | null;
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
  const [regrasComissao, regraDistribuicao] = await Promise.all([
    buscarRegrasComissaoVigentes(tx, item.profissional.id, item.regrasEm),
    buscarRegraDistribuicaoVigente(tx, item.tipoItem, item.regrasEm),
  ]);

  const rotuloTipo = item.tipoItem === "SERVICO" ? "serviços" : "produtos";
  const comissao = resolverRegraComissao(regrasComissao, item);
  const pendencias: string[] = [];

  if (!comissao) {
    pendencias.push(
      `${item.profissional.nome} não possui comissão de ${rotuloTipo} configurada.`,
    );
  }

  if (!regraDistribuicao) {
    pendencias.push(`Não há regra de distribuição de ${rotuloTipo} configurada.`);
  }

  const tipoPorBeneficiario = new Map<string, TipoBeneficiario>();

  let linhas: ReturnType<typeof calcularDistribuicao> | null = null;

  if (comissao && regraDistribuicao) {
    for (const parcela of regraDistribuicao.parcelas) {
      tipoPorBeneficiario.set(parcela.beneficiario.id, parcela.beneficiario.tipo);
    }

    tipoPorBeneficiario.set(
      regraDistribuicao.beneficiarioRestante.id,
      regraDistribuicao.beneficiarioRestante.tipo,
    );

    linhas = calcularDistribuicao({
      baseCentavos: item.baseCalculoCentavos,
      profissional: item.profissional,
      comissaoBps: comissao.regra.percentualBps,
      parcelas: regraDistribuicao.parcelas.map((parcela) => ({
        beneficiarioId: parcela.beneficiario.id,
        nome: parcela.beneficiario.nome,
        percentualBps: parcela.percentualBps,
      })),
      restante: {
        beneficiarioId: regraDistribuicao.beneficiarioRestante.id,
        nome: regraDistribuicao.beneficiarioRestante.nome,
      },
    });

    if (!linhas.ok) {
      pendencias.push(linhas.motivo);
    }
  }

  const apurada = pendencias.length === 0 && linhas?.ok === true;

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
    ...(item.observacao ? { observacao: item.observacao } : {}),
  };

  const lancamentos =
    apurada && linhas?.ok
      ? linhas.linhas
          // Linhas de valor zero (ex.: atendimento por assinatura) não geram
          // lançamento; os percentuais aplicados ficam no snapshot.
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
      motivoPendencia: apurada ? null : pendencias.join(" "),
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

/**
 * Encerra a apuração ativa de um item.
 * - SUBSTITUIDA: haverá nova versão (ajuste/regularização).
 * - ESTORNADA: a transação deixou de existir (cancelamento/estorno).
 * Lançamentos PENDENTE/RETIDO viram ESTORNADO. Lançamentos PAGO também viram
 * ESTORNADO, mantendo `pagoEm`: o valor passa a ser "a compensar" no próximo
 * repasse ao mesmo beneficiário.
 */
async function encerrarApuracaoAtiva(
  tx: Tx,
  chaveAtiva: string,
  novoStatus: "SUBSTITUIDA" | "ESTORNADA",
  motivo: string,
) {
  const atual = await tx.apuracaoFinanceira.findUnique({
    where: { chaveAtiva },
    select: {
      id: true,
      versao: true,
      efetivadoEm: true,
      servicoId: true,
      custoDiretoCentavos: true,
      status: true,
    },
  });

  if (!atual) {
    return null;
  }

  const agora = new Date();

  await tx.apuracaoFinanceira.update({
    where: { id: atual.id },
    data: {
      status: novoStatus,
      chaveAtiva: null,
      estornadoEm: agora,
      motivoEstorno: motivo,
    },
  });

  await tx.lancamentoDistribuicao.updateMany({
    where: { apuracaoId: atual.id, status: { in: ["PENDENTE", "RETIDO", "PAGO"] } },
    data: { status: "ESTORNADO", estornadoEm: agora, motivoEstorno: motivo },
  });

  return atual;
}

/**
 * Apura (ou reapura, após ajuste) um atendimento CONCLUIDO.
 * Deve ser chamada dentro da mesma transação que concluiu/ajustou o atendimento.
 */
export async function apurarAtendimentoConcluido(
  tx: Tx,
  params: { agendamentoId: string; usuarioId: string | null; motivoAjuste?: string },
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

  const chave = chaveApuracaoAtendimento(agendamento.id);
  const anterior = await encerrarApuracaoAtiva(
    tx,
    chave,
    "SUBSTITUIDA",
    params.motivoAjuste ?? "Atendimento ajustado.",
  );

  const mesmoServico = !anterior || anterior.servicoId === agendamento.servico.id;

  // O preço original gravado no agendamento refere-se ao serviço agendado.
  // Se o serviço foi corrigido, usa-se o preço de tabela do novo serviço.
  const precoOriginal =
    mesmoServico && agendamento.precoOriginalCentavos !== null
      ? agendamento.precoOriginalCentavos
      : agendamento.servico.precoCentavos;

  const valores = calcularValoresAtendimento({
    precoOriginalCentavos: precoOriginal,
    valorPagoCentavos: agendamento.valorPagoCentavos ?? 0,
  });

  const efetivadoEm = anterior?.efetivadoEm ?? new Date();

  const nova = await criarApuracao(tx, {
    origem: "ATENDIMENTO",
    agendamentoId: agendamento.id,
    tipoItem: "SERVICO",
    servicoId: agendamento.servico.id,
    profissional: agendamento.profissional,
    clienteId: agendamento.clienteId,
    descricaoItem: agendamento.servico.nome,
    quantidade: 1,
    ...valores,
    custoDiretoCentavos:
      anterior && mesmoServico
        ? anterior.custoDiretoCentavos
        : agendamento.servico.custoVariavelCentavos,
    formaPagamento: agendamento.formaPagamento,
    dataCompetencia: agendamento.inicio,
    efetivadoEm,
    regrasEm: efetivadoEm,
    chaveAtiva: chave,
    versao: (anterior?.versao ?? 0) + 1,
    criadoPorUsuarioId: params.usuarioId,
    observacao: anterior ? params.motivoAjuste : undefined,
  });

  if (anterior) {
    await tx.apuracaoFinanceira.update({
      where: { id: anterior.id },
      data: { substituidaPorId: nova.id },
    });
  }

  return nova;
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

/**
 * Regulariza uma apuração PENDENTE_CONFIGURACAO usando as regras vigentes
 * AGORA (não existiam regras aplicáveis no momento da efetivação).
 * Gera nova versão e preserva a pendente como SUBSTITUIDA.
 */
export async function regularizarApuracaoPendente(
  tx: Tx,
  params: { apuracaoId: string; usuarioId: string },
) {
  const pendente = await tx.apuracaoFinanceira.findUnique({
    where: { id: params.apuracaoId },
    select: {
      id: true,
      status: true,
      chaveAtiva: true,
      origem: true,
      agendamentoId: true,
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
    },
  });

  if (!pendente || pendente.status !== "PENDENTE_CONFIGURACAO" || !pendente.chaveAtiva) {
    return { sucesso: false as const, mensagem: "Esta apuração não está pendente." };
  }

  const agora = new Date();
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

  return { sucesso: nova.status === "APURADA", apuracao: nova, mensagem: nova.motivoPendencia ?? "" };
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
