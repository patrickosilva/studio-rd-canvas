/// <reference types="node" />
/*
 * Isolamento entre profissionais. Executar: node --test "src/lib/__tests__/*.test.ts"
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  escopoPermiteProfissional,
  filtroProfissionalDoEscopo,
  resolverEscopoOperador,
} from "../autorizacao-atendimento.ts";

describe("resolverEscopoOperador", () => {
  test("DONO gerencia todos os atendimentos", () => {
    const escopo = resolverEscopoOperador("DONO", null);
    assert.deepEqual(escopo, { tipo: "ADMINISTRATIVO" });
    assert.equal(escopoPermiteProfissional(escopo, "qualquer"), true);
    assert.deepEqual(filtroProfissionalDoEscopo(escopo), {});
  });

  test("FUNCIONARIO opera somente o próprio perfil", () => {
    const escopo = resolverEscopoOperador("FUNCIONARIO", { id: "prof-a" });
    assert.equal(escopoPermiteProfissional(escopo, "prof-a"), true);
    assert.equal(escopoPermiteProfissional(escopo, "prof-b"), false);
    assert.deepEqual(filtroProfissionalDoEscopo(escopo), { profissionalId: "prof-a" });
  });

  test("FUNCIONARIO sem perfil vinculado não acessa nada", () => {
    const escopo = resolverEscopoOperador("FUNCIONARIO", null);
    assert.equal(escopo.tipo, "NENHUM");
    assert.equal(escopoPermiteProfissional(escopo, "prof-a"), false);
    assert.deepEqual(filtroProfissionalDoEscopo(escopo), { id: { in: [] } });
  });

  test("CLIENTE e papéis desconhecidos não acessam atendimentos da equipe", () => {
    assert.equal(resolverEscopoOperador("CLIENTE", { id: "prof-a" }).tipo, "NENHUM");
    assert.equal(resolverEscopoOperador("QUALQUER", { id: "prof-a" }).tipo, "NENHUM");
  });
});
