/// <reference types="node" />
/*
 * Visão gerencial de Comissões e repasses (evolução, distribuição, saldos e
 * resumo por beneficiário). Executar: node --test "src/lib/__tests__/*.test.ts"
 *
 * A entrada é a mesma dos indicadores oficiais; os testes conferem que a
 * visão gerencial fecha com eles (sem segundo cálculo).
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { calcularDistribuicao } from "../financeiro-calculo.ts";
import { calcularPeriodoRapido, obterLimitesConsultaUtc } from "../financeiro-periodo.ts";
import {
  type ApuracaoParaIndicadores,
  type AtendimentoParaIndicadores,
  type EntradaIndicadores,
  calcularIndicadoresFinanceiros,
} from "../financeiro-profissional.ts";
import {
  montarDistribuicao,
  montarEvolucao,
  montarResumoLancamentos,
  montarSaldosRepasse,
  profissionaisVisiveis,
} from "../financeiro-visao-geral.ts";

const ANA = { id: "p_ana", nome: "Ana", ativo: true };
const BRUNO = { id: "p_bruno", nome: "Bruno", ativo: true };
const CARLOS = { id: "p_carlos", nome: "Carlos", ativo: false };
const DAVI = { id: "p_davi", nome: "Davi", ativo: false };
const BARBEARIA = { id: "b_casa", nome: "Barbearia", tipo: "BARBEARIA" };
const SOCIO = { id: "b_socio", nome: "Sócio", tipo: "SOCIO" };

/** Instante em São Paulo (UTC−3, sem horário de verão desde 2019). */
const sp = (data: string, hora = "12:00") => new Date(`${data}T${hora}:00-03:00`);

let seq = 0;

function visita(
  p: Partial<AtendimentoParaIndicadores> & { profissionalId: string; data: Date },
): AtendimentoParaIndicadores {
  seq += 1;
  return {
    id: `ag_${seq}`,
    clienteId: `cli_${seq}`,
    servicoId: "srv_corte",
    servicoNome: "Corte",
    status: "CONCLUIDO",
    formaPagamento: "PIX",
    valorPagoCentavos: 10000,
    precoOriginalCentavos: 10000,
    precoTabelaCentavos: 10000,
    temApuracao: true,
    ...p,
  };
}

function apuracao(params: {
  profissional: { id: string; nome: string };
  base: number;
  comissaoBps: number;
  socioBps?: number;
  data: Date;
  tipoItem?: "SERVICO" | "PRODUTO";
  statusComissao?: "PENDENTE" | "PAGO" | "ESTORNADO";
  pendenteConfiguracao?: boolean;
}): ApuracaoParaIndicadores {
  if (params.pendenteConfiguracao) {
    return {
      profissionalId: params.profissional.id,
      tipoItem: params.tipoItem ?? "SERVICO",
      status: "PENDENTE_CONFIGURACAO",
      valorEfetivoCentavos: params.base,
      custoDiretoCentavos: 0,
      lancamentos: [],
      dataCompetencia: params.data,
    };
  }

  const r = calcularDistribuicao({
    baseCentavos: params.base,
    profissional: params.profissional,
    comissaoBps: params.comissaoBps,
    parcelas: params.socioBps
      ? [{ beneficiarioId: SOCIO.id, nome: SOCIO.nome, percentualBps: params.socioBps }]
      : [],
    restante: { beneficiarioId: BARBEARIA.id, nome: BARBEARIA.nome },
  });
  assert.ok(r.ok);

  return {
    profissionalId: params.profissional.id,
    tipoItem: params.tipoItem ?? "SERVICO",
    status: "APURADA",
    valorEfetivoCentavos: params.base,
    custoDiretoCentavos: 0,
    dataCompetencia: params.data,
    lancamentos: r.linhas
      .filter((l) => l.valorCentavos > 0)
      .map((l) => ({
        papel: l.papel,
        status:
          l.papel === "COMISSAO_PROFISSIONAL"
            ? (params.statusComissao ?? "PENDENTE")
            : l.beneficiarioId === BARBEARIA.id
              ? "RETIDO"
              : "PENDENTE",
        valorCentavos: l.valorCentavos,
        beneficiarioId: l.beneficiarioId,
        nomeBeneficiario: l.nome,
        tipoBeneficiario:
          l.beneficiarioId === BARBEARIA.id ? "BARBEARIA" : l.beneficiarioId ? "SOCIO" : null,
      })),
  };
}

function entrada(p: Partial<EntradaIndicadores>): EntradaIndicadores {
  return {
    profissionais: [ANA, BRUNO, CARLOS, DAVI],
    atendimentos: [],
    itensVenda: [],
    apuracoes: [],
    comissoesACompensar: [],
    repasses: [],
    pagamentosAssinatura: [],
    incluirNaoAtribuido: true,
    ...p,
  };
}

const DEZEMBRO = { dataInicial: "2026-12-01", dataFinal: "2026-12-31" };

/** Cenário de dezembro com serviços, extra, produto, assinatura e um inativo. */
function cenarioDezembro() {
  return entrada({
    atendimentos: [
      visita({ profissionalId: ANA.id, data: sp("2026-12-01", "09:00") }),
      // Visita com extra: Corte 100 + Barba (extra) 40 = 140 recebidos.
      visita({
        profissionalId: ANA.id,
        data: sp("2026-12-15"),
        valorPagoCentavos: 14000,
        itens: [
          {
            servicoId: "srv_corte",
            origem: "AGENDADO",
            nome: "Corte",
            valorOriginalCentavos: 10000,
            valorFinalCentavos: 10000,
            valorRecebidoCentavos: 10000,
            cobertoAssinatura: false,
          },
          {
            servicoId: "srv_barba",
            origem: "EXTRA",
            nome: "Barba",
            valorOriginalCentavos: 4000,
            valorFinalCentavos: 4000,
            valorRecebidoCentavos: 4000,
            cobertoAssinatura: false,
          },
        ],
      }),
      visita({
        profissionalId: BRUNO.id,
        data: sp("2026-12-31", "23:59"),
        valorPagoCentavos: 8000,
        precoOriginalCentavos: 8000,
      }),
      // Inativo com movimento no período.
      visita({
        profissionalId: CARLOS.id,
        data: sp("2026-12-10"),
        valorPagoCentavos: 5000,
        precoOriginalCentavos: 5000,
      }),
      // Cancelado: não é faturamento.
      visita({ profissionalId: BRUNO.id, data: sp("2026-12-11"), status: "CANCELADO_CLIENTE" }),
    ],
    itensVenda: [
      {
        id: "iv1",
        vendaId: "v1",
        profissionalId: BRUNO.id,
        clienteId: null,
        produtoId: "pom",
        nomeProduto: "Pomada",
        quantidade: 1,
        subtotalCentavos: 6000,
        descontoCentavos: 0,
        totalCentavos: 6000,
        statusVenda: "CONCLUIDA",
        data: sp("2026-12-20"),
      },
      {
        id: "iv2",
        vendaId: "v2",
        profissionalId: ANA.id,
        clienteId: null,
        produtoId: "pom",
        nomeProduto: "Pomada",
        quantidade: 1,
        subtotalCentavos: 6000,
        descontoCentavos: 0,
        totalCentavos: 6000,
        statusVenda: "ESTORNADA",
        data: sp("2026-12-21"),
      },
    ],
    apuracoes: [
      apuracao({
        profissional: ANA,
        base: 10000,
        comissaoBps: 4000,
        socioBps: 1000,
        data: sp("2026-12-01", "09:00"),
      }),
      apuracao({
        profissional: ANA,
        base: 10000,
        comissaoBps: 4000,
        data: sp("2026-12-15"),
        statusComissao: "PAGO",
      }),
      apuracao({ profissional: ANA, base: 4000, comissaoBps: 5000, data: sp("2026-12-15") }),
      apuracao({
        profissional: BRUNO,
        base: 8000,
        comissaoBps: 4000,
        data: sp("2026-12-31", "23:59"),
      }),
      apuracao({
        profissional: BRUNO,
        base: 6000,
        comissaoBps: 1000,
        tipoItem: "PRODUTO",
        data: sp("2026-12-20"),
      }),
      // Inativo: transação sem regra (sem definição financeira).
      apuracao({
        profissional: CARLOS,
        base: 5000,
        comissaoBps: 0,
        data: sp("2026-12-10"),
        pendenteConfiguracao: true,
      }),
    ],
    pagamentosAssinatura: [{ valorCentavos: 9900, data: sp("2026-12-05") }],
    comissoesACompensar: [{ profissionalId: ANA.id, valorCentavos: 1500 }],
    repasses: [{ profissionalId: BRUNO.id, valorCentavos: 2500 }],
  });
}

describe("evolução do período", () => {
  test("soma dos pontos = faturamento e comissões consolidados", () => {
    const e = cenarioDezembro();
    const r = calcularIndicadoresFinanceiros(e);
    const ev = montarEvolucao(e, DEZEMBRO);

    assert.equal(ev.granularidade, "dia");
    assert.equal(ev.pontos.length, 31);
    assert.deepEqual(ev.foraDoIntervalo, { faturamentoCentavos: 0, comissoesCentavos: 0 });
    assert.equal(
      ev.pontos.reduce((s, p) => s + p.faturamentoCentavos, 0),
      r.consolidado.receitaTotalCentavos,
    );
    assert.equal(
      ev.pontos.reduce((s, p) => s + p.comissoesCentavos, 0),
      r.consolidado.comissoesGeradasCentavos,
    );
  });

  test("23:59 de São Paulo fica no próprio dia (não vira o dia seguinte em UTC)", () => {
    const ev = montarEvolucao(cenarioDezembro(), DEZEMBRO);
    const ultimo = ev.pontos.at(-1);

    assert.equal(ultimo?.chave, "2026-12-31");
    assert.equal(ultimo?.faturamentoCentavos, 8000);
    assert.equal(ultimo?.comissoesCentavos, 3200);
    // 09:00 do dia 1º no primeiro ponto; assinatura de 05/12 no quinto.
    assert.equal(ev.pontos[0].faturamentoCentavos, 10000);
    assert.equal(ev.pontos[4].faturamentoCentavos, 9900);
  });

  test("lançamentos estornados não entram na evolução", () => {
    const e = entrada({
      apuracoes: [
        apuracao({
          profissional: ANA,
          base: 10000,
          comissaoBps: 4000,
          data: sp("2026-12-02"),
          statusComissao: "ESTORNADO",
        }),
      ],
    });
    const ev = montarEvolucao(e, DEZEMBRO);

    assert.equal(
      ev.pontos.reduce((s, p) => s + p.comissoesCentavos, 0),
      0,
    );
  });

  test("granularidade semanal e mensal em períodos longos; o primeiro grupo começa na data inicial", () => {
    const e = entrada({
      atendimentos: [visita({ profissionalId: ANA.id, data: sp("2026-03-04") })],
    });
    const semanal = montarEvolucao(e, { dataInicial: "2026-03-04", dataFinal: "2026-06-30" });
    const mensal = montarEvolucao(e, { dataInicial: "2026-01-15", dataFinal: "2026-12-31" });

    assert.equal(semanal.granularidade, "semana");
    assert.equal(semanal.pontos[0].chave, "2026-03-04");
    assert.equal(semanal.pontos[0].faturamentoCentavos, 10000);
    assert.equal(mensal.granularidade, "mes");
    assert.equal(mensal.pontos.length, 12);
    // jan (a partir de 15/01), fev, mar...: o atendimento de 04/03 está no 3º grupo.
    assert.equal(mensal.pontos[0].chave, "2026-01-15");
    assert.equal(mensal.pontos[2].chave, "2026-03-01");
    assert.equal(mensal.pontos[2].faturamentoCentavos, 10000);
  });

  test("período sem movimento: pontos zerados, sem erro", () => {
    const ev = montarEvolucao(entrada({}), calcularPeriodoRapido("ontem", "2026-12-20"));

    assert.equal(ev.pontos.length, 1);
    assert.equal(ev.pontos[0].faturamentoCentavos, 0);
  });

  test("registro fora do intervalo é exposto, não descartado em silêncio", () => {
    const e = entrada({
      atendimentos: [visita({ profissionalId: ANA.id, data: sp("2026-11-30", "23:59") })],
    });
    const ev = montarEvolucao(e, DEZEMBRO);

    assert.equal(ev.foraDoIntervalo.faturamentoCentavos, 10000);
  });

  test("limites oficiais: a consulta vai de 00:00 do 1º dia a 00:00 do dia seguinte ao último (São Paulo)", () => {
    const { inicio, fimExclusivo } = obterLimitesConsultaUtc(DEZEMBRO);

    assert.equal(inicio.toISOString(), "2026-12-01T03:00:00.000Z");
    assert.equal(fimExclusivo.toISOString(), "2027-01-01T03:00:00.000Z");
    assert.ok(sp("2026-12-31", "23:59") < fimExclusivo);
  });
});

describe("indicadores do cenário (reuso do cálculo oficial)", () => {
  const r = calcularIndicadoresFinanceiros(cenarioDezembro());
  const c = r.consolidado;

  test("faturamento por origem: principais, extras, produtos e assinaturas", () => {
    assert.equal(c.receitaServicosCentavos, 10000 + 14000 + 8000 + 5000);
    assert.equal(c.receitaExtrasCentavos, 4000);
    assert.equal(c.receitaProdutosCentavos, 6000); // venda estornada fora
    assert.equal(c.receitaNaoAtribuidaCentavos, 9900);
    assert.equal(c.receitaTotalCentavos, 37000 + 6000 + 9900);
    assert.equal(c.atendimentosRealizados, 4); // cancelado não conta
  });

  test("comissões geradas, pagas, pendentes e a compensar", () => {
    // Ana: 4000 + 4000 (paga) + 2000; Bruno: 3200 + 600.
    assert.equal(c.comissoesGeradasCentavos, 4000 + 4000 + 2000 + 3200 + 600);
    assert.equal(c.comissoesPagasCentavos, 4000);
    assert.equal(c.comissoesPendentesCentavos, 4000 + 2000 + 3200 + 600);
    assert.equal(c.comissoesACompensarCentavos, 1500);
  });

  test("barbearia, demais beneficiários e sem definição", () => {
    // Sócio 10% de 10000; o restante de cada apuração vai para a barbearia.
    assert.equal(c.participacaoDemaisCentavos, 1000);
    assert.equal(c.participacaoBarbeariaCentavos, 5000 + 6000 + 2000 + 4800 + 5400);
    assert.equal(c.valorSemDefinicaoCentavos, 5000);
  });

  test("conciliação: individuais = consolidado (receita, comissões e descontos)", () => {
    assert.equal(r.conciliacao.ok, true);
    const somaPart = (k: "participacaoBarbeariaCentavos" | "participacaoDemaisCentavos") =>
      r.profissionais.reduce(
        (s, p) =>
          s +
          (k === "participacaoBarbeariaCentavos"
            ? p.participacoes.barbeariaCentavos
            : p.participacoes.proprietarioEDemaisCentavos),
        0,
      );
    assert.equal(somaPart("participacaoBarbeariaCentavos"), c.participacaoBarbeariaCentavos);
    assert.equal(somaPart("participacaoDemaisCentavos"), c.participacaoDemaisCentavos);
    assert.equal(
      r.profissionais.reduce((s, p) => s + p.receita.extrasCentavos, 0),
      c.receitaExtrasCentavos,
    );
    assert.equal(
      r.profissionais.reduce((s, p) => s + p.pendencias.valorSemDefinicaoCentavos, 0),
      c.valorSemDefinicaoCentavos,
    );
  });

  test("repasse pago no período sem comissão gerada no período (pagamento de mês anterior)", () => {
    const bruno = r.profissionais.find((p) => p.profissional.id === BRUNO.id);
    assert.ok(bruno);
    // Caixa (pagoEm) e competência são grandezas diferentes: nenhuma é forçada a fechar com a outra.
    assert.equal(bruno.comissoes.repassesPagosNoPeriodoCentavos, 2500);
    assert.equal(bruno.comissoes.pagasCentavos, 0);
  });

  test("inativo com movimento aparece; inativo sem movimento não", () => {
    const visiveis = profissionaisVisiveis(r.profissionais).map((p) => p.profissional.id);
    assert.ok(visiveis.includes(CARLOS.id));
    assert.ok(!visiveis.includes(DAVI.id));
    assert.ok(visiveis.includes(ANA.id) && visiveis.includes(BRUNO.id));
  });

  test("inativo somente com valor a compensar também aparece", () => {
    const r2 = calcularIndicadoresFinanceiros(
      entrada({ comissoesACompensar: [{ profissionalId: DAVI.id, valorCentavos: 700 }] }),
    );
    assert.ok(profissionaisVisiveis(r2.profissionais).some((p) => p.profissional.id === DAVI.id));
  });
});

describe("distribuição dos valores", () => {
  test("fatias somam o total apurado; faturamento fora da apuração separado", () => {
    const c = calcularIndicadoresFinanceiros(cenarioDezembro()).consolidado;
    const d = montarDistribuicao({
      faturamentoCentavos: c.receitaTotalCentavos,
      comissoesCentavos: c.comissoesGeradasCentavos,
      barbeariaCentavos: c.participacaoBarbeariaCentavos,
      demaisCentavos: c.participacaoDemaisCentavos,
      semDefinicaoCentavos: c.valorSemDefinicaoCentavos,
    });

    // Apurado = base das apurações ativas: 10000+10000+4000+8000+6000+5000.
    assert.equal(d.totalApuradoCentavos, 43000);
    assert.equal(
      d.fatias.reduce((s, f) => s + f.valorCentavos, 0),
      d.totalApuradoCentavos,
    );
    assert.ok(Math.abs(d.fatias.reduce((s, f) => s + f.fracao, 0) - 1) < 1e-9);
    // Assinatura (9900) não passa pela apuração.
    assert.equal(d.foraDaApuracaoCentavos, 9900);
  });

  test("sem movimento: frações zeradas e nada fora da apuração", () => {
    const d = montarDistribuicao({
      faturamentoCentavos: 0,
      comissoesCentavos: 0,
      barbeariaCentavos: 0,
      demaisCentavos: 0,
      semDefinicaoCentavos: 0,
    });

    assert.equal(d.totalApuradoCentavos, 0);
    assert.ok(d.fatias.every((f) => f.fracao === 0));
    assert.equal(d.foraDaApuracaoCentavos, null);
  });

  test("diferença negativa não é exibida como valor fora da apuração", () => {
    const d = montarDistribuicao({
      faturamentoCentavos: 100,
      comissoesCentavos: 80,
      barbeariaCentavos: 40,
      demaisCentavos: 0,
      semDefinicaoCentavos: 0,
    });
    assert.equal(d.foraDaApuracaoCentavos, null);
  });
});

describe("saldos a repassar", () => {
  const nomes = new Map([
    [ANA.id, ANA.nome],
    [BRUNO.id, BRUNO.nome],
  ]);
  const benef = new Map([
    [BARBEARIA.id, { nome: BARBEARIA.nome, tipo: BARBEARIA.tipo }],
    [SOCIO.id, { nome: SOCIO.nome, tipo: SOCIO.tipo }],
  ]);

  test("líquido = pendente − a compensar; barbearia nunca aparece", () => {
    const saldos = montarSaldosRepasse({
      pendentes: [
        { profissionalId: ANA.id, beneficiarioId: null, valorCentavos: 6000, quantidade: 2 },
        { profissionalId: null, beneficiarioId: SOCIO.id, valorCentavos: 1000, quantidade: 1 },
        { profissionalId: null, beneficiarioId: BARBEARIA.id, valorCentavos: 9000, quantidade: 3 },
      ],
      aCompensar: [
        { profissionalId: ANA.id, beneficiarioId: null, valorCentavos: 1500 },
        { profissionalId: BRUNO.id, beneficiarioId: null, valorCentavos: 800 },
      ],
      nomesProfissionais: nomes,
      beneficiarios: benef,
    });

    assert.deepEqual(
      saldos.map((s) => [s.nome, s.pendenteCentavos, s.aCompensarCentavos, s.liquidoCentavos]),
      [
        ["Ana", 6000, 1500, 4500],
        ["Sócio", 1000, 0, 1000],
        ["Bruno", 0, 800, -800],
      ],
    );
  });
});

describe("resumo por beneficiário a partir de somas agrupadas", () => {
  test("situações separadas; estornado e a compensar fora do apurado", () => {
    const linhas = montarResumoLancamentos({
      grupos: [
        { profissionalId: ANA.id, beneficiarioId: null, status: "PENDENTE", valorCentavos: 3000 },
        { profissionalId: ANA.id, beneficiarioId: null, status: "PAGO", valorCentavos: 2000 },
        { profissionalId: ANA.id, beneficiarioId: null, status: "ESTORNADO", valorCentavos: 1500 },
        {
          profissionalId: null,
          beneficiarioId: BARBEARIA.id,
          status: "RETIDO",
          valorCentavos: 7000,
        },
      ],
      aCompensar: [{ profissionalId: ANA.id, beneficiarioId: null, valorCentavos: 1500 }],
      nomesProfissionais: new Map([[ANA.id, "Ana"]]),
      nomesBeneficiarios: new Map([[BARBEARIA.id, "Barbearia"]]),
    });

    assert.deepEqual(linhas[0], {
      chave: `B:${BARBEARIA.id}`,
      nome: "Barbearia",
      tipo: "BENEFICIARIO",
      apurado: 7000,
      pendente: 0,
      pago: 0,
      retido: 7000,
      estornado: 0,
      aCompensar: 0,
    });
    assert.deepEqual(linhas[1], {
      chave: `P:${ANA.id}`,
      nome: "Ana",
      tipo: "PROFISSIONAL",
      apurado: 5000,
      pendente: 3000,
      pago: 2000,
      retido: 0,
      estornado: 1500,
      aCompensar: 1500,
    });
  });
});
