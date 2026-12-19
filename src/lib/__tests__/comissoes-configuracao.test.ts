/// <reference types="node" />
/*
 * Situação da configuração (assistente), diagnóstico geral e elegibilidade
 * das pendências: independência entre serviços e produtos, profissionais
 * inativos com pendências, 0% x não configurado e o cenário real observado
 * (66 pendências de serviços, 23 delas de um profissional sem comissão).
 * Executar: node --test "src/lib/__tests__/*.test.ts"
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { diagnosticarRegrasItem, type RegraComissaoResumo } from "../financeiro-calculo.ts";
import {
  agruparMotivos,
  avaliarConfiguracao,
  diagnosticarConfiguracaoGeral,
  diagnosticarPendencias,
  type PendenciaParaDiagnostico,
  type RegrasAtuais,
} from "../diagnostico-comissoes.ts";

type RegraProf = RegraComissaoResumo & { profissionalId: string };

function regra(profissionalId: string, parcial: Partial<RegraComissaoResumo> = {}): RegraProf {
  return {
    id: `r-${profissionalId}-${parcial.tipoItem ?? "SERVICO"}-${parcial.servicoId ?? parcial.produtoId ?? "padrao"}`,
    profissionalId,
    tipoItem: "SERVICO",
    servicoId: null,
    produtoId: null,
    percentualBps: 4000,
    ...parcial,
  };
}

const BARBEARIA = { beneficiarioId: "b1", nome: "Studio RD Barber" };

function regrasDe(comissoes: RegraProf[], distribuicao: RegrasAtuais["distribuicao"]): RegrasAtuais {
  const mapa = new Map<string, RegraComissaoResumo[]>();
  for (const r of comissoes) mapa.set(r.profissionalId, [...(mapa.get(r.profissionalId) ?? []), r]);
  return { comissoesPorProfissional: mapa, distribuicao };
}

describe("avaliarConfiguracao", () => {
  const profissionais = [
    { id: "ana", nome: "Ana", ativo: true },
    { id: "richard", nome: "Richard", ativo: false },
    { id: "velho", nome: "Antigo", ativo: false },
  ];

  test("sistema vazio: aponta beneficiário, distribuição de serviços e comissões; produtos não usados", () => {
    const s = avaliarConfiguracao({
      profissionais,
      regrasComissao: [],
      beneficiarios: [],
      distribuicoes: [],
      pendenciasPorProfissional: [],
      produtosAtivos: 0,
    });
    assert.equal(s.completa, false);
    assert.equal(s.beneficiarioAtivo, false);
    assert.equal(s.distribuicao.SERVICO, "FALTA");
    assert.equal(s.distribuicao.PRODUTO, "NAO_USADO");
    assert.equal(s.usaProdutos, false);
    // Inativos sem pendência e sem regra ficam fora.
    assert.deepEqual(s.profissionais.map((p) => p.id), ["ana"]);
    assert.equal(s.faltando.length, 3);
  });

  test("profissional inativo com pendências aparece e exige comissão (sem ser reativado)", () => {
    const s = avaliarConfiguracao({
      profissionais,
      regrasComissao: [regra("ana")],
      beneficiarios: [{ id: "b1", ativo: true }],
      distribuicoes: [{ tipoItem: "SERVICO" }],
      pendenciasPorProfissional: [{ profissionalId: "richard", tipoItem: "SERVICO", quantidade: 23 }],
      produtosAtivos: 0,
    });
    const richard = s.profissionais.find((p) => p.id === "richard");
    assert.ok(richard);
    assert.equal(richard.ativo, false);
    assert.equal(richard.faltaServico, true);
    assert.equal(richard.pendencias.SERVICO, 23);
    assert.equal(s.completa, false);
    assert.match(s.faltando.join(" "), /Richard/);
  });

  test("0% configurado é diferente de não configurado", () => {
    const s = avaliarConfiguracao({
      profissionais: [{ id: "ana", nome: "Ana", ativo: true }],
      regrasComissao: [regra("ana", { percentualBps: 0 })],
      beneficiarios: [{ id: "b1", ativo: true }],
      distribuicoes: [{ tipoItem: "SERVICO" }],
      pendenciasPorProfissional: [],
      produtosAtivos: 0,
    });
    assert.equal(s.profissionais[0].servicoBps, 0);
    assert.equal(s.profissionais[0].faltaServico, false);
    assert.equal(s.completa, true);
  });

  test("produtos: opcional com produtos ativos; obrigatório só com pendências de produtos", () => {
    const base = {
      profissionais: [{ id: "ana", nome: "Ana", ativo: true }],
      regrasComissao: [regra("ana")],
      beneficiarios: [{ id: "b1", ativo: true }],
      distribuicoes: [{ tipoItem: "SERVICO" as const }],
    };
    const opcional = avaliarConfiguracao({ ...base, pendenciasPorProfissional: [], produtosAtivos: 3 });
    assert.equal(opcional.distribuicao.PRODUTO, "OPCIONAL");
    assert.equal(opcional.completa, true);
    assert.equal(opcional.profissionais[0].faltaProduto, false);

    const exigido = avaliarConfiguracao({
      ...base,
      pendenciasPorProfissional: [{ profissionalId: "ana", tipoItem: "PRODUTO", quantidade: 2 }],
      produtosAtivos: 3,
    });
    assert.equal(exigido.distribuicao.PRODUTO, "FALTA");
    assert.equal(exigido.profissionais[0].faltaProduto, true);
    assert.equal(exigido.completa, false);
  });

  test("perfil da conta administrativa só é exigido quando tiver pendências", () => {
    const base = {
      regrasComissao: [regra("ana")],
      beneficiarios: [{ id: "b1", ativo: true }],
      distribuicoes: [{ tipoItem: "SERVICO" as const }],
      produtosAtivos: 0,
    };
    const profissionais = [
      { id: "ana", nome: "Ana", ativo: true },
      { id: "dono", nome: "Dono", ativo: true, ehAdministrador: true },
    ];
    const semPendencia = avaliarConfiguracao({ ...base, profissionais, pendenciasPorProfissional: [] });
    assert.equal(semPendencia.completa, true);
    assert.equal(semPendencia.profissionais.find((p) => p.id === "dono")?.faltaServico, false);

    const comPendencia = avaliarConfiguracao({
      ...base,
      profissionais,
      pendenciasPorProfissional: [{ profissionalId: "dono", tipoItem: "SERVICO", quantidade: 1 }],
    });
    assert.equal(comPendencia.completa, false);
  });

  test("beneficiário inativo não conta como configurado", () => {
    const s = avaliarConfiguracao({
      profissionais: [],
      regrasComissao: [],
      beneficiarios: [{ id: "b1", ativo: false }],
      distribuicoes: [],
      pendenciasPorProfissional: [],
      produtosAtivos: 0,
    });
    assert.equal(s.beneficiarioAtivo, false);
  });
});

describe("diagnosticarConfiguracaoGeral: independência e destinos", () => {
  const profissionais = [{ id: "ana", nome: "Ana", ativo: true }];

  test("sem produtos em uso, nada de produtos é exigido", () => {
    const alertas = diagnosticarConfiguracaoGeral({
      profissionais,
      regras: regrasDe([regra("ana")], { SERVICO: { parcelas: [], restante: BARBEARIA } }),
      beneficiariosAtivos: 1,
      usaProdutos: false,
    });
    assert.deepEqual(alertas, []);
  });

  test("produtos ativos sem vendas pendentes: alerta (não bloqueio) e sem cobrar comissão de produtos", () => {
    const alertas = diagnosticarConfiguracaoGeral({
      profissionais,
      regras: regrasDe([regra("ana")], { SERVICO: { parcelas: [], restante: BARBEARIA } }),
      beneficiariosAtivos: 1,
      usaProdutos: true,
    });
    assert.equal(alertas.length, 1);
    assert.equal(alertas[0].nivel, "ALERTA");
    assert.match(alertas[0].detalhe, /Serviços não são afetados/);
  });

  test("pendências de produtos sem distribuição: bloqueio de produtos, nunca de serviços", () => {
    const alertas = diagnosticarConfiguracaoGeral({
      profissionais,
      regras: regrasDe([regra("ana")], { SERVICO: { parcelas: [], restante: BARBEARIA } }),
      beneficiariosAtivos: 1,
      usaProdutos: true,
      pendenciasPorTipo: { PRODUTO: 4 },
      pendenciasPorProfissional: [{ profissionalId: "ana", tipoItem: "PRODUTO", quantidade: 4 }],
    });
    const bloqueios = alertas.filter((a) => a.nivel === "BLOQUEIO");
    assert.equal(bloqueios.length, 1);
    assert.match(bloqueios[0].titulo, /produtos/);
    assert.equal(bloqueios[0].destino, "ASSISTENTE");
  });

  test("inativo com pendência gera alerta com atalho para o profissional; inativo sem pendência não", () => {
    const alertas = diagnosticarConfiguracaoGeral({
      profissionais: [
        ...profissionais,
        { id: "richard", nome: "Richard", ativo: false },
        { id: "velho", nome: "Antigo", ativo: false },
      ],
      regras: regrasDe([regra("ana")], { SERVICO: { parcelas: [], restante: BARBEARIA } }),
      beneficiariosAtivos: 1,
      usaProdutos: false,
      pendenciasPorTipo: { SERVICO: 23 },
      pendenciasPorProfissional: [{ profissionalId: "richard", tipoItem: "SERVICO", quantidade: 23 }],
    });
    assert.equal(alertas.length, 1);
    assert.equal(alertas[0].profissionalId, "richard");
    assert.match(alertas[0].titulo, /Richard \(inativo\)/);
    assert.match(alertas[0].detalhe, /23/);
    assert.ok(alertas[0].acao.length > 0);
  });

  test("sem beneficiário: bloqueio que abre o assistente; beneficiário inativo em uso: alerta", () => {
    const sem = diagnosticarConfiguracaoGeral({
      profissionais: [],
      regras: regrasDe([], {}),
      beneficiariosAtivos: 0,
      usaProdutos: false,
    });
    assert.equal(sem.find((a) => a.titulo === "Nenhum beneficiário cadastrado")?.destino, "ASSISTENTE");

    const inativo = diagnosticarConfiguracaoGeral({
      profissionais: [],
      regras: regrasDe([], { SERVICO: { parcelas: [], restante: BARBEARIA } }),
      beneficiariosAtivos: 1,
      usaProdutos: false,
      beneficiariosInativosEmUso: ["Sócio antigo"],
    });
    assert.equal(inativo.length, 1);
    assert.equal(inativo[0].nivel, "ALERTA");
  });
});

describe("pendências: cenário observado (66 de serviços, 23 do Richard sem comissão)", () => {
  // 43 pendências da Ana (com comissão) e 23 do Richard (inativo, sem comissão).
  const pendencias: PendenciaParaDiagnostico[] = [
    ...Array.from({ length: 43 }, (_, i) => ({
      id: `a${String(i).padStart(3, "0")}`,
      tipoItem: "SERVICO" as const,
      servicoId: "corte",
      produtoId: null,
      profissional: { id: "ana", nome: "Ana" },
      baseCalculoCentavos: 5000,
    })),
    ...Array.from({ length: 23 }, (_, i) => ({
      id: `r${String(i).padStart(3, "0")}`,
      tipoItem: "SERVICO" as const,
      servicoId: "barba",
      produtoId: null,
      profissional: { id: "richard", nome: "Richard" },
      baseCalculoCentavos: 3000,
    })),
  ];
  const total = 43 * 5000 + 23 * 3000;

  test("sem distribuição nem beneficiário: nenhuma elegível", () => {
    const r = diagnosticarPendencias(pendencias, regrasDe([regra("ana")], {}));
    assert.equal(r.total, 66);
    assert.equal(r.regularizaveis, 0);
    assert.equal(r.valorTotalCentavos, total);
    assert.equal(r.valorRegularizavelCentavos, 0);
  });

  test("com distribuição: 43 elegíveis; as 23 do Richard apontam o profissional", () => {
    const r = diagnosticarPendencias(
      pendencias,
      regrasDe([regra("ana")], { SERVICO: { parcelas: [], restante: BARBEARIA } }),
    );
    assert.equal(r.regularizaveis, 43);
    assert.equal(r.bloqueadas, 23);
    assert.equal(r.valorRegularizavelCentavos, 43 * 5000);
    assert.equal(r.motivos.length, 1);
    assert.equal(r.motivos[0].codigo, "SEM_COMISSAO");
    assert.equal(r.motivos[0].quantidade, 23);
    assert.equal(r.motivos[0].profissionalId, "richard");
    assert.equal(r.porProfissional.find((p) => p.profissionalId === "richard")?.semComissao, 23);
  });

  test("após configurar a comissão do Richard (inclusive 0%): todas as 66 elegíveis", () => {
    for (const bps of [0, 3500]) {
      const r = diagnosticarPendencias(
        pendencias,
        regrasDe([regra("ana"), regra("richard", { percentualBps: bps })], {
          SERVICO: { parcelas: [], restante: BARBEARIA },
        }),
      );
      assert.equal(r.regularizaveis, 66);
      assert.equal(r.valorRegularizavelCentavos, total);
      assert.deepEqual(r.motivos, []);
    }
  });

  test("pendência de serviço não é bloqueada pela falta de distribuição de produtos", () => {
    const r = diagnosticarPendencias(
      pendencias.slice(0, 1),
      regrasDe([regra("ana")], { SERVICO: { parcelas: [], restante: BARBEARIA } }),
    );
    assert.equal(r.regularizaveis, 1);
    assert.equal(r.porTipo.PRODUTO.total, 0);
  });

  test("regra específica prevalece sobre a padrão no diagnóstico", () => {
    const d = diagnosticarRegrasItem({
      tipoItem: "SERVICO",
      servicoId: "barba",
      profissional: { id: "richard", nome: "Richard" },
      baseCalculoCentavos: 3000,
      regrasComissao: [regra("richard", { percentualBps: 3000 }), regra("richard", { servicoId: "barba", percentualBps: 5000 })],
      distribuicao: { parcelas: [], restante: BARBEARIA },
    });
    assert.equal(d.comissao?.especifica, true);
    assert.equal(d.comissao?.regra.percentualBps, 5000);
  });

  test("percentuais acima de 100% apontam o profissional e preservam o texto do motivo", () => {
    const d = diagnosticarRegrasItem({
      tipoItem: "SERVICO",
      servicoId: "corte",
      profissional: { id: "ana", nome: "Ana" },
      baseCalculoCentavos: 5000,
      regrasComissao: [regra("ana", { percentualBps: 8000 })],
      distribuicao: { parcelas: [{ beneficiarioId: "s", nome: "Sócio", percentualBps: 3000 }], restante: BARBEARIA },
    });
    assert.equal(d.pendencias[0].codigo, "PERCENTUAIS_INCOMPATIVEIS");
    assert.equal(d.pendencias[0].profissionalId, "ana");
    assert.match(d.pendencias[0].mensagem, /^Ana: /);
    const [grupo] = agruparMotivos(d.pendencias);
    assert.equal(grupo.destino, "COMISSOES");
    assert.ok(grupo.impacto.length > 0);
  });
});
