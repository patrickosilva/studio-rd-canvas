/// <reference types="node" />
/*
 * Testes dos indicadores financeiros por profissional e da consolidação.
 * Executar: node --test "src/lib/__tests__/*.test.ts"
 *
 * Os percentuais usados aqui são somente dados de teste: o cálculo das
 * comissões vem das regras configuradas (snapshot das apurações).
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { calcularDistribuicao } from "../financeiro-calculo.ts";
import {
  type ApuracaoParaIndicadores,
  type AtendimentoParaIndicadores,
  type EntradaIndicadores,
  type ItemVendaParaIndicadores,
  calcularIndicadoresFinanceiros,
  indicadoresVisiveisAoBarbeiro,
} from "../financeiro-profissional.ts";

// Ids técnicos arbitrários: nada depende do nome do profissional.
const RICHARD = { id: "prof_a1", nome: "Richard", ativo: true };
const JHON = { id: "prof_b2", nome: "Jhonattan", ativo: true };
const STUDIO = { id: "prof_c3", nome: "Studio RD", ativo: true };
const BARBEARIA = { id: "benef_barbearia", nome: "Barbearia", tipo: "BARBEARIA" };
const DONO = { id: "benef_dono", nome: "Proprietário", tipo: "PROPRIETARIO" };

let seq = 0;

function atendimento(
  p: Partial<AtendimentoParaIndicadores> & { profissionalId: string },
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

function item(
  p: Partial<ItemVendaParaIndicadores> & { profissionalId: string },
): ItemVendaParaIndicadores {
  seq += 1;
  return {
    id: `item_${seq}`,
    vendaId: `venda_${seq}`,
    clienteId: null,
    produtoId: "prd_pomada",
    nomeProduto: "Pomada",
    quantidade: 1,
    subtotalCentavos: 5000,
    descontoCentavos: 0,
    totalCentavos: 5000,
    statusVenda: "CONCLUIDA",
    ...p,
  };
}

/**
 * Apuração gerada pelo MESMO cálculo usado no backend (calcularDistribuicao):
 * comissão do profissional, participação do proprietário e restante da barbearia.
 */
function apuracao(params: {
  profissional: { id: string; nome: string };
  baseCentavos: number;
  comissaoBps: number;
  participacaoDonoBps?: number;
  tipoItem?: "SERVICO" | "PRODUTO";
  custoDiretoCentavos?: number | null;
  statusComissao?: "PENDENTE" | "PAGO";
}): ApuracaoParaIndicadores {
  const r = calcularDistribuicao({
    baseCentavos: params.baseCentavos,
    profissional: params.profissional,
    comissaoBps: params.comissaoBps,
    parcelas: params.participacaoDonoBps
      ? [{ beneficiarioId: DONO.id, nome: DONO.nome, percentualBps: params.participacaoDonoBps }]
      : [],
    restante: { beneficiarioId: BARBEARIA.id, nome: BARBEARIA.nome },
  });

  assert.ok(r.ok);

  return {
    profissionalId: params.profissional.id,
    tipoItem: params.tipoItem ?? "SERVICO",
    status: "APURADA",
    valorEfetivoCentavos: params.baseCentavos,
    custoDiretoCentavos: params.custoDiretoCentavos === undefined ? 0 : params.custoDiretoCentavos,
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
          l.beneficiarioId === BARBEARIA.id
            ? "BARBEARIA"
            : l.beneficiarioId
              ? "PROPRIETARIO"
              : null,
      })),
  };
}

function entrada(p: Partial<EntradaIndicadores>): EntradaIndicadores {
  return {
    profissionais: [RICHARD, JHON, STUDIO],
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

const de = (r: ReturnType<typeof calcularIndicadoresFinanceiros>, id: string) => {
  const p = r.profissionais.find((x) => x.profissional.id === id);
  assert.ok(p, `profissional ${id} ausente`);
  return p;
};

describe("cenário: atendimentos simultâneos de profissionais diferentes", () => {
  // Richard: R$ 100 com 40%; Jhonattan: R$ 80 com 50%, no mesmo horário.
  const r = calcularIndicadoresFinanceiros(
    entrada({
      atendimentos: [
        atendimento({
          profissionalId: RICHARD.id,
          valorPagoCentavos: 10000,
          precoOriginalCentavos: 10000,
          precoTabelaCentavos: 10000,
        }),
        atendimento({
          profissionalId: JHON.id,
          valorPagoCentavos: 8000,
          precoOriginalCentavos: 8000,
          precoTabelaCentavos: 8000,
        }),
      ],
      apuracoes: [
        apuracao({ profissional: RICHARD, baseCentavos: 10000, comissaoBps: 4000 }),
        apuracao({ profissional: JHON, baseCentavos: 8000, comissaoBps: 5000 }),
      ],
    }),
  );

  test("Richard: receita 100, comissão 40, restante 60", () => {
    const p = de(r, RICHARD.id);
    assert.equal(p.receita.liquidoCentavos, 10000);
    assert.equal(p.comissoes.geradasCentavos, 4000);
    assert.equal(p.restanteAposComissaoCentavos, 6000);
  });

  test("Jhonattan: receita 80, comissão 40, restante 40", () => {
    const p = de(r, JHON.id);
    assert.equal(p.receita.liquidoCentavos, 8000);
    assert.equal(p.comissoes.geradasCentavos, 4000);
    assert.equal(p.restanteAposComissaoCentavos, 4000);
  });

  test("consolidado: receita 180, comissões 80, restante 100, conciliado", () => {
    assert.equal(r.consolidado.receitaTotalCentavos, 18000);
    assert.equal(r.consolidado.comissoesGeradasCentavos, 8000);
    assert.equal(r.consolidado.restanteAposComissoesCentavos, 10000);
    assert.equal(r.conciliacao.ok, true);
  });

  test("profissional sem movimento aparece zerado (não herda valores)", () => {
    const p = de(r, STUDIO.id);
    assert.equal(p.receita.liquidoCentavos, 0);
    assert.equal(p.comissoes.geradasCentavos, 0);
  });
});

describe("produtos, descontos, estornos e cancelamentos", () => {
  test("venda atribuída ao vendedor do item, com desconto e comissão de produto", () => {
    const r = calcularIndicadoresFinanceiros(
      entrada({
        itensVenda: [
          item({
            profissionalId: JHON.id,
            subtotalCentavos: 6000,
            descontoCentavos: 1000,
            totalCentavos: 5000,
            quantidade: 2,
          }),
        ],
        apuracoes: [
          apuracao({
            profissional: JHON,
            baseCentavos: 5000,
            comissaoBps: 1000,
            tipoItem: "PRODUTO",
            custoDiretoCentavos: 2000,
          }),
        ],
      }),
    );
    const p = de(r, JHON.id);
    assert.equal(p.receita.produtosCentavos, 5000);
    assert.equal(p.receita.descontosCentavos, 1000);
    assert.equal(p.receita.brutoCentavos, 6000);
    assert.equal(p.comissoes.produtosCentavos, 500);
    assert.equal(p.comissoes.servicosCentavos, 0);
    assert.equal(p.produtos[0].quantidade, 2);
    assert.equal(de(r, RICHARD.id).receita.produtosCentavos, 0);
    assert.equal(p.margemContribuicao.valorCentavos, 5000 - 500 - 2000);
  });

  test("venda com dois vendedores: cada item vai para o seu vendedor, sem duplicar", () => {
    const vendaId = "venda_compartilhada";
    const r = calcularIndicadoresFinanceiros(
      entrada({
        itensVenda: [
          item({
            vendaId,
            profissionalId: RICHARD.id,
            totalCentavos: 3000,
            subtotalCentavos: 3000,
          }),
          item({ vendaId, profissionalId: JHON.id, totalCentavos: 7000, subtotalCentavos: 7000 }),
        ],
      }),
    );
    assert.equal(de(r, RICHARD.id).receita.produtosCentavos, 3000);
    assert.equal(de(r, JHON.id).receita.produtosCentavos, 7000);
    assert.equal(r.consolidado.receitaProdutosCentavos, 10000);
    assert.equal(r.conciliacao.ok, true);
  });

  test("venda cancelada/estornada não é receita nem comissão", () => {
    const r = calcularIndicadoresFinanceiros(
      entrada({
        // Apuração estornada não chega aqui (só apurações ativas são carregadas).
        itensVenda: [
          item({ profissionalId: RICHARD.id, statusVenda: "ESTORNADA", totalCentavos: 4000 }),
        ],
      }),
    );
    const p = de(r, RICHARD.id);
    assert.equal(p.receita.produtosCentavos, 0);
    assert.equal(p.receita.vendasEstornadasCentavos, 4000);
    assert.equal(p.comissoes.geradasCentavos, 0);
    assert.equal(r.consolidado.receitaTotalCentavos, 0);
  });

  test("lançamentos estornados não contam como comissão", () => {
    const ap = apuracao({ profissional: RICHARD, baseCentavos: 10000, comissaoBps: 4000 });
    ap.lancamentos = ap.lancamentos.map((l) => ({ ...l, status: "ESTORNADO" }));
    const r = calcularIndicadoresFinanceiros(entrada({ apuracoes: [ap] }));
    assert.equal(de(r, RICHARD.id).comissoes.geradasCentavos, 0);
    assert.equal(r.consolidado.comissoesGeradasCentavos, 0);
  });

  test("cupom em atendimento: desconto separado, comissão sobre o valor efetivo", () => {
    const r = calcularIndicadoresFinanceiros(
      entrada({
        atendimentos: [
          atendimento({
            profissionalId: RICHARD.id,
            precoOriginalCentavos: 10000,
            valorPagoCentavos: 9000,
          }),
        ],
        apuracoes: [apuracao({ profissional: RICHARD, baseCentavos: 9000, comissaoBps: 4000 })],
      }),
    );
    const p = de(r, RICHARD.id);
    assert.equal(p.receita.brutoCentavos, 10000);
    assert.equal(p.receita.descontosCentavos, 1000);
    assert.equal(p.receita.liquidoCentavos, 9000);
    assert.equal(p.comissoes.geradasCentavos, 3600);
  });

  test("agendamentos não realizados não geram receita nem comissão", () => {
    const r = calcularIndicadoresFinanceiros(
      entrada({
        atendimentos: [
          atendimento({ profissionalId: RICHARD.id, status: "CONFIRMADO" }),
          atendimento({ profissionalId: RICHARD.id, status: "SOLICITADO" }),
          atendimento({ profissionalId: RICHARD.id, status: "CANCELADO_CLIENTE" }),
          atendimento({ profissionalId: RICHARD.id, status: "FALTOU" }),
        ],
      }),
    );
    const p = de(r, RICHARD.id);
    assert.equal(p.atendimentos.realizados, 0);
    assert.equal(p.receita.liquidoCentavos, 0);
    assert.equal(p.receita.recebidoCentavos, 0);
    assert.equal(p.receita.pendenteRecebimentoCentavos, 20000);
    assert.equal(p.atendimentos.emAberto, 2);
    assert.equal(p.atendimentos.perdidos, 2);
    assert.equal(r.consolidado.receitaTotalCentavos, 0);
  });
});

describe("assinaturas e receitas não atribuídas", () => {
  test("pagamento do plano é não atribuído; uso do benefício vale zero (sem dupla contagem)", () => {
    const r = calcularIndicadoresFinanceiros(
      entrada({
        atendimentos: [
          atendimento({
            profissionalId: RICHARD.id,
            formaPagamento: "ASSINATURA",
            valorPagoCentavos: 0,
          }),
          atendimento({
            profissionalId: RICHARD.id,
            valorPagoCentavos: 5000,
            precoOriginalCentavos: 5000,
          }),
        ],
        apuracoes: [
          apuracao({ profissional: RICHARD, baseCentavos: 0, comissaoBps: 4000 }),
          apuracao({ profissional: RICHARD, baseCentavos: 5000, comissaoBps: 4000 }),
        ],
        pagamentosAssinatura: [{ valorCentavos: 12000 }],
      }),
    );
    const p = de(r, RICHARD.id);
    assert.equal(p.atendimentos.realizados, 2);
    assert.equal(p.atendimentos.porAssinatura, 1);
    assert.equal(p.receita.servicosCentavos, 5000);
    assert.equal(p.receita.descontosCentavos, 0, "assinatura não é desconto");
    assert.equal(p.comissoes.geradasCentavos, 2000);
    assert.equal(p.ticketMedioCentavos, 5000, "ticket médio ignora atendimento por assinatura");
    assert.deepEqual(r.naoAtribuido, { assinaturasCentavos: 12000, quantidadeAssinaturas: 1 });
    assert.equal(r.consolidado.receitaTotalCentavos, 17000);
    assert.equal(r.conciliacao.ok, true);
  });

  test("recorte individual não inclui receitas não atribuídas", () => {
    const r = calcularIndicadoresFinanceiros(
      entrada({
        profissionais: [RICHARD],
        incluirNaoAtribuido: false,
        pagamentosAssinatura: [{ valorCentavos: 12000 }],
      }),
    );
    assert.equal(r.naoAtribuido, null);
    assert.equal(r.consolidado.receitaTotalCentavos, 0);
  });
});

describe("comissões pagas x pendentes, participações e margem", () => {
  test("comissão gerada não é considerada paga", () => {
    const r = calcularIndicadoresFinanceiros(
      entrada({
        apuracoes: [
          apuracao({
            profissional: RICHARD,
            baseCentavos: 10000,
            comissaoBps: 4000,
            statusComissao: "PAGO",
          }),
          apuracao({ profissional: RICHARD, baseCentavos: 5000, comissaoBps: 4000 }),
        ],
        repasses: [{ profissionalId: RICHARD.id, valorCentavos: 4000 }],
        comissoesACompensar: [{ profissionalId: RICHARD.id, valorCentavos: 800 }],
      }),
    );
    const p = de(r, RICHARD.id);
    assert.equal(p.comissoes.geradasCentavos, 6000);
    assert.equal(p.comissoes.pagasCentavos, 4000);
    assert.equal(p.comissoes.pendentesCentavos, 2000);
    assert.equal(p.comissoes.repassesPagosNoPeriodoCentavos, 4000);
    assert.equal(p.comissoes.aCompensarCentavos, 800);
    assert.equal(r.consolidado.comissoesPagasCentavos, 4000);
    assert.equal(r.consolidado.comissoesPendentesCentavos, 2000);
  });

  test("participações: barbearia e proprietário somam a base junto com a comissão", () => {
    const r = calcularIndicadoresFinanceiros(
      entrada({
        atendimentos: [atendimento({ profissionalId: RICHARD.id, valorPagoCentavos: 10000 })],
        apuracoes: [
          apuracao({
            profissional: RICHARD,
            baseCentavos: 10000,
            comissaoBps: 4000,
            participacaoDonoBps: 1000,
          }),
        ],
      }),
    );
    const p = de(r, RICHARD.id);
    assert.equal(p.comissoes.geradasCentavos, 4000);
    assert.equal(p.participacoes.proprietarioEDemaisCentavos, 1000);
    assert.equal(p.participacoes.barbeariaCentavos, 5000);
    assert.equal(
      p.comissoes.geradasCentavos +
        p.participacoes.proprietarioEDemaisCentavos +
        p.participacoes.barbeariaCentavos,
      p.receita.liquidoCentavos,
    );
  });

  test("margem indisponível quando faltam custos ou apurações", () => {
    const r = calcularIndicadoresFinanceiros(
      entrada({
        atendimentos: [atendimento({ profissionalId: RICHARD.id, temApuracao: false })],
        apuracoes: [
          apuracao({
            profissional: RICHARD,
            baseCentavos: 5000,
            comissaoBps: 4000,
            custoDiretoCentavos: null,
          }),
        ],
      }),
    );
    const p = de(r, RICHARD.id);
    assert.equal(p.margemContribuicao.valorCentavos, null);
    assert.match(p.margemContribuicao.motivoIndisponivel ?? "", /sem custo/);
    assert.equal(p.pendencias.atendimentosSemApuracao, 1);
  });

  test("clientes distintos e quantidade de atendimentos por profissional", () => {
    const r = calcularIndicadoresFinanceiros(
      entrada({
        atendimentos: [
          atendimento({ profissionalId: JHON.id, clienteId: "c1" }),
          atendimento({ profissionalId: JHON.id, clienteId: "c1" }),
          atendimento({ profissionalId: JHON.id, clienteId: "c2" }),
        ],
        itensVenda: [item({ profissionalId: JHON.id, clienteId: "c3" })],
      }),
    );
    const p = de(r, JHON.id);
    assert.equal(p.atendimentos.realizados, 3);
    assert.equal(p.clientesAtendidos, 3);
    assert.equal(p.servicos[0].quantidade, 3);
  });
});

describe("visão do barbeiro", () => {
  test("não expõe custos, margem nem participações de beneficiários", () => {
    const r = calcularIndicadoresFinanceiros(
      entrada({
        apuracoes: [
          apuracao({
            profissional: RICHARD,
            baseCentavos: 10000,
            comissaoBps: 4000,
            participacaoDonoBps: 1000,
          }),
        ],
      }),
    );
    const visao = indicadoresVisiveisAoBarbeiro(de(r, RICHARD.id)) as Record<string, unknown>;
    assert.equal("custos" in visao, false);
    assert.equal("margemContribuicao" in visao, false);
    assert.equal("participacoes" in visao, false);
    assert.equal("restanteAposComissaoCentavos" in visao, false);
  });
});

describe("conciliação com muitos registros", () => {
  test("soma dos individuais + não atribuído = consolidado", () => {
    const profs = [RICHARD, JHON, STUDIO];
    const atendimentos: AtendimentoParaIndicadores[] = [];
    const itensVenda: ItemVendaParaIndicadores[] = [];
    const apuracoes: ApuracaoParaIndicadores[] = [];

    for (let i = 0; i < 90; i += 1) {
      const prof = profs[i % 3];
      const valor = 3000 + ((i * 1733) % 9001);
      atendimentos.push(
        atendimento({
          profissionalId: prof.id,
          valorPagoCentavos: valor,
          precoOriginalCentavos: valor + (i % 4) * 100,
        }),
      );
      apuracoes.push(apuracao({ profissional: prof, baseCentavos: valor, comissaoBps: 3333 + i }));

      if (i % 5 === 0) {
        itensVenda.push(
          item({
            profissionalId: prof.id,
            totalCentavos: (valor / 2) | 0,
            subtotalCentavos: (valor / 2) | 0,
          }),
        );
      }
    }

    const r = calcularIndicadoresFinanceiros(
      entrada({
        atendimentos,
        itensVenda,
        apuracoes,
        pagamentosAssinatura: [{ valorCentavos: 9990 }, { valorCentavos: 15000 }],
      }),
    );

    assert.equal(r.conciliacao.ok, true);
    assert.equal(r.conciliacao.diferencaReceitaCentavos, 0);
    assert.equal(r.conciliacao.diferencaComissoesCentavos, 0);
    assert.equal(
      r.profissionais.reduce((s, p) => s + p.atendimentos.realizados, 0),
      r.consolidado.atendimentosRealizados,
    );
    for (const p of r.profissionais) {
      assert.ok(Number.isInteger(p.receita.liquidoCentavos));
      assert.ok(Number.isInteger(p.comissoes.geradasCentavos));
    }
  });
});

describe("descontos consolidados com serviços extras", () => {
  // Visita: Corte R$ 50 com cupom de R$ 10 (paga R$ 40) + Barba extra R$ 30.
  // valorPagoCentavos do agendamento = 7000 (soma dos itens recebidos).
  const visitaComExtraECupom = () =>
    atendimento({
      profissionalId: RICHARD.id,
      precoOriginalCentavos: 5000,
      precoTabelaCentavos: 5000,
      valorPagoCentavos: 7000,
      itens: [
        {
          servicoId: "srv_corte",
          nome: "Corte",
          valorOriginalCentavos: 5000,
          valorFinalCentavos: 4000,
          valorRecebidoCentavos: 4000,
          cobertoAssinatura: false,
        },
        {
          servicoId: "srv_barba",
          nome: "Barba",
          valorOriginalCentavos: 3000,
          valorFinalCentavos: 3000,
          valorRecebidoCentavos: 3000,
          cobertoAssinatura: false,
        },
      ],
    });

  test("desconto do cupom no principal é contado uma única vez no individual e no consolidado", () => {
    const r = calcularIndicadoresFinanceiros(entrada({ atendimentos: [visitaComExtraECupom()] }));
    const p = de(r, RICHARD.id);

    assert.equal(p.receita.descontosCentavos, 1000);
    assert.equal(p.receita.brutoCentavos, 8000);
    assert.equal(p.receita.liquidoCentavos, 7000);
    assert.equal(r.consolidado.descontosCentavos, 1000);
    assert.equal(r.conciliacao.diferencaDescontosCentavos, 0);
    assert.equal(r.conciliacao.ok, true);
  });

  test("extra com desconto rateado e principal coberto por assinatura", () => {
    const visita = atendimento({
      profissionalId: JHON.id,
      formaPagamento: "ASSINATURA",
      precoOriginalCentavos: 5000,
      precoTabelaCentavos: 5000,
      valorPagoCentavos: 2500,
      itens: [
        {
          servicoId: "srv_corte",
          nome: "Corte",
          valorOriginalCentavos: 5000,
          valorFinalCentavos: 0,
          valorRecebidoCentavos: 0,
          cobertoAssinatura: true,
        },
        {
          servicoId: "srv_barba",
          nome: "Barba",
          valorOriginalCentavos: 3000,
          valorFinalCentavos: 2500,
          valorRecebidoCentavos: 2500,
          cobertoAssinatura: false,
        },
      ],
    });
    const r = calcularIndicadoresFinanceiros(entrada({ atendimentos: [visita] }));

    // Cobertura da assinatura não é desconto; o abatimento de R$ 5 no extra é.
    assert.equal(de(r, JHON.id).receita.descontosCentavos, 500);
    assert.equal(r.consolidado.descontosCentavos, 500);
  });

  test("soma dos descontos individuais = consolidado (visitas com e sem itens, produtos)", () => {
    const r = calcularIndicadoresFinanceiros(
      entrada({
        atendimentos: [
          visitaComExtraECupom(),
          atendimento({
            profissionalId: JHON.id,
            precoOriginalCentavos: 10000,
            valorPagoCentavos: 9000,
          }),
        ],
        itensVenda: [
          item({
            profissionalId: STUDIO.id,
            subtotalCentavos: 5000,
            descontoCentavos: 700,
            totalCentavos: 4300,
          }),
        ],
      }),
    );
    const soma = r.profissionais.reduce((s, p) => s + p.receita.descontosCentavos, 0);

    assert.equal(soma, 1000 + 1000 + 700);
    assert.equal(r.consolidado.descontosCentavos, soma);
  });
});
