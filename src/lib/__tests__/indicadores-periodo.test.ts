/// <reference types="node" />
/*
 * Indicadores do período (LTV/CAC revisados). Executar: node --test "src/lib/__tests__/*.test.ts"
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { calcularIndicadoresPeriodo, type TransacaoCliente } from "../indicadores-clientes.ts";

const d = (iso: string) => new Date(`${iso}T15:00:00Z`);
const inicio = new Date("2026-03-01T03:00:00Z"); // 01/03 00:00 em São Paulo
const fimExclusivo = new Date("2026-04-01T03:00:00Z");

function servico(
  cliente: string,
  visita: string,
  dia: string,
  receita: number,
  comissao: number | null,
  custo: number | null,
): TransacaoCliente {
  return {
    clienteId: cliente,
    data: d(dia),
    tipo: "SERVICO",
    visitaId: visita,
    receitaCentavos: receita,
    comissaoCentavos: comissao,
    custoDiretoCentavos: custo,
  };
}

describe("exemplo de validação do período", () => {
  // A: duas visitas (50 + 70); B: uma visita (80). Custos conhecidos totais: 80.
  const transacoes = [
    servico("A", "v1", "2026-03-05", 5000, 2000, 500),
    servico("A", "v2", "2026-03-20", 7000, 2800, 700),
    servico("B", "v3", "2026-03-10", 8000, 2000, 0),
  ];
  const r = calcularIndicadoresPeriodo({
    transacoes,
    inicio,
    fimExclusivo,
    referencia: new Date("2026-03-31T20:00:00Z"),
    investimentoCentavos: 6000,
  });

  test("receita, novos, visitas e retorno", () => {
    assert.equal(r.receitaPeriodoCentavos, 20000);
    assert.equal(r.novosNaBase, 2);
    assert.equal(r.visitas, 3);
    assert.equal(r.novosQueRetornaram, 1);
    assert.equal(r.taxaRetornoNovos, 0.5);
    assert.equal(r.clientesComDuasOuMaisVisitas, 1);
    assert.equal(r.clientesAntigosRetornaram, 0);
  });

  test("LTV receita 100, ticket 66,67, CAC 30", () => {
    assert.equal(r.ltvReceita.novosNoPeriodoCentavos, 10000);
    assert.equal(r.ticketMedioVisitaCentavos, 6667);
    assert.equal(r.cac.disponivel, true);
    if (r.cac.disponivel) assert.equal(r.cac.cacCentavos, 3000);
  });

  test("custos 80, margem 120, LTV margem 60, LTV/CAC 2,0", () => {
    assert.equal(r.margem.custosConhecidosCentavos, 8000);
    assert.equal(r.margem.margemNovosCentavos, 12000);
    assert.equal(r.margem.situacao, "COMPLETA");
    assert.equal(r.margem.ltvMargemNovosCentavos, 6000);
    assert.deepEqual(r.relacaoLtvCac, { disponivel: true, relacao: 2 });
  });

  test("frequência em dias de São Paulo", () => {
    assert.equal(r.frequenciaMediaDias, 15);
  });

  test("LTV 90 dias exige coorte completa", () => {
    assert.equal(r.ltv90.coorteCompleta, false);
    assert.equal(r.relacaoLtv90Cac.disponivel, false);
  });
});

describe("visita = atendimento concluído", () => {
  test("três serviços do mesmo atendimento contam 1 visita", () => {
    const r = calcularIndicadoresPeriodo({
      transacoes: [servico("A", "v1", "2026-03-05", 9000, 3250, 0)],
      inicio,
      fimExclusivo,
      referencia: d("2026-03-31"),
      investimentoCentavos: null,
    });
    assert.equal(r.visitas, 1);
    assert.equal(r.ticketMedioVisitaCentavos, 9000);
  });

  test("produto e assinatura não são visitas", () => {
    const r = calcularIndicadoresPeriodo({
      transacoes: [
        servico("A", "v1", "2026-03-05", 5000, 2000, 0),
        {
          clienteId: "A",
          data: d("2026-03-05"),
          tipo: "PRODUTO",
          receitaCentavos: 3000,
          comissaoCentavos: 300,
          custoDiretoCentavos: 1000,
        },
        {
          clienteId: "A",
          data: d("2026-03-06"),
          tipo: "ASSINATURA",
          receitaCentavos: 9900,
          comissaoCentavos: 0,
          custoDiretoCentavos: 0,
        },
      ],
      inicio,
      fimExclusivo,
      referencia: d("2026-03-31"),
      investimentoCentavos: null,
    });
    assert.equal(r.visitas, 1);
    assert.equal(r.ticketMedioVisitaCentavos, 5000);
    assert.equal(r.receitaPeriodoCentavos, 17900);
  });
});

describe("margem, ausência de dados e clientes antigos", () => {
  test("custo desconhecido torna a margem parcial e bloqueia LTV/CAC", () => {
    const r = calcularIndicadoresPeriodo({
      transacoes: [
        servico("A", "v1", "2026-03-05", 5000, 2000, null),
        servico("B", "v2", "2026-03-06", 5000, 2000, 0),
      ],
      inicio,
      fimExclusivo,
      referencia: d("2026-03-31"),
      investimentoCentavos: 6000,
    });
    assert.equal(r.margem.situacao, "PARCIAL");
    assert.equal(r.margem.coberturaPercentual, 50);
    assert.equal(r.relacaoLtvCac.disponivel, false);
  });

  test("sem nenhum custo conhecido: margem indisponível", () => {
    const r = calcularIndicadoresPeriodo({
      transacoes: [servico("A", "v1", "2026-03-05", 5000, null, null)],
      inicio,
      fimExclusivo,
      referencia: d("2026-03-31"),
      investimentoCentavos: null,
    });
    assert.equal(r.margem.situacao, "INDISPONIVEL");
    assert.equal(r.margem.ltvMargemNovosCentavos, null);
  });

  test("sem investimento registrado o CAC é indisponível (não zero)", () => {
    const r = calcularIndicadoresPeriodo({
      transacoes: [servico("A", "v1", "2026-03-05", 5000, 2000, 0)],
      inicio,
      fimExclusivo,
      referencia: d("2026-03-31"),
      investimentoCentavos: null,
    });
    assert.equal(r.cac.disponivel, false);
  });

  test("cliente com primeira transação anterior conta como antigo que retornou", () => {
    const r = calcularIndicadoresPeriodo({
      transacoes: [
        servico("A", "v0", "2026-01-05", 5000, 2000, 0),
        servico("A", "v1", "2026-03-05", 5000, 2000, 0),
      ],
      inicio,
      fimExclusivo,
      referencia: d("2026-03-31"),
      investimentoCentavos: 1000,
    });
    assert.equal(r.novosNaBase, 0);
    assert.equal(r.clientesAntigosRetornaram, 1);
    assert.equal(r.clientesUnicos, 1);
    assert.equal(r.cac.disponivel, false);
    assert.equal(r.taxaRetornoNovos, null);
  });

  test("LTV receita acumulado inclui transações posteriores ao período até a referência", () => {
    const r = calcularIndicadoresPeriodo({
      transacoes: [
        servico("A", "v1", "2026-03-05", 5000, 2000, 0),
        servico("A", "v2", "2026-04-10", 6000, 2000, 0),
      ],
      inicio,
      fimExclusivo,
      referencia: d("2026-06-30"),
      investimentoCentavos: null,
    });
    assert.equal(r.ltvReceita.novosNoPeriodoCentavos, 5000);
    assert.equal(r.ltvReceita.novosAcumuladoCentavos, 11000);
    assert.equal(r.ltv90.coorteCompleta, true);
  });

  test("receita estimada é separada", () => {
    const t = servico("A", "v1", "2026-03-05", 5000, 2000, 0);
    const r = calcularIndicadoresPeriodo({
      transacoes: [{ ...t, receitaEstimada: true }],
      inicio,
      fimExclusivo,
      referencia: d("2026-03-31"),
      investimentoCentavos: null,
    });
    assert.equal(r.receitaEstimadaPeriodoCentavos, 5000);
  });
});
