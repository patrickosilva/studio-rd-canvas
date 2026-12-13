/// <reference types="node" />
/*
 * Reapuração, diagnóstico de regras e classificação da regularização.
 * Executar: node --test "src/lib/__tests__/*.test.ts"
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  diagnosticarRegrasItem,
  mesmaBaseFinanceira,
  referenciaTemporalRegras,
  type BaseFinanceiraApuracao,
  type RegraComissaoResumo,
} from "../financeiro-calculo.ts";
import {
  agruparMotivos,
  classificarRegularizacao,
  diagnosticarConfiguracaoGeral,
  diagnosticarPendencias,
} from "../diagnostico-comissoes.ts";

const PROF = { id: "p1", nome: "Ana" };
const DISTRIBUICAO = { parcelas: [], restante: { beneficiarioId: "b", nome: "Barbearia" } };

function regra(parcial: Partial<RegraComissaoResumo>): RegraComissaoResumo {
  return {
    id: "r",
    tipoItem: "SERVICO",
    servicoId: null,
    produtoId: null,
    percentualBps: 4000,
    ...parcial,
  };
}

describe("referenciaTemporalRegras", () => {
  const efetivado = new Date("2026-01-10T15:00:00Z");

  test("usa regrasVigentesEm do snapshot (regularização)", () => {
    const r = referenciaTemporalRegras({ regrasVigentesEm: "2026-03-01T12:00:00.000Z" }, efetivado);
    assert.equal(r.toISOString(), "2026-03-01T12:00:00.000Z");
  });

  test("sem snapshot válido, volta para efetivadoEm", () => {
    assert.equal(referenciaTemporalRegras(null, efetivado), efetivado);
    assert.equal(referenciaTemporalRegras({ regrasVigentesEm: "invalida" }, efetivado), efetivado);
    assert.equal(referenciaTemporalRegras([], efetivado), efetivado);
  });
});

describe("mesmaBaseFinanceira", () => {
  const base: BaseFinanceiraApuracao = {
    tipoItem: "SERVICO",
    profissionalId: "p1",
    clienteId: "c1",
    servicoId: "s1",
    produtoId: null,
    itemAtendimentoId: null,
    quantidade: 1,
    valorOriginalCentavos: 5000,
    descontoCentavos: 0,
    valorEfetivoCentavos: 5000,
    baseCalculoCentavos: 5000,
    custoDiretoCentavos: null,
    formaPagamento: "PIX",
    dataCompetencia: new Date("2026-01-10T15:00:00Z"),
  };

  test("edição sem impacto financeiro não gera nova versão", () => {
    assert.equal(
      mesmaBaseFinanceira(base, { ...base, dataCompetencia: new Date(base.dataCompetencia) }),
      true,
    );
  });

  test("valor, serviço, profissional ou forma de pagamento diferentes geram nova versão", () => {
    assert.equal(
      mesmaBaseFinanceira(base, { ...base, valorEfetivoCentavos: 4500, baseCalculoCentavos: 4500 }),
      false,
    );
    assert.equal(mesmaBaseFinanceira(base, { ...base, servicoId: "s2" }), false);
    assert.equal(mesmaBaseFinanceira(base, { ...base, profissionalId: "p2" }), false);
    assert.equal(mesmaBaseFinanceira(base, { ...base, formaPagamento: "DINHEIRO" }), false);
  });
});

describe("diagnosticarRegrasItem", () => {
  const base = {
    tipoItem: "SERVICO" as const,
    servicoId: "s1",
    profissional: PROF,
    baseCalculoCentavos: 5000,
  };

  test("0% explícito é regra válida", () => {
    const r = diagnosticarRegrasItem({
      ...base,
      regrasComissao: [regra({ percentualBps: 0 })],
      distribuicao: DISTRIBUICAO,
    });
    assert.deepEqual(r.pendencias, []);
    assert.equal(r.distribuicao?.ok, true);
  });

  test("sem regra (vazio) é pendência SEM_COMISSAO", () => {
    const r = diagnosticarRegrasItem({ ...base, regrasComissao: [], distribuicao: DISTRIBUICAO });
    assert.deepEqual(
      r.pendencias.map((p) => p.codigo),
      ["SEM_COMISSAO"],
    );
  });

  test("regra específica vale mesmo sem regra padrão", () => {
    const r = diagnosticarRegrasItem({
      ...base,
      regrasComissao: [regra({ servicoId: "s1", percentualBps: 5000 })],
      distribuicao: DISTRIBUICAO,
    });
    assert.deepEqual(r.pendencias, []);
    assert.equal(r.comissao?.especifica, true);
  });

  test("sem distribuição e percentuais acima de 100%", () => {
    assert.deepEqual(
      diagnosticarRegrasItem({
        ...base,
        regrasComissao: [regra({})],
        distribuicao: null,
      }).pendencias.map((p) => p.codigo),
      ["SEM_DISTRIBUICAO"],
    );
    const r = diagnosticarRegrasItem({
      ...base,
      regrasComissao: [regra({ percentualBps: 8000 })],
      distribuicao: {
        parcelas: [{ beneficiarioId: "s", nome: "Sócio", percentualBps: 3000 }],
        restante: DISTRIBUICAO.restante,
      },
    });
    assert.deepEqual(
      r.pendencias.map((p) => p.codigo),
      ["PERCENTUAIS_INCOMPATIVEIS"],
    );
  });

  test("produto também é avaliado", () => {
    const r = diagnosticarRegrasItem({
      tipoItem: "PRODUTO",
      produtoId: "x",
      profissional: PROF,
      baseCalculoCentavos: 1000,
      regrasComissao: [regra({})],
      distribuicao: DISTRIBUICAO,
    });
    assert.deepEqual(
      r.pendencias.map((p) => p.codigo),
      ["SEM_COMISSAO"],
    );
  });
});

describe("diagnóstico administrativo", () => {
  const regras = {
    comissoesPorProfissional: new Map([["p1", [regra({ servicoId: "s1" })]]]),
    distribuicao: { SERVICO: DISTRIBUICAO, PRODUTO: DISTRIBUICAO },
  };

  test("regra específica sem padrão gera ALERTA, não bloqueio", () => {
    const alertas = diagnosticarConfiguracaoGeral({
      profissionais: [{ id: "p1", nome: "Ana", ativo: true }],
      regras,
      beneficiariosAtivos: 1,
    });
    const servicos = alertas.filter((a) => a.titulo.includes("serviços"));
    assert.equal(servicos.length, 1);
    assert.equal(servicos[0].nivel, "ALERTA");
  });

  test("pendências: separa regularizáveis das bloqueadas e agrupa motivos", () => {
    const pendencias = [
      {
        id: "a1",
        tipoItem: "SERVICO" as const,
        servicoId: "s1",
        produtoId: null,
        profissional: { id: "p1", nome: "Ana" },
        baseCalculoCentavos: 5000,
      },
      {
        id: "a2",
        tipoItem: "SERVICO" as const,
        servicoId: "s2",
        produtoId: null,
        profissional: { id: "p1", nome: "Ana" },
        baseCalculoCentavos: 5000,
      },
      {
        id: "a3",
        tipoItem: "SERVICO" as const,
        servicoId: "s3",
        produtoId: null,
        profissional: { id: "p1", nome: "Ana" },
        baseCalculoCentavos: 5000,
      },
    ];
    const r = diagnosticarPendencias(pendencias, regras);
    assert.equal(r.total, 3);
    assert.equal(r.regularizaveis, 1);
    assert.equal(r.motivos.length, 1);
    assert.equal(r.motivos[0].codigo, "SEM_COMISSAO");
    assert.equal(r.motivos[0].quantidade, 2);
    assert.equal(r.motivos[0].destino, "COMISSOES");
  });

  test("agruparMotivos conta mensagens iguais", () => {
    const g = agruparMotivos([
      { codigo: "SEM_DISTRIBUICAO", mensagem: "x" },
      { codigo: "SEM_DISTRIBUICAO", mensagem: "x" },
      { codigo: "SEM_COMISSAO", mensagem: "y" },
    ]);
    assert.deepEqual(
      g.map((m) => [m.codigo, m.quantidade]),
      [
        ["SEM_DISTRIBUICAO", 2],
        ["SEM_COMISSAO", 1],
      ],
    );
  });
});

describe("classificarRegularizacao (nunca sucesso indiscriminado)", () => {
  const zero = { processadas: 0, regularizadas: 0, aindaPendentes: 0, jaProcessadas: 0, falhas: 0 };

  test("estados completos", () => {
    assert.equal(classificarRegularizacao({ ...zero, encontradas: 0 }), "SEM_PENDENCIAS");
    assert.equal(
      classificarRegularizacao({ ...zero, encontradas: 2, processadas: 2, regularizadas: 2 }),
      "SUCESSO_COMPLETO",
    );
    assert.equal(
      classificarRegularizacao({
        ...zero,
        encontradas: 3,
        processadas: 3,
        regularizadas: 1,
        aindaPendentes: 2,
      }),
      "SUCESSO_PARCIAL",
    );
    assert.equal(
      classificarRegularizacao({ ...zero, encontradas: 3, processadas: 3, aindaPendentes: 3 }),
      "NENHUMA_REGULARIZADA",
    );
    assert.equal(
      classificarRegularizacao({ ...zero, encontradas: 3, processadas: 3, falhas: 3 }),
      "ERRO_TECNICO",
    );
    assert.equal(
      classificarRegularizacao({
        ...zero,
        encontradas: 3,
        processadas: 3,
        regularizadas: 2,
        falhas: 1,
      }),
      "SUCESSO_PARCIAL",
    );
  });
});
