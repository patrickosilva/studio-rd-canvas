/// <reference types="node" />
/*
 * Regras de agenda compartilhadas (disponibilidade por profissional).
 * Executar: node --test "src/lib/__tests__/*.test.ts"
 *
 * Datas de referência: 2026-12-08 é uma terça-feira (09:30–19:30).
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  calcularHorariosDisponiveis,
  dataInputNoFusoBarbearia,
  diaSemanaDaData,
  instanteNoFusoBarbearia,
  intervalosSeSobrepoem,
  proximosDiasDeFuncionamento,
  validarInicioNaGrade,
} from "../agenda-regras.ts";

const DIA = "2026-12-08";
const ANTES = new Date("2026-12-01T12:00:00.000Z");

function intervalo(horaInicio: string, horaFim: string) {
  return {
    inicio: instanteNoFusoBarbearia(DIA, horaInicio),
    fim: instanteNoFusoBarbearia(DIA, horaFim),
  };
}

function livres(duracao: number, ocupados: { inicio: Date; fim: Date }[]) {
  return calcularHorariosDisponiveis({
    dataInput: DIA,
    duracaoMinutos: duracao,
    indisponibilidades: ocupados,
    agora: ANTES,
  });
}

describe("fuso da barbearia", () => {
  test("14:00 em São Paulo é 17:00 UTC, independentemente do fuso do aparelho", () => {
    assert.equal(
      instanteNoFusoBarbearia(DIA, "14:00").toISOString(),
      "2026-12-08T17:00:00.000Z",
    );
  });

  test("dia do calendário no fuso da barbearia (virada de dia em UTC)", () => {
    // 02:30 UTC do dia 09 ainda é dia 08 em São Paulo.
    assert.equal(dataInputNoFusoBarbearia(new Date("2026-12-09T02:30:00Z")), "2026-12-08");
    assert.equal(diaSemanaDaData(DIA), 2);
  });

  test("próximos dias só incluem dias de funcionamento (sem domingo e segunda)", () => {
    const dias = proximosDiasDeFuncionamento(new Date("2026-12-06T15:00:00Z"), 7);
    assert.deepEqual(dias, ["2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12"]);
  });
});

describe("sobreposição de intervalos", () => {
  test("considera a duração inteira, não só o início", () => {
    const richard = intervalo("14:00", "14:45");
    assert.equal(intervalosSeSobrepoem(richard, intervalo("14:30", "15:00")), true);
  });

  test("atendimento que começa exatamente no fim do anterior não conflita", () => {
    assert.equal(
      intervalosSeSobrepoem(intervalo("14:00", "14:45"), intervalo("14:45", "15:15")),
      false,
    );
  });
});

describe("horários disponíveis de UM profissional", () => {
  test("agenda livre: 14:00 disponível", () => {
    assert.ok(livres(30, []).includes("14:00"));
  });

  test("agendamento 14:00–14:30 ocupa só o intervalo dele", () => {
    const horarios = livres(30, [intervalo("14:00", "14:30")]);

    assert.ok(!horarios.includes("14:00"));
    assert.ok(!horarios.includes("14:10"));
    assert.ok(!horarios.includes("13:40"), "13:40 + 30min invadiria 14:00");
    assert.ok(horarios.includes("13:30"), "13:30–14:00 encosta mas não sobrepõe");
    assert.ok(horarios.includes("14:30"));
  });

  test("a disponibilidade de outro profissional não é afetada (listas independentes)", () => {
    const ocupacaoRichard = [intervalo("14:00", "14:30")];
    const ocupacaoJhonattan: { inicio: Date; fim: Date }[] = [];

    assert.ok(!livres(30, ocupacaoRichard).includes("14:00"));
    assert.ok(livres(30, ocupacaoJhonattan).includes("14:00"));
  });

  test("duração maior (múltiplos serviços somados) bloqueia mais inícios", () => {
    const ocupado = [intervalo("15:00", "15:30")];

    assert.ok(livres(30, ocupado).includes("14:30"));
    assert.ok(!livres(60, ocupado).includes("14:30"), "14:30 + 60min invade 15:00");
    assert.ok(livres(60, ocupado).includes("14:00"));
  });

  test("bloqueio (folga/ausência) remove todos os horários sobrepostos", () => {
    const horarios = livres(30, [intervalo("09:30", "19:30")]);
    assert.deepEqual(horarios, []);
  });

  test("não oferece início no almoço nem atendimento que passe do fechamento", () => {
    const horarios = livres(30, []);

    assert.ok(!horarios.includes("12:00"));
    assert.ok(!horarios.includes("12:50"));
    assert.ok(horarios.includes("11:50"), "início antes das 12:00 é permitido (regra do backend)");
    assert.ok(horarios.includes("13:00"));
    assert.ok(horarios.includes("19:00"));
    assert.ok(!horarios.includes("19:10"), "19:10 + 30min passa de 19:30");
  });

  test("não oferece horários passados", () => {
    const horarios = calcularHorariosDisponiveis({
      dataInput: DIA,
      duracaoMinutos: 30,
      indisponibilidades: [],
      agora: instanteNoFusoBarbearia(DIA, "15:05"),
    });

    assert.ok(!horarios.includes("15:00"));
    assert.ok(horarios.includes("15:10"));
  });

  test("dia sem funcionamento (domingo) não tem horários", () => {
    assert.deepEqual(
      calcularHorariosDisponiveis({
        dataInput: "2026-12-06",
        duracaoMinutos: 30,
        indisponibilidades: [],
        agora: ANTES,
      }),
      [],
    );
  });
});

describe("validação de grade no servidor", () => {
  test("aceita horário válido", () => {
    assert.deepEqual(validarInicioNaGrade(instanteNoFusoBarbearia(DIA, "14:00"), 30), {
      valido: true,
    });
  });

  test("rejeita almoço, fora do expediente, domingo e minutos desalinhados", () => {
    assert.equal(validarInicioNaGrade(instanteNoFusoBarbearia(DIA, "12:10"), 30).valido, false);
    assert.equal(validarInicioNaGrade(instanteNoFusoBarbearia(DIA, "19:10"), 30).valido, false);
    assert.equal(validarInicioNaGrade(instanteNoFusoBarbearia("2026-12-06", "14:00"), 30).valido, false);
    assert.equal(validarInicioNaGrade(instanteNoFusoBarbearia(DIA, "14:03"), 30).valido, false);
  });
});
