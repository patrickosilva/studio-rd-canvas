import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { prisma } from "@/lib/prisma.server";
import { obterUsuarioAtual } from "@/lib/session.server";
import type { FormaPagamento } from "../../generated/prisma/client";

const formasPagamento = [
  "PIX",
  "DINHEIRO",
  "CARTAO_DEBITO",
  "CARTAO_CREDITO",
  "ASSINATURA",
  "CORTESIA",
  "OUTRO",
] as const;

const criarPlanoAssinaturaSchema = z.object({
  nome: z
    .string()
    .trim()
    .min(2, "Informe o nome do plano.")
    .max(80, "O nome do plano é muito grande."),

  descricao: z
    .string()
    .trim()
    .max(500, "A descrição é muito grande.")
    .optional()
    .or(z.literal("")),

  precoCentavos: z
    .number()
    .int("O preço precisa estar em centavos.")
    .min(0, "O preço não pode ser negativo."),

  cortesPorCiclo: z
    .number()
    .int("A quantidade de cortes precisa ser inteira.")
    .min(1, "Informe pelo menos 1 corte."),

  duracaoMeses: z
    .number()
    .int("A duração precisa ser em dias.")
    .min(1, "A duração precisa ter pelo menos 1 dia.")
    .max(365, "A duração não pode passar de 365 dias."),

  permiteRecorrencia: z.boolean().default(false),
  linkRecorrencia: z.string().trim().max(2048).optional().default(""),
  ativo: z.boolean().default(true),
});

const ativarAssinaturaClienteSchema = z.object({
  clienteId: z
    .string()
    .trim()
    .min(1, "Cliente inválido."),

  planoId: z
    .string()
    .trim()
    .min(1, "Plano inválido."),

  vigenciaInicio: z
    .string()
    .trim()
    .optional()
    .or(z.literal("")),

  formaPagamento: z
    .enum(formasPagamento)
    .optional(),

  valorPagoCentavos: z
    .number()
    .int("O valor precisa estar em centavos.")
    .min(0, "O valor não pode ser negativo.")
    .optional(),

  observacao: z
    .string()
    .trim()
    .max(500, "A observação é muito grande.")
    .optional()
    .or(z.literal("")),
});

const cancelarAssinaturaClienteSchema = z.object({
  assinaturaId: z
    .string()
    .trim()
    .min(1, "Assinatura inválida."),

  observacao: z
    .string()
    .trim()
    .max(500, "A observação é muito grande.")
    .optional()
    .or(z.literal("")),
});

async function exigirDono() {
  const usuario = await obterUsuarioAtual();

  if (!usuario) {
    throw new Error("Você precisa estar logado.");
  }

  if (usuario.papel !== "DONO") {
    throw new Error("Acesso negado.");
  }

  return usuario;
}

async function exigirCliente() {
  const usuario = await obterUsuarioAtual();

  if (!usuario) {
    throw new Error("Você precisa estar logado.");
  }

  if (usuario.papel !== "CLIENTE") {
    throw new Error("Acesso negado.");
  }

  return usuario;
}

function adicionarMeses(data: Date, meses: number): Date {
  const resultado = new Date(data);
  const diaOriginal = resultado.getDate();

  resultado.setDate(1);
  resultado.setMonth(resultado.getMonth() + meses);

  const ultimoDiaDoMes = new Date(
    resultado.getFullYear(),
    resultado.getMonth() + 1,
    0,
  ).getDate();

  resultado.setDate(Math.min(diaOriginal, ultimoDiaDoMes));

  return resultado;
}

export const adminListarPlanosAssinatura = createServerFn({
  method: "GET",
}).handler(async () => {
  await exigirDono();

  return prisma.planoAssinatura.findMany({
    where: {
      ativo: true,
    },
    orderBy: {
      criadoEm: "desc",
    },
    select: {
      id: true,
      nome: true,
      descricao: true,
      precoCentavos: true,
      cortesPorCiclo: true,
      duracaoMeses: true,
      ativo: true,
      criadoEm: true,
      atualizadoEm: true,
    },
  });
});

function validarLinkRecorrente(valor: string): boolean {
  try {
    const url = new URL(valor);
    const dominio = url.hostname.toLowerCase();
    return url.protocol === "https:" &&
      (dominio === "infinitepay.io" || dominio.endsWith(".infinitepay.io"));
  } catch { return false; }
}

export const adminCriarPlanoAssinatura = createServerFn({
  method: "POST",
})
  .validator(criarPlanoAssinaturaSchema)
  .handler(async ({ data }) => {
    await exigirDono();

    const linkRecorrencia = (data.linkRecorrencia || "").trim();
    if (linkRecorrencia && !validarLinkRecorrente(linkRecorrencia)) {
      return { sucesso: false, mensagem: "Informe um link HTTPS oficial da InfinitePay." };
    }
    if (data.permiteRecorrencia && !linkRecorrencia) {
      return { sucesso: false, mensagem: "Cadastre o link InfinitePay antes de habilitar a recorrência." };
    }

    const planoExistente =
      await prisma.planoAssinatura.findFirst({
        where: {
          nome: {
            equals: data.nome,
            mode: "insensitive",
          },
        },
        select: {
          id: true,
          nome: true,
          ativo: true,
        },
      });

    if (planoExistente?.ativo) {
      return {
        sucesso: false,
        mensagem: "Já existe um plano ativo com esse nome.",
      };
    }

    if (planoExistente && !planoExistente.ativo) {
      const planoReativado =
        await prisma.planoAssinatura.update({
          where: {
            id: planoExistente.id,
          },
          data: {
            nome: data.nome,
            descricao: data.descricao?.trim() || null,
            precoCentavos: data.precoCentavos,
            cortesPorCiclo: data.cortesPorCiclo,
            duracaoMeses: data.duracaoMeses,
            ativo: true,
            permiteRecorrencia: data.permiteRecorrencia,
            linkRecorrencia: data.permiteRecorrencia ? linkRecorrencia : null,
          },
          select: {
            id: true,
            nome: true,
            descricao: true,
            precoCentavos: true,
            cortesPorCiclo: true,
            duracaoMeses: true,
            ativo: true,
            criadoEm: true,
            atualizadoEm: true,
          },
        });

      return {
        sucesso: true,
        mensagem: `Plano "${data.nome}" foi reativado com sucesso.`,
        plano: planoReativado,
      };
    }

    const plano = await prisma.planoAssinatura.create({
      data: {
        nome: data.nome,
        descricao: data.descricao?.trim() || null,
        precoCentavos: data.precoCentavos,
        cortesPorCiclo: data.cortesPorCiclo,
        duracaoMeses: data.duracaoMeses,
        ativo: data.ativo,
        permiteRecorrencia: data.permiteRecorrencia,
        linkRecorrencia: data.permiteRecorrencia ? linkRecorrencia : null,
      },
      select: {
        id: true,
        nome: true,
        descricao: true,
        precoCentavos: true,
        cortesPorCiclo: true,
        duracaoMeses: true,
        ativo: true,
        criadoEm: true,
        atualizadoEm: true,
      },
    });

    return {
      sucesso: true,
      mensagem: "Plano de assinatura criado com sucesso.",
      plano,
    };
  });

export const adminListarClientesParaAssinatura = createServerFn({
  method: "GET",
}).handler(async () => {
  await exigirDono();

  return prisma.usuario.findMany({
    where: {
      papel: "CLIENTE",
      assinaturas: {
        none: {
          status: "ATIVA",
          vigenciaFim: {
            gte: new Date(),
          },
        },
      },
    },
    orderBy: {
      nome: "asc",
    },
    select: {
      id: true,
      nome: true,
      email: true,
      telefone: true,
    },
  });
});

export const adminListarAssinaturas = createServerFn({
  method: "GET",
}).handler(async () => {
  await exigirDono();

  return prisma.assinaturaCliente.findMany({
    where: {
      status: "ATIVA",
      vigenciaFim: {
        gte: new Date(),
      },
    },
    orderBy: {
      criadoEm: "desc",
    },
    select: {
      id: true,
      status: true,
      inicio: true,
      vigenciaInicio: true,
      vigenciaFim: true,
      saldoCortes: true,
      renovaAutomaticamente: true,
      observacao: true,
      criadoEm: true,
      atualizadoEm: true,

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
          cortesPorCiclo: true,
          duracaoMeses: true,
        },
      },

      usos: {
        select: {
          id: true,
          quantidadeCortes: true,
          criadoEm: true,
          agendamento: {
            select: {
              id: true,
              inicio: true,
              status: true,
              servico: {
                select: {
                  nome: true,
                },
              },
            },
          },
        },
        orderBy: {
          criadoEm: "desc",
        },
      },

      pagamentos: {
        select: {
          id: true,
          formaPagamento: true,
          valorCentavos: true,
          pagoEm: true,
          observacao: true,
        },
        orderBy: {
          pagoEm: "desc",
        },
      },
    },
  });
});

export const adminAtivarAssinaturaCliente = createServerFn({
  method: "POST",
})
  .validator(ativarAssinaturaClienteSchema)
  .handler(async ({ data }) => {
    await exigirDono();

    const cliente = await prisma.usuario.findFirst({
      where: {
        id: data.clienteId,
        papel: "CLIENTE",
        ativo: true,
      },
      select: {
        id: true,
        nome: true,
      },
    });

    if (!cliente) {
      return {
        sucesso: false,
        mensagem: "Cliente não encontrado ou inativo.",
      };
    }

    const plano = await prisma.planoAssinatura.findFirst({
      where: {
        id: data.planoId,
        ativo: true,
      },
      select: {
        id: true,
        nome: true,
        precoCentavos: true,
        cortesPorCiclo: true,
        duracaoMeses: true,
      },
    });

    if (!plano) {
      return {
        sucesso: false,
        mensagem: "Plano não encontrado ou inativo.",
      };
    }

    const agora = new Date();

    const assinaturaAtiva =
      await prisma.assinaturaCliente.findFirst({
        where: {
          clienteId: cliente.id,
          status: "ATIVA",
          vigenciaFim: {
            gte: agora,
          },
        },
        select: {
          id: true,
        },
      });

    if (assinaturaAtiva) {
      return {
        sucesso: false,
        mensagem:
          "Esse cliente já possui uma assinatura ativa.",
      };
    }

    const vigenciaInicio =
      data.vigenciaInicio?.trim()
        ? new Date(data.vigenciaInicio)
        : agora;

    if (Number.isNaN(vigenciaInicio.getTime())) {
      return {
        sucesso: false,
        mensagem: "Data de início inválida.",
      };
    }

    const vigenciaFim = adicionarMeses(
      vigenciaInicio,
      plano.duracaoMeses,
    );

    const formaPagamento =
      data.formaPagamento as FormaPagamento | undefined;

    const valorPagoCentavos =
      data.valorPagoCentavos ?? plano.precoCentavos;

    const assinatura =
      await prisma.$transaction(async (tx) => {
        const assinaturaCriada =
          await tx.assinaturaCliente.create({
            data: {
              clienteId: cliente.id,
              planoId: plano.id,
              status: "ATIVA",
              inicio: vigenciaInicio,
              vigenciaInicio,
              vigenciaFim,
              saldoCortes: plano.cortesPorCiclo,
              observacao: data.observacao?.trim() || null,
            },
            select: {
              id: true,
              status: true,
              inicio: true,
              vigenciaInicio: true,
              vigenciaFim: true,
              saldoCortes: true,
              observacao: true,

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
                  cortesPorCiclo: true,
                  duracaoMeses: true,
                },
              },
            },
          });

        if (formaPagamento) {
          await tx.pagamentoAssinatura.create({
            data: {
              assinaturaId: assinaturaCriada.id,
              formaPagamento,
              valorCentavos: valorPagoCentavos,
              pagoEm: new Date(),
              observacao: "Pagamento registrado na ativação da assinatura.",
            },
          });
        }

        return assinaturaCriada;
      });

    return {
      sucesso: true,
      mensagem: `Assinatura ativada para ${cliente.nome}.`,
      assinatura,
    };
  });

export const adminCancelarAssinaturaCliente = createServerFn({
  method: "POST",
})
  .validator(cancelarAssinaturaClienteSchema)
  .handler(async ({ data }) => {
    await exigirDono();

    const assinatura =
      await prisma.assinaturaCliente.findUnique({
        where: {
          id: data.assinaturaId,
        },
        select: {
          id: true,
          status: true,
          cliente: {
            select: {
              nome: true,
            },
          },
        },
      });

    if (!assinatura) {
      return {
        sucesso: false,
        mensagem: "Assinatura não encontrada.",
      };
    }

    if (assinatura.status !== "ATIVA") {
      return {
        sucesso: false,
        mensagem:
          "Apenas assinaturas ativas podem ser canceladas.",
      };
    }

    const assinaturaAtualizada =
      await prisma.assinaturaCliente.update({
        where: {
          id: assinatura.id,
        },
        data: {
          status: "CANCELADA",
          observacao:
            data.observacao?.trim() ||
            "Assinatura cancelada pelo administrador.",
        },
        select: {
          id: true,
          status: true,
          observacao: true,
        },
      });

    return {
      sucesso: true,
      mensagem: `Assinatura de ${assinatura.cliente.nome} cancelada.`,
      assinatura: assinaturaAtualizada,
    };
  });

// Lista todos os contratos vigentes; cada plano mantém seu próprio saldo.
export const listarMinhasAssinaturasAtivas = createServerFn({
  method: "GET",
}).handler(async () => {
  const usuario = await exigirCliente();
  const agora = new Date();
  return prisma.assinaturaCliente.findMany({
    where: {
      clienteId: usuario.id,
      status: "ATIVA",
      vigenciaInicio: { lte: agora },
      vigenciaFim: { gte: agora },
    },
    orderBy: [{ vigenciaFim: "asc" }, { criadoEm: "desc" }],
    select: {
      id: true,
      status: true,
      vigenciaInicio: true,
      vigenciaFim: true,
      saldoCortes: true,
      observacao: true,
      plano: {
        select: {
          id: true,
          nome: true,
          descricao: true,
          precoCentavos: true,
          cortesPorCiclo: true,
          duracaoMeses: true,
        },
      },
      usos: {
        select: {
          id: true,
          quantidadeCortes: true,
          criadoEm: true,
          agendamento: {
            select: {
              id: true,
              inicio: true,
              status: true,
              servico: { select: { nome: true } },
            },
          },
        },
        orderBy: { criadoEm: "desc" },
      },
    },
  });
});

export const listarMinhaAssinaturaAtiva = createServerFn({
  method: "GET",
}).handler(async () => {
  const usuario = await exigirCliente();

  const agora = new Date();

  return prisma.assinaturaCliente.findFirst({
    where: {
      clienteId: usuario.id,
      status: "ATIVA",
      vigenciaInicio: {
        lte: agora,
      },
      vigenciaFim: {
        gte: agora,
      },
    },
    orderBy: {
      criadoEm: "desc",
    },
    select: {
      id: true,
      status: true,
      vigenciaInicio: true,
      vigenciaFim: true,
      saldoCortes: true,
      observacao: true,

      plano: {
        select: {
          id: true,
          nome: true,
          descricao: true,
          precoCentavos: true,
          cortesPorCiclo: true,
          duracaoMeses: true,
        },
      },

      usos: {
        select: {
          id: true,
          quantidadeCortes: true,
          criadoEm: true,
          agendamento: {
            select: {
              id: true,
              inicio: true,
              status: true,
              servico: {
                select: {
                  nome: true,
                },
              },
            },
          },
        },
        orderBy: {
          criadoEm: "desc",
        },
      },
    },
  });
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
const desativarPlanoAssinaturaSchema = z.object({
  planoId: z.string().trim().min(1, "Plano inválido."),
  politica: z.enum(["HONRAR_ATE_TERMINO", "REVOGAR_IMEDIATAMENTE"]),
});

export const adminDesativarPlanoAssinatura = createServerFn({
  method: "POST",
})
  .validator(desativarPlanoAssinaturaSchema)
  .handler(async ({ data }) => {
    await exigirDono();

    const plano = await prisma.planoAssinatura.findUnique({
      where: {
        id: data.planoId,
        ativo: true,
      },
      select: {
        id: true,
        nome: true,
        ativo: true,
      },
    });

    if (!plano) {
      return {
        sucesso: false,
        mensagem: "Plano não encontrado.",
      };
    }

    if (!plano.ativo) {
      return {
        sucesso: false,
        mensagem: "Esse plano já está desativado.",
      };
    }

    const agora = new Date();
    const contratosVigentes = await prisma.assinaturaCliente.count({
      where: {
        planoId: plano.id,
        status: "ATIVA",
        vigenciaFim: { gte: agora },
        saldoCortes: { gt: 0 },
      },
    });

    // Não apaga contratos nem pagamentos. A revogação é explícita e auditável.
    await prisma.$transaction(async (tx) => {
      await tx.planoAssinatura.update({
        where: { id: plano.id },
        data: { ativo: false },
      });
      if (data.politica === "REVOGAR_IMEDIATAMENTE") {
        await tx.assinaturaCliente.updateMany({
          where: { planoId: plano.id, status: "ATIVA" },
          data: {
            status: "CANCELADA",
            observacao: "Benefícios revogados pelo administrador ao retirar o plano do catálogo. Conferir direitos e eventuais reembolsos.",
          },
        });
      }
    });

    return {
      sucesso: true,
      mensagem: data.politica === "REVOGAR_IMEDIATAMENTE"
        ? `Plano "${plano.nome}" retirado. Benefícios vinculados foram revogados; verifique eventuais reembolsos.`
        : `Plano "${plano.nome}" retirado do catálogo. ${contratosVigentes} pacote(s) com saldo permanecem utilizáveis até o vencimento ou esgotamento.`,
    };
  });

// Historico de pacotes do cliente. Nunca concede acesso ou altera saldo.
// Os limites de vigencia e saldo sao avaliados novamente nas operacoes de uso.
export const listarMeusPacotesRecentes = createServerFn({ method: "GET" }).handler(async () => {
  const usuario = await exigirCliente();
  return prisma.assinaturaCliente.findMany({
    where: { clienteId: usuario.id },
    orderBy: [{ criadoEm: "desc" }],
    take: 30,
    select: {
      id: true, status: true, vigenciaInicio: true, vigenciaFim: true,
      saldoCortes: true, observacao: true,
      plano: { select: {
        id: true, nome: true, descricao: true, precoCentavos: true,
        cortesPorCiclo: true, duracaoMeses: true, ativo: true,
      } },
      usos: { select: {
        id: true, quantidadeCortes: true, criadoEm: true,
        agendamento: { select: {
          id: true, inicio: true, status: true,
          servico: { select: { nome: true } },
        } },
      }, orderBy: { criadoEm: "desc" } },
    },
  });
});
