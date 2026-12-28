/// <reference types="node" />
/*
 * Serviços Extras: endpoints (permissão, validação, consultas) e interface.
 * Executar: node --test "src/lib/__tests__/*.test.ts"
 *
 * Sem banco e sem dependências novas: o Vite do projeto carrega os arquivos
 * reais; só o Prisma, a sessão e o transporte do TanStack Start são trocados
 * por dublês. A validação (Zod) e exigirDono são os de produção.
 */
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { after, before, describe, test } from "node:test";

import { createServer, type Plugin, type ViteDevServer } from "vite";

type Registro = { modelo: string; metodo: string; args: Record<string, unknown> };
type Dubles = {
  usuario: { id: string; papel: string } | null;
  consultas: Registro[];
  respostas: Record<string, unknown>;
};

const dubles: Dubles = { usuario: null, consultas: [], respostas: {} };
(globalThis as unknown as { __dublesExtras: Dubles }).__dublesExtras = dubles;

const MODULOS: [RegExp, string][] = [
  [
    /prisma\.server$/,
    `const d = globalThis.__dublesExtras;
     export const prisma = new Proxy({}, { get: (_, modelo) => new Proxy({}, { get: (_, metodo) =>
       async (args) => { d.consultas.push({ modelo, metodo, args }); return d.respostas[modelo + "." + metodo]; } }) });`,
  ],
  [
    /session\.server$/,
    `export const obterUsuarioAtual = async () => globalThis.__dublesExtras.usuario;`,
  ],
  [
    /^@tanstack\/react-start$/,
    `export const useServerFn = (f) => f;
     export function createServerFn() {
       let schema = null;
       const api = {
         validator: (s) => ((schema = s), api),
         handler: (h) => async (p) => h({ data: schema ? schema.parse(p?.data) : undefined }),
       };
       return api;
     }`,
  ],
];

const plugin: Plugin = {
  name: "dubles-servicos-extras",
  enforce: "pre",
  resolveId(id) {
    const indice = MODULOS.findIndex(([padrao]) => padrao.test(id));
    return indice >= 0 ? `\0duble:${indice}` : null;
  },
  load(id) {
    return id.startsWith("\0duble:") ? MODULOS[Number(id.slice(7))][1] : null;
  },
};

let vite: ViteDevServer;
// Tipos frouxos de propósito: os módulos são carregados em tempo de execução.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let api: any, Conteudo: any, Distribuicao: any, react: any, dom: any;

const DONO = { id: "u1", papel: "DONO" };
const PERIODO = { dataInicial: "2026-12-14", dataFinal: "2026-12-20" };

const ITEM = {
  id: "i1",
  agendamentoId: "a1",
  servicoId: "s_barba",
  status: "ATIVO",
  quantidade: 1,
  precoUnitarioCentavos: 4000,
  valorFinalCentavos: 4000,
  valorRecebidoCentavos: 3500,
  cobertoAssinatura: false,
  tratamentoRemocao: null,
  agendamento: {
    inicio: new Date("2026-12-15T15:00:00Z"),
    status: "CONCLUIDO",
    profissionalId: "p1",
    cliente: { nome: "Cliente" },
    profissional: { nome: "Ana" },
  },
  apuracoes: [
    {
      status: "APURADA",
      custoDiretoCentavos: null,
      lancamentos: [{ valorCentavos: 1400, status: "PENDENTE" }],
    },
  ],
};

function preparar(itens: unknown[] = [ITEM], concluidos = 4) {
  dubles.usuario = DONO;
  dubles.consultas = [];
  dubles.respostas = {
    "profissional.findMany": [
      { id: "p1", nome: "Ana", ativo: true },
      { id: "p2", nome: "Carlos", ativo: false },
    ],
    "servico.findMany": [
      { id: "s_barba_v1", nome: "Barba", ativo: false, criadoEm: new Date("2026-01-01") },
      { id: "s_barba", nome: "Barba", ativo: true, criadoEm: new Date("2026-06-01") },
    ],
    "agendamento.groupBy": concluidos
      ? [
          {
            profissionalId: "p1",
            _count: { _all: concluidos },
            _sum: { valorPagoCentavos: 14000 },
          },
        ]
      : [],
    "agendamento.findMany": [],
    "itemVendaProduto.aggregate": { _sum: { totalCentavos: null } },
    "pagamentoAssinatura.aggregate": { _sum: { valorCentavos: null } },
    "itemAtendimento.findMany": itens,
    "itemAtendimento.count": itens.length,
  };
}

const consultas = (modelo: string, metodo: string) =>
  dubles.consultas.filter((c) => c.modelo === modelo && c.metodo === metodo);

before(async () => {
  const raiz = fileURLToPath(new URL("../../../", import.meta.url));
  vite = await createServer({
    root: raiz,
    configFile: false,
    envFile: false,
    appType: "custom",
    logLevel: "error",
    plugins: [plugin],
    esbuild: { jsx: "automatic" },
    resolve: { alias: { "@": `${raiz}src` } },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    // Pacotes externos não passam pelos plugins: o transporte precisa passar.
    ssr: { noExternal: ["@tanstack/react-start"] },
  });
  const pasta = "/src/components/relatorios/servicos-extras";
  api = await vite.ssrLoadModule("/src/lib/api/servicos-extras.functions.ts");
  Conteudo = (await vite.ssrLoadModule(`${pasta}/ConteudoExtras.tsx`)).ConteudoExtras;
  Distribuicao = (await vite.ssrLoadModule(`${pasta}/GraficosExtras.tsx`)).DistribuicaoTipos;
  react = await import("react");
  dom = await import("react-dom/server");
});

after(() => vite?.close());

describe("API: permissão e validação", () => {
  const chamadas = [
    ["adminMetricasServicosExtras", { data: PERIODO }],
    ["adminListarServicosExtras", { data: { ...PERIODO, pagina: 1 } }],
    ["adminOpcoesServicosExtras", undefined],
  ] as const;

  test("só o administrador acessa; os demais não disparam consultas", async () => {
    for (const [nome, args] of chamadas) {
      for (const [usuario, erro] of [
        [null, /logado/],
        [{ id: "u2", papel: "FUNCIONARIO" }, /Acesso negado/],
        [{ id: "u3", papel: "CLIENTE" }, /Acesso negado/],
      ] as const) {
        preparar();
        dubles.usuario = usuario;
        await assert.rejects(api[nome](args), erro, nome);
        assert.equal(dubles.consultas.length, 0);
      }
      preparar();
      await api[nome](args);
      assert.ok(dubles.consultas.length > 0);
    }
  });

  test("período inválido, invertido ou acima do limite é recusado", async () => {
    preparar();
    for (const [dataInicial, dataFinal] of [
      ["2026-02-30", "2026-03-01"],
      ["2026-12-20", "2026-12-14"],
      ["2025-01-01", "2026-12-31"],
    ]) {
      await assert.rejects(api.adminMetricasServicosExtras({ data: { dataInicial, dataFinal } }));
    }
    await assert.rejects(api.adminListarServicosExtras({ data: { ...PERIODO, pagina: 0 } }));
    assert.equal(dubles.consultas.length, 0);
  });

  test("filtros desconhecidos são recusados, sem cair no consolidado", async () => {
    preparar();
    await assert.rejects(
      api.adminMetricasServicosExtras({ data: { ...PERIODO, profissionalId: "x" } }),
      /Profissional não encontrado/,
    );
    await assert.rejects(
      api.adminMetricasServicosExtras({ data: { ...PERIODO, servicoId: "x" } }),
      /Serviço não encontrado/,
    );
  });
});

describe("API: consultas", () => {
  test("métricas usam origem EXTRA, limites de São Paulo e o período anterior", async () => {
    preparar();
    const r = await api.adminMetricasServicosExtras({ data: PERIODO });
    const [atual, anterior] = consultas("itemAtendimento", "findMany").map(
      (c) => c.args.where as { origem: string; agendamento: { inicio: { gte: Date; lt: Date } } },
    );

    assert.equal(atual.origem, "EXTRA");
    assert.equal(atual.agendamento.inicio.gte.toISOString(), "2026-12-14T03:00:00.000Z");
    assert.equal(atual.agendamento.inicio.lt.toISOString(), "2026-12-21T03:00:00.000Z");
    assert.equal(anterior.agendamento.inicio.gte.toISOString(), "2026-12-07T03:00:00.000Z");
    assert.equal(r.resumo.liquidoCentavos, 3500);
    assert.equal(r.resumo.descontosCentavos, 500);
    assert.equal(r.resumo.adesao, 0.25);
    assert.equal(r.resumo.participacaoFaturamento, 0.25);
    assert.ok(dubles.consultas.length <= 12, "número fixo e pequeno de consultas");
  });

  test("filtros combinados: profissional inativo e todas as versões do serviço", async () => {
    preparar();
    await api.adminListarServicosExtras({
      data: { ...PERIODO, profissionalId: "p2", servicoId: "s_barba_v1", pagina: 3 },
    });
    const { where, skip, take } = consultas("itemAtendimento", "findMany")[0].args as {
      where: {
        servicoId: { in: string[] };
        status: string;
        agendamento: { profissionalId: string; status: string };
      };
      skip: number;
      take: number;
    };

    assert.deepEqual(where.servicoId.in.sort(), ["s_barba", "s_barba_v1"]);
    assert.equal(where.agendamento.profissionalId, "p2");
    assert.equal(where.agendamento.status, "CONCLUIDO");
    assert.equal(where.status, "ATIVO");
    assert.deepEqual([skip, take], [40, 20]);
  });

  test("por profissional, assinaturas não entram no faturamento", async () => {
    preparar();
    await api.adminMetricasServicosExtras({ data: { ...PERIODO, profissionalId: "p1" } });
    assert.equal(consultas("pagamentoAssinatura", "aggregate").length, 0);
  });

  test("somente leitura", async () => {
    preparar();
    await api.adminMetricasServicosExtras({ data: PERIODO });
    await api.adminListarServicosExtras({ data: PERIODO });
    await api.adminOpcoesServicosExtras();
    for (const c of dubles.consultas) {
      assert.match(c.metodo, /^(findMany|groupBy|aggregate|count)$/);
    }
  });
});

describe("Interface", () => {
  const renderizar = (componente: unknown, props: unknown): string =>
    dom.renderToStaticMarkup(react.createElement(componente, props)).replace(/&nbsp;|\u00a0/g, " ");

  test("mostra os indicadores e não apresenta margem sem custo", async () => {
    preparar();
    const html = renderizar(Conteudo, {
      dados: await api.adminMetricasServicosExtras({ data: PERIODO }),
    });

    for (const texto of [
      "Extras realizados",
      "Faturamento bruto",
      "R$ 40,00",
      "R$ 35,00",
      "Taxa de adesão",
      "Ranking de serviços extras",
      "Ranking de profissionais",
      "Combinações mais frequentes",
      "Indisponível",
      "sem custo informado",
    ]) {
      assert.ok(html.includes(texto), texto);
    }
    assert.ok(!/NaN|Infinity|undefined/.test(html));
  });

  test("período vazio mostra o estado sem dados, sem gráficos nem NaN", async () => {
    preparar([], 0);
    const html = renderizar(Conteudo, {
      dados: await api.adminMetricasServicosExtras({ data: PERIODO }),
    });

    assert.ok(html.includes("Nenhum serviço extra realizado neste período"));
    assert.ok(html.includes("Sem base no período anterior"));
    assert.ok(!html.includes("Evolução no período"));
    assert.ok(!/NaN|Infinity|undefined/.test(html));
  });

  test("tabelas rolam dentro do próprio bloco em telas estreitas", async () => {
    preparar();
    const html = renderizar(Conteudo, {
      dados: await api.adminMetricasServicosExtras({ data: PERIODO }),
    });
    const largas = html.match(/<div class="overflow-x-auto"[^>]*><table/g) ?? [];

    assert.equal(largas.length, 2);
  });

  test("distribuição agrupa a cauda em Outros", () => {
    const servicos = Array.from({ length: 9 }, (_, i) => ({
      tipoId: `t${i}`,
      nome: `Serviço ${i}`,
      quantidade: 1,
      fracaoQuantidade: 1 / 9,
    }));
    const html = renderizar(Distribuicao, { servicos });

    assert.ok(html.includes("Outros (2)"));
    assert.ok(!html.includes("Serviço 7"));
  });
});
