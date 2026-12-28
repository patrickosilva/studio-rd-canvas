import type { Prisma, PrismaClient } from "../generated/prisma/client";
import {
  hojeSaoPaulo,
  type IntervaloDatasFinanceiro,
  obterLimitesConsultaUtc,
} from "./financeiro-periodo";
import {
  agruparTiposServico,
  calcularMetricasExtras,
  compararResumos,
  descontoItemExtra,
  type EntradaMetricasExtras,
  periodoAnteriorEquivalente,
} from "./servicos-extras-metricas";

/*
 * Consultas das métricas de Serviços Extras (SOMENTE LEITURA).
 *
 * Os denominadores (atendimentos concluídos, faturamento) são somados no
 * banco; só os itens EXTRA do período são carregados. Recebe o client por
 * parâmetro. A permissão é verificada no endpoint.
 */

type Client = Pick<
  PrismaClient,
  | "profissional"
  | "servico"
  | "agendamento"
  | "itemAtendimento"
  | "itemVendaProduto"
  | "pagamentoAssinatura"
>;

export type FiltroMetricasExtras = IntervaloDatasFinanceiro & {
  profissionalId?: string | null;
  /** Qualquer versão do serviço: o filtro alcança todas as versões do tipo. */
  servicoId?: string | null;
};

async function carregarEntrada(
  prisma: Client,
  intervalo: IntervaloDatasFinanceiro,
  profissionalId: string | null,
): Promise<EntradaMetricasExtras> {
  const { inicio, fimExclusivo } = obterLimitesConsultaUtc(intervalo);
  const periodo = { gte: inicio, lt: fimExclusivo };
  const doProfissional = profissionalId ? { profissionalId } : {};
  const concluidos = { ...doProfissional, status: "CONCLUIDO" as const, inicio: periodo };

  const [grupos, semValor, produtos, assinaturas, itens] = await Promise.all([
    prisma.agendamento.groupBy({
      by: ["profissionalId"],
      where: concluidos,
      _count: { _all: true },
      _sum: { valorPagoCentavos: true },
    }),
    // Registros antigos sem valor pago: mesma regra do Financeiro (preço de tabela).
    prisma.agendamento.findMany({
      where: { ...concluidos, valorPagoCentavos: null },
      select: { profissionalId: true, servico: { select: { precoCentavos: true } } },
    }),
    prisma.itemVendaProduto.aggregate({
      where: { ...doProfissional, venda: { status: "CONCLUIDA", vendidoEm: periodo } },
      _sum: { totalCentavos: true },
    }),
    // Assinaturas não pertencem a um profissional: só no consolidado.
    profissionalId
      ? null
      : prisma.pagamentoAssinatura.aggregate({
          where: { pagoEm: periodo },
          _sum: { valorCentavos: true },
        }),
    prisma.itemAtendimento.findMany({
      where: {
        origem: "EXTRA",
        agendamento: { ...doProfissional, inicio: periodo },
        OR: [
          { status: "ATIVO" },
          { tratamentoRemocao: { in: ["DEVOLVIDO_AO_CLIENTE", "NAO_RECEBIDO"] } },
        ],
      },
      select: {
        id: true,
        agendamentoId: true,
        servicoId: true,
        status: true,
        quantidade: true,
        precoUnitarioCentavos: true,
        valorFinalCentavos: true,
        valorRecebidoCentavos: true,
        cobertoAssinatura: true,
        tratamentoRemocao: true,
        agendamento: { select: { inicio: true, status: true, profissionalId: true } },
        apuracoes: {
          where: { chaveAtiva: { not: null } },
          select: {
            status: true,
            custoDiretoCentavos: true,
            lancamentos: {
              where: { papel: "COMISSAO_PROFISSIONAL", status: { not: "ESTORNADO" } },
              select: { valorCentavos: true, status: true },
            },
          },
        },
      },
    }),
  ]);

  const complemento = new Map<string, number>();
  for (const a of semValor) {
    complemento.set(
      a.profissionalId,
      (complemento.get(a.profissionalId) ?? 0) + a.servico.precoCentavos,
    );
  }

  return {
    atendimentos: grupos.map((g) => ({
      profissionalId: g.profissionalId,
      concluidos: g._count._all,
      receitaServicosCentavos:
        (g._sum.valorPagoCentavos ?? 0) + (complemento.get(g.profissionalId) ?? 0),
    })),
    receitaProdutosCentavos: produtos._sum.totalCentavos ?? 0,
    receitaAssinaturasCentavos: assinaturas?._sum.valorCentavos ?? 0,
    itens: itens.map(({ agendamento, apuracoes, ...item }) => ({
      ...item,
      data: agendamento.inicio,
      statusAtendimento: agendamento.status,
      profissionalId: agendamento.profissionalId,
      apuracao: apuracoes[0]
        ? {
            status: apuracoes[0].status,
            custoDiretoCentavos: apuracoes[0].custoDiretoCentavos,
            comissoes: apuracoes[0].lancamentos,
          }
        : null,
    })),
  };
}

async function resolverFiltros(prisma: Client, filtro: FiltroMetricasExtras) {
  const [profissionais, catalogo] = await Promise.all([
    prisma.profissional.findMany({ select: { id: true, nome: true, ativo: true } }),
    prisma.servico.findMany({ select: { id: true, nome: true, ativo: true, criadoEm: true } }),
  ]);
  const tipos = agruparTiposServico(catalogo);
  const profissional = filtro.profissionalId
    ? profissionais.find((p) => p.id === filtro.profissionalId)
    : null;
  const tipo = filtro.servicoId ? tipos.get(filtro.servicoId) : null;

  if (profissional === undefined) throw new Error("Profissional não encontrado.");
  if (tipo === undefined) throw new Error("Serviço não encontrado.");

  return { profissionais, tipos, profissional, tipo };
}

export async function consultarMetricasExtras(
  prisma: Client,
  filtro: FiltroMetricasExtras,
  agora: Date = new Date(),
) {
  const intervalo = { dataInicial: filtro.dataInicial, dataFinal: filtro.dataFinal };
  const hoje = hojeSaoPaulo(agora);
  const intervaloAnterior = periodoAnteriorEquivalente(intervalo, hoje);
  const { profissionais, tipos, profissional, tipo } = await resolverFiltros(prisma, filtro);
  const profissionalId = profissional?.id ?? null;

  const [atual, anterior] = await Promise.all([
    carregarEntrada(prisma, intervalo, profissionalId),
    carregarEntrada(prisma, intervaloAnterior, profissionalId),
  ]);
  const comum = { tipos, profissionais, servicoIds: tipo?.servicoIds ?? null };
  const metricas = calcularMetricasExtras({ ...comum, entrada: atual, intervalo });
  const base = calcularMetricasExtras({
    ...comum,
    entrada: anterior,
    intervalo: intervaloAnterior,
  });

  return {
    periodo: intervalo,
    periodoAnterior: intervaloAnterior,
    /** O dia de hoje ainda pode receber atendimentos. */
    emAndamento: intervalo.dataInicial <= hoje && intervalo.dataFinal >= hoje,
    profissional: profissional ?? null,
    servico: tipo ? { id: tipo.id, nome: tipo.nome, ativo: tipo.ativo } : null,
    ...metricas,
    comparacao: compararResumos(metricas.resumo, base.resumo),
  };
}

export const ITENS_POR_PAGINA_EXTRAS = 20;

/** Extras realizados, um por linha, paginados no banco. */
export async function listarExtrasRealizados(
  prisma: Client,
  filtro: FiltroMetricasExtras & { pagina: number },
) {
  const { profissional, tipo } = await resolverFiltros(prisma, filtro);
  const { inicio, fimExclusivo } = obterLimitesConsultaUtc(filtro);
  const where: Prisma.ItemAtendimentoWhereInput = {
    origem: "EXTRA",
    status: "ATIVO",
    ...(tipo ? { servicoId: { in: tipo.servicoIds } } : {}),
    agendamento: {
      status: "CONCLUIDO",
      inicio: { gte: inicio, lt: fimExclusivo },
      ...(profissional ? { profissionalId: profissional.id } : {}),
    },
  };

  const [total, itens] = await Promise.all([
    prisma.itemAtendimento.count({ where }),
    prisma.itemAtendimento.findMany({
      where,
      orderBy: [{ agendamento: { inicio: "desc" } }, { id: "asc" }],
      skip: (filtro.pagina - 1) * ITENS_POR_PAGINA_EXTRAS,
      take: ITENS_POR_PAGINA_EXTRAS,
      select: {
        id: true,
        nomeServico: true,
        quantidade: true,
        precoUnitarioCentavos: true,
        valorFinalCentavos: true,
        valorRecebidoCentavos: true,
        cobertoAssinatura: true,
        formaPagamento: true,
        agendamento: {
          select: {
            inicio: true,
            formaPagamento: true,
            cliente: { select: { nome: true } },
            profissional: { select: { nome: true } },
          },
        },
        apuracoes: {
          where: { chaveAtiva: { not: null } },
          select: {
            status: true,
            lancamentos: {
              where: { papel: "COMISSAO_PROFISSIONAL", status: { not: "ESTORNADO" } },
              select: { valorCentavos: true },
            },
          },
        },
      },
    }),
  ]);

  return {
    total,
    pagina: filtro.pagina,
    paginas: Math.max(1, Math.ceil(total / ITENS_POR_PAGINA_EXTRAS)),
    itens: itens.map((item) => ({
      id: item.id,
      data: item.agendamento.inicio,
      cliente: item.agendamento.cliente.nome,
      profissional: item.agendamento.profissional.nome,
      servico: item.nomeServico,
      quantidade: item.quantidade,
      precoCentavos: item.precoUnitarioCentavos * item.quantidade,
      descontoCentavos: descontoItemExtra(item),
      recebidoCentavos: item.valorRecebidoCentavos,
      formaPagamento: item.formaPagamento ?? item.agendamento.formaPagamento,
      // Null = comissão ainda não definida (sem apuração ou sem regra).
      comissaoCentavos:
        item.apuracoes[0]?.status === "APURADA"
          ? item.apuracoes[0].lancamentos.reduce((s, l) => s + l.valorCentavos, 0)
          : null,
    })),
  };
}

/** Opções dos filtros: inativos só aparecem quando têm histórico. */
export async function listarOpcoesFiltroExtras(prisma: Client) {
  const [profissionais, catalogo, usados] = await Promise.all([
    prisma.profissional.findMany({
      where: { OR: [{ ativo: true }, { agendamentos: { some: {} } }] },
      orderBy: [{ ativo: "desc" }, { nome: "asc" }],
      select: { id: true, nome: true, ativo: true },
    }),
    prisma.servico.findMany({ select: { id: true, nome: true, ativo: true, criadoEm: true } }),
    prisma.itemAtendimento.findMany({
      where: { origem: "EXTRA" },
      distinct: ["servicoId"],
      select: { servicoId: true },
    }),
  ]);
  const tipos = agruparTiposServico(catalogo);
  const comHistorico = new Map(
    usados.flatMap(({ servicoId }) => {
      const tipo = tipos.get(servicoId);
      return tipo ? [[tipo.id, { id: tipo.id, nome: tipo.nome, ativo: tipo.ativo }] as const] : [];
    }),
  );

  return {
    profissionais,
    servicos: [...comHistorico.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
  };
}
