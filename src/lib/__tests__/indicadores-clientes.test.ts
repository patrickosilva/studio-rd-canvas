/// <reference types="node" />
/*
 * Testes de LTV e CAC. Executar: node --test "src/lib/__tests__/*.test.ts"
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  DIA_MS,
  MINIMO_INATIVOS_PROJECAO,
  calcularCac,
  calcularLtvPorCliente,
  calcularLtvProjetado,
  calcularRelacaoLtvCac,
  type TransacaoCliente,
} from "../indicadores-clientes.ts";

const d = (iso: string) => new Date(`${iso}T15:00:00Z`);

describe("calcularLtvPorCliente", () => {
  const transacoes: TransacaoCliente[] = [
    { clienteId: "c1", data: d("2026-01-10"), tipo: "SERVICO", receitaCentavos: 5000, comissaoCentavos: 2000, custoDiretoCentavos: 300 },
    { clienteId: "c1", data: d("2026-01-10"), tipo: "PRODUTO", receitaCentavos: 4000, comissaoCentavos: 400, custoDiretoCentavos: 1500 },
    { clienteId: "c1", data: d("2026-02-09"), tipo: "SERVICO", receitaCentavos: 5000, comissaoCentavos: 2000, custoDiretoCentavos: 300 },
    { clienteId: "c1", data: d("2026-06-10"), tipo: "ASSINATURA", receitaCentavos: 9900, comissaoCentavos: 0, custoDiretoCentavos: 0 },
    { clienteId: "c2", data: d("2026-03-01"), tipo: "SERVICO", receitaCentavos: 6000, comissaoCentavos: null, custoDiretoCentavos: null },
  ];

  const ltv = calcularLtvPorCliente(transacoes, [{ clienteId: "c1", data: d("2026-01-10"), valorCentavos: 100 }]);

  test("receita por tipo, quantidade e ticket", () => {
    const c1 = ltv.get("c1")!;
    assert.equal(c1.receitaTotalCentavos, 23900);
    assert.equal(c1.receitaServicosCentavos, 10000);
    assert.equal(c1.receitaProdutosCentavos, 4000);
    assert.equal(c1.receitaAssinaturasCentavos, 9900);
    assert.equal(c1.quantidadeServicos, 2);
    assert.equal(c1.quantidadeCompras, 1);
    assert.equal(c1.ticketMedioCentavos, Math.round(23900 / 4));
  });

  test("margem desconta comissões e custos, sem duplicidade", () => {
    const c1 = ltv.get("c1")!;
    assert.equal(c1.comissoesCentavos, 4400);
    assert.equal(c1.custosDiretosCentavos, 2100 + 100);
    assert.equal(c1.margemContribuicaoCentavos, 23900 - 4400 - 2200);
    assert.equal(c1.margemParcial, false);
  });

  test("frequência considera dias distintos de visita", () => {
    assert.equal(ltv.get("c1")!.frequenciaMediaDias, 30);
    assert.equal(ltv.get("c2")!.frequenciaMediaDias, null);
  });

  test("janela comparável de 90 dias exclui transações posteriores", () => {
    const c1 = ltv.get("c1")!;
    assert.equal(c1.receitaJanelaComparavelCentavos, 14000);
    assert.equal(c1.margemJanelaComparavelCentavos, 14000 - 4400 - 2100 - 100);
  });

  test("transação sem apuração marca margem como parcial", () => {
    assert.equal(ltv.get("c2")!.margemParcial, true);
    assert.equal(ltv.get("c2")!.margemContribuicaoCentavos, 6000);
  });

  test("datas de primeira e última transação", () => {
    assert.equal(ltv.get("c1")!.primeiraTransacao.toISOString(), d("2026-01-10").toISOString());
    assert.equal(ltv.get("c1")!.ultimaTransacao.toISOString(), d("2026-06-10").toISOString());
  });
});

describe("calcularCac", () => {
  test("CAC = investimento / novos clientes", () => {
    const r = calcularCac({ investimentoCentavos: 100000, novosClientes: 8 });
    assert.equal(r.disponivel, true);
    if (r.disponivel) assert.equal(r.cacCentavos, 12500);
  });

  test("sem novos clientes: indisponível (sem divisão por zero)", () => {
    const r = calcularCac({ investimentoCentavos: 50000, novosClientes: 0 });
    assert.equal(r.disponivel, false);
  });

  test("ausência de registro é diferente de investimento zero", () => {
    const semRegistro = calcularCac({ investimentoCentavos: null, novosClientes: 5 });
    assert.equal(semRegistro.disponivel, false);

    const zero = calcularCac({ investimentoCentavos: 0, novosClientes: 5 });
    assert.equal(zero.disponivel, true);
    if (zero.disponivel) assert.equal(zero.cacCentavos, 0);
  });
});

describe("relação LTV/CAC", () => {
  test("calcula com duas casas", () => {
    const cac = calcularCac({ investimentoCentavos: 30000, novosClientes: 3 });
    const r = calcularRelacaoLtvCac(25000, cac);
    assert.deepEqual(r, { disponivel: true, relacao: 2.5 });
  });

  test("indisponível sem CAC ou com CAC zero", () => {
    assert.equal(calcularRelacaoLtvCac(25000, calcularCac({ investimentoCentavos: null, novosClientes: 3 })).disponivel, false);
    assert.equal(calcularRelacaoLtvCac(25000, calcularCac({ investimentoCentavos: 0, novosClientes: 3 })).disponivel, false);
    assert.equal(calcularRelacaoLtvCac(null, calcularCac({ investimentoCentavos: 100, novosClientes: 3 })).disponivel, false);
  });
});

describe("LTV projetado", () => {
  const agora = d("2026-12-01");

  test("indisponível com poucos clientes inativos", () => {
    const ltv = calcularLtvPorCliente([
      { clienteId: "a", data: d("2026-01-01"), tipo: "SERVICO", receitaCentavos: 5000, comissaoCentavos: 2000, custoDiretoCentavos: 0 },
    ]);
    const r = calcularLtvProjetado([...ltv.values()], agora);
    assert.equal(r.disponivel, false);
  });

  test("calcula com base suficiente", () => {
    const transacoes: TransacaoCliente[] = [];
    for (let i = 0; i < MINIMO_INATIVOS_PROJECAO; i++) {
      const inicio = d("2026-01-01").getTime();
      for (let m = 0; m < 3; m++) {
        transacoes.push({
          clienteId: `c${i}`,
          data: new Date(inicio + m * 30 * DIA_MS),
          tipo: "SERVICO",
          receitaCentavos: 5000,
          comissaoCentavos: 2000,
          custoDiretoCentavos: 0,
        });
      }
    }
    const ltv = calcularLtvPorCliente(transacoes);
    const r = calcularLtvProjetado([...ltv.values()], agora);
    assert.equal(r.disponivel, true);
    if (r.disponivel) {
      assert.equal(r.clientesInativosBase, MINIMO_INATIVOS_PROJECAO);
      assert.equal(r.tempoVidaMedioMeses, 3);
      assert.equal(r.margemMensalMediaCentavos, 3000);
      assert.equal(r.ltvProjetadoCentavos, 9000);
    }
  });
});
