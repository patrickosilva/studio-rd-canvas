import { FUNCIONAMENTO_POR_DIA } from "@/lib/agenda-regras";

/**
 * Horário de funcionamento exibido na landing, derivado da MESMA regra usada
 * pela agenda (FUNCIONAMENTO_POR_DIA). Assim a página nunca diverge dos
 * horários realmente oferecidos no agendamento online.
 */

const NOMES_DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

// Semana começando na segunda, como é lido no Brasil para horário comercial.
const ORDEM_DIAS = [1, 2, 3, 4, 5, 6, 0];

export type LinhaHorario = {
  dias: string;
  horario: string | null;
};

function formatarHora(hora: string): string {
  const [h, m] = hora.split(":");

  return m === "00" ? `${h}h` : `${h}h${m}`;
}

export function montarHorarioFuncionamento(): LinhaHorario[] {
  const linhas: { inicio: number; fim: number; horario: string | null }[] = [];

  for (const dia of ORDEM_DIAS) {
    const regra = FUNCIONAMENTO_POR_DIA[dia];
    const horario = regra ? `${formatarHora(regra.abre)} – ${formatarHora(regra.fecha)}` : null;
    const ultima = linhas.at(-1);

    if (ultima && ultima.horario === horario) {
      ultima.fim = dia;
    } else {
      linhas.push({ inicio: dia, fim: dia, horario });
    }
  }

  return linhas.map(({ inicio, fim, horario }) => ({
    dias:
      inicio === fim
        ? NOMES_DIAS[inicio]
        : `${NOMES_DIAS[inicio]} ${ORDEM_DIAS.indexOf(fim) - ORDEM_DIAS.indexOf(inicio) > 1 ? "a" : "e"} ${NOMES_DIAS[fim].toLowerCase()}`,
    horario,
  }));
}

/** Junta nomes de dias em uma frase: "Segunda e domingo". */
export function juntarDias(dias: string[]): string {
  const [primeiro, ...resto] = dias;

  if (!primeiro) {
    return "";
  }

  const demais = resto.map((dia) => dia.toLowerCase());

  return demais.length === 0
    ? primeiro
    : `${[primeiro, ...demais.slice(0, -1)].join(", ")} e ${demais.at(-1)}`;
}

/** Resumo curto, ex.: "Terça a sábado". */
export function resumoDiasAbertos(): string {
  const abertos = ORDEM_DIAS.filter((dia) => FUNCIONAMENTO_POR_DIA[dia]);

  if (abertos.length === 0) {
    return "";
  }

  const primeiro = NOMES_DIAS[abertos[0]];
  const ultimo = NOMES_DIAS[abertos[abertos.length - 1]].toLowerCase();

  return abertos.length === 1 ? primeiro : `${primeiro} a ${ultimo}`;
}
