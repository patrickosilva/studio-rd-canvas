/// <reference types="node" />
/*
 * Testes das regras de comissão e distribuição financeira.
 * Executar: node --test "src/lib/__tests__/*.test.ts"
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  BPS_TOTAL,
  alocarDescontoEntreItens,
  bpsValido,
  calcularDistribuicao,
  calcularItensVenda,
  calcularValoresAtendimento,
  formatarBps,
  percentualTextoParaBps,
  ratearPorPesos,
  resolverRegraComissao,
  validarRegraDistribuicao,
} from "../financeiro-calculo.ts";

const soma = (valores: number[]) => valores.reduce((a, b) => a + b, 0);

describe("percentuais", () => {
  test("converte texto em basis points", () => {
    assert.equal(percentualTextoParaBps("40"), 4000);
    assert.equal(percentualTextoParaBps("40,5"), 4050);
    assert.equal(percentualTextoParaBps("12.25"), 1225);
    assert.equal(percentualTextoParaBps("7,5%"), 750);
    assert.equal(percentualTextoParaBps("0"), 0);
    assert.equal(percentualTextoParaBps("100"), 10000);
  });

  test("rejeita negativos, acima de 100% e mais de 2 casas", () => {
    assert.equal(percentualTextoParaBps("-1"), null);
    assert.equal(percentualTextoParaBps("100,01"), null);
    assert.equal(percentualTextoParaBps("150"), null);
    assert.equal(percentualTextoParaBps("10,123"), null);
    assert.equal(percentualTextoParaBps("abc"), null);
    assert.equal(percentualTextoParaBps(""), null);
  });

  test("valida bps", () => {
    assert.equal(bpsValido(0), true);
    assert.equal(bpsValido(10000), true);
    assert.equal(bpsValido(-1), false);
    assert.equal(bpsValido(10001), false);
    assert.equal(bpsValido(12.5), false);
    assert.equal(bpsValido("10"), false);
  });

  test("formata bps", () => {
    assert.equal(formatarBps(4000), "40%");
    assert.equal(formatarBps(4050), "40,5%");
    assert.equal(formatarBps(1225), "12,25%");
    assert.equal(formatarBps(5), "0,05%");
  });
});

describe("rateio exato", () => {
  test("soma sempre igual ao total", () => {
    for (const total of [0, 1, 2, 3, 99, 100, 101, 1000, 3333, 9999, 12345]) {
      for (const pesos of [[1, 1, 1], [3333, 3333, 3334], [4000, 3500, 2000, 500], [1, 0, 2], [7]]) {
        const partes = ratearPorPesos(total, pesos);
        assert.equal(soma(partes), total, `${total} ${pesos}`);
        partes.forEach((parte, i) => {
          const exato = (total * pesos[i]) / soma(pesos);
          assert.ok(Math.abs(parte - exato) < 1, `parte ${i} fora de 1 centavo`);
        });
      }
    }
  });

  test("peso zero nunca recebe centavo", () => {
    assert.deepEqual(ratearPorPesos(1, [5000, 0, 5000]), [1, 0, 0]);
  });

  test("todos os pesos zero geram zeros", () => {
    assert.deepEqual(ratearPorPesos(500, [0, 0]), [0, 0]);
  });

  test("rejeita valores fracionários", () => {
    assert.throws(() => ratearPorPesos(10.5, [1]));
    assert.throws(() => ratearPorPesos(10, [0.5]));
    assert.throws(() => ratearPorPesos(-1, [1]));
  });
});

describe("resolverRegraComissao", () => {
  const regras = [
    { id: "padraoServ", tipoItem: "SERVICO" as const, servicoId: null, produtoId: null, percentualBps: 4000 },
    { id: "corte", tipoItem: "SERVICO" as const, servicoId: "corte", produtoId: null, percentualBps: 4500 },
    { id: "padraoProd", tipoItem: "PRODUTO" as const, servicoId: null, produtoId: null, percentualBps: 1500 },
  ];

  test("específica prevalece sobre padrão", () => {
    const r = resolverRegraComissao(regras, { tipoItem: "SERVICO", servicoId: "corte" });
    assert.equal(r?.regra.id, "corte");
    assert.equal(r?.especifica, true);
  });

  test("usa padrão quando não há específica", () => {
    const r = resolverRegraComissao(regras, { tipoItem: "SERVICO", servicoId: "barba" });
    assert.equal(r?.regra.id, "padraoServ");
    assert.equal(r?.especifica, false);
    assert.equal(resolverRegraComissao(regras, { tipoItem: "PRODUTO", produtoId: "pomada" })?.regra.id, "padraoProd");
  });

  test("ausência de regra retorna null (sem inventar percentual)", () => {
    assert.equal(resolverRegraComissao(regras.slice(0, 2), { tipoItem: "PRODUTO", produtoId: "x" }), null);
    assert.equal(resolverRegraComissao([], { tipoItem: "SERVICO", servicoId: "x" }), null);
  });
});

describe("regra de distribuição", () => {
  test("exige destinação do restante", () => {
    const v = validarRegraDistribuicao([{ beneficiarioId: "dono", percentualBps: 2000 }], null);
    assert.equal(v.valida, false);
    assert.equal(v.completa, false);
  });

  test("rejeita soma acima de 100% e duplicidade", () => {
    assert.equal(
      validarRegraDistribuicao(
        [
          { beneficiarioId: "a", percentualBps: 6000 },
          { beneficiarioId: "b", percentualBps: 5000 },
        ],
        "barbearia",
      ).valida,
      false,
    );
    assert.equal(
      validarRegraDistribuicao(
        [
          { beneficiarioId: "a", percentualBps: 100 },
          { beneficiarioId: "a", percentualBps: 100 },
        ],
        "barbearia",
      ).valida,
      false,
    );
  });

  test("informa comissão máxima comportada", () => {
    const v = validarRegraDistribuicao(
      [
        { beneficiarioId: "dono", percentualBps: 2000 },
        { beneficiarioId: "adm", percentualBps: 500 },
      ],
      "barbearia",
    );
    assert.equal(v.completa, true);
    assert.equal(v.percentualParcelasBps, 2500);
    assert.equal(v.comissaoMaximaComportadaBps, 7500);
  });
});

describe("calcularDistribuicao", () => {
  const base = {
    profissional: { id: "p1", nome: "Funcionário A" },
    parcelas: [
      { beneficiarioId: "dono", nome: "Proprietário", percentualBps: 2000 },
      { beneficiarioId: "adm", nome: "Administrador", percentualBps: 500 },
    ],
    restante: { beneficiarioId: "barbearia", nome: "Barbearia" },
  };

  test("exemplo do enunciado: R$ 100,00 com 40/20/5 e restante 35%", () => {
    const r = calcularDistribuicao({ ...base, baseCentavos: 10000, comissaoBps: 4000 });
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.deepEqual(
      r.linhas.map((l) => [l.papel, l.nome, l.percentualBps, l.valorCentavos]),
      [
        ["COMISSAO_PROFISSIONAL", "Funcionário A", 4000, 4000],
        ["PARTICIPACAO", "Proprietário", 2000, 2000],
        ["PARTICIPACAO", "Administrador", 500, 500],
        ["RESTANTE", "Barbearia", 3500, 3500],
      ],
    );
    assert.equal(r.percentualRestanteBps, 3500);
  });

  test("soma exata com valores que geram dízima", () => {
    for (const valor of [1, 7, 333, 3333, 4999, 10001, 15790]) {
      const r = calcularDistribuicao({ ...base, baseCentavos: valor, comissaoBps: 3333 });
      assert.equal(r.ok, true);
      if (r.ok) assert.equal(soma(r.linhas.map((l) => l.valorCentavos)), valor);
    }
  });

  test("bloqueia quando comissão + parcelas passam de 100%", () => {
    const r = calcularDistribuicao({ ...base, baseCentavos: 10000, comissaoBps: 8000 });
    assert.equal(r.ok, false);
  });

  test("base zero (assinatura) gera linhas zeradas", () => {
    const r = calcularDistribuicao({ ...base, baseCentavos: 0, comissaoBps: 4000 });
    assert.equal(r.ok, true);
    if (r.ok) assert.ok(r.linhas.every((l) => l.valorCentavos === 0));
  });

  test("percentuais somam 100%", () => {
    const r = calcularDistribuicao({ ...base, baseCentavos: 5000, comissaoBps: 5000 });
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(soma(r.linhas.map((l) => l.percentualBps)), BPS_TOTAL);
  });
});

describe("valores das transações", () => {
  test("atendimento com cupom", () => {
    assert.deepEqual(calcularValoresAtendimento({ precoOriginalCentavos: 5000, valorPagoCentavos: 4000 }), {
      valorOriginalCentavos: 5000,
      descontoCentavos: 1000,
      valorEfetivoCentavos: 4000,
      baseCalculoCentavos: 4000,
    });
  });

  test("atendimento por assinatura tem base zero", () => {
    const v = calcularValoresAtendimento({ precoOriginalCentavos: 5000, valorPagoCentavos: 0 });
    assert.equal(v.baseCalculoCentavos, 0);
    assert.equal(v.descontoCentavos, 5000);
  });

  test("valor recebido acima do preço não gera desconto negativo", () => {
    const v = calcularValoresAtendimento({ precoOriginalCentavos: 5000, valorPagoCentavos: 6000 });
    assert.equal(v.descontoCentavos, 0);
    assert.equal(v.valorOriginalCentavos, 6000);
  });

  test("venda com múltiplos itens distribui desconto exatamente", () => {
    const r = calcularItensVenda(
      [
        { quantidade: 2, precoUnitarioCentavos: 3990 },
        { quantidade: 1, precoUnitarioCentavos: 2500 },
        { quantidade: 3, precoUnitarioCentavos: 1000 },
      ],
      1001,
    );
    assert.equal(r.subtotalCentavos, 7980 + 2500 + 3000);
    assert.equal(soma(r.itens.map((i) => i.descontoCentavos)), 1001);
    assert.equal(r.totalCentavos, r.subtotalCentavos - 1001);
    assert.equal(soma(r.itens.map((i) => i.totalCentavos)), r.totalCentavos);
    assert.ok(r.itens.every((i) => i.totalCentavos >= 0));
  });

  test("rejeita desconto maior que subtotal e quantidades inválidas", () => {
    assert.throws(() => alocarDescontoEntreItens([100], 101));
    assert.throws(() => calcularItensVenda([{ quantidade: 0, precoUnitarioCentavos: 100 }], 0));
    assert.throws(() => calcularItensVenda([{ quantidade: 1.5, precoUnitarioCentavos: 100 }], 0));
  });
});
