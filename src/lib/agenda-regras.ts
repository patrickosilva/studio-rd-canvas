/*
 * Regras de agenda compartilhadas entre navegador e servidor.
 *
 * Arquivo puro (sem dependências de servidor ou React). Todas as datas são
 * interpretadas no fuso da barbearia (America/Sao_Paulo, UTC-3 sem horário de
 * verão desde 2019), independentemente do fuso do aparelho do cliente.
 *
 * Independência das agendas: a disponibilidade é SEMPRE calculada a partir
 * das indisponibilidades de um único profissional (agendamentos dele e
 * bloqueios dele + bloqueios gerais da barbearia). Nada aqui mistura
 * profissionais.
 */

export const TIMEZONE_BARBEARIA = "America/Sao_Paulo";

// Deslocamento fixo do fuso da barbearia (horas a somar para obter UTC).
// O backend usa o mesmo valor em converterData.
const DESLOCAMENTO_UTC_HORAS = 3;

/** Passo dos horários de início exibidos para clientes e visitantes. */
export const PASSO_HORARIOS_CLIENTE_MINUTOS = 10;

export const ALMOCO_INICIO_MINUTOS = 12 * 60;
export const ALMOCO_FIM_MINUTOS = 13 * 60;

// 0 = domingo ... 6 = sábado. Define apenas os possíveis horários de início;
// a duração real vem do serviço.
export const FUNCIONAMENTO_POR_DIA: Record<
  number,
  { abre: string; fecha: string }
> = {
  2: { abre: "09:30", fecha: "19:30" },
  3: { abre: "09:30", fecha: "19:30" },
  4: { abre: "09:00", fecha: "19:30" },
  5: { abre: "08:00", fecha: "21:00" },
  6: { abre: "08:30", fecha: "19:00" },
};

export type IntervaloOcupado = {
  inicio: string | Date;
  fim: string | Date;
};

export function converterHoraParaMinutos(hora: string): number {
  const [horas, minutos] = hora.split(":").map(Number);

  return horas * 60 + minutos;
}

export function formatarMinutosComoHora(totalMinutos: number): string {
  const horas = Math.floor(totalMinutos / 60);
  const minutos = totalMinutos % 60;

  return `${String(horas).padStart(2, "0")}:${String(minutos).padStart(2, "0")}`;
}

export function dataInputValida(dataInput: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dataInput);

  if (!match) {
    return false;
  }

  const [, ano, mes, dia] = match.map(Number);
  const data = new Date(Date.UTC(ano, mes - 1, dia));

  return (
    data.getUTCFullYear() === ano &&
    data.getUTCMonth() === mes - 1 &&
    data.getUTCDate() === dia
  );
}

/** Dia da semana (0-6) de uma data "AAAA-MM-DD" do calendário. */
export function diaSemanaDaData(dataInput: string): number {
  const [ano, mes, dia] = dataInput.split("-").map(Number);

  return new Date(Date.UTC(ano, mes - 1, dia)).getUTCDay();
}

/** Instante (UTC) de "AAAA-MM-DD" + "HH:MM" no fuso da barbearia. */
export function instanteNoFusoBarbearia(
  dataInput: string,
  hora: string,
): Date {
  const [ano, mes, dia] = dataInput.split("-").map(Number);
  const minutos = converterHoraParaMinutos(hora);

  return new Date(
    Date.UTC(ano, mes - 1, dia, DESLOCAMENTO_UTC_HORAS, 0, 0, 0) +
      minutos * 60 * 1000,
  );
}

/** "AAAA-MM-DD" do dia corrente no fuso da barbearia. */
export function dataInputNoFusoBarbearia(instante: Date = new Date()): string {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE_BARBEARIA,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instante);
  const mapa = Object.fromEntries(partes.map((p) => [p.type, p.value]));

  return `${mapa.year}-${mapa.month}-${mapa.day}`;
}

function somarDias(dataInput: string, dias: number): string {
  const [ano, mes, dia] = dataInput.split("-").map(Number);
  const data = new Date(Date.UTC(ano, mes - 1, dia + dias));

  return data.toISOString().slice(0, 10);
}

/** Próximos dias (no fuso da barbearia) em que há funcionamento. */
export function proximosDiasDeFuncionamento(
  agora: Date = new Date(),
  quantidadeDiasCorridos = 21,
): string[] {
  const hoje = dataInputNoFusoBarbearia(agora);
  const dias: string[] = [];

  for (let indice = 0; indice < quantidadeDiasCorridos; indice += 1) {
    const dia = somarDias(hoje, indice);

    if (FUNCIONAMENTO_POR_DIA[diaSemanaDaData(dia)]) {
      dias.push(dia);
    }
  }

  return dias;
}

export function inicioEstaNoHorarioDeAlmoco(minutosInicio: number): boolean {
  return (
    minutosInicio >= ALMOCO_INICIO_MINUTOS &&
    minutosInicio < ALMOCO_FIM_MINUTOS
  );
}

/**
 * Sobreposição de intervalos semiabertos [inicio, fim).
 * Um atendimento que termina às 14:45 NÃO conflita com outro que começa
 * às 14:45.
 */
export function intervalosSeSobrepoem(
  a: { inicio: Date; fim: Date },
  b: { inicio: Date; fim: Date },
): boolean {
  return (
    a.inicio.getTime() < b.fim.getTime() &&
    b.inicio.getTime() < a.fim.getTime()
  );
}

/**
 * Horários de início livres de UM profissional em um dia.
 *
 * - respeita abertura/fechamento e o almoço (início entre 12:00 e 13:00);
 * - exige que o atendimento inteiro (duração total) caiba antes do fechamento;
 * - remove horários passados;
 * - remove qualquer horário cujo intervalo [inicio, inicio + duração) se
 *   sobreponha a uma indisponibilidade DESTE profissional.
 */
export function calcularHorariosDisponiveis({
  dataInput,
  duracaoMinutos,
  indisponibilidades,
  agora = new Date(),
  passoMinutos = PASSO_HORARIOS_CLIENTE_MINUTOS,
}: {
  dataInput: string;
  duracaoMinutos: number;
  indisponibilidades: IntervaloOcupado[];
  agora?: Date;
  passoMinutos?: number;
}): string[] {
  if (!dataInputValida(dataInput) || duracaoMinutos <= 0) {
    return [];
  }

  const regra = FUNCIONAMENTO_POR_DIA[diaSemanaDaData(dataInput)];

  if (!regra) {
    return [];
  }

  const abertura = converterHoraParaMinutos(regra.abre);
  const fechamento = converterHoraParaMinutos(regra.fecha);
  const ocupados = indisponibilidades.map((item) => ({
    inicio: new Date(item.inicio),
    fim: new Date(item.fim),
  }));
  const horarios: string[] = [];

  for (
    let minutos = abertura;
    minutos + duracaoMinutos <= fechamento;
    minutos += passoMinutos
  ) {
    if (inicioEstaNoHorarioDeAlmoco(minutos)) {
      continue;
    }

    const hora = formatarMinutosComoHora(minutos);
    const inicio = instanteNoFusoBarbearia(dataInput, hora);

    if (inicio.getTime() <= agora.getTime()) {
      continue;
    }

    const fim = new Date(inicio.getTime() + duracaoMinutos * 60 * 1000);
    const conflita = ocupados.some((ocupado) =>
      intervalosSeSobrepoem({ inicio, fim }, ocupado),
    );

    if (!conflita) {
      horarios.push(hora);
    }
  }

  return horarios;
}

/**
 * Mesma regra de validarHorarioNaGrade do backend da equipe/cliente:
 * dia de funcionamento, dentro do expediente (atendimento inteiro), fora do
 * início no almoço e alinhado de 5 em 5 minutos a partir da abertura.
 */
export function validarInicioNaGrade(
  inicio: Date,
  duracaoMinutos: number,
): { valido: true } | { valido: false; mensagem: string } {
  const local = new Date(
    inicio.getTime() - DESLOCAMENTO_UTC_HORAS * 60 * 60 * 1000,
  );
  const regra = FUNCIONAMENTO_POR_DIA[local.getUTCDay()];

  if (!regra) {
    return { valido: false, mensagem: "A barbearia não atende nesse dia." };
  }

  const minutosInicio = local.getUTCHours() * 60 + local.getUTCMinutes();
  const abertura = converterHoraParaMinutos(regra.abre);
  const fechamento = converterHoraParaMinutos(regra.fecha);

  if (
    minutosInicio < abertura ||
    minutosInicio + duracaoMinutos > fechamento
  ) {
    return {
      valido: false,
      mensagem: "Escolha um horário dentro do funcionamento da barbearia.",
    };
  }

  if (inicioEstaNoHorarioDeAlmoco(minutosInicio)) {
    return {
      valido: false,
      mensagem: "Não é possível iniciar um atendimento entre 12:00 e 13:00.",
    };
  }

  if (
    (minutosInicio - abertura) % 5 !== 0 ||
    local.getUTCSeconds() !== 0 ||
    local.getUTCMilliseconds() !== 0
  ) {
    return { valido: false, mensagem: "Escolha um dos horários disponíveis." };
  }

  return { valido: true };
}

export function periodoDoHorario(hora: string): "Manhã" | "Tarde" | "Noite" {
  const horas = Number(hora.split(":")[0]);

  if (horas < 12) {
    return "Manhã";
  }

  if (horas < 18) {
    return "Tarde";
  }

  return "Noite";
}
