/// <reference types="node" />
/*
 * Seleção da agenda exibida ao administrador.
 * Executar: node --test "src/lib/__tests__/*.test.ts"
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  type AgendaProfissional,
  VISAO_GERAL,
  descreverAgenda,
  resolverAgendaSelecionada,
} from "../agenda-selecao.ts";

const richard: AgendaProfissional = {
  id: "p-richard",
  nome: "Richard",
  fotoUrl: null,
  agendamentoPublico: true,
  agendaInterna: false,
};

const jhonattan: AgendaProfissional = {
  id: "p-jhonattan",
  nome: "Jhonattan dos Reis Lacerda de Sousa",
  fotoUrl: null,
  agendamentoPublico: true,
  agendaInterna: false,
};

const studio: AgendaProfissional = {
  id: "p-studio",
  nome: "Studio RD",
  fotoUrl: null,
  agendamentoPublico: false,
  agendaInterna: true,
};

const agendas = [jhonattan, richard, studio];

describe("resolverAgendaSelecionada", () => {
  test("sem pedido abre a primeira agenda individual, não a visão geral", () => {
    assert.equal(resolverAgendaSelecionada(agendas, undefined, true), jhonattan.id);
  });

  test("pedido de um profissional existente abre a agenda dele", () => {
    assert.equal(resolverAgendaSelecionada(agendas, richard.id, true), richard.id);
    assert.equal(resolverAgendaSelecionada(agendas, studio.id, true), studio.id);
  });

  test("pedido inexistente (ex.: profissional desativado) cai na primeira agenda", () => {
    assert.equal(resolverAgendaSelecionada(agendas, "p-removido", true), jhonattan.id);
  });

  test("visão geral só quando pedida e permitida", () => {
    assert.equal(resolverAgendaSelecionada(agendas, VISAO_GERAL, true), VISAO_GERAL);
    assert.equal(resolverAgendaSelecionada(agendas, VISAO_GERAL, false), jhonattan.id);
  });

  test("barbeiro (sem alternância) fica sempre na própria agenda", () => {
    assert.equal(resolverAgendaSelecionada([richard], jhonattan.id, false), richard.id);
    assert.equal(resolverAgendaSelecionada([richard], VISAO_GERAL, false), richard.id);
  });

  test("sem agendas: visão geral se permitida, senão nenhuma", () => {
    assert.equal(resolverAgendaSelecionada([], undefined, true), VISAO_GERAL);
    assert.equal(resolverAgendaSelecionada([], undefined, false), null);
  });

  test("novo profissional cadastrado entra sem mudança de código", () => {
    const novo = { ...richard, id: "p-novo", nome: "Novo Barbeiro" };
    assert.equal(resolverAgendaSelecionada([...agendas, novo], novo.id, true), novo.id);
  });
});

describe("descreverAgenda", () => {
  test("identifica a agenda interna e quem está fora do agendamento online", () => {
    assert.equal(descreverAgenda(studio), "Agenda interna");
    assert.equal(descreverAgenda(richard), "Profissional");
    assert.equal(
      descreverAgenda({ ...richard, agendamentoPublico: false }),
      "Fora do agendamento online",
    );
  });
});
