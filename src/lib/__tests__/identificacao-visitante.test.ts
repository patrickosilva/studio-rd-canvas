/// <reference types="node" />
/*
 * Validações do formulário de agendamento sem conta (telefone e nome).
 * Executar: node --test "src/lib/__tests__/*.test.ts"
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { normalizarNomePessoa, validarNomeCompleto } from "../nome-pessoa.ts";
import {
  formatarTelefone,
  mascararTelefone,
  normalizarTelefone,
  telefoneParaE164,
  validarTelefone,
} from "../telefone.ts";

describe("telefone", () => {
  test("normaliza números colados de outros aplicativos", () => {
    assert.equal(normalizarTelefone("+55 (21) 98765-4321"), "21987654321");
    assert.equal(normalizarTelefone("55 21 98765 4321"), "21987654321");
    assert.equal(normalizarTelefone("021 98765-4321"), "21987654321");
    assert.equal(normalizarTelefone("(21) 3456-7890"), "2134567890");
  });

  test("aceita celular e fixo com DDD válido", () => {
    assert.deepEqual(validarTelefone("(21) 98765-4321"), { valido: true, telefone: "21987654321" });
    assert.deepEqual(validarTelefone("2134567890"), { valido: true, telefone: "2134567890" });
  });

  test("rejeita número sem DDD, DDD inexistente, celular sem 9 e repetições", () => {
    assert.equal(validarTelefone("98765-4321").valido, false);
    assert.equal(validarTelefone("(20) 98765-4321").valido, false);
    assert.equal(validarTelefone("(21) 88765-4321").valido, false);
    assert.equal(validarTelefone("(21) 99999-9999").valido, false);
    assert.equal(validarTelefone("").valido, false);
  });

  test("máscara progressiva e E.164", () => {
    assert.equal(formatarTelefone("2198765"), "(21) 9876-5");
    assert.equal(formatarTelefone("21987654321"), "(21) 98765-4321");
    assert.equal(formatarTelefone("+5521987654321"), "(21) 98765-4321");
    assert.equal(telefoneParaE164("21987654321"), "+5521987654321");
  });

  test("exibição mascarada não revela o número inteiro", () => {
    assert.equal(mascararTelefone("21987654321"), "(21) *****-4321");
  });
});

describe("nome completo", () => {
  test("normaliza espaços sem alterar o nome", () => {
    assert.equal(normalizarNomePessoa("  Jhonattan   dos Reis  "), "Jhonattan dos Reis");
  });

  test("aceita acentos, partículas, apóstrofo e hífen", () => {
    assert.equal(validarNomeCompleto("João D'Ávila").valido, true);
    assert.equal(validarNomeCompleto("Ana-Clara dos Santos").valido, true);
    assert.equal(
      validarNomeCompleto("Jhonattan dos Reis Lacerda de Sousa").valido,
      true,
    );
  });

  test("exige nome e sobrenome e rejeita números", () => {
    assert.equal(validarNomeCompleto("João").valido, false);
    assert.equal(validarNomeCompleto("J Silva").valido, false);
    assert.equal(validarNomeCompleto("João 123").valido, false);
    assert.equal(validarNomeCompleto("").valido, false);
  });

  test("nome muito longo é rejeitado", () => {
    assert.equal(validarNomeCompleto(`Ana ${"a".repeat(130)}`).valido, false);
  });
});
