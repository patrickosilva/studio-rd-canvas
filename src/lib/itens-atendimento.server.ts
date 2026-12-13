import type { Prisma } from "../generated/prisma/client";
import {
  realocarRecebimentoItens,
  type ItemFinanceiroAtendimento,
  type ModoRealocacao,
} from "./itens-atendimento";

/*
 * Persistência dos serviços de um atendimento (ItemAtendimento).
 *
 * Todas as funções recebem o client da transação do chamador. As que
 * alteram itens devem ser chamadas depois de `bloquearAgendamento`, que
 * serializa as operações sobre o mesmo atendimento (inclusão, remoção,
 * conclusão, ajustes), evitando dois principais ou alocações divergentes.
 */

type Tx = Prisma.TransactionClient;

/** Lock de linha do atendimento até o fim da transação. */
export async function bloquearAgendamento(tx: Tx, agendamentoId: string): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "Agendamento" WHERE "id" = ${agendamentoId} FOR UPDATE`;
}

const selectItem = {
  id: true,
  origem: true,
  status: true,
  servicoId: true,
  nomeServico: true,
  precoUnitarioCentavos: true,
  quantidade: true,
  duracaoMinutos: true,
  descontoCentavos: true,
  valorFinalCentavos: true,
  valorRecebidoCentavos: true,
  cobertoAssinatura: true,
  formaPagamento: true,
  custoVariavelCentavos: true,
  minutosAgendaAdicionados: true,
  incluidoAposConclusao: true,
} as const;

type ItemSelecionado = Prisma.ItemAtendimentoGetPayload<{ select: typeof selectItem }>;

function paraItemFinanceiro(item: ItemSelecionado): ItemFinanceiroAtendimento {
  return {
    id: item.id,
    origem: item.origem,
    servicoId: item.servicoId,
    nomeServico: item.nomeServico,
    precoUnitarioCentavos: item.precoUnitarioCentavos,
    quantidade: item.quantidade,
    duracaoMinutos: item.duracaoMinutos,
    descontoCentavos: item.descontoCentavos,
    valorFinalCentavos: item.valorFinalCentavos,
    valorRecebidoCentavos: item.valorRecebidoCentavos,
    cobertoAssinatura: item.cobertoAssinatura,
    formaPagamento: item.formaPagamento,
    custoVariavelCentavos: item.custoVariavelCentavos,
    minutosAgendaAdicionados: item.minutosAgendaAdicionados,
    incluidoAposConclusao: item.incluidoAposConclusao,
  };
}

const ordemItens = [
  { origem: "asc" as const },
  { incluidoEm: "asc" as const },
  { id: "asc" as const },
];

/**
 * Itens ativos do atendimento. Sem itens materializados, devolve o principal
 * implícito montado a partir do agendamento (registros antigos).
 */
export async function carregarItensFinanceiros(
  tx: Tx,
  agendamentoId: string,
): Promise<{ explicitos: boolean; itens: ItemFinanceiroAtendimento[] }> {
  const itens = await tx.itemAtendimento.findMany({
    where: { agendamentoId, status: "ATIVO" },
    orderBy: ordemItens,
    select: selectItem,
  });

  if (itens.length > 0) {
    return { explicitos: true, itens: itens.map(paraItemFinanceiro) };
  }

  const agendamento = await tx.agendamento.findUniqueOrThrow({
    where: { id: agendamentoId },
    select: {
      status: true,
      precoOriginalCentavos: true,
      descontoCupomCentavos: true,
      valorFinalCentavos: true,
      valorPagoCentavos: true,
      formaPagamento: true,
      usoAssinatura: { select: { id: true } },
      servico: {
        select: {
          id: true,
          nome: true,
          precoCentavos: true,
          duracaoMinutos: true,
          custoVariavelCentavos: true,
        },
      },
    },
  });

  const preco = agendamento.precoOriginalCentavos ?? agendamento.servico.precoCentavos;

  return {
    explicitos: false,
    itens: [
      {
        id: null,
        origem: "AGENDADO",
        servicoId: agendamento.servico.id,
        nomeServico: agendamento.servico.nome,
        precoUnitarioCentavos: preco,
        quantidade: 1,
        duracaoMinutos: agendamento.servico.duracaoMinutos,
        descontoCentavos: agendamento.descontoCupomCentavos ?? 0,
        valorFinalCentavos: agendamento.valorFinalCentavos ?? preco,
        valorRecebidoCentavos:
          agendamento.status === "CONCLUIDO" ? agendamento.valorPagoCentavos : null,
        cobertoAssinatura: Boolean(agendamento.usoAssinatura),
        formaPagamento: null,
        custoVariavelCentavos: agendamento.servico.custoVariavelCentavos,
        minutosAgendaAdicionados: 0,
        incluidoAposConclusao: false,
      },
    ],
  };
}

/**
 * Materializa o item principal (idempotente). Chamar com o atendimento
 * bloqueado. O custo do principal de um atendimento já apurado vem do
 * snapshot da apuração ativa (o custo atual do catálogo não é aplicado ao
 * histórico).
 */
export async function materializarItemPrincipal(
  tx: Tx,
  agendamentoId: string,
  usuarioId: string | null,
): Promise<string> {
  const existente = await tx.itemAtendimento.findUnique({
    where: { chavePrincipal: agendamentoId },
    select: { id: true },
  });

  if (existente) {
    return existente.id;
  }

  const agendamento = await tx.agendamento.findUniqueOrThrow({
    where: { id: agendamentoId },
    select: {
      id: true,
      status: true,
      profissionalId: true,
      precoOriginalCentavos: true,
      descontoCupomCentavos: true,
      valorFinalCentavos: true,
      valorPagoCentavos: true,
      pagoEm: true,
      criadoEm: true,
      usoAssinatura: { select: { id: true } },
      servico: {
        select: {
          id: true,
          nome: true,
          precoCentavos: true,
          duracaoMinutos: true,
          custoVariavelCentavos: true,
        },
      },
      apuracoes: {
        where: { chaveAtiva: `ATENDIMENTO:${agendamentoId}` },
        select: {
          servicoId: true,
          custoDiretoCentavos: true,
          valorOriginalCentavos: true,
          quantidade: true,
        },
      },
    },
  });

  const apuracaoAtiva = agendamento.apuracoes[0];
  const apuracaoDoServico =
    apuracaoAtiva && apuracaoAtiva.servicoId === agendamento.servico.id ? apuracaoAtiva : null;
  // Atendimento já apurado: preço e custo vêm do que foi apurado (após uma
  // correção de serviço, precoOriginalCentavos ainda guarda o preço antigo).
  // Assim a materialização não altera a base nem gera nova versão.
  const preco = apuracaoDoServico
    ? Math.round(
        apuracaoDoServico.valorOriginalCentavos / Math.max(1, apuracaoDoServico.quantidade),
      )
    : (agendamento.precoOriginalCentavos ?? agendamento.servico.precoCentavos);
  const custo = apuracaoDoServico
    ? apuracaoDoServico.custoDiretoCentavos
    : agendamento.servico.custoVariavelCentavos;
  const concluido = agendamento.status === "CONCLUIDO";

  const criado = await tx.itemAtendimento.create({
    data: {
      agendamentoId,
      servicoId: agendamento.servico.id,
      profissionalId: agendamento.profissionalId,
      origem: "AGENDADO",
      nomeServico: agendamento.servico.nome,
      precoUnitarioCentavos: preco,
      duracaoMinutos: agendamento.servico.duracaoMinutos,
      custoVariavelCentavos: custo,
      quantidade: 1,
      descontoCentavos: agendamento.descontoCupomCentavos ?? 0,
      valorFinalCentavos: agendamento.valorFinalCentavos ?? preco,
      valorRecebidoCentavos: concluido ? (agendamento.valorPagoCentavos ?? 0) : null,
      pagoEm: concluido ? agendamento.pagoEm : null,
      cobertoAssinatura: Boolean(agendamento.usoAssinatura),
      incluidoPorUsuarioId: usuarioId,
      // O principal existe desde a criação do agendamento.
      incluidoEm: agendamento.criadoEm,
      chavePrincipal: agendamentoId,
    },
    select: { id: true },
  });

  return criado.id;
}

/**
 * Mantém os itens coerentes com o agendamento depois de remarcação, correção
 * de serviço, ajuste ou conclusão: snapshot do principal (serviço, preço,
 * cupom, cobertura) e o profissional de todos os itens. Sem itens, nada faz.
 */
export async function sincronizarItensComAgendamento(tx: Tx, agendamentoId: string): Promise<void> {
  const principal = await tx.itemAtendimento.findUnique({
    where: { chavePrincipal: agendamentoId },
    select: {
      id: true,
      servicoId: true,
      precoUnitarioCentavos: true,
      custoVariavelCentavos: true,
      duracaoMinutos: true,
    },
  });

  if (!principal) {
    return;
  }

  const agendamento = await tx.agendamento.findUniqueOrThrow({
    where: { id: agendamentoId },
    select: {
      profissionalId: true,
      precoOriginalCentavos: true,
      descontoCupomCentavos: true,
      valorFinalCentavos: true,
      usoAssinatura: { select: { id: true } },
      servico: {
        select: {
          id: true,
          nome: true,
          precoCentavos: true,
          duracaoMinutos: true,
          custoVariavelCentavos: true,
        },
      },
    },
  });

  const servicoMudou = principal.servicoId !== agendamento.servico.id;

  // Remarcação grava o preço do novo serviço em precoOriginalCentavos; a
  // correção pós-conclusão não (o campo fica com o preço antigo). Por isso:
  // serviço trocado = preço do catálogo; mesmo serviço = preço já congelado no
  // item. Os dados do cupom só valem se se referirem a esse mesmo preço.
  const preco = servicoMudou ? agendamento.servico.precoCentavos : principal.precoUnitarioCentavos;
  const valoresDoAgendamentoValem =
    agendamento.precoOriginalCentavos === null || agendamento.precoOriginalCentavos === preco;
  const desconto = valoresDoAgendamentoValem ? (agendamento.descontoCupomCentavos ?? 0) : 0;
  const valorFinal = valoresDoAgendamentoValem
    ? (agendamento.valorFinalCentavos ?? preco - desconto)
    : preco;

  await tx.itemAtendimento.update({
    where: { id: principal.id },
    data: {
      servicoId: agendamento.servico.id,
      nomeServico: agendamento.servico.nome,
      precoUnitarioCentavos: preco,
      duracaoMinutos: servicoMudou ? agendamento.servico.duracaoMinutos : principal.duracaoMinutos,
      custoVariavelCentavos: servicoMudou
        ? agendamento.servico.custoVariavelCentavos
        : principal.custoVariavelCentavos,
      descontoCentavos: desconto,
      valorFinalCentavos: valorFinal,
      cobertoAssinatura: Boolean(agendamento.usoAssinatura),
    },
  });

  await tx.itemAtendimento.updateMany({
    where: { agendamentoId, profissionalId: { not: agendamento.profissionalId } },
    data: { profissionalId: agendamento.profissionalId },
  });
}

/**
 * Redistribui Agendamento.valorPagoCentavos entre os itens ativos (somente
 * quando há itens materializados). Usado quando o total recebido da visita é
 * definido ou ajustado como um todo (conclusão, ajuste do atendimento).
 */
/**
 * Redistribui `valorPagoCentavos` da visita entre os itens ativos (ver
 * ModoRealocacao). Lança ErroRealocacaoRecebimento se o total não comportar
 * os valores que não podem mudar; o chamador deve desfazer a transação.
 */
export async function realocarRecebimentoAtendimento(
  tx: Tx,
  agendamentoId: string,
  modo: ModoRealocacao = "AJUSTE_GERAL",
): Promise<void> {
  const agendamento = await tx.agendamento.findUniqueOrThrow({
    where: { id: agendamentoId },
    select: { status: true, valorPagoCentavos: true, pagoEm: true },
  });

  if (agendamento.status !== "CONCLUIDO") {
    return;
  }

  const itens = await tx.itemAtendimento.findMany({
    where: { agendamentoId, status: "ATIVO" },
    orderBy: ordemItens,
    select: {
      id: true,
      origem: true,
      valorFinalCentavos: true,
      cobertoAssinatura: true,
      incluidoAposConclusao: true,
      valorRecebidoCentavos: true,
      pagoEm: true,
    },
  });

  if (itens.length === 0) {
    return;
  }

  const alocacao = realocarRecebimentoItens(itens, agendamento.valorPagoCentavos ?? 0, modo);

  for (const [indice, item] of itens.entries()) {
    if (item.valorRecebidoCentavos === alocacao[indice] && item.pagoEm) {
      continue;
    }

    await tx.itemAtendimento.update({
      where: { id: item.id },
      data: {
        valorRecebidoCentavos: alocacao[indice],
        pagoEm: item.pagoEm ?? agendamento.pagoEm,
      },
    });
  }
}

/** Minutos que os extras ativos acrescentaram à reserva. */
export async function somarMinutosExtrasAgenda(tx: Tx, agendamentoId: string): Promise<number> {
  const soma = await tx.itemAtendimento.aggregate({
    where: { agendamentoId, status: "ATIVO", origem: "EXTRA" },
    _sum: { minutosAgendaAdicionados: true },
  });

  return soma._sum.minutosAgendaAdicionados ?? 0;
}
