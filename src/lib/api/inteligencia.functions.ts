import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import {
  JANELA_COMPARAVEL_DIAS,
  DIA_MS,
  calcularCac,
  calcularIndicadoresPeriodo,
  calcularLtvPorCliente,
  calcularLtvProjetado,
  calcularRelacaoLtvCac,
  media,
  type CustoDiretoCliente,
  type LtvCliente,
  type TransacaoCliente,
} from "../indicadores-clientes";
import {
  dataSaoPaulo,
  obterLimitesConsultaUtc,
  validarPeriodoFinanceiro,
} from "../financeiro-periodo";

/*
 * Inteligência financeira de clientes: LTV e CAC com dados reais.
 * Somente administrador. Nenhum valor é simulado: na falta de dados, o
 * indicador volta como indisponível com o motivo.
 */

const schema = z
  .object({
    dataInicial: z.string().trim(),
    dataFinal: z.string().trim(),
    origemAquisicaoId: z.string().trim().max(60).optional().or(z.literal("")),
  })
  .superRefine((v, ctx) => {
    const validacao = validarPeriodoFinanceiro(v.dataInicial, v.dataFinal);

    if (!validacao.valido) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: validacao.mensagem });
    }
  });

const SEM_ORIGEM = "__SEM_ORIGEM__";

type ApuracaoResumo = {
  status: string;
  custoDiretoCentavos: number | null;
  lancamentos: { valorCentavos: number }[];
};

/**
 * Comissões de profissionais de TODAS as apurações ativas da transação (um
 * atendimento com extras tem uma apuração por serviço). null = desconhecida:
 * sem apuração ou alguma ainda pendente de configuração.
 */
function somaComissao(apuracoes: ApuracaoResumo[]): number | null {
  if (apuracoes.length === 0 || apuracoes.some((a) => a.status !== "APURADA")) {
    return null;
  }

  return apuracoes.reduce((s, a) => s + a.lancamentos.reduce((t, l) => t + l.valorCentavos, 0), 0);
}

/** Custo direto congelado nas apurações; null se algum serviço não tem custo informado. */
function somaCusto(apuracoes: ApuracaoResumo[]): number | null {
  if (apuracoes.length === 0 || apuracoes.some((a) => a.custoDiretoCentavos === null)) {
    return null;
  }

  return apuracoes.reduce((s, a) => s + (a.custoDiretoCentavos ?? 0), 0);
}

export const adminIndicadoresClientes = createServerFn({ method: "GET" })
  .validator(schema)
  .handler(async ({ data }) => {
    const { prisma } = await import("../prisma.server");
    const { exigirDono } = await import("../permissoes.server");
    await exigirDono();

    const agora = new Date();
    const { inicio, fimExclusivo } = obterLimitesConsultaUtc(data);

    // Todas as apurações ativas (principal + extras), sem "take: 1".
    const apuracaoAtiva = {
      where: { chaveAtiva: { not: null } },
      select: {
        status: true,
        custoDiretoCentavos: true,
        lancamentos: {
          where: { papel: "COMISSAO_PROFISSIONAL" as const, status: { not: "ESTORNADO" as const } },
          select: { valorCentavos: true },
        },
      },
    };

    const [atendimentos, itensVenda, pagamentosAssinatura, custosDiretos, investimentos, clientes, origens] =
      await Promise.all([
        prisma.agendamento.findMany({
          where: { status: "CONCLUIDO" },
          select: {
            id: true,
            clienteId: true,
            inicio: true,
            valorPagoCentavos: true,
            servico: { select: { precoCentavos: true } },
            apuracoes: apuracaoAtiva,
          },
        }),
        prisma.itemVendaProduto.findMany({
          where: { venda: { status: "CONCLUIDA", clienteId: { not: null } } },
          select: {
            quantidade: true,
            totalCentavos: true,
            custoUnitarioCentavos: true,
            venda: { select: { clienteId: true, vendidoEm: true } },
            apuracoes: apuracaoAtiva,
          },
        }),
        prisma.pagamentoAssinatura.findMany({
          select: { valorCentavos: true, pagoEm: true, assinatura: { select: { clienteId: true } } },
        }),
        prisma.despesaFinanceira.findMany({
          where: {
            status: "ATIVA",
            clienteId: { not: null },
            categoria: { tipo: { in: ["CUSTO_VARIAVEL", "TAXA_TRANSACAO", "TRIBUTO"] } },
          },
          select: { clienteId: true, competenciaEm: true, valorCentavos: true },
        }),
        prisma.despesaFinanceira.findMany({
          where: {
            status: "ATIVA",
            categoria: { tipo: "AQUISICAO_CLIENTES" },
            competenciaEm: { gte: inicio, lt: fimExclusivo },
          },
          select: {
            valorCentavos: true,
            competenciaEm: true,
            campanha: true,
            origemAquisicaoId: true,
          },
        }),
        prisma.usuario.findMany({
          where: { papel: "CLIENTE" },
          select: { id: true, nome: true, origemAquisicaoId: true },
        }),
        prisma.origemAquisicao.findMany({
          orderBy: [{ ordem: "asc" }, { nome: "asc" }],
          select: { id: true, nome: true },
        }),
      ]);

    // -----------------------------------------------------------------------
    // Transações válidas (mesma regra de receita do Financeiro)
    // -----------------------------------------------------------------------
    const transacoes: TransacaoCliente[] = [];

    for (const a of atendimentos) {
      // Receita = valor recebido registrado (mesma regra do Financeiro). Sem
      // registro, usa-se o preço de tabela e a receita fica marcada como
      // estimada (exibida separadamente).
      transacoes.push({
        clienteId: a.clienteId,
        data: a.inicio,
        tipo: "SERVICO",
        visitaId: a.id,
        receitaCentavos: a.valorPagoCentavos ?? a.servico.precoCentavos,
        receitaEstimada: a.valorPagoCentavos === null,
        comissaoCentavos: somaComissao(a.apuracoes),
        custoDiretoCentavos: somaCusto(a.apuracoes),
      });
    }

    for (const item of itensVenda) {
      transacoes.push({
        clienteId: item.venda.clienteId as string,
        data: item.venda.vendidoEm,
        tipo: "PRODUTO",
        receitaCentavos: item.totalCentavos,
        comissaoCentavos: somaComissao(item.apuracoes),
        custoDiretoCentavos:
          item.custoUnitarioCentavos === null ? null : item.custoUnitarioCentavos * item.quantidade,
        quantidade: item.quantidade,
      });
    }

    for (const p of pagamentosAssinatura) {
      transacoes.push({
        clienteId: p.assinatura.clienteId,
        data: p.pagoEm,
        tipo: "ASSINATURA",
        receitaCentavos: p.valorCentavos,
        comissaoCentavos: 0,
        custoDiretoCentavos: 0,
      });
    }

    const custos: CustoDiretoCliente[] = custosDiretos.map((c) => ({
      clienteId: c.clienteId as string,
      data: c.competenciaEm,
      valorCentavos: c.valorCentavos,
    }));

    const ltvPorCliente = calcularLtvPorCliente(transacoes, custos);
    const clientePorId = new Map(clientes.map((c) => [c.id, c]));
    const origemDoCliente = (id: string) => clientePorId.get(id)?.origemAquisicaoId ?? SEM_ORIGEM;

    const filtroOrigem = data.origemAquisicaoId || null;
    const passaFiltro = (clienteId: string) =>
      !filtroOrigem || origemDoCliente(clienteId) === filtroOrigem;

    const todos = [...ltvPorCliente.values()].filter((c) => passaFiltro(c.clienteId));
    const noPeriodo = (d: Date) => d.getTime() >= inicio.getTime() && d.getTime() < fimExclusivo.getTime();

    const novos = todos.filter((c) => noPeriodo(c.primeiraTransacao));
    const maturados = (lista: LtvCliente[]) =>
      lista.filter((c) => agora.getTime() - c.primeiraTransacao.getTime() >= JANELA_COMPARAVEL_DIAS * DIA_MS);

    // Atividade no período
    const transacoesPeriodo = transacoes.filter((t) => noPeriodo(t.data) && passaFiltro(t.clienteId));
    const ativosPeriodo = new Set(transacoesPeriodo.map((t) => t.clienteId));
    const novosIds = new Set(novos.map((c) => c.clienteId));
    const recorrentes = [...ativosPeriodo].filter((id) => !novosIds.has(id)).length;
    const receitaPeriodo = transacoesPeriodo.reduce((s, t) => s + t.receitaCentavos, 0);

    // CAC
    const investimentosFiltrados = filtroOrigem
      ? investimentos.filter((i) => i.origemAquisicaoId === filtroOrigem)
      : investimentos;
    const investimentoTotal =
      investimentosFiltrados.length > 0
        ? investimentosFiltrados.reduce((s, i) => s + i.valorCentavos, 0)
        : null;
    const cac = calcularCac({ investimentoCentavos: investimentoTotal, novosClientes: novos.length });

    const ltvMargemNovos = media(novos.map((c) => c.margemContribuicaoCentavos));
    const novosMaturados = maturados(novos);
    const ltvJanelaNovos = media(novosMaturados.map((c) => c.margemJanelaComparavelCentavos));

    // Cobertura de dados (transparência sobre margem)
    const receitaComparavel = transacoes.filter((t) => t.tipo !== "ASSINATURA" && passaFiltro(t.clienteId));
    const receitaTotalHist = receitaComparavel.reduce((s, t) => s + t.receitaCentavos, 0);
    const receitaComComissao = receitaComparavel
      .filter((t) => t.comissaoCentavos !== null)
      .reduce((s, t) => s + t.receitaCentavos, 0);
    const receitaComCusto = receitaComparavel
      .filter((t) => t.custoDiretoCentavos !== null)
      .reduce((s, t) => s + t.receitaCentavos, 0);

    // -----------------------------------------------------------------------
    // Por canal
    // -----------------------------------------------------------------------
    const canais = [...origens.map((o) => ({ id: o.id, nome: o.nome })), { id: SEM_ORIGEM, nome: "Origem desconhecida" }]
      .filter((canal) => !filtroOrigem || canal.id === filtroOrigem)
      .map((canal) => {
        const novosCanal = novos.filter((c) => origemDoCliente(c.clienteId) === canal.id);
        const invCanal = investimentos.filter((i) =>
          canal.id === SEM_ORIGEM ? false : i.origemAquisicaoId === canal.id,
        );
        const investimento = invCanal.length > 0 ? invCanal.reduce((s, i) => s + i.valorCentavos, 0) : null;
        const cacCanal = calcularCac({ investimentoCentavos: investimento, novosClientes: novosCanal.length });
        const ltvCanal = media(novosCanal.map((c) => c.margemContribuicaoCentavos));

        return {
          id: canal.id,
          nome: canal.nome,
          novosClientes: novosCanal.length,
          investimentoCentavos: investimento,
          cac: cacCanal,
          ltvMargemMedioCentavos: ltvCanal,
          relacao: calcularRelacaoLtvCac(ltvCanal, cacCanal),
        };
      })
      .filter((canal) => canal.novosClientes > 0 || canal.investimentoCentavos !== null);

    const investimentoSemCanalCentavos = filtroOrigem
      ? 0
      : investimentos.filter((i) => !i.origemAquisicaoId).reduce((s, i) => s + i.valorCentavos, 0);

    // Investimento por campanha (sem atribuição de clientes a campanhas, o CAC por campanha não é calculável).
    const campanhas = new Map<string, number>();

    for (const i of investimentosFiltrados) {
      if (i.campanha) {
        campanhas.set(i.campanha, (campanhas.get(i.campanha) ?? 0) + i.valorCentavos);
      }
    }

    // -----------------------------------------------------------------------
    // Evolução mensal (coortes por mês da primeira transação)
    // -----------------------------------------------------------------------
    const mesesMapa = new Map<
      string,
      { mes: string; novos: LtvCliente[]; investimento: number; temInvestimento: boolean; receita: number }
    >();
    const chaveMes = (d: Date) => dataSaoPaulo(d).slice(0, 7);

    for (let cursor = new Date(inicio); cursor < fimExclusivo; cursor = new Date(cursor.getTime() + 28 * DIA_MS)) {
      const k = chaveMes(cursor);
      if (!mesesMapa.has(k)) mesesMapa.set(k, { mes: k, novos: [], investimento: 0, temInvestimento: false, receita: 0 });
    }
    const ultimoMes = chaveMes(new Date(fimExclusivo.getTime() - 1));
    if (!mesesMapa.has(ultimoMes)) {
      mesesMapa.set(ultimoMes, { mes: ultimoMes, novos: [], investimento: 0, temInvestimento: false, receita: 0 });
    }

    for (const c of novos) mesesMapa.get(chaveMes(c.primeiraTransacao))?.novos.push(c);
    for (const i of investimentosFiltrados) {
      const m = mesesMapa.get(chaveMes(i.competenciaEm));
      if (m) {
        m.investimento += i.valorCentavos;
        m.temInvestimento = true;
      }
    }
    for (const t of transacoesPeriodo) {
      const m = mesesMapa.get(chaveMes(t.data));
      if (m) m.receita += t.receitaCentavos;
    }

    const evolucao = [...mesesMapa.values()]
      .sort((a, b) => a.mes.localeCompare(b.mes))
      .map((m) => {
        const cacMes = calcularCac({
          investimentoCentavos: m.temInvestimento ? m.investimento : null,
          novosClientes: m.novos.length,
        });
        const mat = maturados(m.novos);

        return {
          mes: m.mes,
          novosClientes: m.novos.length,
          receitaCentavos: m.receita,
          investimentoCentavos: m.temInvestimento ? m.investimento : null,
          cacCentavos: cacMes.disponivel ? cacMes.cacCentavos : null,
          ltvMargemMedioCentavos: media(m.novos.map((c) => c.margemContribuicaoCentavos)),
          ltvJanelaMedioCentavos: media(mat.map((c) => c.margemJanelaComparavelCentavos)),
          clientesMaturados: mat.length,
        };
      });

    // -----------------------------------------------------------------------
    // Ranking
    // -----------------------------------------------------------------------
    const ranking = [...todos]
      .sort((a, b) => b.margemContribuicaoCentavos - a.margemContribuicaoCentavos)
      .slice(0, 15)
      .map((c) => ({
        clienteId: c.clienteId,
        nome: clientePorId.get(c.clienteId)?.nome ?? "Cliente",
        receitaTotalCentavos: c.receitaTotalCentavos,
        receitaServicosCentavos: c.receitaServicosCentavos,
        receitaProdutosCentavos: c.receitaProdutosCentavos,
        receitaAssinaturasCentavos: c.receitaAssinaturasCentavos,
        comissoesCentavos: c.comissoesCentavos,
        custosDiretosCentavos: c.custosDiretosCentavos,
        margemContribuicaoCentavos: c.margemContribuicaoCentavos,
        margemParcial: c.margemParcial,
        quantidadeServicos: c.quantidadeServicos,
        quantidadeCompras: c.quantidadeCompras,
        ticketMedioCentavos: c.ticketMedioCentavos,
        frequenciaMediaDias: c.frequenciaMediaDias,
        primeiraTransacao: c.primeiraTransacao,
        ultimaTransacao: c.ultimaTransacao,
      }));

    const frequencias = todos.map((c) => c.frequenciaMediaDias).filter((f): f is number => f !== null);

    // Indicadores do período com as definições revisadas (visita = atendimento
    // concluído; margem com cobertura; LTV/CAC só com fontes coerentes).
    const transacoesFiltradas = transacoes.filter((t) => passaFiltro(t.clienteId));
    const custosFiltrados = custos.filter((c) => passaFiltro(c.clienteId));
    const indicadoresPeriodo = calcularIndicadoresPeriodo({
      transacoes: transacoesFiltradas,
      custosDiretos: custosFiltrados,
      inicio,
      fimExclusivo,
      referencia: agora,
      investimentoCentavos: investimentoTotal,
    });

    const canaisPeriodo = canais.map((canal) => {
      const doCanal = (id: string) => origemDoCliente(id) === canal.id;
      const r = calcularIndicadoresPeriodo({
        transacoes: transacoesFiltradas.filter((t) => doCanal(t.clienteId)),
        custosDiretos: custosFiltrados.filter((c) => doCanal(c.clienteId)),
        inicio,
        fimExclusivo,
        referencia: agora,
        investimentoCentavos: canal.investimentoCentavos,
      });

      return {
        id: canal.id,
        nome: canal.nome,
        novosClientes: r.novosNaBase,
        investimentoCentavos: canal.investimentoCentavos,
        cac: r.cac,
        ltvReceitaCentavos: r.ltvReceita.novosNoPeriodoCentavos,
        ltvMargemCentavos: r.margem.ltvMargemNovosCentavos,
        situacaoMargem: r.margem.situacao,
        relacao: r.relacaoLtvCac,
      };
    });

    return {
      periodo: { dataInicial: data.dataInicial, dataFinal: data.dataFinal },
      geradoEm: agora,
      populacao: {
        clientesComTransacao: todos.length,
        clientesCadastrados: filtroOrigem
          ? clientes.filter((c) => (c.origemAquisicaoId ?? SEM_ORIGEM) === filtroOrigem).length
          : clientes.length,
        novosClientes: novos.length,
        novosMaturados: novosMaturados.length,
        clientesAtivosPeriodo: ativosPeriodo.size,
        clientesRecorrentesPeriodo: recorrentes,
      },
      ltv: {
        receitaMedioGeralCentavos: media(todos.map((c) => c.receitaTotalCentavos)),
        margemMedioGeralCentavos: media(todos.map((c) => c.margemContribuicaoCentavos)),
        receitaMedioNovosCentavos: media(novos.map((c) => c.receitaTotalCentavos)),
        margemMedioNovosCentavos: ltvMargemNovos,
        margemJanelaNovosCentavos: ltvJanelaNovos,
        projetado: calcularLtvProjetado(todos, agora),
      },
      cac,
      relacaoLtvCac: calcularRelacaoLtvCac(ltvMargemNovos, cac),
      relacaoLtvCacJanela: calcularRelacaoLtvCac(ltvJanelaNovos, cac),
      ticketMedioPeriodoCentavos:
        transacoesPeriodo.length > 0 ? Math.round(receitaPeriodo / transacoesPeriodo.length) : null,
      receitaPeriodoCentavos: receitaPeriodo,
      frequenciaMediaDias:
        frequencias.length > 0 ? Math.round((frequencias.reduce((s, f) => s + f, 0) / frequencias.length) * 10) / 10 : null,
      cobertura: {
        receitaHistoricaCentavos: receitaTotalHist,
        percentualComComissaoApurada: receitaTotalHist > 0 ? Math.round((receitaComComissao / receitaTotalHist) * 1000) / 10 : null,
        percentualComCustoInformado: receitaTotalHist > 0 ? Math.round((receitaComCusto / receitaTotalHist) * 1000) / 10 : null,
      },
      canais,
      canaisPeriodo,
      indicadoresPeriodo,
      investimentoSemCanalCentavos,
      campanhas: [...campanhas.entries()]
        .map(([nome, valorCentavos]) => ({ nome, valorCentavos }))
        .sort((a, b) => b.valorCentavos - a.valorCentavos),
      evolucao,
      ranking,
      origens,
      janelaComparavelDias: JANELA_COMPARAVEL_DIAS,
    };
  });
