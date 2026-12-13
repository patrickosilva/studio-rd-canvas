import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { obterLimitesConsultaUtc, validarPeriodoFinanceiro } from "../financeiro-periodo";
import { prisma } from "../prisma.server";
import { obterUsuarioAtual } from "../session.server";

async function exigirDono() {
  const usuario = await obterUsuarioAtual();

  if (!usuario) {
    throw new Error("Você precisa estar logado.");
  }

  if (usuario.papel !== "DONO") {
    throw new Error("Acesso negado.");
  }

  return usuario;
}

/** Profissional do filtro (inclusive inativo, para consulta de histórico). */
async function obterProfissionalFiltro(profissionalId: string | null | undefined) {
  if (!profissionalId) {
    return null;
  }

  const profissional = await prisma.profissional.findUnique({
    where: { id: profissionalId },
    select: { id: true, nome: true, ativo: true },
  });

  if (!profissional) {
    throw new Error("Profissional não encontrado.");
  }

  return profissional;
}

const listarFinanceiroPeriodoSchema = z
  .object({
    dataInicial: z.string().trim(),
    dataFinal: z.string().trim(),
    // Opcional: restringe o recorte a um profissional (identificador técnico,
    // nunca o nome). Vazio/ausente = consolidado da barbearia.
    profissionalId: z.string().trim().max(60).optional().nullable(),
  })
  .superRefine((valor, contexto) => {
    const validacao = validarPeriodoFinanceiro(valor.dataInicial, valor.dataFinal);

    if (!validacao.valido) {
      contexto.addIssue({
        code: z.ZodIssueCode.custom,
        message: validacao.mensagem,
      });
    }
  });

/**
 * Dados financeiros de um período, filtrados no banco.
 *
 * - Agendamentos são filtrados por `inicio` (data do atendimento).
 * - Pagamentos de assinatura são filtrados por `pagoEm`.
 * - Intervalo: [00:00 da data inicial, 00:00 do dia seguinte à data final),
 *   ambos no fuso America/Sao_Paulo.
 *
 * Retorna somente os campos usados pelos indicadores, resumos, gráfico e
 * exportações do Financeiro (sem e-mail ou telefone de clientes).
 */
export const adminListarFinanceiroPeriodo = createServerFn({
  method: "GET",
})
  .validator(listarFinanceiroPeriodoSchema)
  .handler(async ({ data }) => {
    await exigirDono();

    const { inicio, fimExclusivo } = obterLimitesConsultaUtc(data);
    const profissional = await obterProfissionalFiltro(data.profissionalId);
    const profissionalId = profissional?.id ?? null;

    const [agendamentos, pagamentosAssinatura, vendasProdutos] = await Promise.all([
      prisma.agendamento.findMany({
        where: {
          ...(profissionalId ? { profissionalId } : {}),
          inicio: {
            gte: inicio,
            lt: fimExclusivo,
          },
        },
        orderBy: {
          inicio: "asc",
        },
        select: {
          id: true,
          inicio: true,
          status: true,
          formaPagamento: true,
          valorPagoCentavos: true,
          precoOriginalCentavos: true,
          cliente: {
            select: {
              nome: true,
            },
          },
          profissional: {
            select: {
              nome: true,
            },
          },
          servico: {
            select: {
              nome: true,
              precoCentavos: true,
            },
          },
          // Serviços da visita: forma de pagamento própria dos extras (ex.:
          // assinante que paga a sobrancelha em PIX) e descontos por serviço.
          itens: {
            where: { status: "ATIVO" },
            select: {
              servicoId: true,
              nomeServico: true,
              precoUnitarioCentavos: true,
              quantidade: true,
              valorFinalCentavos: true,
              valorRecebidoCentavos: true,
              cobertoAssinatura: true,
              formaPagamento: true,
            },
          },
        },
      }),

      // Pagamentos de assinatura não pertencem a um profissional: só entram
      // no consolidado (o uso do benefício no atendimento vale zero).
      profissionalId
        ? Promise.resolve([])
        : prisma.pagamentoAssinatura.findMany({
        where: {
          pagoEm: {
            gte: inicio,
            lt: fimExclusivo,
          },
        },
        orderBy: {
          pagoEm: "asc",
        },
        select: {
          id: true,
          formaPagamento: true,
          valorCentavos: true,
          pagoEm: true,
          observacao: true,
          assinatura: {
            select: {
              status: true,
              cliente: {
                select: {
                  nome: true,
                },
              },
              plano: {
                select: {
                  nome: true,
                },
              },
            },
          },
        },
      }),

      // Vendas de produtos concluídas (canceladas/estornadas não são receita).
      prisma.vendaProduto.findMany({
        where: {
          status: "CONCLUIDA",
          ...(profissionalId ? { itens: { some: { profissionalId } } } : {}),
          vendidoEm: {
            gte: inicio,
            lt: fimExclusivo,
          },
        },
        orderBy: {
          vendidoEm: "asc",
        },
        select: {
          id: true,
          vendidoEm: true,
          formaPagamento: true,
          subtotalCentavos: true,
          descontoCentavos: true,
          totalCentavos: true,
          cliente: {
            select: {
              nome: true,
            },
          },
          itens: {
            where: profissionalId ? { profissionalId } : {},
            select: {
              nomeProduto: true,
              quantidade: true,
              subtotalCentavos: true,
              descontoCentavos: true,
              totalCentavos: true,
              profissional: {
                select: {
                  nome: true,
                },
              },
            },
          },
        },
      }),
    ]);

    return {
      periodo: {
        dataInicial: data.dataInicial,
        dataFinal: data.dataFinal,
      },
      profissional,
      agendamentos,
      pagamentosAssinatura,
      // No recorte por profissional, uma venda com itens de vários vendedores
      // conta somente os itens dele (totais refeitos a partir dos itens), sem
      // duplicar a venda entre profissionais.
      vendasProdutos: profissionalId
        ? vendasProdutos.map((venda) => ({
            ...venda,
            subtotalCentavos: venda.itens.reduce((s, item) => s + item.subtotalCentavos, 0),
            descontoCentavos: venda.itens.reduce((s, item) => s + item.descontoCentavos, 0),
            totalCentavos: venda.itens.reduce((s, item) => s + item.totalCentavos, 0),
          }))
        : vendasProdutos,
    };
  });

/**
 * Resultado do período: comissões, participações, custos e despesas.
 *
 * Fontes (sem duplicidade):
 * - comissões e participações: lançamentos das apurações (snapshot);
 * - custo de produtos e custo variável de serviços: snapshot da apuração;
 * - despesas: DespesaFinanceira ativas, pela data de competência.
 * Distribuições ao proprietário/administrador/sócios NÃO são custos.
 */
export const adminResumoResultadoPeriodo = createServerFn({
  method: "GET",
})
  .validator(listarFinanceiroPeriodoSchema)
  .handler(async ({ data }) => {
    await exigirDono();

    const { inicio, fimExclusivo } = obterLimitesConsultaUtc(data);
    const profissional = await obterProfissionalFiltro(data.profissionalId);
    const profissionalId = profissional?.id ?? null;
    const doProfissional = profissionalId ? { profissionalId } : {};

    const [apuracoes, despesas, atendimentosSemApuracao, repasses] = await Promise.all([
      prisma.apuracaoFinanceira.findMany({
        where: {
          ...doProfissional,
          dataCompetencia: { gte: inicio, lt: fimExclusivo },
          chaveAtiva: { not: null },
        },
        select: {
          status: true,
          tipoItem: true,
          formaPagamento: true,
          valorEfetivoCentavos: true,
          custoDiretoCentavos: true,
          lancamentos: {
            where: { status: { not: "ESTORNADO" } },
            select: {
              papel: true,
              status: true,
              valorCentavos: true,
              nomeBeneficiario: true,
              profissionalId: true,
              beneficiarioId: true,
              beneficiario: { select: { tipo: true } },
            },
          },
        },
      }),
      // Despesas são da barbearia (sem vínculo com profissional): no recorte
      // individual não são rateadas nem atribuídas.
      profissionalId
        ? Promise.resolve([] as { valorCentavos: number; categoria: { tipo: string } }[])
        : prisma.despesaFinanceira.findMany({
            where: { status: "ATIVA", competenciaEm: { gte: inicio, lt: fimExclusivo } },
            select: { valorCentavos: true, categoria: { select: { tipo: true } } },
          }),
      prisma.agendamento.count({
        where: { ...doProfissional, status: "CONCLUIDO", inicio: { gte: inicio, lt: fimExclusivo }, apuracoes: { none: {} } },
      }),
      prisma.pagamentoRepasse.aggregate({
        where: { ...doProfissional, pagoEm: { gte: inicio, lt: fimExclusivo } },
        _sum: { valorCentavos: true },
        _count: { _all: true },
      }),
    ]);

    let comissoesGeradas = 0;
    let comissoesPendentes = 0;
    let comissoesPagas = 0;
    let custoProdutos = 0;
    let custoServicos = 0;
    let itensSemCusto = 0;
    let pendencias = 0;

    const porProfissional = new Map<string, { nome: string; gerado: number; pendente: number; pago: number }>();
    const porBeneficiario = new Map<string, { nome: string; tipo: string; valor: number; pendente: number; pago: number; retido: number }>();

    for (const apuracao of apuracoes) {
      if (apuracao.status === "PENDENTE_CONFIGURACAO") {
        pendencias += 1;
      }

      if (apuracao.custoDiretoCentavos === null) {
        if (apuracao.valorEfetivoCentavos > 0) itensSemCusto += 1;
      } else if (apuracao.tipoItem === "PRODUTO") {
        custoProdutos += apuracao.custoDiretoCentavos;
      } else {
        custoServicos += apuracao.custoDiretoCentavos;
      }

      for (const l of apuracao.lancamentos) {
        if (l.papel === "COMISSAO_PROFISSIONAL" && l.profissionalId) {
          comissoesGeradas += l.valorCentavos;
          if (l.status === "PENDENTE") comissoesPendentes += l.valorCentavos;
          if (l.status === "PAGO") comissoesPagas += l.valorCentavos;

          const p = porProfissional.get(l.profissionalId) ?? { nome: l.nomeBeneficiario, gerado: 0, pendente: 0, pago: 0 };
          p.gerado += l.valorCentavos;
          if (l.status === "PENDENTE") p.pendente += l.valorCentavos;
          if (l.status === "PAGO") p.pago += l.valorCentavos;
          porProfissional.set(l.profissionalId, p);
        } else if (l.beneficiarioId) {
          const b = porBeneficiario.get(l.beneficiarioId) ?? {
            nome: l.nomeBeneficiario,
            tipo: l.beneficiario?.tipo ?? "OUTRO",
            valor: 0,
            pendente: 0,
            pago: 0,
            retido: 0,
          };
          b.valor += l.valorCentavos;
          if (l.status === "PENDENTE") b.pendente += l.valorCentavos;
          if (l.status === "PAGO") b.pago += l.valorCentavos;
          if (l.status === "RETIDO") b.retido += l.valorCentavos;
          porBeneficiario.set(l.beneficiarioId, b);
        }
      }
    }

    const despesasPorTipo = new Map<string, number>();

    for (const d of despesas) {
      despesasPorTipo.set(d.categoria.tipo, (despesasPorTipo.get(d.categoria.tipo) ?? 0) + d.valorCentavos);
    }

    const totalDespesas = despesas.reduce((s, d) => s + d.valorCentavos, 0);

    return {
      profissional,
      comissoes: {
        geradasCentavos: comissoesGeradas,
        pendentesCentavos: comissoesPendentes,
        pagasCentavos: comissoesPagas,
        porProfissional: [...porProfissional.values()].sort((a, b) => b.gerado - a.gerado),
      },
      participacoes: [...porBeneficiario.values()].sort((a, b) => b.valor - a.valor),
      custos: {
        produtosCentavos: custoProdutos,
        servicosCentavos: custoServicos,
        itensSemCustoInformado: itensSemCusto,
      },
      despesas: {
        totalCentavos: totalDespesas,
        porTipo: [...despesasPorTipo.entries()].map(([tipo, valorCentavos]) => ({ tipo, valorCentavos })),
        quantidade: despesas.length,
      },
      repassesPagos: {
        totalCentavos: repasses._sum.valorCentavos ?? 0,
        quantidade: repasses._count._all,
      },
      qualidade: {
        apuracoesPendentes: pendencias,
        atendimentosSemApuracao,
      },
    };
  });

async function depsIndicadores() {
  const [indicadores, calculo, permissoes] = await Promise.all([
    import("../financeiro-profissional.server"),
    import("../financeiro-profissional"),
    import("../permissoes.server"),
  ]);

  return { ...indicadores, ...calculo, ...permissoes };
}

/** Profissionais para o filtro do Financeiro (ativos e inativos, por id). */
export const adminListarProfissionaisFinanceiro = createServerFn({ method: "GET" }).handler(async () => {
  await exigirDono();

  return prisma.profissional.findMany({
    orderBy: [{ ativo: "desc" }, { nome: "asc" }],
    select: { id: true, nome: true, ativo: true },
  });
});

/**
 * Indicadores financeiros por profissional (administrador).
 * Sem `profissionalId`: todos os profissionais, receitas não atribuídas e o
 * consolidado com conciliação. Com `profissionalId`: somente esse profissional.
 */
export const adminIndicadoresProfissionais = createServerFn({ method: "GET" })
  .validator(listarFinanceiroPeriodoSchema)
  .handler(async ({ data }) => {
    await exigirDono();

    const { calcularIndicadoresPeriodo } = await depsIndicadores();
    const { inicio, fimExclusivo } = obterLimitesConsultaUtc(data);
    const profissional = await obterProfissionalFiltro(data.profissionalId);

    return calcularIndicadoresPeriodo(prisma, { inicio, fimExclusivo, profissionalId: profissional?.id ?? null });
  });

const periodoSchema = z
  .object({ dataInicial: z.string().trim(), dataFinal: z.string().trim() })
  .superRefine((valor, contexto) => {
    const validacao = validarPeriodoFinanceiro(valor.dataInicial, valor.dataFinal);

    if (!validacao.valido) {
      contexto.addIssue({ code: z.ZodIssueCode.custom, message: validacao.mensagem });
    }
  });

/**
 * Financeiro individual do barbeiro logado.
 *
 * O profissional é SEMPRE o vinculado à sessão (nenhum id vem do cliente),
 * então um barbeiro não consegue consultar outro profissional. Não retorna
 * custos, margens, despesas nem participações de beneficiários.
 */
export const funcionarioMeuFinanceiro = createServerFn({ method: "GET" })
  .validator(periodoSchema)
  .handler(async ({ data }) => {
    const { exigirOperacional, obterProfissionalDoUsuario, calcularIndicadoresPeriodo, carregarHistoricoProfissional, indicadoresVisiveisAoBarbeiro } =
      await depsIndicadores();
    const usuario = await exigirOperacional();
    const perfil = await obterProfissionalDoUsuario(usuario.id);

    if (!perfil) {
      return { perfilVinculado: false as const };
    }

    const { inicio, fimExclusivo } = obterLimitesConsultaUtc(data);
    const filtro = { inicio, fimExclusivo, profissionalId: perfil.id };

    const [resultado, historico] = await Promise.all([
      calcularIndicadoresPeriodo(prisma, filtro),
      carregarHistoricoProfissional(prisma, filtro),
    ]);

    const meus = resultado.profissionais.find((p) => p.profissional.id === perfil.id);

    if (!meus) {
      throw new Error("Não foi possível calcular os indicadores do profissional.");
    }

    return {
      perfilVinculado: true as const,
      indicadores: indicadoresVisiveisAoBarbeiro(meus),
      historico,
    };
  });
