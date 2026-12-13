/// <reference types="node" />
/*
 * Serviços de um atendimento (principal + extras) e exemplos de comissão.
 * Executar: node --test "src/lib/__tests__/*.test.ts"
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { calcularDistribuicao, calcularValoresAtendimento } from "../financeiro-calculo.ts";
import {
  alocarRecebimento,
  avaliarInclusaoExtra,
  avaliarRemocaoExtra,
  chaveApuracaoExtra,
  duracaoTotalItens,
  totalExtras,
  totalPrevistoItens,
  type ItemFinanceiroAtendimento,
} from "../itens-atendimento.ts";

function item(
  parcial: Partial<ItemFinanceiroAtendimento> & { valorFinalCentavos: number },
): ItemFinanceiroAtendimento {
  return {
    id: parcial.id ?? null,
    origem: parcial.origem ?? "EXTRA",
    servicoId: parcial.servicoId ?? "s",
    nomeServico: parcial.nomeServico ?? "Serviço",
    precoUnitarioCentavos: parcial.precoUnitarioCentavos ?? parcial.valorFinalCentavos,
    quantidade: parcial.quantidade ?? 1,
    duracaoMinutos: parcial.duracaoMinutos ?? 30,
    descontoCentavos: parcial.descontoCentavos ?? 0,
    valorFinalCentavos: parcial.valorFinalCentavos,
    valorRecebidoCentavos: parcial.valorRecebidoCentavos ?? null,
    cobertoAssinatura: parcial.cobertoAssinatura ?? false,
    formaPagamento: parcial.formaPagamento ?? null,
    custoVariavelCentavos: parcial.custoVariavelCentavos ?? null,
    minutosAgendaAdicionados: parcial.minutosAgendaAdicionados ?? 0,
    incluidoAposConclusao: parcial.incluidoAposConclusao ?? false,
  };
}

const PROF = { id: "p1", nome: "Barbeiro" };
const RESTANTE = { beneficiarioId: "barbearia", nome: "Barbearia" };

function comissao(baseCentavos: number, bps: number): number {
  const r = calcularDistribuicao({
    baseCentavos,
    profissional: PROF,
    comissaoBps: bps,
    parcelas: [],
    restante: RESTANTE,
  });
  assert.equal(r.ok, true);
  if (!r.ok) return -1;
  return r.linhas.find((l) => l.papel === "COMISSAO_PROFISSIONAL")!.valorCentavos;
}

describe("Exemplo 1: 1 visita, 3 serviços, comissões individuais", () => {
  const itens = [
    item({
      origem: "AGENDADO",
      nomeServico: "Corte",
      valorFinalCentavos: 5000,
      duracaoMinutos: 30,
    }),
    item({ nomeServico: "Sobrancelha", valorFinalCentavos: 1500, duracaoMinutos: 10 }),
    item({ nomeServico: "Limpeza", valorFinalCentavos: 2500, duracaoMinutos: 20 }),
  ];
  const recebido = alocarRecebimento(itens, 9000);

  test("receita da visita = 90,00 e alocação exata por serviço", () => {
    assert.equal(totalPrevistoItens(itens), 9000);
    assert.deepEqual(recebido, [5000, 1500, 2500]);
    assert.equal(
      recebido.reduce((s, v) => s + v, 0),
      9000,
    );
    assert.equal(duracaoTotalItens(itens), 60);
  });

  test("comissões 40% / 50% / 20% = 32,50 e restante 57,50", () => {
    const valores = [
      comissao(
        calcularValoresAtendimento({ precoOriginalCentavos: 5000, valorPagoCentavos: recebido[0] })
          .baseCalculoCentavos,
        4000,
      ),
      comissao(
        calcularValoresAtendimento({ precoOriginalCentavos: 1500, valorPagoCentavos: recebido[1] })
          .baseCalculoCentavos,
        5000,
      ),
      comissao(
        calcularValoresAtendimento({ precoOriginalCentavos: 2500, valorPagoCentavos: recebido[2] })
          .baseCalculoCentavos,
        2000,
      ),
    ];
    assert.deepEqual(valores, [2000, 750, 500]);
    const total = valores.reduce((s, v) => s + v, 0);
    assert.equal(total, 3250);
    assert.equal(9000 - total, 5750);
  });
});

describe("Exemplo 2: extra incluído depois, principal já pago", () => {
  test("principal 50 (comissão 20) + extra 15 (comissão 6) = receita 65, comissões 26, nova pendência 6", () => {
    const principal = comissao(5000, 4000);
    const extra = comissao(1500, 4000);
    assert.equal(principal, 2000);
    assert.equal(extra, 600);
    assert.equal(5000 + 1500, 6500);
    assert.equal(principal + extra, 2600);
    // O pagamento de 20,00 do principal não muda; a nova pendência é só a do extra.
    assert.equal(principal + extra - 2000, 600);
  });
});

describe("Assinatura cobre só o serviço agendado", () => {
  const itens = [
    item({
      origem: "AGENDADO",
      nomeServico: "Corte",
      valorFinalCentavos: 5000,
      cobertoAssinatura: true,
    }),
    item({ nomeServico: "Sobrancelha", valorFinalCentavos: 1500 }),
    item({ nomeServico: "Limpeza", valorFinalCentavos: 2500 }),
  ];

  test("corte coberto + R$ 15 + R$ 25 = R$ 40 a receber", () => {
    assert.equal(totalPrevistoItens(itens), 4000);
    assert.equal(totalExtras(itens), 4000);
  });

  test("o principal coberto recebe zero na alocação", () => {
    assert.deepEqual(alocarRecebimento(itens, 4000), [0, 1500, 2500]);
  });

  test("sem extras, o assinante não paga nada", () => {
    assert.equal(totalPrevistoItens([itens[0]]), 0);
    assert.deepEqual(alocarRecebimento([itens[0]], 0), [0]);
  });
});

describe("alocarRecebimento", () => {
  test("rateio proporcional com soma exata em centavos", () => {
    const itens = [
      item({ valorFinalCentavos: 1000 }),
      item({ valorFinalCentavos: 1000 }),
      item({ valorFinalCentavos: 1000 }),
    ];
    const r = alocarRecebimento(itens, 1000);
    assert.equal(
      r.reduce((s, v) => s + v, 0),
      1000,
    );
    assert.ok(r.every((v) => v === 333 || v === 334));
  });

  test("todos com valor zero: o recebido vai para o primeiro não coberto", () => {
    const itens = [
      item({ valorFinalCentavos: 0, cobertoAssinatura: true }),
      item({ valorFinalCentavos: 0 }),
    ];
    assert.deepEqual(alocarRecebimento(itens, 500), [0, 500]);
  });

  test("valor inválido é rejeitado", () => {
    assert.throws(() => alocarRecebimento([item({ valorFinalCentavos: 100 })], -1));
    assert.throws(() => alocarRecebimento([item({ valorFinalCentavos: 100 })], 1.5));
  });
});

describe("Regras de inclusão e remoção de extras", () => {
  test("inclusão direta em solicitado/confirmado; ajuste após conclusão na janela", () => {
    assert.deepEqual(avaliarInclusaoExtra({ status: "SOLICITADO", dentroJanelaAjuste: false }), {
      permitido: true,
      modo: "DIRETO",
    });
    assert.deepEqual(avaliarInclusaoExtra({ status: "CONFIRMADO", dentroJanelaAjuste: false }), {
      permitido: true,
      modo: "DIRETO",
    });
    assert.deepEqual(avaliarInclusaoExtra({ status: "CONCLUIDO", dentroJanelaAjuste: true }), {
      permitido: true,
      modo: "AJUSTE_POS_CONCLUSAO",
    });
    assert.equal(
      avaliarInclusaoExtra({ status: "CONCLUIDO", dentroJanelaAjuste: false }).permitido,
      false,
    );
  });

  test("cancelado, recusado e falta bloqueiam inclusão", () => {
    for (const status of ["CANCELADO_CLIENTE", "CANCELADO_FUNCIONARIO", "RECUSADO", "FALTOU"]) {
      assert.equal(
        avaliarInclusaoExtra({ status, dentroJanelaAjuste: true }).permitido,
        false,
        status,
      );
    }
  });

  test("após a conclusão, só o administrador remove", () => {
    assert.equal(
      avaliarRemocaoExtra({ status: "CONFIRMADO", papel: "FUNCIONARIO", dentroJanelaAjuste: false })
        .permitido,
      true,
    );
    assert.equal(
      avaliarRemocaoExtra({ status: "CONCLUIDO", papel: "FUNCIONARIO", dentroJanelaAjuste: true })
        .permitido,
      false,
    );
    assert.deepEqual(
      avaliarRemocaoExtra({ status: "CONCLUIDO", papel: "DONO", dentroJanelaAjuste: true }),
      { permitido: true, modo: "APOS_CONCLUSAO" },
    );
    assert.equal(
      avaliarRemocaoExtra({ status: "CONCLUIDO", papel: "DONO", dentroJanelaAjuste: false })
        .permitido,
      false,
    );
  });

  test("chave de apuração do extra", () => {
    assert.equal(chaveApuracaoExtra("abc"), "ATENDIMENTO_EXTRA:abc");
  });
});
