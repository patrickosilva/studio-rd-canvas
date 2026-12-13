import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { FormaPagamento } from "../../generated/prisma/client";
import {
  enviarEmailCancelamentoEquipeCliente,
  enviarEmailConfirmacaoAgendamento,
  enviarEmailReagendamentoCliente,
  enviarEmailRecusaAgendamento,
  enviarNotificacaoAgendamento,
} from "../notificacao-agendamento.server";

import { FUNCIONAMENTO_POR_DIA } from "../agenda-regras";
import {
  apurarAtendimentoConcluido,
  estornarApuracaoItemAtendimento,
} from "../apuracao-financeira.server";
import { registrarAuditoria } from "../auditoria.server";
import {
  MENSAGEM_ATENDIMENTO_DE_OUTRO_PROFISSIONAL,
  escopoPermiteProfissional,
  filtroProfissionalDoEscopo,
} from "../autorizacao-atendimento";
import {
  obterEscopoOperador,
  verificarAcessoAtendimento,
} from "../autorizacao-atendimento.server";
import {
  ErroRealocacaoRecebimento,
  avaliarInclusaoExtra,
  avaliarRemocaoExtra,
  duracaoTotalItens,
  totalExtras,
  totalPrevistoItens,
} from "../itens-atendimento";
import { preservarInstanteNoMesmoMinuto } from "../financeiro-calculo";
import {
  bloquearAgendamento,
  carregarItensFinanceiros,
  materializarItemPrincipal,
  realocarRecebimentoAtendimento,
  sincronizarItensComAgendamento,
  somarMinutosExtrasAgenda,
} from "../itens-atendimento.server";
import { prisma } from "../prisma.server";
import {
  avaliarCupomParaAgendamento,
  recalcularCupomReservado,
} from "../cupom.server";
import { obterUsuarioAtual } from "../session.server";

async function exigirUsuarioLogado() {
  const usuario = await obterUsuarioAtual();

  if (!usuario) {
    throw new Error("Você precisa estar logado.");
  }

  return usuario;
}

async function exigirCliente() {
  const usuario = await exigirUsuarioLogado();

  if (usuario.papel !== "CLIENTE") {
    throw new Error("Apenas clientes podem solicitar agendamentos.");
  }

  return usuario;
}

async function exigirOperacional() {
  const usuario = await exigirUsuarioLogado();

  if (
    usuario.papel !== "FUNCIONARIO" &&
    usuario.papel !== "DONO"
  ) {
    throw new Error("Acesso negado.");
  }

  return usuario;
}

async function exigirDono() {
  const usuario = await exigirUsuarioLogado();

  if (usuario.papel !== "DONO") {
    throw new Error("Acesso negado.");
  }

  return usuario;
}

const solicitarAgendamentoSchema = z.object({
  pretendeUsarAssinatura: z.boolean().optional().default(false),
  profissionalId: z
    .string()
    .trim()
    .min(1, "Escolha um profissional."),

  servicoId: z
    .string()
    .trim()
    .min(1, "Escolha um serviço."),

  inicio: z
    .string()
    .trim()
    .min(1, "Escolha uma data e horário."),

  observacaoCliente: z
    .string()
    .trim()
    .max(500, "A observação é muito grande.")
    .optional()
    .or(z.literal("")),

  cupomCodigo: z
    .string()
    .trim()
    .max(30, "Cupom inválido.")
    .optional()
    .or(z.literal("")),
});

const DURACAO_PERSONALIZADA_MAXIMA_MINUTOS = 12 * 60;

// Campos opcionais usados só pela equipe para encaixes manuais.
// Sem eles, as regras de grade, almoço e bloqueio continuam valendo.
const horarioPersonalizadoSchemaCampos = {
  horarioPersonalizado: z.boolean().optional(),

  duracaoMinutos: z
    .number()
    .int("A duração precisa ser em minutos inteiros.")
    .min(1, "A duração precisa ser de pelo menos 1 minuto.")
    .max(
      DURACAO_PERSONALIZADA_MAXIMA_MINUTOS,
      "A duração é muito grande.",
    )
    .optional(),
};

const funcionarioCriarAgendamentoParaClienteSchema = z.object({
  clienteId: z
    .string()
    .trim()
    .min(1, "Escolha um cliente."),

  profissionalId: z
    .string()
    .trim()
    .min(1, "Escolha um profissional."),

  servicoId: z
    .string()
    .trim()
    .min(1, "Escolha um serviço."),

  inicio: z
    .string()
    .trim()
    .min(1, "Escolha uma data e horário."),

  observacaoCliente: z
    .string()
    .trim()
    .max(500, "A observação é muito grande.")
    .optional()
    .or(z.literal("")),

  cupomCodigo: z
    .string()
    .trim()
    .max(30, "Cupom inválido.")
    .optional()
    .or(z.literal("")),

  ...horarioPersonalizadoSchemaCampos,
});

const alterarStatusSchema = z.object({
  agendamentoId: z
    .string()
    .trim()
    .min(1, "Agendamento inválido."),
});

const recusarAgendamentoSchema = z.object({
  agendamentoId: z
    .string()
    .trim()
    .min(1, "Agendamento inválido."),

  motivoRecusa: z
    .string()
    .trim()
    .max(500, "O motivo é muito grande.")
    .optional()
    .or(z.literal("")),
});

const remarcarAgendamentoSchema = z.object({
  agendamentoId: z
    .string()
    .trim()
    .min(1, "Agendamento inválido."),

  servicoId: z
    .string()
    .trim()
    .min(1, "Escolha um serviço."),

  inicio: z
    .string()
    .trim()
    .min(1, "Escolha uma nova data e horário."),

  ...horarioPersonalizadoSchemaCampos,
});
const cancelarAgendamentoClienteSchema = z.object({
  agendamentoId: z
    .string()
    .trim()
    .min(1, "Agendamento inválido."),

  motivoCancelamento: z
    .string()
    .trim()
    .max(500, "O motivo é muito grande.")
    .optional()
    .or(z.literal("")),
});

const cancelarAgendamentoEquipeSchema = z.object({
  agendamentoId: z
    .string()
    .trim()
    .min(1, "Agendamento inválido."),

  motivoCancelamento: z
    .string()
    .trim()
    .max(500, "O motivo é muito grande.")
    .optional()
    .or(z.literal("")),
});

// Limita o tamanho de cada consulta, não o histórico: qualquer data
// continua consultável, uma janela por vez.
const PERIODO_MAXIMO_LISTAGEM_DIAS = 42;

const listarSolicitacoesSchema = z
  .object({
    inicio: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inicial inválida."),

    fim: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Data final inválida."),

    // Agenda individual escolhida pelo administrador. Ignorado para
    // FUNCIONARIO, que sempre recebe apenas a própria agenda.
    profissionalId: z.string().trim().min(1).max(100).optional(),
  })
  .optional();

const listarIndisponibilidadesAgendaSchema = z.object({
  profissionalId: z
    .string()
    .trim()
    .min(1, "Profissional inválido."),

  data: z
    .string()
    .trim()
    .min(1, "Data inválida."),
});

const concluirAgendamentoSchema = z.object({
  agendamentoId: z
    .string()
    .trim()
    .min(1, "Agendamento inválido."),

  formaPagamento: z.enum([
    "PIX",
    "DINHEIRO",
    "CARTAO_DEBITO",
    "CARTAO_CREDITO",
    "ASSINATURA",
    "CORTESIA",
    "OUTRO",
  ]),

  valorPagoCentavos: z
    .number()
    .int("O valor precisa estar em centavos.")
    .min(0, "O valor não pode ser negativo.")
    .optional(),

  observacaoPagamento: z
    .string()
    .trim()
    .max(500, "A observação é muito grande.")
    .optional()
    .or(z.literal("")),

  observacaoAtendimento: z.string().trim().max(1000, "A observação do atendimento não pode passar de 1000 caracteres.").optional().or(z.literal("")),

  // Assinatura: forma de pagamento dos serviços extras (a assinatura cobre
  // apenas o serviço agendado).
  formaPagamentoExtras: z
    .enum(["PIX", "DINHEIRO", "CARTAO_DEBITO", "CARTAO_CREDITO", "OUTRO"])
    .optional(),
});

/** Regra de negócio violada dentro de uma transação (desfaz e informa). */
class ErroConclusao extends Error {}


const corrigirServicoConcluidoSchema = z.object({
  agendamentoId: z
    .string()
    .trim()
    .min(1, "Atendimento inválido."),

  servicoId: z
    .string()
    .trim()
    .min(1, "Escolha o serviço correto."),

  valorPagoCentavos: z
    .number()
    .int("O valor precisa estar em centavos.")
    .min(0, "O valor não pode ser negativo."),

  motivo: z
    .string()
    .trim()
    .min(3, "Informe o motivo da correção.")
    .max(500, "O motivo é muito grande."),
});

const JANELA_CORRECAO_SERVICO_MS =
  7 * 24 * 60 * 60 * 1000;

function obterLimiteCorrecaoServico(
  agora: Date = new Date(),
): Date {
  return new Date(
    agora.getTime() - JANELA_CORRECAO_SERVICO_MS,
  );
}


const formasPagamentoAjusteHistorico = [
  "PIX",
  "DINHEIRO",
  "CARTAO_DEBITO",
  "CARTAO_CREDITO",
  "ASSINATURA",
  "CORTESIA",
  "OUTRO",
] as const;

const atendimentoHistoricoBaseSchema = z.object({
  clienteId: z.string().trim().min(1, "Escolha o cliente."),
  profissionalId: z
    .string()
    .trim()
    .min(1, "Escolha o profissional."),
  servicoId: z.string().trim().min(1, "Escolha o serviço."),
  inicio: z.string().trim().min(1, "Informe o início."),
  fim: z.string().trim().min(1, "Informe o término."),
  formaPagamento: z.enum(formasPagamentoAjusteHistorico),
  valorPagoCentavos: z
    .number()
    .int("O valor precisa estar em centavos.")
    .min(0, "O valor não pode ser negativo."),
  motivo: z
    .string()
    .trim()
    .min(3, "Informe o motivo do ajuste.")
    .max(500, "O motivo é muito grande."),
});

const criarAtendimentoRetroativoSchema =
  atendimentoHistoricoBaseSchema;

const atualizarAtendimentoConcluidoSchema =
  atendimentoHistoricoBaseSchema.extend({
    agendamentoId: z
      .string()
      .trim()
      .min(1, "Atendimento inválido."),

    // Com assinatura e serviços extras: forma de pagamento dos extras.
    formaPagamentoExtras: z
      .enum(["PIX", "DINHEIRO", "CARTAO_DEBITO", "CARTAO_CREDITO", "OUTRO"])
      .optional(),
  });

const JANELA_AJUSTE_HISTORICO_MS =
  7 * 24 * 60 * 60 * 1000;

function validarJanelaAjusteHistorico({
  inicio,
  fim,
  agora = new Date(),
}: {
  inicio: Date;
  fim: Date;
  agora?: Date;
}): string | null {
  if (fim.getTime() <= inicio.getTime()) {
    return "O horário de término precisa ser depois do início.";
  }

  const limite = new Date(
    agora.getTime() - JANELA_AJUSTE_HISTORICO_MS,
  );

  if (
    inicio.getTime() < limite.getTime() ||
    inicio.getTime() > agora.getTime() ||
    fim.getTime() > agora.getTime()
  ) {
    return "O atendimento precisa estar dentro dos últimos 7 dias e já ter terminado.";
  }

  return null;
}

function formatarValorAuditoria(valorCentavos: number | null): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format((valorCentavos ?? 0) / 100);
}

const TIMEZONE_PADRAO = "America/Sao_Paulo";
const INTERVALO_INICIO_MINUTOS = 5;

const ALMOCO_INICIO_MINUTOS = 12 * 60;
const ALMOCO_FIM_MINUTOS = 13 * 60;

function inicioEstaNoHorarioDeAlmoco(
  minutosInicio: number,
): boolean {
  return (
    minutosInicio >= ALMOCO_INICIO_MINUTOS &&
    minutosInicio < ALMOCO_FIM_MINUTOS
  );
}

// Esse intervalo define apenas os possíveis horários de início.
// A duração real do atendimento sempre vem de servico.duracaoMinutos.
// Fonte única compartilhada com o agendamento online (src/lib/agenda-regras.ts).
const funcionamentoPorDia = FUNCIONAMENTO_POR_DIA;

function converterData(valor: string): Date | null {
  const texto = valor.trim();

  const match = texto.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/,
  );

  if (!match) {
    const data = new Date(texto);

    if (Number.isNaN(data.getTime())) {
      return null;
    }

    return data;
  }

  const [, ano, mes, dia, hora, minuto, segundo] = match;

  const anoNumero = Number(ano);
  const mesNumero = Number(mes);
  const diaNumero = Number(dia);
  const horaNumero = Number(hora);
  const minutoNumero = Number(minuto);
  const segundoNumero = Number(segundo ?? "0");

  const dataUtc = new Date(
    Date.UTC(
      anoNumero,
      mesNumero - 1,
      diaNumero,
      horaNumero + 3,
      minutoNumero,
      segundoNumero,
      0,
    ),
  );

  if (Number.isNaN(dataUtc.getTime())) {
    return null;
  }

  return dataUtc;
}

function calcularFim(inicio: Date, duracaoMinutos: number): Date {
  return new Date(
    inicio.getTime() + duracaoMinutos * 60 * 1000,
  );
}

function converterHoraParaMinutos(hora: string): number {
  const [horas, minutos] = hora.split(":").map(Number);

  return horas * 60 + minutos;
}

function obterPartesDataSaoPaulo(data: Date) {
  const partes = new Intl.DateTimeFormat("pt-BR", {
    timeZone: TIMEZONE_PADRAO,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(data);

  const mapa = Object.fromEntries(
    partes.map((parte) => [parte.type, parte.value]),
  );

  const ano = Number(mapa.year);
  const mes = Number(mapa.month);
  const dia = Number(mapa.day);
  const hora = Number(mapa.hour);
  const minuto = Number(mapa.minute);

  const dataLocal = new Date(ano, mes - 1, dia);

  return {
    diaSemana: dataLocal.getDay(),
    hora,
    minuto,
  };
}

function validarHorarioNaGrade({
  inicio,
  duracaoMinutos,
}: {
  inicio: Date;
  duracaoMinutos: number;
}): {
  valido: boolean;
  mensagem?: string;
} {
  const partes = obterPartesDataSaoPaulo(inicio);
  const regra = funcionamentoPorDia[partes.diaSemana];

  if (!regra) {
    return {
      valido: false,
      mensagem: "A barbearia não atende nesse dia.",
    };
  }

  const minutosInicio = partes.hora * 60 + partes.minuto;
  const minutosAbertura = converterHoraParaMinutos(regra.abre);
  const minutosFechamento = converterHoraParaMinutos(regra.fecha);

  if (
    minutosInicio < minutosAbertura ||
    minutosInicio + duracaoMinutos > minutosFechamento
  ) {
    return {
      valido: false,
      mensagem: "Escolha um horário dentro do funcionamento da barbearia.",
    };
  }
    //intervalo da barbearia para almoço
  const distanciaDaAbertura = minutosInicio - minutosAbertura;
  if (inicioEstaNoHorarioDeAlmoco(minutosInicio)) {
  return {
    valido: false,
    mensagem:
      "Não é possível iniciar um atendimento entre 12:00 e 13:00.",
  };
}

  if (distanciaDaAbertura % INTERVALO_INICIO_MINUTOS !== 0) {
    return {
      valido: false,
      mensagem:
        "Escolha um horário em um início válido de 5 em 5 minutos.",
    };
  }

  return {
    valido: true,
  };
}

async function existeConflitoDeHorario({
  profissionalId,
  inicio,
  fim,
  ignorarAgendamentoId,
}: {
  profissionalId: string;
  inicio: Date;
  fim: Date;
  ignorarAgendamentoId?: string;
}) {
  const conflito = await prisma.agendamento.findFirst({
    where: {
      profissionalId,
      id: ignorarAgendamentoId
        ? {
          not: ignorarAgendamentoId,
        }
        : undefined,
      status: { in: ["SOLICITADO", "CONFIRMADO"] },
      inicio: {
        lt: fim,
      },
      fim: {
        gt: inicio,
      },
    },
    select: {
      id: true,
    },
  });

  return Boolean(conflito);
}

async function existeBloqueioAgenda({
  profissionalId,
  inicio,
  fim,
}: {
  profissionalId: string;
  inicio: Date;
  fim: Date;
}) {
  const bloqueio = await prisma.bloqueioAgenda.findFirst({
    where: {
      ativo: true,
      inicio: {
        lt: fim,
      },
      fim: {
        gt: inicio,
      },
      OR: [
        {
          profissionalId: null,
        },
        {
          profissionalId,
        },
      ],
    },
    select: {
      id: true,
    },
  });

  return Boolean(bloqueio);
}

// Horário personalizado da equipe: dispensa expediente, almoço, bloqueios
// e a grade de 5 em 5 minutos, mas o atendimento precisa caber no dia.
function validarHorarioPersonalizado({
  inicio,
  duracaoMinutos,
}: {
  inicio: Date;
  duracaoMinutos: number;
}): string | null {
  const partes = obterPartesDataSaoPaulo(inicio);
  const minutosInicio = (partes.hora % 24) * 60 + partes.minuto;

  if (minutosInicio + duracaoMinutos > 24 * 60) {
    return "O atendimento precisa terminar no mesmo dia.";
  }

  return null;
}

// Mesmo critério de existeConflitoDeHorario, mas devolve o atendimento
// para que a equipe saiba exatamente com quem o horário colide.
async function buscarAgendamentoConflitante({
  profissionalId,
  inicio,
  fim,
  ignorarAgendamentoId,
}: {
  profissionalId: string;
  inicio: Date;
  fim: Date;
  ignorarAgendamentoId?: string;
}) {
  return prisma.agendamento.findFirst({
    where: {
      profissionalId,
      id: ignorarAgendamentoId
        ? {
          not: ignorarAgendamentoId,
        }
        : undefined,
      status: { in: ["SOLICITADO", "CONFIRMADO"] },
      inicio: {
        lt: fim,
      },
      fim: {
        gt: inicio,
      },
    },
    orderBy: {
      inicio: "asc",
    },
    select: {
      inicio: true,
      fim: true,
      cliente: {
        select: {
          nome: true,
        },
      },
      servico: {
        select: {
          nome: true,
        },
      },
    },
  });
}

function descreverConflito(conflito: {
  inicio: Date;
  fim: Date;
  cliente: { nome: string };
  servico: { nome: string };
}): string {
  const formatarHora = (data: Date) =>
    new Intl.DateTimeFormat("pt-BR", {
      timeZone: TIMEZONE_PADRAO,
      hour: "2-digit",
      minute: "2-digit",
    }).format(data);

  return `Conflito com o atendimento de ${conflito.cliente.nome} (${conflito.servico.nome}) das ${formatarHora(conflito.inicio)} às ${formatarHora(conflito.fim)}. Escolha outro horário ou ajuste a duração.`;
}

async function criarNotificacaoNovoAgendamento({
  clienteNome,
  servicoNome,
  inicio,
  acao,
}: {
  clienteNome: string;
  servicoNome: string;
  inicio: Date;
  acao: "solicitou" | "agendou";
}) {
  try {
    const destinatarios = await prisma.usuario.findMany({
      where: {
        papel: {
          in: ["FUNCIONARIO", "DONO"],
        },
      },
      select: {
        id: true,
      },
    });

    if (destinatarios.length === 0) {
      return;
    }

    const dataFormatada = new Intl.DateTimeFormat("pt-BR", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: TIMEZONE_PADRAO,
    }).format(inicio);

    await prisma.notificacao.createMany({
      data: destinatarios.map((usuario) => ({
        usuarioId: usuario.id,
        titulo: "Novo agendamento",
        mensagem: `Cliente ${clienteNome} ${acao} ${servicoNome} para ${dataFormatada}.`,
        link: "/funcionario/solicitacoes",
        tipo: "AGENDAMENTO",
      })),
    });
  } catch (error) {
    console.error("Erro ao criar notificação de agendamento:", error);
  }
}


async function criarNotificacaoCancelamentoCliente({
  clienteNome,
  servicoNome,
  inicio,
}: {
  clienteNome: string;
  servicoNome: string;
  inicio: Date;
}) {
  try {
    const destinatarios = await prisma.usuario.findMany({
      where: {
        papel: {
          in: ["FUNCIONARIO", "DONO"],
        },
      },
      select: {
        id: true,
      },
    });

    if (destinatarios.length === 0) {
      return;
    }

    const dataFormatada = new Intl.DateTimeFormat("pt-BR", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: TIMEZONE_PADRAO,
    }).format(inicio);

    await prisma.notificacao.createMany({
      data: destinatarios.map((usuario) => ({
        usuarioId: usuario.id,
        titulo: "Agendamento cancelado",
        mensagem: `Cliente ${clienteNome} cancelou ${servicoNome} de ${dataFormatada}.`,
        link: "/funcionario/solicitacoes",
        tipo: "CANCELAMENTO",
      })),
    });
  } catch (error) {
    console.error("Erro ao criar notificação de cancelamento:", error);
  }
}
function dispararEmailSemBloquear(
  contexto: string,
  acao: () => Promise<boolean>,
) {
  void acao().catch((error) => {
    console.error(
      `[EmailNotificacao] Erro assíncrono no envio. contexto: ${contexto}`,
      error,
    );
  });
}

export const clienteCancelarAgendamento =
  createServerFn({
    method: "POST",
  })
    .validator(cancelarAgendamentoClienteSchema)
    .handler(async ({ data }) => {
      const usuario = await exigirCliente();

      const agendamento =
        await prisma.agendamento.findFirst({
          where: {
            id: data.agendamentoId,
            clienteId: usuario.id,
          },
          select: {
            id: true,
            status: true,
            inicio: true,
            servico: {
              select: {
                nome: true,
              },
            },
            profissional: {
              select: {
                nome: true,
              },
            },
          },
        });

      if (!agendamento) {
        return {
          sucesso: false,
          mensagem: "Agendamento não encontrado.",
        };
      }

      if (
        agendamento.status !== "SOLICITADO" &&
        agendamento.status !== "CONFIRMADO"
      ) {
        return {
          sucesso: false,
          mensagem:
            "Apenas agendamentos solicitados ou confirmados podem ser cancelados.",
        };
      }

      if (agendamento.inicio <= new Date()) {
        return {
          sucesso: false,
          mensagem:
            "Não é possível cancelar um agendamento que já passou.",
        };
      }

      const agendamentoAtualizado =
        await prisma.agendamento.update({
          where: {
            id: agendamento.id,
          },
          data: {
            status: "CANCELADO_CLIENTE",
            motivoCancelamento:
              data.motivoCancelamento?.trim() || null,
            canceladoEm: new Date(),
          },
          select: {
            id: true,
            status: true,
            motivoCancelamento: true,
            canceladoEm: true,
          },
        });

            // LIBERAR_RESERVA_CUPOM
      await prisma.usoCupom.deleteMany({
        where: {
          agendamentoId: agendamento.id,
        },
      });

await criarNotificacaoCancelamentoCliente({
        clienteNome: usuario.nome,
        servicoNome: agendamento.servico.nome,
        inicio: agendamento.inicio,
      });

      dispararEmailSemBloquear("AGENDAMENTO_CANCELADO", () =>
        enviarNotificacaoAgendamento({
          tipo: "AGENDAMENTO_CANCELADO",
          agendamentoId: agendamento.id,
          cliente: {
            nome: usuario.nome,
            telefone: usuario.telefone,
            email: usuario.email,
          },
          servico: {
            nome: agendamento.servico.nome,
          },
          profissional: {
            nome: agendamento.profissional.nome,
          },
          inicio: agendamento.inicio,
          motivoCancelamento: agendamentoAtualizado.motivoCancelamento,
        }),
      );

      return {
        sucesso: true,
        mensagem: "Agendamento cancelado com sucesso.",
        agendamento: agendamentoAtualizado,
      };
    });

export const solicitarAgendamento = createServerFn({
  method: "POST",
})
  .validator(solicitarAgendamentoSchema)
  .handler(async ({ data }) => {
    const usuario = await exigirCliente();

    // Atualização cadastral: novos agendamentos exigem CPF. Acesso à conta,
    // histórico e agendamentos já existentes continuam liberados.
    const cadastro = await prisma.usuario.findUnique({
      where: {
        id: usuario.id,
      },
      select: {
        cpfHash: true,
      },
    });

    if (!cadastro?.cpfHash) {
      return {
        sucesso: false,
        exigeCpf: true,
        mensagem:
          "Para agendar, complete seu cadastro informando o CPF em Minha conta.",
      };
    }

    const inicio = converterData(data.inicio);

    if (!inicio) {
      return {
        sucesso: false,
        mensagem: "Data ou horário inválido.",
      };
    }

    const agora = new Date();

    if (inicio.getTime() <= agora.getTime()) {
      return {
        sucesso: false,
        mensagem: "Escolha um horário futuro.",
      };
    }

    const [servico, profissional] = await Promise.all([
      prisma.servico.findFirst({
        where: {
          id: data.servicoId,
          ativo: true,
        },
        select: {
          id: true,
          nome: true,
          duracaoMinutos: true,
          precoCentavos: true,
        },
      }),

      prisma.profissional.findFirst({
        where: {
          id: data.profissionalId,
          ativo: true,
          // Agendamento feito pelo próprio cliente: só profissionais
          // habilitados no agendamento online (validação no servidor, não
          // apenas na lista exibida).
          agendamentoPublico: true,
        },
        select: {
          id: true,
          nome: true,
        },
      }),
    ]);

    if (!servico) {
      return {
        sucesso: false,
        mensagem: "Serviço não encontrado ou inativo.",
      };
    }

    if (!profissional) {
      return {
        sucesso: false,
        mensagem: "Profissional não encontrado ou inativo.",
      };
    }

    const fim = calcularFim(
      inicio,
      servico.duracaoMinutos,
    );

    const horarioNaGrade = validarHorarioNaGrade({
      inicio,
      duracaoMinutos: servico.duracaoMinutos,
    });

    if (!horarioNaGrade.valido) {
      return {
        sucesso: false,
        mensagem:
          horarioNaGrade.mensagem ||
          "Escolha um horário válido da agenda da barbearia.",
      };
    }

    const horarioBloqueado = await existeBloqueioAgenda({
      profissionalId: profissional.id,
      inicio,
      fim,
    });

    if (horarioBloqueado) {
      return {
        sucesso: false,
        mensagem:
          "Esse horário está bloqueado na agenda da barbearia.",
      };
    }

    const profissionalOcupado =
      await existeConflitoDeHorario({
        profissionalId: profissional.id,
        inicio,
        fim,
      });

    if (profissionalOcupado) {
      return {
        sucesso: false,
        mensagem:
          "Esse profissional já possui uma solicitação ou agendamento nesse horário.",
      };
    }

    const clienteOcupado = await prisma.agendamento.findFirst({
      where: {
        clienteId: usuario.id,
        status: {
          in: ["SOLICITADO", "CONFIRMADO"],
        },
        inicio: {
          lt: fim,
        },
        fim: {
          gt: inicio,
        },
      },
      select: {
        id: true,
      },
    });

    if (clienteOcupado) {
      return {
        sucesso: false,
        mensagem:
          "Você já possui uma solicitação ou agendamento nesse horário.",
      };
    }

    // A escolha é uma intenção, não uma reserva nem um desconto de saldo.
    if (data.pretendeUsarAssinatura) {
      const assinaturaElegivel = await prisma.assinaturaCliente.findFirst({
        where: {
          clienteId: usuario.id,
          status: "ATIVA",
          vigenciaInicio: { lte: agora },
          vigenciaFim: { gte: inicio },
          saldoCortes: { gt: 0 },
        },
        select: { id: true },
      });

      if (!assinaturaElegivel) {
        return {
          sucesso: false,
          mensagem: "Sua assinatura não possui saldo ou vigência para esse agendamento. Escolha pagamento avulso.",
        };
      }
    }

    const cupomCodigoAgendamento =
      data.cupomCodigo?.trim() || "";

    const resultadoCriacaoAgendamento =
      await prisma.$transaction(async (tx) => {
        // Serializa reservas do mesmo profissional; só o primeiro pedido
        // concorrente pode ocupar o intervalo, mesmo quando SOLICITADO.
        await tx.$queryRaw<{ acquired: number }[]>`
          SELECT 1::integer AS acquired
          FROM (SELECT pg_advisory_xact_lock(hashtext(${profissional.id}))) AS bloqueio
        `;
        const horarioJaOcupado = await tx.agendamento.findFirst({
          where: {
            profissionalId: profissional.id,
            status: { in: ["SOLICITADO", "CONFIRMADO"] },
            inicio: { lt: fim },
            fim: { gt: inicio },
          },
          select: { id: true },
        });
        if (horarioJaOcupado) {
          return {
            sucesso: false as const,
            mensagem: "Esse horário acabou de ser reservado. Escolha outro horário.",
          };
        }
        const bloqueioAtual = await tx.bloqueioAgenda.findFirst({
          where: {
            ativo: true,
            inicio: { lt: fim },
            fim: { gt: inicio },
            OR: [{ profissionalId: null }, { profissionalId: profissional.id }],
          },
          select: { id: true },
        });
        if (bloqueioAtual) {
          return {
            sucesso: false as const,
            mensagem: "Esse horário está bloqueado na agenda da barbearia.",
          };
        }
        const avaliacaoCupom = cupomCodigoAgendamento
          ? await avaliarCupomParaAgendamento({
              clienteId: usuario.id,
              servicoId: servico.id,
              precoOriginalCentavos:
                servico.precoCentavos,
              codigo: cupomCodigoAgendamento,
              db: tx,
            })
          : null;

        if (
          avaliacaoCupom &&
          !avaliacaoCupom.sucesso
        ) {
          return {
            sucesso: false as const,
            mensagem: avaliacaoCupom.mensagem,
          };
        }

        const cupomConfirmado =
          avaliacaoCupom?.sucesso
            ? avaliacaoCupom
            : null;

        const criado =
          await tx.agendamento.create({
      data: {
        clienteId: usuario.id,
        profissionalId: profissional.id,
        servicoId: servico.id,
        inicio,
        fim,
        status: "SOLICITADO",
        origem: "CLIENTE_CONTA",
        pretendeUsarAssinatura: data.pretendeUsarAssinatura,
        observacaoCliente:
          data.observacaoCliente?.trim() || null,
      },
      select: {
        id: true,
        inicio: true,
        fim: true,
        status: true,
        servico: {
          select: {
            nome: true,
            duracaoMinutos: true,
            precoCentavos: true,
          },
        },
        profissional: {
          select: {
            nome: true,
          },
        },
      },
    });

        await tx.agendamento.update({
          where: {
            id: criado.id,
          },
          data: {
            precoOriginalCentavos:
              servico.precoCentavos,
            descontoCupomCentavos:
              cupomConfirmado?.descontoCentavos ?? 0,
            valorFinalCentavos:
              cupomConfirmado?.valorFinalCentavos ??
              servico.precoCentavos,
            cupomCodigo:
              cupomConfirmado?.codigo ?? null,
          },
        });

        if (cupomConfirmado) {
          // CUPOM_RESERVADO_NO_AGENDAMENTO
          await tx.usoCupom.create({
            data: {
              cupomId: cupomConfirmado.cupomId,
              clienteId: usuario.id,
              agendamentoId: criado.id,
              codigoAplicado:
                cupomConfirmado.codigo,
              descontoCentavos:
                cupomConfirmado.descontoCentavos,
              precoOriginalCentavos:
                cupomConfirmado.precoOriginalCentavos,
              valorFinalCentavos:
                cupomConfirmado.valorFinalCentavos,
            },
          });
        }

        return {
          sucesso: true as const,
          agendamento: criado,
        };
      });

    if (!resultadoCriacaoAgendamento.sucesso) {
      return resultadoCriacaoAgendamento;
    }

    const agendamento =
      resultadoCriacaoAgendamento.agendamento

    await criarNotificacaoNovoAgendamento({
      clienteNome: usuario.nome,
      servicoNome: agendamento.servico.nome,
      inicio: agendamento.inicio,
      acao: "solicitou",
    });

    dispararEmailSemBloquear("NOVO_AGENDAMENTO", () =>
      enviarNotificacaoAgendamento({
        tipo: "NOVO_AGENDAMENTO",
        agendamentoId: agendamento.id,
        cliente: {
          nome: usuario.nome,
          telefone: usuario.telefone,
          email: usuario.email,
        },
        servico: {
          nome: agendamento.servico.nome,
        },
        profissional: {
          nome: agendamento.profissional.nome,
        },
        inicio: agendamento.inicio,
      }),
    );

    return {
      sucesso: true,
      mensagem:
        "Solicitação enviada com sucesso. Aguarde a confirmação da equipe.",
      agendamento,
    };
  });

export const funcionarioListarDadosParaAgendarCliente =
  createServerFn({
    method: "GET",
  }).handler(async () => {
    await exigirOperacional();

    const [clientes, servicos, profissionais] =
      await Promise.all([
        prisma.usuario.findMany({
          where: {
            papel: "CLIENTE",
          },
          orderBy: {
            nome: "asc",
          },
          select: {
            id: true,
            nome: true,
            email: true,
            telefone: true,
            // Somente os 4 finais (exibição mascarada / cadastro incompleto).
            cpfFinal: true,
          },
        }),

        prisma.servico.findMany({
          where: {
            ativo: true,
          },
          orderBy: {
            nome: "asc",
          },
          select: {
            id: true,
            nome: true,
            duracaoMinutos: true,
            precoCentavos: true,
          },
        }),

        prisma.profissional.findMany({
          where: {
            ativo: true,
          },
          orderBy: {
            nome: "asc",
          },
          select: {
            id: true,
            nome: true,
            descricao: true,
            fotoUrl: true,
          },
        }),
      ]);

    return {
      clientes,
      servicos,
      profissionais,
    };
  });

export const funcionarioCriarAgendamentoParaCliente =
  createServerFn({
    method: "POST",
  })
    .validator(funcionarioCriarAgendamentoParaClienteSchema)
    .handler(async ({ data }) => {
      await exigirOperacional();

      const inicio = converterData(data.inicio);

      if (!inicio) {
        return {
          sucesso: false,
          mensagem: "Data ou horário inválido.",
        };
      }

      const agora = new Date();

      if (inicio.getTime() <= agora.getTime()) {
        return {
          sucesso: false,
          mensagem: "Escolha um horário futuro.",
        };
      }

      const [cliente, servico, profissional] =
        await Promise.all([
          prisma.usuario.findFirst({
            where: {
              id: data.clienteId,
              papel: "CLIENTE",
            },
            select: {
              id: true,
              nome: true,
              email: true,
              telefone: true,
              cpfHash: true,
            },
          }),

          prisma.servico.findFirst({
            where: {
              id: data.servicoId,
              ativo: true,
            },
            select: {
              id: true,
              nome: true,
              duracaoMinutos: true,
              precoCentavos: true,
            },
          }),

          prisma.profissional.findFirst({
            where: {
              id: data.profissionalId,
              ativo: true,
            },
            select: {
              id: true,
              nome: true,
            },
          }),
        ]);

      if (!cliente) {
        return {
          sucesso: false,
          mensagem: "Cliente não encontrado.",
        };
      }

      if (!cliente.cpfHash) {
        return {
          sucesso: false,
          exigeCpf: true,
          mensagem:
            "Este cliente ainda não tem CPF cadastrado. Complete o cadastro antes de criar o agendamento.",
        };
      }

      if (!servico) {
        return {
          sucesso: false,
          mensagem: "Serviço não encontrado ou inativo.",
        };
      }

      if (!profissional) {
        return {
          sucesso: false,
          mensagem: "Profissional não encontrado ou inativo.",
        };
      }

      const horarioPersonalizado =
        data.horarioPersonalizado === true;

      // A duração individual só vale no horário personalizado;
      // o catálogo do serviço nunca é alterado.
      const duracaoMinutos = horarioPersonalizado
        ? data.duracaoMinutos ?? servico.duracaoMinutos
        : servico.duracaoMinutos;

      const fim = calcularFim(inicio, duracaoMinutos);

      if (horarioPersonalizado) {
        const erroHorario = validarHorarioPersonalizado({
          inicio,
          duracaoMinutos,
        });

        if (erroHorario) {
          return {
            sucesso: false,
            mensagem: erroHorario,
          };
        }

        const conflito = await buscarAgendamentoConflitante({
          profissionalId: profissional.id,
          inicio,
          fim,
        });

        if (conflito) {
          return {
            sucesso: false,
            mensagem: descreverConflito(conflito),
          };
        }
      } else {
        const horarioNaGrade = validarHorarioNaGrade({
          inicio,
          duracaoMinutos: servico.duracaoMinutos,
        });

        if (!horarioNaGrade.valido) {
          return {
            sucesso: false,
            mensagem:
              horarioNaGrade.mensagem ||
              "Escolha um horário válido da agenda da barbearia.",
          };
        }

        const horarioBloqueado = await existeBloqueioAgenda({
          profissionalId: profissional.id,
          inicio,
          fim,
        });

        if (horarioBloqueado) {
          return {
            sucesso: false,
            mensagem:
              "Esse horário está bloqueado na agenda da barbearia.",
          };
        }

        const profissionalOcupado =
          await existeConflitoDeHorario({
            profissionalId: profissional.id,
            inicio,
            fim,
          });

        if (profissionalOcupado) {
          return {
            sucesso: false,
            mensagem:
              "Esse profissional já possui uma solicitação ou agendamento nesse horário.",
          };
        }
      }

      const clienteOcupado =
        await prisma.agendamento.findFirst({
          where: {
            clienteId: cliente.id,
            status: {
              in: ["SOLICITADO", "CONFIRMADO"],
            },
            inicio: {
              lt: fim,
            },
            fim: {
              gt: inicio,
            },
          },
          select: {
            id: true,
          },
        });

      if (clienteOcupado) {
        return {
          sucesso: false,
          mensagem:
            "Esse cliente já possui uma solicitação ou agendamento nesse horário.",
        };
      }

      const cupomCodigoAgendamento =
      data.cupomCodigo?.trim() || "";

    const resultadoCriacaoAgendamento =
      await prisma.$transaction(async (tx) => {
        // A criação pela equipe compartilha o mesmo lock dos clientes.
        await tx.$queryRaw<{ acquired: number }[]>`
          SELECT 1::integer AS acquired
          FROM (SELECT pg_advisory_xact_lock(hashtext(${profissional.id}))) AS bloqueio
        `;
        const horarioJaOcupado = await tx.agendamento.findFirst({
          where: {
            profissionalId: profissional.id,
            status: { in: ["SOLICITADO", "CONFIRMADO"] },
            inicio: { lt: fim },
            fim: { gt: inicio },
          },
          select: { id: true },
        });
        if (horarioJaOcupado) {
          return {
            sucesso: false as const,
            mensagem: "Esse profissional já possui uma solicitação ou agendamento nesse horário.",
          };
        }
        if (!horarioPersonalizado) {
          const bloqueioAtual = await tx.bloqueioAgenda.findFirst({
            where: {
              ativo: true,
              inicio: { lt: fim },
              fim: { gt: inicio },
              OR: [{ profissionalId: null }, { profissionalId: profissional.id }],
            },
            select: { id: true },
          });
          if (bloqueioAtual) {
            return {
              sucesso: false as const,
              mensagem: "Esse horário está bloqueado na agenda da barbearia.",
            };
          }
        }
        const avaliacaoCupom = cupomCodigoAgendamento
          ? await avaliarCupomParaAgendamento({
              clienteId: cliente.id,
              servicoId: servico.id,
              precoOriginalCentavos:
                servico.precoCentavos,
              codigo: cupomCodigoAgendamento,
              db: tx,
            })
          : null;

        if (
          avaliacaoCupom &&
          !avaliacaoCupom.sucesso
        ) {
          return {
            sucesso: false as const,
            mensagem: avaliacaoCupom.mensagem,
          };
        }

        const cupomConfirmado =
          avaliacaoCupom?.sucesso
            ? avaliacaoCupom
            : null;

        const criado =
          await tx.agendamento.create({
        data: {
          clienteId: cliente.id,
          profissionalId: profissional.id,
          servicoId: servico.id,
          inicio,
          fim,
          status: "CONFIRMADO",
          origem: "EQUIPE",
          observacaoCliente:
            data.observacaoCliente?.trim() ||
            "Agendamento criado pela equipe.",
        },
        select: {
          id: true,
          inicio: true,
          fim: true,
          status: true,

          cliente: {
            select: {
              id: true,
              nome: true,
              email: true,
              telefone: true,
            },
          },

          servico: {
            select: {
              id: true,
              nome: true,
              duracaoMinutos: true,
              precoCentavos: true,
            },
          },

          profissional: {
            select: {
              id: true,
              nome: true,
            },
          },
        },
      });

        await tx.agendamento.update({
          where: {
            id: criado.id,
          },
          data: {
            precoOriginalCentavos:
              servico.precoCentavos,
            descontoCupomCentavos:
              cupomConfirmado?.descontoCentavos ?? 0,
            valorFinalCentavos:
              cupomConfirmado?.valorFinalCentavos ??
              servico.precoCentavos,
            cupomCodigo:
              cupomConfirmado?.codigo ?? null,
          },
        });

        if (cupomConfirmado) {
          // CUPOM_RESERVADO_NO_AGENDAMENTO
          await tx.usoCupom.create({
            data: {
              cupomId: cupomConfirmado.cupomId,
              clienteId: cliente.id,
              agendamentoId: criado.id,
              codigoAplicado:
                cupomConfirmado.codigo,
              descontoCentavos:
                cupomConfirmado.descontoCentavos,
              precoOriginalCentavos:
                cupomConfirmado.precoOriginalCentavos,
              valorFinalCentavos:
                cupomConfirmado.valorFinalCentavos,
            },
          });
        }

        return {
          sucesso: true as const,
          agendamento: criado,
        };
      });

    if (!resultadoCriacaoAgendamento.sucesso) {
      return resultadoCriacaoAgendamento;
    }

    const agendamento =
      resultadoCriacaoAgendamento.agendamento

      await criarNotificacaoNovoAgendamento({
        clienteNome: agendamento.cliente.nome,
        servicoNome: agendamento.servico.nome,
        inicio: agendamento.inicio,
        acao: "agendou",
      });

      dispararEmailSemBloquear("AGENDAMENTO_CONFIRMADO_CRIADO_EQUIPE", () =>
        enviarEmailConfirmacaoAgendamento({
          agendamentoId: agendamento.id,
          cliente: agendamento.cliente,
          servico: agendamento.servico,
          profissional: agendamento.profissional,
          inicio: agendamento.inicio,
        }),
      );

      return {
        sucesso: true,
        mensagem: "Agendamento criado e confirmado com sucesso.",
        agendamento,
      };
    });


export const funcionarioCancelarAgendamento =
  createServerFn({
    method: "POST",
  })
    .validator(cancelarAgendamentoEquipeSchema)
    .handler(async ({ data }) => {
      const operador = await exigirOperacional();

      const acesso = await verificarAcessoAtendimento(prisma, operador, data.agendamentoId);

      if (!acesso.permitido) {
        return { sucesso: false, mensagem: acesso.mensagem };
      }

      const agendamento =
        await prisma.agendamento.findUnique({
          where: {
            id: data.agendamentoId,
          },
          select: {
            id: true,
            status: true,
            inicio: true,

            cliente: {
              select: {
                id: true,
                nome: true,
                email: true,
              },
            },

            servico: {
              select: {
                id: true,
                nome: true,
              },
            },

            profissional: {
              select: {
                id: true,
                nome: true,
              },
            },
          },
        });

      if (!agendamento) {
        return {
          sucesso: false,
          mensagem: "Agendamento não encontrado.",
        };
      }

      if (agendamento.status !== "CONFIRMADO") {
        return {
          sucesso: false,
          mensagem:
            "Apenas agendamentos confirmados podem ser cancelados pela equipe.",
        };
      }

      const motivoCancelamento =
        data.motivoCancelamento?.trim() || null;

      // Atualização condicional e liberação do cupom na mesma transação:
      // uma conclusão simultânea não é sobrescrita por um cancelamento.
      const agendamentoAtualizado = await prisma.$transaction(async (tx) => {
        const { count } = await tx.agendamento.updateMany({
          where: { id: agendamento.id, status: "CONFIRMADO" },
          data: {
            status: "CANCELADO_FUNCIONARIO",
            motivoCancelamento,
            canceladoEm: new Date(),
          },
        });

        if (count !== 1) {
          return null;
        }

        // LIBERAR_RESERVA_CUPOM
        await tx.usoCupom.deleteMany({
          where: {
            agendamentoId: agendamento.id,
          },
        });

        return tx.agendamento.findUniqueOrThrow({
          where: { id: agendamento.id },
          select: {
            id: true,
            status: true,
            motivoCancelamento: true,
            canceladoEm: true,
          },
        });
      });

      if (!agendamentoAtualizado) {
        return {
          sucesso: false,
          mensagem: "Este agendamento mudou de status. Atualize a agenda.",
        };
      }

dispararEmailSemBloquear("AGENDAMENTO_CANCELADO_EQUIPE_CLIENTE", () =>
        enviarEmailCancelamentoEquipeCliente({
          agendamentoId: agendamento.id,
          cliente: {
            nome: agendamento.cliente.nome,
            email: agendamento.cliente.email,
          },
          servico: {
            nome: agendamento.servico.nome,
          },
          profissional: {
            nome: agendamento.profissional.nome,
          },
          inicio: agendamento.inicio,
          motivoCancelamento,
        }),
      );

      return {
        sucesso: true,
        mensagem: "Agendamento cancelado pela equipe.",
        agendamento: agendamentoAtualizado,
      };
    });

const listarMeuHistoricoAtendimentosSchema = z.object({
  offset: z.number().int().min(0).max(100_000).default(0),
  limite: z.number().int().min(1).max(50).default(20),
});

export const listarMeuHistoricoAtendimentos = createServerFn({
  method: "GET",
})
  .validator(listarMeuHistoricoAtendimentosSchema)
  .handler(async ({ data }) => {
    const usuario = await exigirCliente();

    const where = {
      clienteId: usuario.id,
      status: "CONCLUIDO" as const,
    };

    const [registros, total] = await Promise.all([
      prisma.agendamento.findMany({
        where,
        orderBy: [{ inicio: "desc" }, { id: "desc" }],
        skip: data.offset,
        take: data.limite + 1,
        select: {
          id: true,
          inicio: true,
          fim: true,
          formaPagamento: true,
          valorPagoCentavos: true,
          pagoEm: true,
          profissional: { select: { nome: true } },
          servico: {
            select: {
              nome: true,
              duracaoMinutos: true,
              precoCentavos: true,
            },
          },
          // Serviços realizados na visita (principal + extras).
          itens: {
            where: { status: "ATIVO" },
            orderBy: [{ origem: "asc" }, { incluidoEm: "asc" }],
            select: { id: true, nomeServico: true },
          },
        },
      }),
      prisma.agendamento.count({ where }),
    ]);

    const temMais = registros.length > data.limite;
    const itens = temMais ? registros.slice(0, data.limite) : registros;

    return {
      itens,
      total,
      proximoOffset: temMais ? data.offset + data.limite : null,
    };
  });


export const listarMeusAgendamentos = createServerFn({
  method: "GET",
}).handler(async () => {
  const usuario = await exigirCliente();

  return prisma.agendamento.findMany({
    where: {
      clienteId: usuario.id,
    },
    orderBy: {
      inicio: "desc",
    },
    select: {
      id: true,
      inicio: true,
      fim: true,
      status: true,
      pretendeUsarAssinatura: true,
        precoOriginalCentavos: true,
        descontoCupomCentavos: true,
        valorFinalCentavos: true,
        cupomCodigo: true,
      observacaoCliente: true,
      motivoRecusa: true,
      motivoCancelamento: true,
      canceladoEm: true,
      criadoEm: true,
      atualizadoEm: true,

      profissional: {
        select: {
          id: true,
          nome: true,
        },
      },

      servico: {
        select: {
          id: true,
          nome: true,
          duracaoMinutos: true,
          precoCentavos: true,
        },
      },
    },
  });
});

export const funcionarioListarSolicitacoes =
  createServerFn({
    method: "GET",
  })
    .validator(listarSolicitacoesSchema)
    .handler(async ({ data }) => {
    const operador = await exigirOperacional();

    const profissionalOperador =
      operador.papel === "FUNCIONARIO"
        ? await prisma.profissional.findUnique({
            where: {
              usuarioId: operador.id,
            },
            select: {
              id: true,
            },
          })
        : null;

    if (
      operador.papel === "FUNCIONARIO" &&
      !profissionalOperador
    ) {
      return [];
    }

    // Sem período (painel): só os ativos, como sempre foi.
    // Com período (agenda): inclui concluídos, filtrando no banco pelo
    // início dentro de [inicio, fim) no fuso da barbearia.
    let periodo: { inicio: Date; fim: Date } | null = null;

    if (data) {
      const inicio = converterData(`${data.inicio}T00:00`);
      const fim = converterData(`${data.fim}T00:00`);

      if (
        !inicio ||
        !fim ||
        fim.getTime() <= inicio.getTime() ||
        fim.getTime() - inicio.getTime() >
          PERIODO_MAXIMO_LISTAGEM_DIAS * 24 * 60 * 60 * 1000
      ) {
        throw new Error("Período inválido.");
      }

      periodo = { inicio, fim };
    }

    return prisma.agendamento.findMany({
      where: {
        // FUNCIONARIO: sempre a própria agenda, qualquer que seja o pedido.
        // DONO: a agenda escolhida no seletor; sem escolha, a visão geral.
        profissionalId:
          operador.papel === "FUNCIONARIO"
            ? profissionalOperador?.id
            : data?.profissionalId,
        status: {
          in: periodo
            ? ["SOLICITADO", "CONFIRMADO", "CONCLUIDO"]
            : ["SOLICITADO", "CONFIRMADO"],
        },
        inicio: periodo
          ? {
            gte: periodo.inicio,
            lt: periodo.fim,
          }
          : undefined,
      },
      orderBy: {
        inicio: "asc",
      },
      select: {
        id: true,
        inicio: true,
        fim: true,
        status: true,
        pretendeUsarAssinatura: true,
        precoOriginalCentavos: true,
        descontoCupomCentavos: true,
        valorFinalCentavos: true,
        cupomCodigo: true,
        observacaoCliente: true,
        // Notas internas disponíveis somente para a equipe operacional.
        observacaoInterna: true,
        observacaoPagamento: true,
        formaPagamento: true,
        valorPagoCentavos: true,
        pagoEm: true,
        origem: true,
        // Agendamento online sem conta com dados divergentes do cadastro:
        // a equipe confere a identidade no atendimento.
        identificacaoPendente: true,
        motivoPendenciaIdentificacao: true,
        contatoNomeInformado: true,
        contatoTelefoneInformado: true,
        cliente: {
          select: {
            id: true,
            nome: true,
            email: true,
            telefone: true,
          assinaturas: {
            where: {
              status: "ATIVA",
              vigenciaInicio: { lte: new Date() },
              vigenciaFim: { gte: new Date() },
            },
            orderBy: { criadoEm: "desc" },
            take: 1,
            select: {
              saldoCortes: true,
              vigenciaFim: true,
              plano: { select: { nome: true } },
            },
          },
          },
        },
        servico: {
          select: {
            id: true,
            nome: true,
            duracaoMinutos: true,
            precoCentavos: true,
          },
        },
        profissional: {
          select: {
            id: true,
            nome: true,
          },
        },
        // Serviços ativos (principal + extras) para totais e exibição.
        itens: {
          where: { status: "ATIVO" },
          orderBy: [{ origem: "asc" }, { incluidoEm: "asc" }],
          select: {
            id: true,
            origem: true,
            nomeServico: true,
            valorFinalCentavos: true,
            cobertoAssinatura: true,
          },
        },
      },
    });
  });

/**
 * Consulta independente do painel: atendimentos concluídos recentes.
 * O usuário FUNCIONARIO acessa exclusivamente os próprios atendimentos;
 * o administrador pode consultar o consolidado. Nunca retorna dados do CPF.
 */
export const funcionarioListarConcluidosRecentes =
  createServerFn({ method: "GET" }).handler(async () => {
    const operador = await exigirOperacional();

    const perfil = operador.papel === "FUNCIONARIO"
      ? await prisma.profissional.findUnique({
          where: { usuarioId: operador.id },
          select: { id: true },
        })
      : null;

    if (operador.papel === "FUNCIONARIO" && !perfil) return [];

    return prisma.agendamento.findMany({
      where: {
        status: "CONCLUIDO",
        ...(operador.papel === "FUNCIONARIO"
          ? { profissionalId: perfil!.id }
          : {}),
      },
      orderBy: [{ pagoEm: "desc" }, { inicio: "desc" }],
      take: 40,
      select: {
        id: true,
        inicio: true,
        fim: true,
        pagoEm: true,
        formaPagamento: true,
        valorPagoCentavos: true,
        observacaoCliente: true,
        observacaoInterna: true,
        observacaoPagamento: true,
        cliente: { select: { id: true, nome: true } },
        profissional: { select: { id: true, nome: true } },
        servico: { select: { nome: true, precoCentavos: true } },
        itens: {
          where: { status: "ATIVO" },
          orderBy: [{ origem: "asc" }, { incluidoEm: "asc" }],
          select: { id: true, origem: true, nomeServico: true },
        },
      },
    });
  });

export const funcionarioConfirmarAgendamento =
  createServerFn({
    method: "POST",
  })
    .validator(alterarStatusSchema)
    .handler(async ({ data }) => {
      const operador = await exigirOperacional();

      const resultado = await prisma.$transaction(
        async (tx) => {
          const inicial = await tx.agendamento.findUnique({
            where: {
              id: data.agendamentoId,
            },
            select: {
              id: true,
              profissionalId: true,
            },
          });

          if (!inicial) {
            return {
              sucesso: false as const,
              mensagem: "Agendamento nao encontrado.",
            };
          }

          // O advisory lock retorna void no PostgreSQL. Usar $executeRaw
          // evita a desserializacao de void pelo Prisma e preserva o lock
          // ate o fim desta transacao.
          await tx.$executeRaw`
            SELECT pg_advisory_xact_lock(hashtext(${inicial.profissionalId}))
          `;

          const agendamento = await tx.agendamento.findUnique({
            where: {
              id: inicial.id,
            },
            select: {
              id: true,
              profissionalId: true,
              inicio: true,
              fim: true,
              status: true,
              cliente: {
                select: {
                  nome: true,
                  email: true,
                },
              },
              profissional: {
                select: {
                  nome: true,
                  usuarioId: true,
                },
              },
              servico: {
                select: {
                  nome: true,
                },
              },
            },
          });

          if (!agendamento) {
            return {
              sucesso: false as const,
              mensagem: "Agendamento nao encontrado.",
            };
          }

          if (
            operador.papel === "FUNCIONARIO" &&
            agendamento.profissional.usuarioId !== operador.id
          ) {
            return {
              sucesso: false as const,
              mensagem:
                "Voce so pode decidir solicitacoes da sua propria agenda.",
            };
          }

          if (agendamento.status !== "SOLICITADO") {
            return {
              sucesso: false as const,
              mensagem:
                "Apenas solicitacoes pendentes podem ser confirmadas.",
            };
          }

          const confirmadoConflitante =
            await tx.agendamento.findFirst({
              where: {
                profissionalId: agendamento.profissionalId,
                id: { not: agendamento.id },
                status: "CONFIRMADO",
                inicio: { lt: agendamento.fim },
                fim: { gt: agendamento.inicio },
              },
              select: { id: true },
            });

          if (confirmadoConflitante) {
            return {
              sucesso: false as const,
              mensagem:
                "Esse horario ja foi confirmado para outro cliente.",
            };
          }

          const concorrentes =
            await tx.agendamento.findMany({
              where: {
                profissionalId: agendamento.profissionalId,
                id: { not: agendamento.id },
                status: "SOLICITADO",
                inicio: { lt: agendamento.fim },
                fim: { gt: agendamento.inicio },
              },
              select: {
                id: true,
                inicio: true,
                cliente: {
                  select: {
                    nome: true,
                    email: true,
                  },
                },
                profissional: {
                  select: {
                    nome: true,
                  },
                },
                servico: {
                  select: {
                    nome: true,
                  },
                },
              },
            });

          const agendamentoAtualizado =
            await tx.agendamento.update({
              where: { id: agendamento.id },
              data: {
                status: "CONFIRMADO",
                motivoRecusa: null,
              },
              select: {
                id: true,
                status: true,
                inicio: true,
                fim: true,
              },
            });

          if (concorrentes.length > 0) {
            const ids = concorrentes.map((item) => item.id);

            await tx.agendamento.updateMany({
              where: {
                id: { in: ids },
                status: "SOLICITADO",
              },
              data: {
                status: "RECUSADO",
                motivoRecusa:
                  "Horario preenchido por outra solicitacao confirmada.",
              },
            });

            await tx.usoCupom.deleteMany({
              where: {
                agendamentoId: { in: ids },
              },
            });
          }

          return {
            sucesso: true as const,
            mensagem:
              concorrentes.length > 0
                ? `Agendamento confirmado. ${concorrentes.length} solicitacao(oes) concorrente(s) foram recusadas automaticamente.`
                : "Agendamento confirmado com sucesso.",
            agendamento: agendamentoAtualizado,
            confirmado: {
              cliente: agendamento.cliente,
              profissional: {
                nome: agendamento.profissional.nome,
              },
              servico: agendamento.servico,
            },
            concorrentes,
          };
        },
        {
          maxWait: 5000,
          timeout: 10000,
        },
      );

      if (!resultado.sucesso) {
        return resultado;
      }

      dispararEmailSemBloquear("AGENDAMENTO_CONFIRMADO", () =>
        enviarEmailConfirmacaoAgendamento({
          agendamentoId: resultado.agendamento.id,
          cliente: resultado.confirmado.cliente,
          servico: resultado.confirmado.servico,
          profissional: resultado.confirmado.profissional,
          inicio: resultado.agendamento.inicio,
        }),
      );

      for (const concorrente of resultado.concorrentes) {
        dispararEmailSemBloquear(
          "AGENDAMENTO_RECUSADO_CONCORRENCIA",
          () =>
            enviarEmailRecusaAgendamento({
              agendamentoId: concorrente.id,
              cliente: concorrente.cliente,
              servico: concorrente.servico,
              profissional: concorrente.profissional,
              inicio: concorrente.inicio,
            }),
        );
      }

      return {
        sucesso: true,
        mensagem: resultado.mensagem,
        agendamento: resultado.agendamento,
      };
    });
export const funcionarioRecusarAgendamento =
  createServerFn({
    method: "POST",
  })
    .validator(recusarAgendamentoSchema)
    .handler(async ({ data }) => {
      const operador = await exigirOperacional();

      const acesso = await verificarAcessoAtendimento(prisma, operador, data.agendamentoId);

      if (!acesso.permitido) {
        return { sucesso: false, mensagem: acesso.mensagem };
      }

      const agendamento =
        await prisma.agendamento.findUnique({
          where: {
            id: data.agendamentoId,
          },
          select: {
            id: true,
            status: true,
            inicio: true,

            cliente: {
              select: {
                nome: true,
                email: true,
              },
            },

            profissional: {
              select: {
                nome: true,
              },
            },

            servico: {
              select: {
                nome: true,
              },
            },
          },
        });

      if (!agendamento) {
        return {
          sucesso: false,
          mensagem: "Agendamento não encontrado.",
        };
      }

      if (agendamento.status !== "SOLICITADO") {
        return {
          sucesso: false,
          mensagem:
            "Apenas solicitações pendentes podem ser recusadas.",
        };
      }

      const agendamentoAtualizado = await prisma.$transaction(async (tx) => {
        const { count } = await tx.agendamento.updateMany({
          where: { id: agendamento.id, status: "SOLICITADO" },
          data: {
            status: "RECUSADO",
            motivoRecusa: data.motivoRecusa?.trim() || null,
          },
        });

        if (count !== 1) {
          return null;
        }

        // LIBERAR_RESERVA_CUPOM
        await tx.usoCupom.deleteMany({
          where: {
            agendamentoId: agendamento.id,
          },
        });

        return tx.agendamento.findUniqueOrThrow({
          where: { id: agendamento.id },
          select: {
            id: true,
            status: true,
            motivoRecusa: true,
          },
        });
      });

      if (!agendamentoAtualizado) {
        return {
          sucesso: false,
          mensagem: "Esta solicitação mudou de status. Atualize a agenda.",
        };
      }

dispararEmailSemBloquear("AGENDAMENTO_RECUSADO", () =>
        enviarEmailRecusaAgendamento({
          agendamentoId: agendamento.id,
          cliente: agendamento.cliente,
          servico: agendamento.servico,
          profissional: agendamento.profissional,
          inicio: agendamento.inicio,
        }),
      );

      return {
        sucesso: true,
        mensagem: "Solicitação recusada.",
        agendamento: agendamentoAtualizado,
      };
    });



export const operacionalCriarAtendimentoRetroativo =
  createServerFn({
    method: "POST",
  })
    .validator(criarAtendimentoRetroativoSchema)
    .handler(async ({ data }) => {
      const usuario = await exigirOperacional();

      // O barbeiro só lança atendimentos passados na própria agenda.
      const escopo = await obterEscopoOperador(prisma, usuario);

      if (!escopoPermiteProfissional(escopo, data.profissionalId)) {
        return {
          sucesso: false,
          mensagem:
            escopo.tipo === "NENHUM" ? escopo.motivo : MENSAGEM_ATENDIMENTO_DE_OUTRO_PROFISSIONAL,
        };
      }

      const inicio = converterData(data.inicio);
      const fim = converterData(data.fim);

      if (!inicio || !fim) {
        return {
          sucesso: false,
          mensagem: "Data ou horário inválido.",
        };
      }

      const agora = new Date();
      const erroJanela = validarJanelaAjusteHistorico({
        inicio,
        fim,
        agora,
      });

      if (erroJanela) {
        return {
          sucesso: false,
          mensagem: erroJanela,
        };
      }

      const [cliente, profissional, servico] = await Promise.all([
        prisma.usuario.findFirst({
          where: {
            id: data.clienteId,
            papel: "CLIENTE",
          },
          select: {
            id: true,
            nome: true,
          },
        }),
        prisma.profissional.findFirst({
          where: {
            id: data.profissionalId,
            ativo: true,
          },
          select: {
            id: true,
            nome: true,
          },
        }),
        prisma.servico.findFirst({
          where: {
            id: data.servicoId,
            ativo: true,
          },
          select: {
            id: true,
            nome: true,
            precoCentavos: true,
          },
        }),
      ]);

      if (!cliente) {
        return {
          sucesso: false,
          mensagem: "Cliente não encontrado.",
        };
      }

      if (!profissional) {
        return {
          sucesso: false,
          mensagem: "Profissional não encontrado ou inativo.",
        };
      }

      if (!servico) {
        return {
          sucesso: false,
          mensagem: "Serviço não encontrado ou inativo.",
        };
      }

      const valorFinal =
        data.formaPagamento === "ASSINATURA"
          ? 0
          : data.valorPagoCentavos;

      const auditoria = [
        `[LANÇAMENTO RETROATIVO ${agora.toISOString()}]`,
        `${usuario.nome} registrou atendimento passado.`,
        `Cliente: ${cliente.nome}.`,
        `Profissional: ${profissional.nome}.`,
        `Serviço: ${servico.nome}.`,
        `Período: ${inicio.toISOString()} até ${fim.toISOString()}.`,
        `Pagamento: ${data.formaPagamento}.`,
        `Valor: ${formatarValorAuditoria(valorFinal)}.`,
        `Motivo: ${data.motivo.trim()}`,
      ].join(" ");

      try {
        const agendamento = await prisma.$transaction(
          async (tx) => {
            let assinatura:
              | {
                  id: string;
                  plano: {
                    nome: string;
                  };
                }
              | null = null;

            if (data.formaPagamento === "ASSINATURA") {
              assinatura =
                await tx.assinaturaCliente.findFirst({
                  where: {
                    clienteId: cliente.id,
                    vigenciaInicio: {
                      lte: inicio,
                    },
                    vigenciaFim: {
                      gte: inicio,
                    },
                    saldoCortes: {
                      gt: 0,
                    },
                  },
                  orderBy: {
                    criadoEm: "desc",
                  },
                  select: {
                    id: true,
                    plano: {
                      select: {
                        nome: true,
                      },
                    },
                  },
                });

              if (!assinatura) {
                throw new Error(
                  "ASSINATURA_RETROATIVA_INDISPONIVEL",
                );
              }
            }

            const criado = await tx.agendamento.create({
              data: {
                clienteId: cliente.id,
                profissionalId: profissional.id,
                servicoId: servico.id,
                inicio,
                fim,
                status: "CONCLUIDO",
                origem: "EQUIPE",
                formaPagamento: data.formaPagamento,
                valorPagoCentavos: valorFinal,
                pagoEm: fim,
                observacaoInterna: auditoria,
                observacaoPagamento:
                  data.formaPagamento === "ASSINATURA"
                    ? `Atendimento retroativo descontado da assinatura ${assinatura?.plano.nome}.`
                    : null,
              },
              select: {
                id: true,
                inicio: true,
                fim: true,
                status: true,
                formaPagamento: true,
                valorPagoCentavos: true,
                pagoEm: true,
                observacaoInterna: true,
                cliente: {
                  select: {
                    id: true,
                    nome: true,
                    email: true,
                    telefone: true,
                  },
                },
                profissional: {
                  select: {
                    id: true,
                    nome: true,
                  },
                },
                servico: {
                  select: {
                    id: true,
                    nome: true,
                    duracaoMinutos: true,
                    precoCentavos: true,
                  },
                },
              },
            });

            if (assinatura) {
              await tx.assinaturaCliente.update({
                where: {
                  id: assinatura.id,
                },
                data: {
                  saldoCortes: {
                    decrement: 1,
                  },
                },
              });

              await tx.usoAssinatura.create({
                data: {
                  assinaturaId: assinatura.id,
                  agendamentoId: criado.id,
                  quantidadeCortes: 1,
                },
              });
            }

            // Comissões e distribuição: snapshot gravado na mesma transação.
            await apurarAtendimentoConcluido(tx, {
              agendamentoId: criado.id,
              usuarioId: usuario.id,
            });

            return criado;
          },
        );

        return {
          sucesso: true,
          mensagem:
            "Atendimento passado registrado com sucesso.",
          agendamento,
        };
      } catch (error) {
        if (
          error instanceof Error &&
          error.message ===
            "ASSINATURA_RETROATIVA_INDISPONIVEL"
        ) {
          return {
            sucesso: false,
            mensagem:
              "Não existe assinatura com saldo válida para esse cliente na data informada.",
          };
        }

        throw error;
      }
    });

export const operacionalAtualizarAtendimentoConcluido =
  createServerFn({
    method: "POST",
  })
    .validator(atualizarAtendimentoConcluidoSchema)
    .handler(async ({ data }) => {
      const usuario = await exigirOperacional();

      // O atendimento precisa ser do operador e o profissional de destino
      // também (o barbeiro não transfere atendimentos para outra agenda).
      const acesso = await verificarAcessoAtendimento(prisma, usuario, data.agendamentoId);

      if (!acesso.permitido) {
        return { sucesso: false, mensagem: acesso.mensagem };
      }

      if (!escopoPermiteProfissional(acesso.escopo, data.profissionalId)) {
        return { sucesso: false, mensagem: MENSAGEM_ATENDIMENTO_DE_OUTRO_PROFISSIONAL };
      }

      const inicioInformado = converterData(data.inicio);
      const fimInformado = converterData(data.fim);

      if (!inicioInformado || !fimInformado) {
        return {
          sucesso: false,
          mensagem: "Data ou horário inválido.",
        };
      }

      const agora = new Date();
      const erroNovaJanela = validarJanelaAjusteHistorico({
        inicio: inicioInformado,
        fim: fimInformado,
        agora,
      });

      if (erroNovaJanela) {
        return {
          sucesso: false,
          mensagem: erroNovaJanela,
        };
      }

      const atual = await prisma.agendamento.findUnique({
        where: {
          id: data.agendamentoId,
        },
        select: {
          id: true,
          status: true,
          inicio: true,
          fim: true,
          formaPagamento: true,
          valorPagoCentavos: true,
          pagoEm: true,
          observacaoInterna: true,
          observacaoPagamento: true,
          cliente: {
            select: {
              id: true,
              nome: true,
            },
          },
          profissional: {
            select: {
              id: true,
              nome: true,
            },
          },
          servico: {
            select: {
              id: true,
              nome: true,
            },
          },
          usoAssinatura: {
            select: {
              id: true,
              assinaturaId: true,
              quantidadeCortes: true,
            },
          },
        },
      });

      if (!atual) {
        return {
          sucesso: false,
          mensagem: "Atendimento não encontrado.",
        };
      }

      if (atual.status !== "CONCLUIDO") {
        return {
          sucesso: false,
          mensagem:
            "Somente atendimentos concluídos podem ser ajustados aqui.",
        };
      }

      // A tela envia horários em minutos (America/Sao_Paulo). Mesmo minuto do
      // valor gravado = horário não alterado: preserva o instante original
      // (segundos/milissegundos), evitando nova apuração por arredondamento.
      const novoInicio = preservarInstanteNoMesmoMinuto(inicioInformado, atual.inicio);
      const novoFim = preservarInstanteNoMesmoMinuto(fimInformado, atual.fim);

      const erroJanelaAtual = validarJanelaAjusteHistorico({
        inicio: atual.inicio,
        fim: atual.fim,
        agora,
      });

      if (erroJanelaAtual) {
        return {
          sucesso: false,
          mensagem:
            "Este atendimento ultrapassou a janela de 7 dias para ajustes.",
        };
      }

      const [cliente, profissional, servico] = await Promise.all([
        prisma.usuario.findFirst({
          where: {
            id: data.clienteId,
            papel: "CLIENTE",
          },
          select: {
            id: true,
            nome: true,
          },
        }),
        prisma.profissional.findFirst({
          where: {
            id: data.profissionalId,
            ativo: true,
          },
          select: {
            id: true,
            nome: true,
          },
        }),
        prisma.servico.findFirst({
          where: {
            id: data.servicoId,
            ativo: true,
          },
          select: {
            id: true,
            nome: true,
            precoCentavos: true,
          },
        }),
      ]);

      if (!cliente) {
        return {
          sucesso: false,
          mensagem: "Cliente não encontrado.",
        };
      }

      if (!profissional) {
        return {
          sucesso: false,
          mensagem: "Profissional não encontrado ou inativo.",
        };
      }

      if (!servico) {
        return {
          sucesso: false,
          mensagem: "Serviço não encontrado ou inativo.",
        };
      }

      // A assinatura cobre só o serviço agendado: o valor informado é aceito
      // apenas quando há serviços extras (lidos de novo dentro da transação).
      const montarObservacaoInterna = (valorFinal: number) => [
        atual.observacaoInterna?.trim(),
        [
        `[AJUSTE DE ATENDIMENTO ${agora.toISOString()}]`,
        `${usuario.nome} alterou o atendimento.`,
        `Cliente: "${atual.cliente.nome}" -> "${cliente.nome}".`,
        `Profissional: "${atual.profissional.nome}" -> "${profissional.nome}".`,
        `Serviço: "${atual.servico.nome}" -> "${servico.nome}".`,
        `Período: ${atual.inicio.toISOString()}–${atual.fim.toISOString()} -> ${novoInicio.toISOString()}–${novoFim.toISOString()}.`,
        `Pagamento: ${atual.formaPagamento ?? "NÃƒO INFORMADO"} -> ${data.formaPagamento}.`,
        `Valor: ${formatarValorAuditoria(atual.valorPagoCentavos)} -> ${formatarValorAuditoria(valorFinal)}.`,
        `Motivo: ${data.motivo.trim()}`,
      ].join(" "),
      ]
        .filter(Boolean)
        .join("\n");

      try {
        const agendamento = await prisma.$transaction(
          async (tx) => {
            const desejaAssinatura =
              data.formaPagamento === "ASSINATURA";

            await bloquearAgendamento(tx, atual.id);

            const itensAtuais = await carregarItensFinanceiros(tx, atual.id);
            const extrasCentavos = itensAtuais.explicitos ? totalExtras(itensAtuais.itens) : 0;

            if (desejaAssinatura && data.valorPagoCentavos > 0 && extrasCentavos === 0) {
              throw new ErroConclusao(
                "Com assinatura, o serviço agendado fica coberto: só há valor a receber quando houver serviços extras.",
              );
            }

            if (desejaAssinatura && data.valorPagoCentavos > 0 && !data.formaPagamentoExtras) {
              throw new ErroConclusao("Informe a forma de pagamento dos serviços extras.");
            }

            const valorFinal = desejaAssinatura && extrasCentavos === 0 ? 0 : data.valorPagoCentavos;
            const novaObservacaoInterna = montarObservacaoInterna(valorFinal);

            if (atual.usoAssinatura) {
              if (!desejaAssinatura) {
                await tx.assinaturaCliente.update({
                  where: {
                    id: atual.usoAssinatura.assinaturaId,
                  },
                  data: {
                    saldoCortes: {
                      increment:
                        atual.usoAssinatura.quantidadeCortes,
                    },
                  },
                });

                await tx.usoAssinatura.delete({
                  where: {
                    id: atual.usoAssinatura.id,
                  },
                });
              } else {
                const assinaturaAtualAindaValida =
                  await tx.assinaturaCliente.findFirst({
                    where: {
                      id: atual.usoAssinatura.assinaturaId,
                      clienteId: cliente.id,
                      vigenciaInicio: {
                        lte: novoInicio,
                      },
                      vigenciaFim: {
                        gte: novoInicio,
                      },
                    },
                    select: {
                      id: true,
                    },
                  });

                if (!assinaturaAtualAindaValida) {
                  await tx.assinaturaCliente.update({
                    where: {
                      id: atual.usoAssinatura.assinaturaId,
                    },
                    data: {
                      saldoCortes: {
                        increment:
                          atual.usoAssinatura.quantidadeCortes,
                      },
                    },
                  });

                  const novaAssinatura =
                    await tx.assinaturaCliente.findFirst({
                      where: {
                        clienteId: cliente.id,
                        vigenciaInicio: {
                          lte: novoInicio,
                        },
                        vigenciaFim: {
                          gte: novoInicio,
                        },
                        saldoCortes: {
                          gt: 0,
                        },
                      },
                      orderBy: {
                        criadoEm: "desc",
                      },
                      select: {
                        id: true,
                      },
                    });

                  if (!novaAssinatura) {
                    throw new Error(
                      "ASSINATURA_AJUSTE_INDISPONIVEL",
                    );
                  }

                  await tx.assinaturaCliente.update({
                    where: {
                      id: novaAssinatura.id,
                    },
                    data: {
                      saldoCortes: {
                        decrement:
                          atual.usoAssinatura.quantidadeCortes,
                      },
                    },
                  });

                  await tx.usoAssinatura.update({
                    where: {
                      id: atual.usoAssinatura.id,
                    },
                    data: {
                      assinaturaId: novaAssinatura.id,
                    },
                  });
                }
              }
            } else if (desejaAssinatura) {
              const assinatura =
                await tx.assinaturaCliente.findFirst({
                  where: {
                    clienteId: cliente.id,
                    vigenciaInicio: {
                      lte: novoInicio,
                    },
                    vigenciaFim: {
                      gte: novoInicio,
                    },
                    saldoCortes: {
                      gt: 0,
                    },
                  },
                  orderBy: {
                    criadoEm: "desc",
                  },
                  select: {
                    id: true,
                  },
                });

              if (!assinatura) {
                throw new Error(
                  "ASSINATURA_AJUSTE_INDISPONIVEL",
                );
              }

              await tx.assinaturaCliente.update({
                where: {
                  id: assinatura.id,
                },
                data: {
                  saldoCortes: {
                    decrement: 1,
                  },
                },
              });

              await tx.usoAssinatura.create({
                data: {
                  assinaturaId: assinatura.id,
                  agendamentoId: atual.id,
                  quantidadeCortes: 1,
                },
              });
            }

            const atualizado = await tx.agendamento.update({
              where: {
                id: atual.id,
              },
              data: {
                clienteId: cliente.id,
                profissionalId: profissional.id,
                servicoId: servico.id,
                inicio: novoInicio,
                fim: novoFim,
                formaPagamento: data.formaPagamento,
                valorPagoCentavos: valorFinal,
                pagoEm: atual.pagoEm ?? novoFim,
                observacaoPagamento:
                  data.formaPagamento === "ASSINATURA"
                    ? "Atendimento ajustado com uso de assinatura RD Black."
                    : atual.formaPagamento === data.formaPagamento
                      ? atual.observacaoPagamento
                      : null,
                observacaoInterna: novaObservacaoInterna,
              },
              select: {
                id: true,
                inicio: true,
                fim: true,
                status: true,
                formaPagamento: true,
                valorPagoCentavos: true,
                pagoEm: true,
                observacaoInterna: true,
                cliente: {
                  select: {
                    id: true,
                    nome: true,
                    email: true,
                    telefone: true,
                  },
                },
                profissional: {
                  select: {
                    id: true,
                    nome: true,
                  },
                },
                servico: {
                  select: {
                    id: true,
                    nome: true,
                    duracaoMinutos: true,
                    precoCentavos: true,
                  },
                },
              },
            });

            // Itens acompanham o atendimento (serviço, profissional, cobertura).
            await sincronizarItensComAgendamento(tx, atual.id);

            if (itensAtuais.explicitos) {
              // Extras incluídos na conclusão seguem a forma de pagamento da
              // visita; com assinatura, a forma informada para os extras.
              // Extras incluídos depois da conclusão mantêm o próprio pagamento.
              await tx.itemAtendimento.updateMany({
                where: { agendamentoId: atual.id, status: "ATIVO", origem: "EXTRA", incluidoAposConclusao: false },
                data: { formaPagamento: desejaAssinatura ? (data.formaPagamentoExtras ?? null) : null },
              });

              // Recebido redistribuído somente quando muda (abrir e salvar,
              // ou trocar só a forma de pagamento, preserva a alocação):
              // - serviço principal corrigido: extras mantêm o que receberam;
              // - total ou cobertura da assinatura alterados: ajuste geral
              //   rateado entre os itens do pagamento principal.
              // Extras pagos após a conclusão nunca são alterados aqui.
              const mudouCobertura =
                (data.formaPagamento === "ASSINATURA") !== (atual.formaPagamento === "ASSINATURA");
              // Itens que não somam o total da visita (ex.: total alterado
              // fora deste fluxo, como em um rollback) são realinhados ao
              // total confirmado agora, em vez de apurados com valor antigo.
              const recebidoItens = itensAtuais.itens.reduce(
                (soma, item) => soma + (item.valorRecebidoCentavos ?? 0),
                0,
              );
              const itensIncoerentes = recebidoItens !== (atual.valorPagoCentavos ?? 0);

              if (servico.id !== atual.servico.id) {
                await realocarRecebimentoAtendimento(tx, atual.id, "CORRECAO_PRINCIPAL");
              } else if (valorFinal !== atual.valorPagoCentavos || mudouCobertura || itensIncoerentes) {
                await realocarRecebimentoAtendimento(tx, atual.id, "AJUSTE_GERAL");
              }
            }

            // Nova versão da apuração somente se a base financeira mudou (a
            // anterior fica preservada como substituída).
            await apurarAtendimentoConcluido(tx, {
              agendamentoId: atual.id,
              usuarioId: usuario.id,
              motivoAjuste: `Ajuste de atendimento por ${usuario.nome}: ${data.motivo.trim()}`,
            });

            return atualizado;
          },
        );

        return {
          sucesso: true,
          mensagem:
            "Atendimento ajustado com sucesso. Agenda e financeiro foram atualizados.",
          agendamento,
        };
      } catch (error) {
        if (error instanceof ErroConclusao || error instanceof ErroRealocacaoRecebimento) {
          return { sucesso: false, mensagem: error.message };
        }

        if (
          error instanceof Error &&
          error.message ===
            "ASSINATURA_AJUSTE_INDISPONIVEL"
        ) {
          return {
            sucesso: false,
            mensagem:
              "Não existe assinatura com saldo válida para esse cliente na data informada.",
          };
        }

        throw error;
      }
    });

export const operacionalListarAtendimentosCorrigiveis =
  createServerFn({
    method: "GET",
  }).handler(async () => {
    const operador = await exigirOperacional();

    // FUNCIONARIO: somente os próprios atendimentos. DONO: todos.
    const escopo = await obterEscopoOperador(prisma, operador);

    const agora = new Date();
    const limite = obterLimiteCorrecaoServico(agora);

    return prisma.agendamento.findMany({
      where: {
        ...filtroProfissionalDoEscopo(escopo),
        status: "CONCLUIDO",
        inicio: {
          gte: limite,
          lte: agora,
        },
      },
      orderBy: {
        inicio: "desc",
      },
      select: {
        id: true,
        inicio: true,
        fim: true,
        status: true,
        formaPagamento: true,
        valorPagoCentavos: true,
        pagoEm: true,
        observacaoInterna: true,

        cliente: {
          select: {
            id: true,
            nome: true,
            email: true,
            telefone: true,
          },
        },

        profissional: {
          select: {
            id: true,
            nome: true,
          },
        },

        servico: {
          select: {
            id: true,
            nome: true,
            duracaoMinutos: true,
            precoCentavos: true,
          },
        },

        itens: {
          where: { status: "ATIVO" },
          orderBy: [{ origem: "asc" }, { incluidoEm: "asc" }],
          select: {
            id: true,
            origem: true,
            nomeServico: true,
            valorFinalCentavos: true,
            cobertoAssinatura: true,
            formaPagamento: true,
            incluidoAposConclusao: true,
          },
        },
      },
    });
  });

export const operacionalCorrigirServicoConcluido =
  createServerFn({
    method: "POST",
  })
    .validator(corrigirServicoConcluidoSchema)
    .handler(async ({ data }) => {
      const usuario = await exigirOperacional();

      const acesso = await verificarAcessoAtendimento(prisma, usuario, data.agendamentoId);

      if (!acesso.permitido) {
        return { sucesso: false, mensagem: acesso.mensagem };
      }

      const agora = new Date();
      const limite = obterLimiteCorrecaoServico(agora);

      const agendamento = await prisma.agendamento.findUnique({
        where: {
          id: data.agendamentoId,
        },
        select: {
          id: true,
          status: true,
          inicio: true,
          fim: true,
          servicoId: true,
          observacaoInterna: true,
          formaPagamento: true,
          valorPagoCentavos: true,
          pagoEm: true,

          servico: {
            select: {
              id: true,
              nome: true,
            },
          },
        },
      });

      if (!agendamento) {
        return {
          sucesso: false,
          mensagem: "Atendimento não encontrado.",
        };
      }

      if (agendamento.status !== "CONCLUIDO") {
        return {
          sucesso: false,
          mensagem:
            "Somente atendimentos concluídos podem ter o serviço corrigido.",
        };
      }

      if (
        agendamento.inicio < limite ||
        agendamento.inicio > agora
      ) {
        return {
          sucesso: false,
          mensagem:
            "Este atendimento ultrapassou o período de 7 dias permitido para correções.",
        };
      }

      if (agendamento.servicoId === data.servicoId) {
        return {
          sucesso: false,
          mensagem:
            "O serviço escolhido já é o serviço atual deste atendimento.",
        };
      }

      const novoServico = await prisma.servico.findFirst({
        where: {
          id: data.servicoId,
          ativo: true,
        },
        select: {
          id: true,
          nome: true,
          duracaoMinutos: true,
          precoCentavos: true,
        },
      });

      if (!novoServico) {
        return {
          sucesso: false,
          mensagem: "O novo serviço não foi encontrado ou está inativo.",
        };
      }

      // Com assinatura o serviço agendado é coberto: a correção não muda o
      // que foi recebido (zero, ou o valor dos serviços extras).
      const valorPagoCentavosCorrigido =
        agendamento.formaPagamento === "ASSINATURA"
          ? (agendamento.valorPagoCentavos ?? 0)
          : data.valorPagoCentavos;

      const valorAnteriorTexto = new Intl.NumberFormat("pt-BR", {
        style: "currency",
        currency: "BRL",
      }).format((agendamento.valorPagoCentavos ?? 0) / 100);

      const valorNovoTexto = new Intl.NumberFormat("pt-BR", {
        style: "currency",
        currency: "BRL",
      }).format(valorPagoCentavosCorrigido / 100);
      const motivo = data.motivo.trim();
      const linhaAuditoria = [
        `[CORREÇÃO DE SERVIÇO ${agora.toISOString()}]`,
        `${usuario.nome} alterou "${agendamento.servico.nome}" para "${novoServico.nome}" e o valor de ${valorAnteriorTexto} para ${valorNovoTexto}.`,
        `Motivo: ${motivo}`,
      ].join(" ");

      const observacaoInterna = [
        agendamento.observacaoInterna?.trim(),
        linhaAuditoria,
      ]
        .filter(Boolean)
        .join("\n");

      // Total incompatível com os extras preservados: nada é gravado.
      const atualizado = await prisma
        .$transaction(async (tx) => {
       await bloquearAgendamento(tx, agendamento.id);

       const corrigido = await tx.agendamento.update({
        where: {
          id: agendamento.id,
        },
        data: {
          servicoId: novoServico.id,
          valorPagoCentavos: valorPagoCentavosCorrigido,
          observacaoInterna,
        },
        select: {
          id: true,
          inicio: true,
          fim: true,
          status: true,
          formaPagamento: true,
          valorPagoCentavos: true,
          pagoEm: true,

          servico: {
            select: {
              id: true,
              nome: true,
              duracaoMinutos: true,
              precoCentavos: true,
            },
          },
        },
      });

       // Serviço principal passa a ser o corrigido (preço do catálogo); os
       // extras mantêm o que receberam e o principal absorve a diferença.
       await sincronizarItensComAgendamento(tx, agendamento.id);
       await realocarRecebimentoAtendimento(tx, agendamento.id, "CORRECAO_PRINCIPAL");

       await apurarAtendimentoConcluido(tx, {
         agendamentoId: agendamento.id,
         usuarioId: usuario.id,
         motivoAjuste: `Correção de serviço por ${usuario.nome}: ${motivo}`,
       });

       return corrigido;
        })
        .catch((error: unknown) => {
          if (error instanceof ErroRealocacaoRecebimento) {
            return error;
          }

          throw error;
        });

      if (atualizado instanceof ErroRealocacaoRecebimento) {
        return { sucesso: false, mensagem: atualizado.message };
      }

      return {
        sucesso: true,
        mensagem: `Atendimento corrigido para "${novoServico.nome}" com valor ${valorNovoTexto}. Horário e forma de pagamento foram preservados.`,
        agendamento: atualizado,
      };
    });

export const funcionarioConcluirAgendamento =
  createServerFn({
    method: "POST",
  })
    .validator(concluirAgendamentoSchema)
    .handler(async ({ data }) => {
      const usuario = await exigirOperacional();

      // Barbeiro só conclui os próprios atendimentos; o administrador, todos.
      const acesso = await verificarAcessoAtendimento(prisma, usuario, data.agendamentoId);

      if (!acesso.permitido) {
        return {
          sucesso: false,
          mensagem: acesso.mensagem,
        };
      }

      const agendamento =
        await prisma.agendamento.findUnique({
          where: {
            id: data.agendamentoId,
          },
          select: {
            id: true,
            clienteId: true,
            status: true,
            precoOriginalCentavos: true,
            identificacaoPendente: true,
            observacaoInterna: true,

            usoAssinatura: {
              select: {
                id: true,
              },
            },

            usoCupom: {
              select: {
                id: true,
                cupom: {
                  select: {
                    codigo: true,
                    combinavelComAssinatura: true,
                  },
                },
              },
            },

            servico: {
              select: {
                id: true,
                nome: true,
                precoCentavos: true,
              },
            },
          },
        });

      if (!agendamento) {
        return {
          sucesso: false,
          mensagem: "Agendamento não encontrado.",
        };
      }

      if (agendamento.status !== "CONFIRMADO") {
        return {
          sucesso: false,
          mensagem:
            "Apenas agendamentos confirmados podem ser concluídos.",
        };
      }

      if (agendamento.usoAssinatura) {
        return {
          sucesso: false,
          mensagem:
            "Esse agendamento já possui uso de assinatura registrado.",
        };
      }

      const formaPagamento =
        data.formaPagamento as FormaPagamento;
      const usaAssinatura = formaPagamento === "ASSINATURA";

      // Nota exclusiva da equipe, registrada no atendimento e NÃO no pagamento.
      // Preserva eventuais observações internas anteriores.
      const observacaoAtendimento = data.observacaoAtendimento?.trim();
      const observacaoInternaConclusao = observacaoAtendimento
        ? [
            agendamento.observacaoInterna?.trim(),
            `[Conclusão por ${usuario.id} em ${new Date().toISOString()}] ${observacaoAtendimento}`,
          ].filter(Boolean).join("\n")
        : undefined;

      // Agendamento online cujos dados não conferiram com o cadastro: o
      // benefício da assinatura só pode ser usado após a equipe confirmar a
      // identidade do titular.
      if (usaAssinatura && agendamento.identificacaoPendente) {
        return {
          sucesso: false,
          mensagem:
            "Confirme a identidade do cliente antes de usar a assinatura neste atendimento.",
        };
      }

      let assinatura: { id: string; plano: { nome: string } } | null = null;

      if (usaAssinatura) {
        const agora = new Date();

        assinatura =
          await prisma.assinaturaCliente.findFirst({
            where: {
              clienteId: agendamento.clienteId,
              status: "ATIVA",
              vigenciaInicio: {
                lte: agora,
              },
              vigenciaFim: {
                gte: agora,
              },
              saldoCortes: {
                gt: 0,
              },
            },
            orderBy: {
              criadoEm: "desc",
            },
            select: {
              id: true,
              plano: {
                select: {
                  nome: true,
                },
              },
            },
          });

        if (!assinatura) {
          return {
            sucesso: false,
            mensagem:
              "Este cliente não possui assinatura ativa com saldo disponível.",
          };
        }
      }

      const cupomNaoAcumula =
        usaAssinatura &&
        Boolean(
          agendamento.usoCupom &&
            !agendamento.usoCupom.cupom.combinavelComAssinatura,
        );

      type Conclusao = {
        agendamento: {
          id: string;
          status: string;
          formaPagamento: FormaPagamento | null;
          valorPagoCentavos: number | null;
          pagoEm: Date | null;
        };
        extrasCentavos: number;
      };

      const resultado: Conclusao | { erro: string } = await prisma
        .$transaction(async (tx): Promise<Conclusao> => {
          // Serializa com inclusão/remoção de extras e outras conclusões.
          await bloquearAgendamento(tx, agendamento.id);

          const atual = await tx.agendamento.findUniqueOrThrow({
            where: { id: agendamento.id },
            select: { status: true, usoAssinatura: { select: { id: true } } },
          });

          if (atual.status !== "CONFIRMADO" || atual.usoAssinatura) {
            throw new ErroConclusao("Este agendamento já foi concluído ou mudou de status.");
          }

          if (cupomNaoAcumula) {
            await tx.usoCupom.deleteMany({
              where: {
                agendamentoId: agendamento.id,
              },
            });

            await tx.agendamento.update({
              where: { id: agendamento.id },
              data: {
                cupomCodigo: null,
                descontoCupomCentavos: 0,
                valorFinalCentavos:
                  agendamento.precoOriginalCentavos ??
                  agendamento.servico.precoCentavos,
              },
            });
          }

          if (assinatura) {
            // Débito condicional: duas conclusões não consomem o mesmo saldo.
            const debito = await tx.assinaturaCliente.updateMany({
              where: {
                id: assinatura.id,
                saldoCortes: { gt: 0 },
              },
              data: {
                saldoCortes: {
                  decrement: 1,
                },
              },
            });

            if (debito.count !== 1) {
              throw new ErroConclusao("A assinatura do cliente não tem mais saldo disponível.");
            }

            await tx.usoAssinatura.create({
              data: {
                assinaturaId: assinatura.id,
                agendamentoId: agendamento.id,
                quantidadeCortes: 1,
              },
            });
          }

          // Itens coerentes com o agendamento (cupom e cobertura da assinatura
          // ficam no serviço principal).
          await sincronizarItensComAgendamento(tx, agendamento.id);
          const { explicitos, itens } = await carregarItensFinanceiros(tx, agendamento.id);

          // A assinatura cobre apenas o serviço principal; os extras são
          // cobrados à parte. Sem extras, o valor do assinante é zero.
          const extrasCentavos = totalExtras(itens);
          const valorPagoCentavos =
            data.valorPagoCentavos ?? totalPrevistoItens(itens);

          if (usaAssinatura && valorPagoCentavos > 0) {
            if (!explicitos || extrasCentavos === 0) {
              throw new ErroConclusao(
                "A assinatura cobre o serviço agendado. Só há valor a receber quando houver serviços extras.",
              );
            }

            if (!data.formaPagamentoExtras) {
              throw new ErroConclusao("Informe a forma de pagamento dos serviços extras.");
            }
          }

          // Atualização condicional: duas conclusões simultâneas não podem
          // registrar o mesmo atendimento (nem gerar comissão) duas vezes.
          const { count } = await tx.agendamento.updateMany({
            where: {
              id: agendamento.id,
              status: "CONFIRMADO",
            },
            data: {
              status: "CONCLUIDO",
              ...(observacaoInternaConclusao !== undefined
                ? { observacaoInterna: observacaoInternaConclusao }
                : {}),
              formaPagamento,
              valorPagoCentavos,
              pagoEm: new Date(),
              observacaoPagamento:
                data.observacaoPagamento?.trim() ||
                (assinatura
                  ? `Atendimento descontado da assinatura ${assinatura.plano.nome}.`
                  : null),
            },
          });

          if (count !== 1) {
            throw new ErroConclusao("Este agendamento já foi concluído ou mudou de status.");
          }

          if (usaAssinatura && valorPagoCentavos > 0 && data.formaPagamentoExtras) {
            await tx.itemAtendimento.updateMany({
              where: {
                agendamentoId: agendamento.id,
                status: "ATIVO",
                origem: "EXTRA",
                cobertoAssinatura: false,
              },
              data: { formaPagamento: data.formaPagamentoExtras },
            });
          }

          // Valor recebido distribuído entre os serviços (principal coberto = 0).
          await realocarRecebimentoAtendimento(tx, agendamento.id);

          await apurarAtendimentoConcluido(tx, {
            agendamentoId: agendamento.id,
            usuarioId: usuario.id,
          });

          return {
            extrasCentavos,
            agendamento: await tx.agendamento.findUniqueOrThrow({
              where: {
                id: agendamento.id,
              },
              select: {
                id: true,
                status: true,
                formaPagamento: true,
                valorPagoCentavos: true,
                pagoEm: true,
              },
            }),
          };
        })
        .catch((error: unknown) => {
          if (error instanceof ErroConclusao || error instanceof ErroRealocacaoRecebimento) {
            return { erro: error.message };
          }

          throw error;
        });

      if ("erro" in resultado) {
        return {
          sucesso: false,
          mensagem: resultado.erro,
        };
      }

      if (usaAssinatura) {
        const pagoExtras = resultado.agendamento.valorPagoCentavos ?? 0;
        const complemento =
          pagoExtras > 0
            ? ` Serviços extras: ${formatarValorAuditoria(pagoExtras)} recebidos.`
            : "";

        return {
          sucesso: true,
          mensagem: cupomNaoAcumula
            ? `Atendimento concluído pela assinatura. O cupom ${agendamento.usoCupom?.cupom.codigo ?? ""} foi liberado porque não acumula com assinatura.${complemento}`
            : `Atendimento concluído e 1 corte foi descontado da assinatura.${complemento}`,
          agendamento: resultado.agendamento,
        };
      }

      return {
        sucesso: true,
        mensagem: "Atendimento concluído com sucesso.",
        agendamento: resultado.agendamento,
      };
    });

export const operacionalRemarcarAgendamento =
  createServerFn({
    method: "POST",
  })
    .validator(remarcarAgendamentoSchema)
    .handler(async ({ data }) => {
      const operador = await exigirOperacional();

      const acesso = await verificarAcessoAtendimento(prisma, operador, data.agendamentoId);

      if (!acesso.permitido) {
        return { sucesso: false, mensagem: acesso.mensagem };
      }

      const novoInicio = converterData(data.inicio);

      if (!novoInicio) {
        return {
          sucesso: false,
          mensagem: "Nova data ou horário inválido.",
        };
      }

      const horarioPersonalizado =
        data.horarioPersonalizado === true;

      if (
        !horarioPersonalizado &&
        novoInicio.getTime() <= new Date().getTime()
      ) {
        return {
          sucesso: false,
          mensagem: "Escolha um horário futuro.",
        };
      }

      const agendamento =
        await prisma.agendamento.findUnique({
          where: {
            id: data.agendamentoId,
          },
          select: {
            id: true,
            status: true,
            profissionalId: true,
            inicio: true,
            precoOriginalCentavos: true,
            descontoCupomCentavos: true,
            valorFinalCentavos: true,
            cupomCodigo: true,

            usoCupom: {
              select: {
                id: true,
                cupomId: true,
              },
            },

            cliente: {
              select: {
                id: true,
                nome: true,
                email: true,
                telefone: true,
              },
            },

            profissional: {
              select: {
                id: true,
                nome: true,
              },
            },

            servico: {
              select: {
                id: true,
                nome: true,
                duracaoMinutos: true,
                precoCentavos: true,
              },
            },
          },
        });

      if (!agendamento) {
        return {
          sucesso: false,
          mensagem: "Agendamento não encontrado.",
        };
      }

      if (
        agendamento.status !== "SOLICITADO" &&
        agendamento.status !== "CONFIRMADO"
      ) {
        return {
          sucesso: false,
          mensagem:
            "Apenas agendamentos solicitados ou confirmados podem ser remarcados.",
        };
      }

      const novoServico =
        await prisma.servico.findFirst({
          where: {
            id: data.servicoId,
            ativo: true,
          },
          select: {
            id: true,
            nome: true,
            duracaoMinutos: true,
            precoCentavos: true,
          },
        });

      if (!novoServico) {
        return {
          sucesso: false,
          mensagem:
            "Serviço não encontrado ou inativo.",
        };
      }

      const mesmoInicio =
        novoInicio.getTime() ===
        agendamento.inicio.getTime();

      if (
        horarioPersonalizado &&
        !mesmoInicio &&
        novoInicio.getTime() <= new Date().getTime()
      ) {
        return {
          sucesso: false,
          mensagem: "Escolha um horário futuro.",
        };
      }

      // Serviços extras que estenderam a reserva continuam ocupando a agenda
      // na nova data. No horário personalizado a duração informada já é a
      // duração total do atendimento.
      const minutosExtras = await somarMinutosExtrasAgenda(prisma, agendamento.id);

      const duracaoMinutos = horarioPersonalizado
        ? data.duracaoMinutos ??
          novoServico.duracaoMinutos + minutosExtras
        : novoServico.duracaoMinutos + minutosExtras;

      const novoFim =
        calcularFim(novoInicio, duracaoMinutos);

      if (horarioPersonalizado) {
        const erroHorario =
          validarHorarioPersonalizado({
            inicio: novoInicio,
            duracaoMinutos,
          });

        if (erroHorario) {
          return {
            sucesso: false,
            mensagem: erroHorario,
          };
        }

        const conflito =
          await buscarAgendamentoConflitante({
            profissionalId:
              agendamento.profissionalId,
            inicio: novoInicio,
            fim: novoFim,
            ignorarAgendamentoId:
              agendamento.id,
          });

        if (conflito) {
          return {
            sucesso: false,
            mensagem:
              descreverConflito(conflito),
          };
        }
      } else {
        const horarioNaGrade =
          validarHorarioNaGrade({
            inicio: novoInicio,
            duracaoMinutos,
          });

        if (!horarioNaGrade.valido) {
          return {
            sucesso: false,
            mensagem:
              horarioNaGrade.mensagem ||
              "Escolha um horário válido na agenda da barbearia.",
          };
        }

        const horarioBloqueado =
          await existeBloqueioAgenda({
            profissionalId:
              agendamento.profissionalId,
            inicio: novoInicio,
            fim: novoFim,
          });

        if (horarioBloqueado) {
          return {
            sucesso: false,
            mensagem:
              "Esse horário está bloqueado na agenda da barbearia.",
          };
        }

        const conflito =
          await existeConflitoDeHorario({
            profissionalId:
              agendamento.profissionalId,
            inicio: novoInicio,
            fim: novoFim,
            ignorarAgendamentoId:
              agendamento.id,
          });

        if (conflito) {
          return {
            sucesso: false,
            mensagem:
              "Já existe outro agendamento ocupando esse horário.",
          };
        }
      }

      const inicioAnterior =
        agendamento.inicio;

      const servicoMudou =
        novoServico.id !==
        agendamento.servico.id;

      const ajusteCupom =
        servicoMudou &&
        agendamento.usoCupom
          ? await recalcularCupomReservado({
              cupomId:
                agendamento.usoCupom.cupomId,
              servicoId: novoServico.id,
              precoOriginalCentavos:
                novoServico.precoCentavos,
            })
          : null;

      const cupomFoiRemovido =
        Boolean(
          ajusteCupom &&
            !ajusteCupom.mantem,
        );

      const precoOriginalNovo =
        servicoMudou
          ? novoServico.precoCentavos
          : agendamento.precoOriginalCentavos ??
            agendamento.servico.precoCentavos;

      const descontoNovo =
        ajusteCupom?.mantem
          ? ajusteCupom.descontoCentavos
          : cupomFoiRemovido
            ? 0
            : agendamento.descontoCupomCentavos ??
              0;

      const valorFinalNovo =
        ajusteCupom?.mantem
          ? ajusteCupom.valorFinalCentavos
          : cupomFoiRemovido
            ? precoOriginalNovo
            : servicoMudou &&
                !agendamento.usoCupom
              ? novoServico.precoCentavos
              : agendamento.valorFinalCentavos ??
                precoOriginalNovo;

      const cupomCodigoNovo =
        cupomFoiRemovido
          ? null
          : ajusteCupom?.mantem
            ? ajusteCupom.codigo
            : agendamento.cupomCodigo;

      const apenasDuracaoAlterada =
        horarioPersonalizado &&
        mesmoInicio &&
        !servicoMudou;

      const agendamentoAtualizado =
        await prisma.$transaction(async (tx) => {
          await tx.$queryRaw<{ acquired: number }[]>`
            SELECT 1::integer AS acquired
            FROM (SELECT pg_advisory_xact_lock(hashtext(${agendamento.profissionalId}))) AS bloqueio
          `;
          const horarioJaOcupado = await tx.agendamento.findFirst({
            where: {
              profissionalId: agendamento.profissionalId,
              id: { not: agendamento.id },
              status: { in: ["SOLICITADO", "CONFIRMADO"] },
              inicio: { lt: novoFim },
              fim: { gt: novoInicio },
            },
            select: { id: true },
          });
          if (horarioJaOcupado) {
            throw new Error("HORARIO_OCUPADO_REAGENDAMENTO");
          }
          if (!horarioPersonalizado) {
            const bloqueioAtual = await tx.bloqueioAgenda.findFirst({
              where: {
                ativo: true,
                inicio: { lt: novoFim },
                fim: { gt: novoInicio },
                OR: [
                  { profissionalId: null },
                  { profissionalId: agendamento.profissionalId },
                ],
              },
              select: { id: true },
            });
            if (bloqueioAtual) {
              throw new Error("HORARIO_BLOQUEADO_REAGENDAMENTO");
            }
          }
          if (
            agendamento.usoCupom &&
            ajusteCupom?.mantem
          ) {
            await tx.usoCupom.update({
              where: {
                id: agendamento.usoCupom.id,
              },
              data: {
                descontoCentavos:
                  ajusteCupom.descontoCentavos,
                precoOriginalCentavos:
                  ajusteCupom.precoOriginalCentavos,
                valorFinalCentavos:
                  ajusteCupom.valorFinalCentavos,
              },
            });
          }

          if (
            agendamento.usoCupom &&
            cupomFoiRemovido
          ) {
            await tx.usoCupom.delete({
              where: {
                id: agendamento.usoCupom.id,
              },
            });
          }

          // Duração personalizada passa a ser a referência: extensões dos
          // extras deixam de ser descontadas numa remoção futura.
          if (horarioPersonalizado && data.duracaoMinutos !== undefined) {
            await tx.itemAtendimento.updateMany({
              where: { agendamentoId: agendamento.id, origem: "EXTRA", minutosAgendaAdicionados: { gt: 0 } },
              data: { minutosAgendaAdicionados: 0 },
            });
          }

          const remarcado = await tx.agendamento.update({
            where: {
              id: agendamento.id,
            },
            data: {
              servicoId: novoServico.id,
              inicio: novoInicio,
              fim: novoFim,
              reminderSentAt:
                apenasDuracaoAlterada
                  ? undefined
                  : null,
              precoOriginalCentavos:
                precoOriginalNovo,
              descontoCupomCentavos:
                descontoNovo,
              valorFinalCentavos:
                valorFinalNovo,
              cupomCodigo:
                cupomCodigoNovo,
            },
            select: {
              id: true,
              inicio: true,
              fim: true,
              status: true,
              precoOriginalCentavos: true,
              descontoCupomCentavos: true,
              valorFinalCentavos: true,
              cupomCodigo: true,

              cliente: {
                select: {
                  id: true,
                  nome: true,
                  email: true,
                  telefone: true,
                },
              },

              profissional: {
                select: {
                  id: true,
                  nome: true,
                },
              },

              servico: {
                select: {
                  id: true,
                  nome: true,
                  duracaoMinutos: true,
                  precoCentavos: true,
                },
              },
            },
          });

          // Serviço principal e cupom dos itens acompanham a remarcação.
          await sincronizarItensComAgendamento(tx, agendamento.id);

          return remarcado;
        }).catch((error: unknown) => {
          if (error instanceof Error && (
            error.message === "HORARIO_OCUPADO_REAGENDAMENTO" ||
            error.message === "HORARIO_BLOQUEADO_REAGENDAMENTO"
          )) {
            return null;
          }
          throw error;
        });

      if (!agendamentoAtualizado) {
        return {
          sucesso: false,
          mensagem: "O horário foi ocupado ou bloqueado enquanto você remarcava. Escolha outro horário.",
        };
      }

      if (apenasDuracaoAlterada) {
        return {
          sucesso: true,
          mensagem:
            "Agendamento atualizado com sucesso.",
          agendamento:
            agendamentoAtualizado,
        };
      }

      await criarNotificacaoNovoAgendamento({
        clienteNome:
          agendamento.cliente.nome,
        servicoNome:
          agendamentoAtualizado.servico.nome,
        inicio:
          agendamentoAtualizado.inicio,
        acao: "agendou",
      });

      dispararEmailSemBloquear(
        "AGENDAMENTO_REAGENDADO_BARBEARIA",
        () =>
          enviarNotificacaoAgendamento({
            tipo:
              "AGENDAMENTO_REAGENDADO",
            agendamentoId:
              agendamento.id,
            cliente: {
              nome:
                agendamento.cliente.nome,
              telefone:
                agendamento.cliente.telefone,
              email:
                agendamento.cliente.email,
            },
            servico: {
              nome:
                agendamentoAtualizado
                  .servico.nome,
            },
            profissional: {
              nome:
                agendamentoAtualizado
                  .profissional.nome,
            },
            inicio:
              agendamentoAtualizado.inicio,
            inicioAnterior,
          }),
      );

      dispararEmailSemBloquear(
        "AGENDAMENTO_REAGENDADO_CLIENTE",
        () =>
          enviarEmailReagendamentoCliente({
            agendamentoId:
              agendamento.id,
            cliente: {
              nome:
                agendamento.cliente.nome,
              email:
                agendamento.cliente.email,
            },
            servico: {
              nome:
                agendamentoAtualizado
                  .servico.nome,
            },
            profissional: {
              nome:
                agendamentoAtualizado
                  .profissional.nome,
            },
            inicio:
              agendamentoAtualizado.inicio,
            inicioAnterior,
          }),
      );

      return {
        sucesso: true,
        mensagem: cupomFoiRemovido
          ? `Agendamento atualizado. O cupom ${agendamento.cupomCodigo ?? ""} foi removido porque não é válido para o novo serviço.`
          : "Agendamento atualizado com sucesso.",
        agendamento:
          agendamentoAtualizado,
      };
    });
/**
 * A equipe confirma pessoalmente a identidade do cliente de um agendamento
 * online com dados divergentes. Remove apenas a pendência (libera o uso de
 * benefícios no atendimento); o cadastro do cliente NÃO é alterado aqui.
 */
export const operacionalConfirmarIdentificacaoAgendamento =
  createServerFn({
    method: "POST",
  })
    .validator(alterarStatusSchema)
    .handler(async ({ data }) => {
      const operador = await exigirOperacional();

      const agendamento = await prisma.agendamento.findUnique({
        where: { id: data.agendamentoId },
        select: {
          id: true,
          identificacaoPendente: true,
          motivoPendenciaIdentificacao: true,
          profissional: { select: { usuarioId: true } },
        },
      });

      if (!agendamento) {
        return { sucesso: false, mensagem: "Agendamento não encontrado." };
      }

      if (
        operador.papel === "FUNCIONARIO" &&
        agendamento.profissional.usuarioId !== operador.id
      ) {
        return {
          sucesso: false,
          mensagem: "Você só pode alterar agendamentos da sua própria agenda.",
        };
      }

      if (!agendamento.identificacaoPendente) {
        return { sucesso: true, mensagem: "A identificação já estava confirmada." };
      }

      const { registrarAuditoria } = await import("../auditoria.server");

      await prisma.$transaction(async (tx) => {
        await tx.agendamento.update({
          where: { id: agendamento.id },
          data: { identificacaoPendente: false },
        });

        await registrarAuditoria(tx, {
          entidade: "Agendamento",
          entidadeId: agendamento.id,
          acao: "IDENTIFICACAO_CONFIRMADA_PELA_EQUIPE",
          usuarioId: operador.id,
          antes: {
            identificacaoPendente: true,
            motivo: agendamento.motivoPendenciaIdentificacao,
          },
          depois: { identificacaoPendente: false },
        });
      });

      return {
        sucesso: true,
        mensagem: "Identidade confirmada para este agendamento.",
      };
    });

/**
 * Agendas que o operador pode abrir.
 *
 * - DONO: todos os profissionais ativos, inclusive a agenda interna da conta
 *   administrativa (que continua fora do agendamento online, controlado por
 *   `agendamentoPublico`). Novos profissionais aparecem automaticamente.
 * - FUNCIONARIO: somente a própria agenda, sem seletor.
 */
export const operacionalListarAgendasProfissionais = createServerFn({
  method: "GET",
}).handler(async () => {
  const operador = await exigirOperacional();
  const podeAlternar = operador.papel === "DONO";

  const profissionais = await prisma.profissional.findMany({
    where: podeAlternar
      ? { ativo: true }
      : { usuarioId: operador.id },
    orderBy: { nome: "asc" },
    select: {
      id: true,
      nome: true,
      fotoUrl: true,
      agendamentoPublico: true,
      usuario: { select: { papel: true } },
    },
  });

  const agendas = profissionais.map((profissional) => ({
    id: profissional.id,
    nome: profissional.nome,
    fotoUrl: profissional.fotoUrl,
    agendamentoPublico: profissional.agendamentoPublico,
    // Perfil operacional de uma conta administrativa (ex.: Studio RD).
    agendaInterna: profissional.usuario?.papel === "DONO",
  }));

  // Barbeiros primeiro (ordem alfabética), agendas internas ao final.
  agendas.sort(
    (a, b) => Number(a.agendaInterna) - Number(b.agendaInterna),
  );

  return { podeAlternar, agendas };
});

export const adminListarAgenda = createServerFn({
  method: "GET",
}).handler(async () => {
  await exigirDono();

  return prisma.agendamento.findMany({
    orderBy: {
      inicio: "desc",
    },
    select: {
      id: true,
      inicio: true,
      fim: true,
      status: true,
      observacaoCliente: true,
      motivoRecusa: true,
      criadoEm: true,
      atualizadoEm: true,
      formaPagamento: true,
      valorPagoCentavos: true,
      pagoEm: true,
      observacaoPagamento: true,
      motivoCancelamento: true,
      canceladoEm: true,

      cliente: {
        select: {
          id: true,
          nome: true,
          email: true,
          telefone: true,
        },
      },

      profissional: {
        select: {
          id: true,
          nome: true,
        },
      },

      servico: {
        select: {
          id: true,
          nome: true,
          duracaoMinutos: true,
          precoCentavos: true,
        },
      },

      // Serviços da visita (principal + extras) para relatórios por serviço.
      itens: {
        where: { status: "ATIVO" },
        orderBy: [{ origem: "asc" }, { incluidoEm: "asc" }],
        select: {
          servicoId: true,
          nomeServico: true,
          valorFinalCentavos: true,
          valorRecebidoCentavos: true,
          cobertoAssinatura: true,
        },
      },
    },
  });
});

export const listarIndisponibilidadesAgenda =
  createServerFn({
    method: "GET",
  })
    .validator(listarIndisponibilidadesAgendaSchema)
    .handler(async ({ data }) => {
      const usuario = await exigirUsuarioLogado();
      // Clientes veem apenas os intervalos ocupados; motivos de bloqueio e
      // status são informação interna da equipe.
      const equipe =
        usuario.papel === "FUNCIONARIO" || usuario.papel === "DONO";

      const inicioDia = converterData(`${data.data}T00:00:00`);
      const fimDia = converterData(`${data.data}T23:59:59`);

      if (!inicioDia || !fimDia) {
        return {
          sucesso: false,
          mensagem: "Data inválida.",
          intervalos: [],
        };
      }

      const [agendamentos, bloqueios] = await Promise.all([
        prisma.agendamento.findMany({
          where: {
            profissionalId: data.profissionalId,
            status: { in: ["SOLICITADO", "CONFIRMADO"] },
            inicio: {
              lt: fimDia,
            },
            fim: {
              gt: inicioDia,
            },
          },
          select: {
            id: true,
            inicio: true,
            fim: true,
            status: true,
          },
        }),

        prisma.bloqueioAgenda.findMany({
          where: {
            ativo: true,
            inicio: {
              lt: fimDia,
            },
            fim: {
              gt: inicioDia,
            },
            OR: [
              {
                profissionalId: null,
              },
              {
                profissionalId: data.profissionalId,
              },
            ],
          },
          select: {
            id: true,
            inicio: true,
            fim: true,
            motivo: true,
            profissionalId: true,
          },
        }),
      ]);

      const intervalos = [
        ...agendamentos.map((agendamento) => ({
          id: agendamento.id,
          tipo: "AGENDAMENTO" as const,
          inicio: agendamento.inicio,
          fim: agendamento.fim,
          motivo: equipe ? agendamento.status : null,
        })),

        ...bloqueios.map((bloqueio) => ({
          id: bloqueio.id,
          tipo: "BLOQUEIO" as const,
          inicio: bloqueio.inicio,
          fim: bloqueio.fim,
          motivo: equipe
            ? bloqueio.motivo || "Horário bloqueado pela barbearia."
            : null,
        })),
      ];

      return {
        sucesso: true,
        mensagem: "Indisponibilidades carregadas.",
        intervalos,
      };
    });

export const adminListarPagamentosAssinatura = createServerFn({
  method: "GET",
}).handler(async () => {
  await exigirDono();

  return prisma.pagamentoAssinatura.findMany({
    orderBy: {
      pagoEm: "desc",
    },
    select: {
      id: true,
      formaPagamento: true,
      valorCentavos: true,
      pagoEm: true,
      observacao: true,

      assinatura: {
        select: {
          id: true,
          status: true,

          cliente: {
            select: {
              id: true,
              nome: true,
              email: true,
              telefone: true,
            },
          },

          plano: {
            select: {
              id: true,
              nome: true,
              precoCentavos: true,
            },
          },
        },
      },
    },
  });
});

// ---------------------------------------------------------------------------
// Serviços extras do atendimento (ItemAtendimento)
//
// Regras centrais (validadas aqui, no servidor):
// - o extra é executado pelo mesmo profissional do atendimento;
// - preço congelado do catálogo (não há preço digitado);
// - inclusão direta em atendimentos solicitados/confirmados; depois da
//   conclusão, somente como ajuste (janela de 7 dias, motivo e pagamento);
// - remoção após a conclusão: somente o administrador, com motivo e o
//   tratamento do valor (devolvido ao cliente ou não recebido);
// - a reserva pode ser estendida pela duração do extra, com checagem de
//   conflito, bloqueio, expediente e fim do dia; havendo impedimento, nada é
//   gravado e a equipe decide se registra sem estender.
// ---------------------------------------------------------------------------

/** Impede a extensão da reserva; a equipe pode registrar sem estender. */
class ErroConflitoExtra extends Error {}

function dentroJanelaAjusteExtra(inicio: Date, agora: Date): boolean {
  return inicio.getTime() >= agora.getTime() - JANELA_AJUSTE_HISTORICO_MS;
}

function formatarHoraSaoPaulo(data: Date): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: TIMEZONE_PADRAO,
    hour: "2-digit",
    minute: "2-digit",
  }).format(data);
}

const selectItemDetalhe = {
  id: true,
  origem: true,
  status: true,
  servicoId: true,
  nomeServico: true,
  precoUnitarioCentavos: true,
  quantidade: true,
  duracaoMinutos: true,
  descontoCentavos: true,
  valorFinalCentavos: true,
  valorRecebidoCentavos: true,
  cobertoAssinatura: true,
  formaPagamento: true,
  minutosAgendaAdicionados: true,
  incluidoAposConclusao: true,
  incluidoEm: true,
  motivoInclusao: true,
  removidoEm: true,
  motivoRemocao: true,
  tratamentoRemocao: true,
} as const;

export const operacionalListarItensAtendimento = createServerFn({
  method: "GET",
})
  .validator(
    z.object({
      agendamentoId: z.string().trim().min(1, "Atendimento inválido."),
    }),
  )
  .handler(async ({ data }) => {
    const usuario = await exigirOperacional();
    const acesso = await verificarAcessoAtendimento(prisma, usuario, data.agendamentoId);

    if (!acesso.permitido) {
      return { sucesso: false as const, mensagem: acesso.mensagem };
    }

    const agendamento = await prisma.agendamento.findUnique({
      where: { id: data.agendamentoId },
      select: {
        id: true,
        status: true,
        inicio: true,
        fim: true,
        formaPagamento: true,
        valorPagoCentavos: true,
        usoAssinatura: { select: { id: true } },
        itens: {
          where: { status: "REMOVIDO" },
          orderBy: { removidoEm: "desc" },
          select: selectItemDetalhe,
        },
      },
    });

    if (!agendamento) {
      return { sucesso: false as const, mensagem: "Atendimento não encontrado." };
    }

    const [{ itens }, ativosExplicitos, servicos] = await Promise.all([
      carregarItensFinanceiros(prisma, agendamento.id),
      prisma.itemAtendimento.findMany({
        where: { agendamentoId: agendamento.id, status: "ATIVO" },
        select: selectItemDetalhe,
      }),
      prisma.servico.findMany({
        where: { ativo: true },
        orderBy: { nome: "asc" },
        select: { id: true, nome: true, precoCentavos: true, duracaoMinutos: true },
      }),
    ]);

    const detalhes = new Map(ativosExplicitos.map((item) => [item.id, item]));
    const agora = new Date();
    const dentroJanela = dentroJanelaAjusteExtra(agendamento.inicio, agora);

    return {
      sucesso: true as const,
      status: agendamento.status,
      papel: usuario.papel,
      assinatura: Boolean(agendamento.usoAssinatura),
      itens: itens.map((item) => ({
        ...item,
        incluidoEm: item.id ? (detalhes.get(item.id)?.incluidoEm ?? null) : null,
        motivoInclusao: item.id ? (detalhes.get(item.id)?.motivoInclusao ?? null) : null,
      })),
      removidos: agendamento.itens,
      totais: {
        previstoCentavos: totalPrevistoItens(itens),
        extrasCentavos: totalExtras(itens),
        recebidoCentavos: agendamento.status === "CONCLUIDO" ? agendamento.valorPagoCentavos : null,
        duracaoMinutos: duracaoTotalItens(itens),
        quantidadeServicos: itens.length,
      },
      inclusao: avaliarInclusaoExtra({ status: agendamento.status, dentroJanelaAjuste: dentroJanela }),
      remocao: avaliarRemocaoExtra({
        status: agendamento.status,
        papel: usuario.papel,
        dentroJanelaAjuste: dentroJanela,
      }),
      servicos,
    };
  });

const adicionarServicoExtraSchema = z.object({
  agendamentoId: z.string().trim().min(1, "Atendimento inválido."),
  servicoId: z.string().trim().min(1, "Escolha o serviço."),
  // Gerada pela tela a cada abertura do formulário: clique duplo ou repetição
  // da requisição não incluem o serviço duas vezes.
  chaveIdempotencia: z.string().trim().min(8).max(100),
  // false = decisão explícita de registrar sem estender a reserva.
  estenderAgenda: z.boolean(),
  motivo: z.string().trim().max(500, "O motivo é muito grande.").optional().or(z.literal("")),
  // Obrigatória após a conclusão (pagamento complementar do extra).
  formaPagamento: z
    .enum(["PIX", "DINHEIRO", "CARTAO_DEBITO", "CARTAO_CREDITO", "CORTESIA", "OUTRO"])
    .optional(),
});

type ResultadoServicoExtra = {
  sucesso: boolean;
  mensagem: string;
  /** Presente quando a reserva não pôde ser estendida (nada foi gravado). */
  conflito?: string;
  itemId?: string;
};

export const operacionalAdicionarServicoExtra = createServerFn({
  method: "POST",
})
  .validator(adicionarServicoExtraSchema)
  .handler(async ({ data }): Promise<ResultadoServicoExtra> => {
    const usuario = await exigirOperacional();
    const acesso = await verificarAcessoAtendimento(prisma, usuario, data.agendamentoId);

    if (!acesso.permitido) {
      return { sucesso: false, mensagem: acesso.mensagem };
    }

    const repetido = await prisma.itemAtendimento.findUnique({
      where: { chaveIdempotencia: data.chaveIdempotencia },
      select: { id: true, agendamentoId: true },
    });

    if (repetido) {
      return repetido.agendamentoId === data.agendamentoId
        ? { sucesso: true, mensagem: "Este serviço já havia sido incluído.", itemId: repetido.id }
        : { sucesso: false, mensagem: "Operação inválida. Recarregue a tela e tente novamente." };
    }

    const servico = await prisma.servico.findFirst({
      where: { id: data.servicoId, ativo: true },
      select: { id: true, nome: true, precoCentavos: true, duracaoMinutos: true, custoVariavelCentavos: true },
    });

    if (!servico) {
      return { sucesso: false, mensagem: "Serviço não encontrado ou inativo." };
    }

    const motivo = data.motivo?.trim() || null;

    try {
      return await prisma.$transaction(async (tx): Promise<ResultadoServicoExtra> => {
        const { profissionalId } = await tx.agendamento.findUniqueOrThrow({
          where: { id: data.agendamentoId },
          select: { profissionalId: true },
        });

        // Mesma chave de lock da criação/remarcação: a extensão não disputa o
        // horário com um agendamento sendo criado ao mesmo tempo.
        await tx.$queryRaw<{ acquired: number }[]>`
          SELECT 1::integer AS acquired
          FROM (SELECT pg_advisory_xact_lock(hashtext(${profissionalId}))) AS bloqueio
        `;
        await bloquearAgendamento(tx, data.agendamentoId);

        const agendamento = await tx.agendamento.findUniqueOrThrow({
          where: { id: data.agendamentoId },
          select: { id: true, status: true, inicio: true, fim: true, profissionalId: true, valorPagoCentavos: true },
        });

        const agora = new Date();
        const modo = avaliarInclusaoExtra({
          status: agendamento.status,
          dentroJanelaAjuste: dentroJanelaAjusteExtra(agendamento.inicio, agora),
        });

        if (!modo.permitido) {
          throw new ErroConclusao(modo.motivo);
        }

        const posConclusao = modo.modo === "AJUSTE_POS_CONCLUSAO";

        if (posConclusao) {
          if (!motivo || motivo.length < 3) {
            throw new ErroConclusao("Informe o motivo da inclusão após a conclusão.");
          }

          if (!data.formaPagamento) {
            throw new ErroConclusao("Informe como o cliente pagou este serviço.");
          }
        }

        // O principal passa a existir como item antes do primeiro extra.
        await materializarItemPrincipal(tx, agendamento.id, usuario.id);

        let minutosAgendaAdicionados = 0;

        // Horário de término de atendimento concluído não é alterado.
        if (!posConclusao && data.estenderAgenda && servico.duracaoMinutos > 0) {
          const novoFim = calcularFim(agendamento.fim, servico.duracaoMinutos);
          const duracaoTotal = Math.round((novoFim.getTime() - agendamento.inicio.getTime()) / 60_000);

          const conflito = await tx.agendamento.findFirst({
            where: {
              profissionalId: agendamento.profissionalId,
              id: { not: agendamento.id },
              status: { in: ["SOLICITADO", "CONFIRMADO"] },
              inicio: { lt: novoFim },
              fim: { gt: agendamento.fim },
            },
            orderBy: { inicio: "asc" },
            select: {
              inicio: true,
              fim: true,
              cliente: { select: { nome: true } },
              servico: { select: { nome: true } },
            },
          });

          if (conflito) {
            throw new ErroConflitoExtra(
              `Estender até ${formatarHoraSaoPaulo(novoFim)} colide com o atendimento de ${conflito.cliente.nome} (${conflito.servico.nome}) das ${formatarHoraSaoPaulo(conflito.inicio)} às ${formatarHoraSaoPaulo(conflito.fim)}.`,
            );
          }

          const bloqueio = await tx.bloqueioAgenda.findFirst({
            where: {
              ativo: true,
              inicio: { lt: novoFim },
              fim: { gt: agendamento.fim },
              OR: [{ profissionalId: null }, { profissionalId: agendamento.profissionalId }],
            },
            select: { inicio: true },
          });

          if (bloqueio) {
            throw new ErroConflitoExtra(
              `Estender até ${formatarHoraSaoPaulo(novoFim)} invade um bloqueio da agenda que começa às ${formatarHoraSaoPaulo(bloqueio.inicio)}.`,
            );
          }

          const erroDia = validarHorarioPersonalizado({ inicio: agendamento.inicio, duracaoMinutos: duracaoTotal });

          if (erroDia) {
            throw new ErroConflitoExtra(`Estender até ${formatarHoraSaoPaulo(novoFim)}: ${erroDia}`);
          }

          const partes = obterPartesDataSaoPaulo(agendamento.inicio);
          const expediente = funcionamentoPorDia[partes.diaSemana];

          if (
            expediente &&
            partes.hora * 60 + partes.minuto + duracaoTotal > converterHoraParaMinutos(expediente.fecha)
          ) {
            throw new ErroConflitoExtra(
              `Estender até ${formatarHoraSaoPaulo(novoFim)} ultrapassa o fechamento da barbearia (${expediente.fecha}).`,
            );
          }

          await tx.agendamento.update({
            where: { id: agendamento.id },
            data: { fim: novoFim },
          });

          minutosAgendaAdicionados = servico.duracaoMinutos;
        }

        const cortesia = posConclusao && data.formaPagamento === "CORTESIA";
        const valorFinalCentavos = cortesia ? 0 : servico.precoCentavos;
        const valorRecebidoCentavos = posConclusao ? valorFinalCentavos : null;

        const item = await tx.itemAtendimento.create({
          data: {
            agendamentoId: agendamento.id,
            servicoId: servico.id,
            profissionalId: agendamento.profissionalId,
            origem: "EXTRA",
            nomeServico: servico.nome,
            precoUnitarioCentavos: servico.precoCentavos,
            duracaoMinutos: servico.duracaoMinutos,
            custoVariavelCentavos: servico.custoVariavelCentavos,
            quantidade: 1,
            descontoCentavos: servico.precoCentavos - valorFinalCentavos,
            valorFinalCentavos,
            valorRecebidoCentavos,
            formaPagamento: posConclusao ? data.formaPagamento : null,
            pagoEm: posConclusao ? agora : null,
            minutosAgendaAdicionados,
            incluidoPorUsuarioId: usuario.id,
            incluidoEm: agora,
            incluidoAposConclusao: posConclusao,
            motivoInclusao: motivo,
            chaveIdempotencia: data.chaveIdempotencia,
          },
          select: { id: true },
        });

        if (posConclusao) {
          // Pagamento complementar: o valor original permanece; soma-se o do
          // extra. Apenas o novo item é apurado (sem estorno do principal).
          await tx.agendamento.update({
            where: { id: agendamento.id },
            data: { valorPagoCentavos: (agendamento.valorPagoCentavos ?? 0) + (valorRecebidoCentavos ?? 0) },
          });

          await apurarAtendimentoConcluido(tx, {
            agendamentoId: agendamento.id,
            usuarioId: usuario.id,
            motivoAjuste: `Serviço extra incluído após a conclusão por ${usuario.nome}: ${motivo}`,
            somenteItemAtendimentoId: item.id,
          });
        }

        await registrarAuditoria(tx, {
          entidade: "ItemAtendimento",
          entidadeId: item.id,
          acao: posConclusao ? "INCLUSAO_EXTRA_POS_CONCLUSAO" : "INCLUSAO_EXTRA",
          usuarioId: usuario.id,
          depois: {
            agendamentoId: agendamento.id,
            servico: servico.nome,
            valorCentavos: valorFinalCentavos,
            minutosAgendaAdicionados,
            formaPagamento: posConclusao ? (data.formaPagamento ?? null) : null,
          },
          observacao: motivo,
        });

        const extensao =
          minutosAgendaAdicionados > 0
            ? ` A reserva foi estendida em ${minutosAgendaAdicionados} min.`
            : data.estenderAgenda || posConclusao
              ? ""
              : " A reserva não foi estendida.";

        return {
          sucesso: true,
          mensagem: posConclusao
            ? `"${servico.nome}" incluído após a conclusão. Pagamento complementar de ${formatarValorAuditoria(valorRecebidoCentavos)} registrado.`
            : `"${servico.nome}" incluído no atendimento.${extensao}`,
          itemId: item.id,
        };
      });
    } catch (error) {
      if (error instanceof ErroConflitoExtra) {
        return {
          sucesso: false,
          mensagem: `${error.message} Nada foi gravado. Você pode registrar o serviço sem estender a reserva.`,
          conflito: error.message,
        };
      }

      if (error instanceof ErroConclusao || error instanceof ErroRealocacaoRecebimento) {
        return { sucesso: false, mensagem: error.message };
      }

      // Corrida com a mesma chave de idempotência (clique duplo simultâneo).
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: string }).code === "P2002"
      ) {
        return { sucesso: true, mensagem: "Este serviço já havia sido incluído." };
      }

      throw error;
    }
  });

const removerServicoExtraSchema = z.object({
  agendamentoId: z.string().trim().min(1, "Atendimento inválido."),
  itemId: z.string().trim().min(1, "Serviço inválido."),
  motivo: z.string().trim().max(500, "O motivo é muito grande.").optional().or(z.literal("")),
  // Após a conclusão, com valor recebido: o que aconteceu com o dinheiro.
  tratamento: z.enum(["DEVOLVIDO_AO_CLIENTE", "NAO_RECEBIDO"]).optional(),
  // Antes da conclusão: devolver à agenda os minutos que o extra acrescentou.
  reduzirAgenda: z.boolean().default(true),
});

export const operacionalRemoverServicoExtra = createServerFn({
  method: "POST",
})
  .validator(removerServicoExtraSchema)
  .handler(async ({ data }): Promise<{ sucesso: boolean; mensagem: string }> => {
    const usuario = await exigirOperacional();
    const acesso = await verificarAcessoAtendimento(prisma, usuario, data.agendamentoId);

    if (!acesso.permitido) {
      return { sucesso: false, mensagem: acesso.mensagem };
    }

    const motivo = data.motivo?.trim() || null;

    try {
      return await prisma.$transaction(async (tx) => {
        await bloquearAgendamento(tx, data.agendamentoId);

        const agendamento = await tx.agendamento.findUniqueOrThrow({
          where: { id: data.agendamentoId },
          select: { id: true, status: true, inicio: true, fim: true, valorPagoCentavos: true },
        });

        const item = await tx.itemAtendimento.findFirst({
          where: { id: data.itemId, agendamentoId: agendamento.id, status: "ATIVO" },
          select: {
            id: true,
            origem: true,
            nomeServico: true,
            valorRecebidoCentavos: true,
            minutosAgendaAdicionados: true,
          },
        });

        if (!item) {
          throw new ErroConclusao("Serviço não encontrado ou já removido.");
        }

        if (item.origem !== "EXTRA") {
          throw new ErroConclusao(
            "O serviço agendado não pode ser removido. Para trocá-lo, use a correção de serviço.",
          );
        }

        const agora = new Date();
        const modo = avaliarRemocaoExtra({
          status: agendamento.status,
          papel: usuario.papel,
          dentroJanelaAjuste: dentroJanelaAjusteExtra(agendamento.inicio, agora),
        });

        if (!modo.permitido) {
          throw new ErroConclusao(modo.motivo);
        }

        const aposConclusao = modo.modo === "APOS_CONCLUSAO";
        const recebido = aposConclusao ? (item.valorRecebidoCentavos ?? 0) : 0;

        if (aposConclusao && (!motivo || motivo.length < 3)) {
          throw new ErroConclusao("Informe o motivo da remoção.");
        }

        if (recebido > 0 && !data.tratamento) {
          throw new ErroConclusao(
            "Informe se o valor deste serviço foi devolvido ao cliente ou se não chegou a ser recebido.",
          );
        }

        const tratamento = recebido > 0 ? data.tratamento! : "SEM_VALOR";

        // Remoção lógica: o item permanece no histórico.
        await tx.itemAtendimento.update({
          where: { id: item.id },
          data: {
            status: "REMOVIDO",
            removidoEm: agora,
            removidoPorUsuarioId: usuario.id,
            motivoRemocao: motivo,
            tratamentoRemocao: tratamento,
          },
        });

        let minutosDevolvidos = 0;

        if (!aposConclusao && data.reduzirAgenda && item.minutosAgendaAdicionados > 0) {
          const novoFim = new Date(agendamento.fim.getTime() - item.minutosAgendaAdicionados * 60_000);

          if (novoFim.getTime() > agendamento.inicio.getTime()) {
            await tx.agendamento.update({ where: { id: agendamento.id }, data: { fim: novoFim } });
            minutosDevolvidos = item.minutosAgendaAdicionados;
          }
        }

        if (aposConclusao) {
          // Só o valor do item sai do total recebido; ajustes do restante do
          // atendimento são preservados.
          if (recebido > 0) {
            await tx.agendamento.update({
              where: { id: agendamento.id },
              data: { valorPagoCentavos: Math.max(0, (agendamento.valorPagoCentavos ?? 0) - recebido) },
            });
          }

          // Estorno só da apuração do extra (lançamentos pagos ficam "a compensar").
          await estornarApuracaoItemAtendimento(tx, {
            itemAtendimentoId: item.id,
            motivo: `Serviço extra removido por ${usuario.nome}: ${motivo}`,
          });
        }

        await registrarAuditoria(tx, {
          entidade: "ItemAtendimento",
          entidadeId: item.id,
          acao: aposConclusao ? "REMOCAO_EXTRA_POS_CONCLUSAO" : "REMOCAO_EXTRA",
          usuarioId: usuario.id,
          antes: { agendamentoId: agendamento.id, servico: item.nomeServico, valorRecebidoCentavos: recebido },
          depois: { tratamento, minutosDevolvidos },
          observacao: motivo,
        });

        const textoTratamento =
          tratamento === "DEVOLVIDO_AO_CLIENTE"
            ? ` Registrado como devolvido ao cliente: ${formatarValorAuditoria(recebido)}.`
            : tratamento === "NAO_RECEBIDO"
              ? ` Registrado como não recebido: ${formatarValorAuditoria(recebido)} saiu do total do atendimento.`
              : "";

        return {
          sucesso: true,
          mensagem: `"${item.nomeServico}" removido do atendimento.${textoTratamento}${minutosDevolvidos > 0 ? ` A reserva foi reduzida em ${minutosDevolvidos} min.` : ""}`,
        };
      });
    } catch (error) {
      if (error instanceof ErroConclusao || error instanceof ErroRealocacaoRecebimento) {
        return { sucesso: false, mensagem: error.message };
      }

      throw error;
    }
  });
