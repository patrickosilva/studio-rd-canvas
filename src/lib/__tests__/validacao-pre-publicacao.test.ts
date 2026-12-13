/// <reference types="node" />
/*
 * Validação de pré-publicação: horário preservado no mesmo minuto, rateio
 * entre serviços (ajuste geral x correção do principal) e indicadores com
 * dados sintéticos. Executar: node --test "src/lib/__tests__/*.test.ts"
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { preservarInstanteNoMesmoMinuto } from "../financeiro-calculo.ts";
import { calcularIndicadoresPeriodo, type TransacaoCliente } from "../indicadores-clientes.ts";
import { ErroRealocacaoRecebimento, realocarRecebimentoItens } from "../itens-atendimento.ts";

describe("Horário enviado em minutos", () => {
  const gravado = new Date("2026-12-10T13:05:44.524Z");

  test("mesmo minuto preserva o instante gravado (segundos e ms)", () => {
    const informado = new Date("2026-12-10T13:05:00.000Z");
    assert.equal(preservarInstanteNoMesmoMinuto(informado, gravado), gravado);
  });

  test("minuto diferente usa o horário informado", () => {
    const informado = new Date("2026-12-10T13:06:00.000Z");
    assert.equal(preservarInstanteNoMesmoMinuto(informado, gravado), informado);
  });

  test("deslocamento de fuso (3h) não é tratado como o mesmo horário", () => {
    const informado = new Date("2026-12-10T16:05:00.000Z");
    assert.equal(preservarInstanteNoMesmoMinuto(informado, gravado), informado);
  });
});

type Item = Parameters<typeof realocarRecebimentoItens>[0][number];

const principal = (valor: number, recebido: number | null = null, coberto = false): Item => ({
  origem: "AGENDADO",
  valorFinalCentavos: valor,
  cobertoAssinatura: coberto,
  incluidoAposConclusao: false,
  valorRecebidoCentavos: recebido,
});
const extra = (valor: number, recebido: number | null = null, aposConclusao = false): Item => ({
  origem: "EXTRA",
  valorFinalCentavos: valor,
  cobertoAssinatura: false,
  incluidoAposConclusao: aposConclusao,
  valorRecebidoCentavos: recebido,
});

describe("Rateio do recebido entre os serviços", () => {
  test("ajuste geral rateia a diferença entre os itens do pagamento principal", () => {
    // 50 + 15 + 25 = 90 recebidos; o total passa a 81 (10% a menos em todos).
    const itens = [principal(5000, 5000), extra(1500, 1500), extra(2500, 2500)];
    assert.deepEqual(realocarRecebimentoItens(itens, 8100, "AJUSTE_GERAL"), [4500, 1350, 2250]);
  });

  test("ajuste geral nunca altera extra pago após a conclusão", () => {
    // Principal 50 pago na conclusão + barba 15 paga depois; total corrigido para 60.
    const itens = [principal(5000, 5000), extra(1500, 1500, true)];
    assert.deepEqual(realocarRecebimentoItens(itens, 6000, "AJUSTE_GERAL"), [4500, 1500]);
  });

  test("correção do principal mantém o recebido de todos os extras", () => {
    // Corte 50 corrigido para limpeza (o principal absorve; extras intactos).
    const itens = [principal(2500, 5000), extra(1500, 1500), extra(2500, 2500)];
    assert.deepEqual(
      realocarRecebimentoItens(itens, 9000, "CORRECAO_PRINCIPAL"),
      [5000, 1500, 2500],
    );
    assert.deepEqual(
      realocarRecebimentoItens(itens, 6500, "CORRECAO_PRINCIPAL"),
      [2500, 1500, 2500],
    );
  });

  test("total menor que os valores preservados é recusado (nada é inventado)", () => {
    const itens = [principal(5000, 5000), extra(1500, 1500, true)];
    assert.throws(
      () => realocarRecebimentoItens(itens, 1000, "AJUSTE_GERAL"),
      ErroRealocacaoRecebimento,
    );
  });

  test("assinatura: principal coberto fica em zero; diferença sem serviço pago é recusada", () => {
    const itens = [principal(5000, 0, true), extra(1500, 1500), extra(2500, 2500)];
    assert.deepEqual(realocarRecebimentoItens(itens, 4000, "CORRECAO_PRINCIPAL"), [0, 1500, 2500]);
    assert.deepEqual(realocarRecebimentoItens(itens, 3200, "AJUSTE_GERAL"), [0, 1200, 2000]);
    assert.throws(
      () => realocarRecebimentoItens([principal(5000, 0, true)], 500, "CORRECAO_PRINCIPAL"),
      ErroRealocacaoRecebimento,
    );
  });

  test("a soma alocada é sempre o total da visita", () => {
    const itens = [
      principal(3333, 3333),
      extra(3333, 3333),
      extra(3334, 3334),
      extra(900, 900, true),
    ];
    for (const total of [900, 1001, 7777, 10900, 12345]) {
      const r = realocarRecebimentoItens(itens, total, "AJUSTE_GERAL");
      assert.equal(
        r.reduce((s, v) => s + v, 0),
        total,
      );
      assert.equal(r[3], 900);
    }
  });
});

describe("Indicadores com dados sintéticos (janeiro/2026, horário de São Paulo)", () => {
  const inicio = new Date("2026-01-01T03:00:00Z");
  const fimExclusivo = new Date("2026-02-01T03:00:00Z");

  const servico = (
    cliente: string,
    visita: string,
    iso: string,
    receita: number,
    comissao: number | null = 0,
    custo: number | null = 0,
  ): TransacaoCliente => ({
    clienteId: cliente,
    data: new Date(iso),
    tipo: "SERVICO",
    visitaId: visita,
    receitaCentavos: receita,
    comissaoCentavos: comissao,
    custoDiretoCentavos: custo,
  });

  // A: cliente antigo (out/2025) que voltou 2x em janeiro.
  // B: novo; 2 visitas, a 2ª em 25/01 02:30Z = 24/01 23:30 em São Paulo.
  // C: novo; visita em 31/01 23:30 SP (01/02 02:30Z) ainda conta em janeiro.
  // D: visita em 01/02 00:30 SP: fora do período.
  const base: TransacaoCliente[] = [
    servico("A", "a0", "2025-10-10T15:00:00Z", 5000, 2000, 0),
    servico("A", "a1", "2026-01-05T15:00:00Z", 5000, 2000, 0),
    // Uma visita com dois serviços pode chegar como duas transações:
    // continua sendo 1 visita.
    servico("A", "a1", "2026-01-05T15:00:00Z", 1500, 750, 0),
    servico("A", "a2", "2026-01-20T15:00:00Z", 5000, 2000, 0),
    servico("B", "b1", "2026-01-10T15:00:00Z", 6000, 2400, 500),
    servico("B", "b2", "2026-01-25T02:30:00Z", 4000, 1600, 500),
    servico("C", "c1", "2026-02-01T02:30:00Z", 5000, 2000, 1000),
    servico("D", "d1", "2026-02-01T03:30:00Z", 5000, 2000, 0),
  ];

  const calcular = (
    transacoes: TransacaoCliente[],
    investimento: number | null,
    referencia: string,
  ) =>
    calcularIndicadoresPeriodo({
      transacoes,
      inicio,
      fimExclusivo,
      referencia: new Date(referencia),
      investimentoCentavos: investimento,
    });

  test("base, retorno, visitas, ticket e frequência", () => {
    const r = calcular(base, 9000, "2026-06-01T12:00:00Z");
    assert.equal(r.clientesUnicos, 3);
    assert.equal(r.novosNaBase, 2); // B e C
    assert.equal(r.clientesAntigosRetornaram, 1); // A
    assert.equal(r.visitas, 5); // a1 (2 serviços), a2, b1, b2, c1
    assert.equal(r.clientesComDuasOuMaisVisitas, 2); // A e B
    assert.equal(r.novosQueRetornaram, 1); // B
    assert.equal(r.taxaRetornoNovos, 0.5);
    assert.equal(r.receitaServicosPeriodoCentavos, 26500);
    assert.equal(r.ticketMedioVisitaCentavos, 5300); // 265,00 / 5 visitas
    // A: 05→20 = 15 dias; B: 10→24 (dia de São Paulo) = 14 dias → 14,5.
    assert.equal(r.frequenciaMediaDias, 14.5);
  });

  test("LTV de receita, margem completa, CAC e LTV/CAC", () => {
    const r = calcular(base, 9000, "2026-06-01T12:00:00Z");
    assert.equal(r.ltvReceita.novosNoPeriodoCentavos, 7500); // (100 + 50) / 2
    assert.equal(r.margem.situacao, "COMPLETA");
    assert.equal(r.margem.custosConhecidosCentavos, 8000); // 24+5+16+5+20+10
    assert.equal(r.margem.ltvMargemNovosCentavos, 3500); // (150 - 80) / 2
    assert.deepEqual(r.cac, {
      disponivel: true,
      cacCentavos: 4500,
      investimentoCentavos: 9000,
      novosClientes: 2,
    }); // 90 / 2 novos
    assert.equal(r.relacaoLtvCac.disponivel, true);
  });

  test("margem parcial bloqueia LTV/CAC; indisponível sem custos conhecidos", () => {
    const parcial = base.map((t) => (t.visitaId === "c1" ? { ...t, comissaoCentavos: null } : t));
    const rp = calcular(parcial, 9000, "2026-06-01T12:00:00Z");
    assert.equal(rp.margem.situacao, "PARCIAL");
    assert.equal(rp.relacaoLtvCac.disponivel, false);

    const semCusto = base.map((t) =>
      t.clienteId === "B" || t.clienteId === "C" ? { ...t, custoDiretoCentavos: null } : t,
    );
    const ri = calcular(semCusto, 9000, "2026-06-01T12:00:00Z");
    assert.equal(ri.margem.situacao, "INDISPONIVEL");
    assert.equal(ri.margem.ltvMargemNovosCentavos, null);
  });

  test("CAC sem investimento registrado fica indisponível (não é zero)", () => {
    const r = calcular(base, null, "2026-06-01T12:00:00Z");
    assert.equal(r.cac.disponivel, false);
  });

  test("LTV 90 dias/CAC só com a coorte inteira maturada", () => {
    const imatura = calcular(base, 9000, "2026-03-15T12:00:00Z");
    assert.equal(imatura.ltv90.coorteCompleta, false);
    assert.equal(imatura.relacaoLtv90Cac.disponivel, false);

    const maturada = calcular(base, 9000, "2026-06-01T12:00:00Z");
    assert.equal(maturada.ltv90.coorteCompleta, true);
    assert.equal(maturada.ltv90.total, 2);
    assert.equal(maturada.relacaoLtv90Cac.disponivel, true);
  });
});
