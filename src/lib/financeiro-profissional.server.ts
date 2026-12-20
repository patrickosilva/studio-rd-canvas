import type { PrismaClient } from "../generated/prisma/client";
import { calcularIndicadoresFinanceiros, type EntradaIndicadores } from "./financeiro-profissional";

/*
 * Consultas dos indicadores financeiros por profissional.
 *
 * Recebe o client do Prisma por parâmetro (testável com banco real) e um
 * intervalo [inicio, fimExclusivo). Com `profissionalId`, TODAS as consultas
 * são filtradas no banco por esse profissional: nenhum registro de outro
 * profissional é carregado. Receitas sem profissional (assinaturas) só entram
 * no recorte consolidado.
 */

type Client = Pick<
  PrismaClient,
  | "profissional"
  | "agendamento"
  | "itemVendaProduto"
  | "apuracaoFinanceira"
  | "lancamentoDistribuicao"
  | "pagamentoRepasse"
  | "pagamentoAssinatura"
>;

export type FiltroIndicadores = {
  inicio: Date;
  fimExclusivo: Date;
  profissionalId?: string | null;
};

export async function carregarEntradaIndicadores(
  prisma: Client,
  filtro: FiltroIndicadores,
): Promise<EntradaIndicadores> {
  const { inicio, fimExclusivo } = filtro;
  const profissionalId = filtro.profissionalId || null;
  const doProfissional = profissionalId ? { profissionalId } : {};

  const [profissionais, agendamentos, itens, apuracoes, aCompensar, repasses, assinaturas] =
    await Promise.all([
      prisma.profissional.findMany({
        where: profissionalId ? { id: profissionalId } : {},
        orderBy: [{ ativo: "desc" }, { nome: "asc" }],
        select: { id: true, nome: true, ativo: true },
      }),
      prisma.agendamento.findMany({
        where: { ...doProfissional, inicio: { gte: inicio, lt: fimExclusivo } },
        select: {
          id: true,
          profissionalId: true,
          clienteId: true,
          inicio: true,
          status: true,
          formaPagamento: true,
          valorPagoCentavos: true,
          precoOriginalCentavos: true,
          servico: { select: { id: true, nome: true, precoCentavos: true } },
          apuracoes: { where: { chaveAtiva: { not: null } }, select: { id: true }, take: 1 },
          itens: {
            where: { status: "ATIVO" },
            select: {
              servicoId: true,
              origem: true,
              nomeServico: true,
              precoUnitarioCentavos: true,
              quantidade: true,
              valorFinalCentavos: true,
              valorRecebidoCentavos: true,
              cobertoAssinatura: true,
            },
          },
        },
      }),
      prisma.itemVendaProduto.findMany({
        where: { ...doProfissional, venda: { vendidoEm: { gte: inicio, lt: fimExclusivo } } },
        select: {
          id: true,
          vendaId: true,
          profissionalId: true,
          produtoId: true,
          nomeProduto: true,
          quantidade: true,
          subtotalCentavos: true,
          descontoCentavos: true,
          totalCentavos: true,
          venda: { select: { status: true, clienteId: true, vendidoEm: true } },
        },
      }),
      prisma.apuracaoFinanceira.findMany({
        where: {
          ...doProfissional,
          chaveAtiva: { not: null },
          dataCompetencia: { gte: inicio, lt: fimExclusivo },
        },
        select: {
          profissionalId: true,
          tipoItem: true,
          status: true,
          dataCompetencia: true,
          valorEfetivoCentavos: true,
          custoDiretoCentavos: true,
          lancamentos: {
            where: { status: { not: "ESTORNADO" } },
            select: {
              papel: true,
              status: true,
              valorCentavos: true,
              beneficiarioId: true,
              nomeBeneficiario: true,
              beneficiario: { select: { tipo: true } },
            },
          },
        },
      }),
      prisma.lancamentoDistribuicao.findMany({
        where: {
          papel: "COMISSAO_PROFISSIONAL",
          profissionalId: profissionalId ?? { not: null },
          status: "ESTORNADO",
          pagoEm: { not: null },
          compensadoEm: null,
          dataCompetencia: { gte: inicio, lt: fimExclusivo },
        },
        select: { profissionalId: true, valorCentavos: true },
      }),
      prisma.pagamentoRepasse.findMany({
        where: {
          profissionalId: profissionalId ?? { not: null },
          pagoEm: { gte: inicio, lt: fimExclusivo },
        },
        select: { profissionalId: true, valorCentavos: true },
      }),
      profissionalId
        ? Promise.resolve([])
        : prisma.pagamentoAssinatura.findMany({
            where: { pagoEm: { gte: inicio, lt: fimExclusivo } },
            select: { valorCentavos: true, pagoEm: true },
          }),
    ]);

  return {
    profissionais,
    atendimentos: agendamentos.map((a) => ({
      id: a.id,
      profissionalId: a.profissionalId,
      clienteId: a.clienteId,
      servicoId: a.servico.id,
      servicoNome: a.servico.nome,
      status: a.status,
      formaPagamento: a.formaPagamento,
      valorPagoCentavos: a.valorPagoCentavos,
      precoOriginalCentavos: a.precoOriginalCentavos,
      precoTabelaCentavos: a.servico.precoCentavos,
      temApuracao: a.apuracoes.length > 0,
      data: a.inicio,
      itens: a.itens.map((item) => ({
        servicoId: item.servicoId,
        origem: item.origem,
        nome: item.nomeServico,
        valorOriginalCentavos: item.precoUnitarioCentavos * item.quantidade,
        valorFinalCentavos: item.valorFinalCentavos,
        valorRecebidoCentavos: item.valorRecebidoCentavos,
        cobertoAssinatura: item.cobertoAssinatura,
      })),
    })),
    itensVenda: itens.map((i) => ({
      id: i.id,
      vendaId: i.vendaId,
      profissionalId: i.profissionalId,
      clienteId: i.venda.clienteId,
      produtoId: i.produtoId,
      nomeProduto: i.nomeProduto,
      quantidade: i.quantidade,
      subtotalCentavos: i.subtotalCentavos,
      descontoCentavos: i.descontoCentavos,
      totalCentavos: i.totalCentavos,
      statusVenda: i.venda.status,
      data: i.venda.vendidoEm,
    })),
    apuracoes: apuracoes.map((ap) => ({
      profissionalId: ap.profissionalId,
      tipoItem: ap.tipoItem,
      status: ap.status,
      valorEfetivoCentavos: ap.valorEfetivoCentavos,
      custoDiretoCentavos: ap.custoDiretoCentavos,
      dataCompetencia: ap.dataCompetencia,
      lancamentos: ap.lancamentos.map((l) => ({
        papel: l.papel,
        status: l.status,
        valorCentavos: l.valorCentavos,
        beneficiarioId: l.beneficiarioId,
        nomeBeneficiario: l.nomeBeneficiario,
        tipoBeneficiario: l.beneficiario?.tipo ?? null,
      })),
    })),
    comissoesACompensar: aCompensar.map((l) => ({
      profissionalId: l.profissionalId as string,
      valorCentavos: l.valorCentavos,
    })),
    repasses: repasses.map((r) => ({
      profissionalId: r.profissionalId as string,
      valorCentavos: r.valorCentavos,
    })),
    pagamentosAssinatura: assinaturas.map((p) => ({
      valorCentavos: p.valorCentavos,
      data: p.pagoEm,
    })),
    incluirNaoAtribuido: !profissionalId,
  };
}

export async function calcularIndicadoresPeriodo(prisma: Client, filtro: FiltroIndicadores) {
  return calcularIndicadoresFinanceiros(await carregarEntradaIndicadores(prisma, filtro));
}

/**
 * Histórico financeiro individual: apurações ativas do profissional no
 * período, com a comissão congelada de cada transação, e repasses recebidos.
 * Não inclui custos nem participações de terceiros.
 */
export async function carregarHistoricoProfissional(
  prisma: Client,
  filtro: FiltroIndicadores & { profissionalId: string },
) {
  const [apuracoes, repasses] = await Promise.all([
    prisma.apuracaoFinanceira.findMany({
      where: {
        profissionalId: filtro.profissionalId,
        chaveAtiva: { not: null },
        dataCompetencia: { gte: filtro.inicio, lt: filtro.fimExclusivo },
      },
      orderBy: { dataCompetencia: "desc" },
      take: 500,
      select: {
        id: true,
        tipoItem: true,
        descricaoItem: true,
        dataCompetencia: true,
        status: true,
        valorEfetivoCentavos: true,
        descontoCentavos: true,
        formaPagamento: true,
        percentualComissaoBps: true,
        lancamentos: {
          where: {
            papel: "COMISSAO_PROFISSIONAL",
            profissionalId: filtro.profissionalId,
            status: { not: "ESTORNADO" },
          },
          select: { valorCentavos: true, status: true, pagoEm: true },
        },
      },
    }),
    prisma.pagamentoRepasse.findMany({
      where: {
        profissionalId: filtro.profissionalId,
        pagoEm: { gte: filtro.inicio, lt: filtro.fimExclusivo },
      },
      orderBy: { pagoEm: "desc" },
      select: {
        id: true,
        pagoEm: true,
        valorCentavos: true,
        valorLancamentosCentavos: true,
        valorCompensadoCentavos: true,
        formaPagamento: true,
      },
    }),
  ]);

  return {
    transacoes: apuracoes.map((ap) => {
      const comissao = ap.lancamentos.reduce((s, l) => s + l.valorCentavos, 0);
      const statusComissao =
        ap.status === "PENDENTE_CONFIGURACAO"
          ? ("PENDENTE_CONFIGURACAO" as const)
          : ap.lancamentos.length === 0
            ? ("SEM_COMISSAO" as const)
            : ap.lancamentos.every((l) => l.status === "PAGO")
              ? ("PAGA" as const)
              : ("A_PAGAR" as const);

      return {
        id: ap.id,
        tipoItem: ap.tipoItem,
        descricao: ap.descricaoItem,
        data: ap.dataCompetencia,
        valorCentavos: ap.valorEfetivoCentavos,
        descontoCentavos: ap.descontoCentavos,
        formaPagamento: ap.formaPagamento,
        percentualComissaoBps: ap.percentualComissaoBps,
        comissaoCentavos: comissao,
        statusComissao,
      };
    }),
    repasses,
  };
}
