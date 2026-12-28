/// <reference types="node" />
/*
 * Métricas de Serviços Extras: cálculos, filtros e comparação.
 * Executar: node --test "src/lib/__tests__/*.test.ts"
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { calcularPeriodoRapido } from "../financeiro-periodo.ts";
import {
  type EntradaMetricasExtras,
  type ItemExtraMetricas,
  agruparTiposServico,
  calcularMetricasExtras,
  comparar,
  compararPor,
  compararResumos,
  periodoAnteriorEquivalente,
} from "../servicos-extras-metricas.ts";

const ANA = { id: "p_ana", nome: "Ana", ativo: true };
const CARLOS = { id: "p_carlos", nome: "Carlos", ativo: false };
const PROFISSIONAIS = [ANA, CARLOS];
const INTERVALO = { dataInicial: "2026-12-14", dataFinal: "2026-12-20" };

const CATALOGO = [
  { id: "barba_v1", nome: "Barba", ativo: false, criadoEm: "2026-01-01" },
  { id: "barba_v2", nome: "barba ", ativo: true, criadoEm: "2026-12-16" },
  { id: "sobrancelha", nome: "Sobrancelha", ativo: true, criadoEm: "2026-01-01" },
  { id: "limpeza", nome: "Limpeza", ativo: false, criadoEm: "2026-01-01" },
];
const TIPOS = agruparTiposServico(CATALOGO);

const sp = (data: string, hora = "12:00") => new Date(`${data}T${hora}:00-03:00`);

let seq = 0;

function extra(p: Partial<ItemExtraMetricas> = {}): ItemExtraMetricas {
  seq += 1;
  const preco = p.precoUnitarioCentavos ?? 3000;
  return {
    id: `i_${seq}`,
    agendamentoId: `ag_${seq}`,
    data: sp("2026-12-15"),
    statusAtendimento: "CONCLUIDO",
    profissionalId: ANA.id,
    servicoId: "sobrancelha",
    status: "ATIVO",
    quantidade: 1,
    precoUnitarioCentavos: preco,
    valorFinalCentavos: preco,
    valorRecebidoCentavos: preco,
    cobertoAssinatura: false,
    tratamentoRemocao: null,
    apuracao: {
      status: "APURADA",
      custoDiretoCentavos: 500,
      comissoes: [{ valorCentavos: 1200, status: "PENDENTE" }],
    },
    ...p,
  };
}

function entrada(
  itens: ItemExtraMetricas[],
  p: Partial<EntradaMetricasExtras> = {},
): EntradaMetricasExtras {
  return {
    atendimentos: [{ profissionalId: ANA.id, concluidos: 10, receitaServicosCentavos: 60000 }],
    receitaProdutosCentavos: 0,
    receitaAssinaturasCentavos: 0,
    itens,
    ...p,
  };
}

const calcular = (e: EntradaMetricasExtras, servicoIds: string[] | null = null) =>
  calcularMetricasExtras({
    entrada: e,
    intervalo: INTERVALO,
    tipos: TIPOS,
    profissionais: PROFISSIONAIS,
    servicoIds,
  });

describe("Indicadores", () => {
  test("extras múltiplos em um atendimento contam um atendimento", () => {
    const { resumo } = calcular(
      entrada(
        [
          extra({ agendamentoId: "a", servicoId: "sobrancelha" }),
          extra({ agendamentoId: "a", servicoId: "barba_v2", precoUnitarioCentavos: 5000 }),
          extra({ agendamentoId: "b", quantidade: 2, valorRecebidoCentavos: 6000 }),
        ],
        { receitaProdutosCentavos: 5000, receitaAssinaturasCentavos: 5000 },
      ),
    );

    assert.equal(resumo.quantidade, 4);
    assert.equal(resumo.atendimentosComExtras, 2);
    assert.equal(resumo.adesao, 0.2);
    assert.equal(resumo.mediaPorAtendimento, 0.4);
    assert.equal(resumo.mediaPorAtendimentoComExtras, 2);
    assert.equal(resumo.liquidoCentavos, 14000);
    assert.equal(resumo.ticketMedioCentavos, 7000);
    assert.equal(resumo.faturamentoTotalCentavos, 70000);
    assert.equal(resumo.participacaoFaturamento, 0.2);
  });

  test("atendimentos sem extras entram só no denominador", () => {
    const { resumo, profissionais, servicos } = calcular(entrada([]));

    assert.equal(resumo.quantidade, 0);
    assert.equal(resumo.adesao, 0);
    assert.equal(resumo.ticketMedioCentavos, null);
    assert.deepEqual(servicos, []);
    assert.equal(profissionais[0].adesao, 0);
  });

  test("período sem movimentação não inventa percentuais", () => {
    const { resumo, profissionais, evolucao } = calcular(entrada([], { atendimentos: [] }));

    assert.equal(resumo.adesao, null);
    assert.equal(resumo.mediaPorAtendimento, null);
    assert.equal(resumo.participacaoFaturamento, null);
    assert.equal(resumo.margem.valorCentavos, null);
    assert.deepEqual(profissionais, []);
    assert.equal(evolucao.pontos.length, 7);
  });

  test("bruto = líquido + descontos; cortesia é realizada e não paga", () => {
    const { resumo } = calcular(
      entrada([
        extra({ valorRecebidoCentavos: 2500 }),
        extra({ valorFinalCentavos: 0, valorRecebidoCentavos: 0 }),
      ]),
    );

    assert.equal(resumo.brutoCentavos, 6000);
    assert.equal(resumo.descontosCentavos, 3500);
    assert.equal(resumo.liquidoCentavos, 2500);
    assert.equal(resumo.quantidadePaga, 1);
    assert.equal(resumo.quantidadeSemCobranca, 1);
  });

  test("sem valor registrado é pendência, não desconto nem estimativa", () => {
    const { resumo } = calcular(entrada([extra({ valorRecebidoCentavos: null })]));

    assert.equal(resumo.liquidoCentavos, 0);
    assert.equal(resumo.descontosCentavos, 0);
    assert.equal(resumo.pendencias.semValorRegistrado, 1);
  });

  test("cancelados, em aberto e estornados ficam fora dos resultados", () => {
    const { resumo, foraDosResultados: fora } = calcular(
      entrada([
        extra({ statusAtendimento: "CANCELADO_CLIENTE", valorRecebidoCentavos: null }),
        extra({ statusAtendimento: "FALTOU", valorRecebidoCentavos: null }),
        extra({ statusAtendimento: "CONFIRMADO", valorRecebidoCentavos: null }),
        extra({ status: "REMOVIDO", tratamentoRemocao: "DEVOLVIDO_AO_CLIENTE" }),
        extra({ status: "REMOVIDO", tratamentoRemocao: "NAO_RECEBIDO" }),
      ]),
    );

    assert.equal(resumo.quantidade, 0);
    assert.equal(resumo.liquidoCentavos, 0);
    assert.deepEqual(fora.cancelados, { quantidade: 2, previstoCentavos: 6000 });
    assert.deepEqual(fora.emAberto, { quantidade: 1, previstoCentavos: 3000 });
    assert.deepEqual(fora.devolvidos, { quantidade: 1, valorCentavos: 3000 });
    assert.deepEqual(fora.naoRecebidos, { quantidade: 1, valorCentavos: 3000 });
  });
});

describe("Comissões e margem", () => {
  test("comissão paga, pendente e estornada", () => {
    const { resumo } = calcular(
      entrada([
        extra({
          apuracao: {
            status: "APURADA",
            custoDiretoCentavos: 0,
            comissoes: [
              { valorCentavos: 1000, status: "PAGO" },
              { valorCentavos: 300, status: "PENDENTE" },
              { valorCentavos: 999, status: "ESTORNADO" },
            ],
          },
        }),
      ]),
    );

    assert.equal(resumo.comissoesCentavos, 1300);
    assert.equal(resumo.comissoesPagasCentavos, 1000);
    assert.equal(resumo.comissoesPendentesCentavos, 300);
    assert.equal(resumo.margem.valorCentavos, 1700);
  });

  test("margem indisponível sem custo, sem apuração ou sem regra", () => {
    const base = { comissoes: [] };
    for (const apuracao of [
      null,
      { ...base, status: "APURADA", custoDiretoCentavos: null },
      { ...base, status: "PENDENTE_CONFIGURACAO", custoDiretoCentavos: 100 },
    ]) {
      const { margem } = calcular(entrada([extra(), extra({ apuracao })])).resumo;
      assert.equal(margem.valorCentavos, null);
      assert.match(margem.motivoIndisponivel ?? "", /^Dados insuficientes/);
    }
  });
});

describe("Serviços, profissionais e combinações", () => {
  test("versões do mesmo serviço são um tipo só, com os valores de cada item", () => {
    const { servicos } = calcular(
      entrada([
        extra({ servicoId: "barba_v1", precoUnitarioCentavos: 4000 }),
        extra({ servicoId: "barba_v2", precoUnitarioCentavos: 5000 }),
        extra({ servicoId: "limpeza", precoUnitarioCentavos: 9500 }),
      ]),
    );

    assert.deepEqual(
      servicos.map((s) => [s.tipoId, s.quantidade, s.liquidoCentavos, s.ativo]),
      [
        ["barba_v2", 2, 9000, true],
        ["limpeza", 1, 9500, false],
      ],
    );
    assert.equal(
      servicos.reduce((s, l) => s + (l.fracaoQuantidade ?? 0), 0),
      1,
    );
    assert.equal([...servicos].sort(compararPor("faturamento"))[0].tipoId, "limpeza");
  });

  test("profissional inativo mantém o histórico e a adesão é individual", () => {
    const { profissionais } = calcular(
      entrada([extra({ profissionalId: CARLOS.id })], {
        atendimentos: [
          { profissionalId: ANA.id, concluidos: 3, receitaServicosCentavos: 0 },
          { profissionalId: CARLOS.id, concluidos: 4, receitaServicosCentavos: 0 },
        ],
      }),
    );

    assert.deepEqual(
      profissionais.map((p) => [p.nome, p.ativo, p.quantidade, p.adesao]),
      [
        ["Carlos", false, 1, 0.25],
        ["Ana", true, 0, 0],
      ],
    );
  });

  test("combinações usam o conjunto de tipos do atendimento", () => {
    const visita = (id: string, ...servicos: string[]) =>
      servicos.map((servicoId) => extra({ agendamentoId: id, servicoId }));
    const itens = [
      ...visita("a", "sobrancelha", "barba_v1"),
      ...visita("b", "barba_v2", "sobrancelha"),
      ...visita("c", "limpeza", "sobrancelha"),
      ...visita("d", "sobrancelha", "sobrancelha"),
    ];
    const todas = calcular(entrada(itens));

    assert.equal(todas.atendimentosComCombinacao, 3);
    assert.equal(todas.combinacoes[0].atendimentos, 2);
    assert.equal(todas.combinacoes[0].servicos.length, 2);

    const filtradas = calcular(entrada(itens), ["limpeza"]);
    assert.deepEqual(
      filtradas.combinacoes.map((c) => c.servicos),
      [["Limpeza", "Sobrancelha"]],
    );
  });

  test("filtro de serviço vale para todos os blocos", () => {
    const m = calcular(
      entrada([
        extra({ servicoId: "barba_v1" }),
        extra({ servicoId: "sobrancelha" }),
        extra({ servicoId: "sobrancelha", statusAtendimento: "CONFIRMADO" }),
      ]),
      ["barba_v1", "barba_v2"],
    );

    assert.equal(m.resumo.quantidade, 1);
    assert.equal(m.resumo.adesao, 0.1);
    assert.equal(m.servicos.length, 1);
    assert.equal(m.profissionais[0].quantidade, 1);
    assert.equal(m.foraDosResultados.emAberto.quantidade, 0);
    assert.equal(
      m.evolucao.pontos.reduce((s, p) => s + p.quantidade, 0),
      1,
    );
  });
});

describe("Evolução", () => {
  test("usa o dia de São Paulo e soma igual ao resumo", () => {
    const { evolucao, resumo } = calcular(
      entrada([
        // 23:30 em São Paulo já é dia 16 em UTC.
        extra({ data: sp("2026-12-15", "23:30") }),
        extra({ data: sp("2026-12-14", "00:00") }),
      ]),
    );

    assert.equal(evolucao.pontos.find((p) => p.chave === "2026-12-15")?.quantidade, 1);
    assert.equal(evolucao.pontos[0].quantidade, 1);
    assert.equal(
      evolucao.pontos.reduce((s, p) => s + p.liquidoCentavos, 0),
      resumo.liquidoCentavos,
    );
  });
});

describe("Período anterior equivalente", () => {
  const anterior = (dataInicial: string, dataFinal: string, hoje = "2026-12-28") => {
    const r = periodoAnteriorEquivalente({ dataInicial, dataFinal }, hoje);
    return [r.dataInicial, r.dataFinal];
  };

  test("dias corridos", () => {
    assert.deepEqual(anterior("2026-12-28", "2026-12-28"), ["2026-12-27", "2026-12-27"]);
    assert.deepEqual(anterior("2026-12-22", "2026-12-28"), ["2026-12-15", "2026-12-21"]);
  });

  test("mês em andamento compara os mesmos dias; mês completo, o mês inteiro", () => {
    assert.deepEqual(anterior("2026-12-01", "2026-12-31"), ["2026-11-01", "2026-11-28"]);
    assert.deepEqual(anterior("2026-11-01", "2026-11-30"), ["2026-10-01", "2026-10-31"]);
    assert.deepEqual(anterior("2026-03-01", "2026-03-31", "2026-03-30"), [
      "2026-02-01",
      "2026-02-28",
    ]);
    assert.deepEqual(anterior("2027-01-01", "2027-01-31", "2027-01-05"), [
      "2026-12-01",
      "2026-12-05",
    ]);
  });

  test("todos os atalhos geram um período anterior sem sobreposição", () => {
    for (const tipo of [
      "hoje",
      "ontem",
      "ultimos7",
      "ultimos30",
      "mesAtual",
      "mesAnterior",
    ] as const) {
      const intervalo = calcularPeriodoRapido(tipo, "2026-12-28");
      const r = periodoAnteriorEquivalente(intervalo, "2026-12-28");
      assert.ok(r.dataInicial <= r.dataFinal && r.dataFinal < intervalo.dataInicial, tipo);
    }
  });

  test("personalizado que avança no futuro compara só os dias decorridos", () => {
    assert.deepEqual(anterior("2026-12-27", "2027-01-10"), ["2026-12-25", "2026-12-26"]);
  });
});

describe("Comparação", () => {
  test("sem base anterior não há variação", () => {
    assert.equal(comparar(5, 0).variacao, null);
    assert.equal(comparar(5, null).diferenca, null);
    assert.equal(comparar(3, 4).variacao, -0.25);
  });

  test("resumos: período anterior sem dados", () => {
    const c = compararResumos(
      calcular(entrada([extra()])).resumo,
      calcular(entrada([], { atendimentos: [] })).resumo,
    );
    assert.equal(c.quantidade.variacao, null);
    assert.equal(c.adesao.diferenca, null);
    assert.equal(c.quantidade.atual, 1);
  });
});
