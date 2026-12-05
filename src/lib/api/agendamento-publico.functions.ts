import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/*
 * Operações PÚBLICAS do agendamento online (sem login).
 *
 * Permitido a visitantes: consultar serviços, profissionais habilitados,
 * horários ocupados (sem detalhes) e criar um agendamento comum. Nenhuma
 * operação aqui cria sessão, devolve dados de cadastro ou aplica assinatura,
 * cupom ou benefício. Toda regra é validada no servidor.
 */

async function getPrisma() {
  const { prisma } = await import("../prisma.server");

  return prisma;
}

const MENSAGEM_LIMITE =
  "Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente novamente.";

const TIMEZONE_BARBEARIA = "America/Sao_Paulo";

function formatarDataHoraCurta(data: Date): string {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: TIMEZONE_BARBEARIA,
  }).format(data);
}

async function notificarEquipe({
  titulo,
  mensagem,
  tipo,
}: {
  titulo: string;
  mensagem: string;
  tipo: string;
}) {
  try {
    const prisma = await getPrisma();
    const destinatarios = await prisma.usuario.findMany({
      where: { papel: { in: ["FUNCIONARIO", "DONO"] }, ativo: true },
      select: { id: true },
    });

    if (destinatarios.length === 0) {
      return;
    }

    await prisma.notificacao.createMany({
      data: destinatarios.map((usuario) => ({
        usuarioId: usuario.id,
        titulo,
        mensagem,
        link: "/funcionario/solicitacoes",
        tipo,
      })),
    });
  } catch (error) {
    console.error("[AgendamentoPublico] Falha ao criar notificação interna.", error);
  }
}

// ---------------------------------------------------------------------------
// Catálogo
// ---------------------------------------------------------------------------

export const listarDadosAgendamentoOnline = createServerFn({
  method: "GET",
}).handler(async () => {
  const prisma = await getPrisma();
  const { listarProfissionaisPublicos, listarServicosPublicos } = await import(
    "../agendamento-publico.server"
  );

  const [servicos, profissionais] = await Promise.all([
    listarServicosPublicos(prisma),
    listarProfissionaisPublicos(prisma),
  ]);

  return { servicos, profissionais };
});

// ---------------------------------------------------------------------------
// Horários ocupados de um profissional (sem detalhes)
// ---------------------------------------------------------------------------

const ocupacaoSchema = z.object({
  profissionalId: z.string().trim().min(1).max(60),
  data: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida."),
});

export const consultarOcupacaoPublica = createServerFn({
  method: "GET",
})
  .validator(ocupacaoSchema)
  .handler(async ({ data }) => {
    const { verificarRateLimit } = await import("../security.server");
    const limite = await verificarRateLimit({
      acao: "CONSULTA_AGENDA_PUBLICA",
      rota: "/agendar/horarios",
    });

    if (!limite.permitido) {
      return { sucesso: false as const, mensagem: MENSAGEM_LIMITE, intervalos: [] };
    }

    const prisma = await getPrisma();
    const { listarOcupacaoPublica } = await import("../agendamento-publico.server");
    const resultado = await listarOcupacaoPublica(prisma, {
      profissionalId: data.profissionalId,
      dataInput: data.data,
    });

    if (!resultado.sucesso) {
      return { sucesso: false as const, mensagem: resultado.mensagem, intervalos: [] };
    }

    return {
      sucesso: true as const,
      mensagem: "",
      intervalos: resultado.intervalos.map((item) => ({
        inicio: item.inicio.toISOString(),
        fim: item.fim.toISOString(),
      })),
    };
  });

// ---------------------------------------------------------------------------
// Agendamento sem conta
// ---------------------------------------------------------------------------

const agendarComoVisitanteSchema = z.object({
  servicoId: z.string().trim().min(1, "Escolha um serviço.").max(60),
  profissionalId: z.string().trim().min(1, "Escolha um profissional.").max(60),
  data: z.string().trim().max(10),
  horario: z.string().trim().max(5),
  nome: z.string().max(200),
  cpf: z.string().max(30),
  telefone: z.string().max(30),
  chaveIdempotencia: z.string().trim().min(16).max(100),
});

export const agendarComoVisitante = createServerFn({
  method: "POST",
})
  .validator(agendarComoVisitanteSchema)
  .handler(async ({ data }) => {
    const { verificarRateLimit } = await import("../security.server");
    const { normalizarCpf } = await import("../cpf");

    const limite = await verificarRateLimit({
      acao: "AGENDAMENTO_PUBLICO",
      // Identificador transformado em HMAC pelo módulo de segurança.
      identificador: normalizarCpf(data.cpf) || undefined,
      rota: "/agendar",
    });

    if (!limite.permitido) {
      return { sucesso: false as const, codigo: "LIMITE", mensagem: MENSAGEM_LIMITE };
    }

    const prisma = await getPrisma();
    const { criarAgendamentoVisitante, DESCRICAO_PENDENCIA_IDENTIFICACAO } = await import(
      "../agendamento-publico.server"
    );

    const resultado = await criarAgendamentoVisitante(prisma, data);

    if (!resultado.sucesso) {
      return {
        sucesso: false as const,
        codigo: resultado.codigo,
        campo: resultado.campo,
        mensagem: resultado.mensagem,
      };
    }

    const { confirmacao, interno } = resultado;

    if (!resultado.repetido) {
      const pendencia = interno.pendencia
        ? ` Atenção: ${DESCRICAO_PENDENCIA_IDENTIFICACAO[interno.pendencia]}`
        : "";

      await notificarEquipe({
        titulo: "Novo agendamento online",
        mensagem: `${confirmacao.nomeInformado} solicitou ${confirmacao.servicoNome} com ${confirmacao.profissionalNome} para ${formatarDataHoraCurta(confirmacao.inicio)} (sem conta).${pendencia}`,
        tipo: "AGENDAMENTO",
      });

      const { enviarNotificacaoAgendamento } = await import(
        "../notificacao-agendamento.server"
      );

      void enviarNotificacaoAgendamento({
        tipo: "NOVO_AGENDAMENTO",
        agendamentoId: interno.agendamentoId,
        cliente: {
          nome: confirmacao.nomeInformado,
          telefone: data.telefone.replace(/\D/g, "") || null,
          email: null,
        },
        servico: { nome: confirmacao.servicoNome },
        profissional: { nome: confirmacao.profissionalNome },
        inicio: confirmacao.inicio,
      }).catch((error: unknown) => {
        console.error("[AgendamentoPublico] Falha no e-mail para a barbearia.", error);
      });
    }

    // Somente dados desta reserva. Nenhum dado do cadastro existente.
    return {
      sucesso: true as const,
      confirmacao: {
        servicoNome: confirmacao.servicoNome,
        profissionalNome: confirmacao.profissionalNome,
        inicio: confirmacao.inicio.toISOString(),
        fim: confirmacao.fim.toISOString(),
        duracaoMinutos: confirmacao.duracaoMinutos,
        valorCentavos: confirmacao.valorCentavos,
        status: confirmacao.status,
        nomeInformado: confirmacao.nomeInformado,
        tokenGestao: confirmacao.tokenGestao,
      },
    };
  });

// ---------------------------------------------------------------------------
// Link de gestão (somente o agendamento do token)
// ---------------------------------------------------------------------------

const tokenSchema = z.object({
  token: z.string().trim().min(1).max(100),
});

export const obterAgendamentoPeloLink = createServerFn({
  method: "POST",
})
  .validator(tokenSchema)
  .handler(async ({ data }) => {
    const { verificarRateLimit } = await import("../security.server");
    const limite = await verificarRateLimit({
      acao: "GESTAO_AGENDAMENTO_PUBLICO",
      rota: "/agendamento/gerenciar",
    });

    if (!limite.permitido) {
      return { sucesso: false as const, mensagem: MENSAGEM_LIMITE };
    }

    const prisma = await getPrisma();
    const { obterAgendamentoPorTokenGestao } = await import(
      "../agendamento-publico.server"
    );
    const agendamento = await obterAgendamentoPorTokenGestao(prisma, data.token);

    if (!agendamento) {
      return {
        sucesso: false as const,
        mensagem:
          "Link inválido ou expirado. Se precisar de ajuda, fale com a barbearia.",
      };
    }

    return {
      sucesso: true as const,
      agendamento: {
        ...agendamento,
        inicio: agendamento.inicio.toISOString(),
        fim: agendamento.fim.toISOString(),
      },
    };
  });

export const cancelarAgendamentoPeloLink = createServerFn({
  method: "POST",
})
  .validator(tokenSchema)
  .handler(async ({ data }) => {
    const { verificarRateLimit } = await import("../security.server");
    const limite = await verificarRateLimit({
      acao: "GESTAO_AGENDAMENTO_PUBLICO",
      rota: "/agendamento/gerenciar/cancelar",
    });

    if (!limite.permitido) {
      return { sucesso: false as const, mensagem: MENSAGEM_LIMITE };
    }

    const prisma = await getPrisma();
    const { cancelarAgendamentoPorTokenGestao } = await import(
      "../agendamento-publico.server"
    );
    const resultado = await cancelarAgendamentoPorTokenGestao(prisma, data.token);

    if (!resultado.sucesso) {
      return resultado;
    }

    await notificarEquipe({
      titulo: "Agendamento cancelado",
      mensagem: `${resultado.agendamento.clienteNome} cancelou ${resultado.agendamento.servicoNome} de ${formatarDataHoraCurta(resultado.agendamento.inicio)} pelo link do agendamento online.`,
      tipo: "CANCELAMENTO",
    });

    return {
      sucesso: true as const,
      mensagem: "Agendamento cancelado. O horário foi liberado.",
    };
  });
