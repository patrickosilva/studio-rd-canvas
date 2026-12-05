/// <reference types="node" />
/*
 * Testes de CPF. Executar: node --test "src/lib/__tests__/*.test.ts"
 *
 * Os CPFs usados aqui são gerados matematicamente para teste (dígitos
 * verificadores válidos) e não identificam pessoas.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  cpfValido,
  finalDoCpf,
  formatarCpf,
  mascararCpf,
  normalizarCpf,
  validarCpf,
} from "../cpf.ts";

// Gera um CPF válido a partir de 9 dígitos base (para não depender de CPFs reais).
function gerarCpf(base: string): string {
  const calc = (digitos: string, peso: number) => {
    let soma = 0;
    for (let i = 0; i < digitos.length; i++) soma += Number(digitos[i]) * (peso - i);
    const resto = (soma * 10) % 11;
    return resto === 10 ? 0 : resto;
  };
  const d1 = calc(base, 10);
  const d2 = calc(base + d1, 11);
  return `${base}${d1}${d2}`;
}

describe("validarCpf", () => {
  test("aceita CPF válido com e sem máscara", () => {
    const cpf = gerarCpf("123456789");
    assert.equal(cpf, "12345678909");
    assert.deepEqual(validarCpf(cpf), { valido: true, cpf });
    assert.deepEqual(validarCpf("123.456.789-09"), { valido: true, cpf });
    assert.deepEqual(validarCpf(" 123 456 789 09 "), { valido: true, cpf });
  });

  test("aceita vários CPFs gerados", () => {
    for (const base of ["529982247", "111444777", "000000001", "987654321"]) {
      assert.equal(cpfValido(gerarCpf(base)), true, base);
    }
  });

  test("rejeita dígitos verificadores errados", () => {
    const resultado = validarCpf("123.456.789-00");
    assert.equal(resultado.valido, false);
    assert.equal(cpfValido("12345678919"), false);
  });

  test("rejeita sequências repetidas", () => {
    for (let d = 0; d <= 9; d++) {
      assert.equal(cpfValido(String(d).repeat(11)), false, String(d));
    }
  });

  test("rejeita quantidade errada de dígitos e vazio", () => {
    assert.equal(validarCpf("").valido, false);
    assert.equal(validarCpf("1234567890").valido, false);
    assert.equal(validarCpf("123456789091").valido, false);
    const r = validarCpf("abc");
    assert.equal(r.valido, false);
    if (!r.valido) assert.equal(r.mensagem, "Informe o CPF.");
  });
});

describe("máscara e normalização", () => {
  test("normaliza colagem com pontuação", () => {
    assert.equal(normalizarCpf("123.456.789-09"), "12345678909");
  });

  test("máscara progressiva", () => {
    assert.equal(formatarCpf("1"), "1");
    assert.equal(formatarCpf("1234"), "123.4");
    assert.equal(formatarCpf("1234567"), "123.456.7");
    assert.equal(formatarCpf("1234567890"), "123.456.789-0");
    assert.equal(formatarCpf("12345678909999"), "123.456.789-09");
    assert.equal(formatarCpf("123.456.789-09"), "123.456.789-09");
  });

  test("exibição mascarada usa só os 4 finais", () => {
    assert.equal(finalDoCpf("12345678909"), "8909");
    assert.equal(mascararCpf("8909"), "***.***.*89-09");
    assert.equal(mascararCpf(null), null);
    assert.equal(mascararCpf("12"), null);
  });
});
