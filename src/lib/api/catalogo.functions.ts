import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

async function getPrisma() {
  const { prisma } = await import("../prisma.server");

  return prisma;
}

async function exigirDonoCatalogo() {
  const { obterUsuarioAtual } = await import("../session.server");

  const usuario = await obterUsuarioAtual();

  if (!usuario) {
    throw new Error("Você precisa estar logado.");
  }

  if (usuario.papel !== "DONO") {
    throw new Error("Acesso negado.");
  }

  return usuario;
}

const servicoSchema = z.object({
  nome: z
    .string()
    .trim()
    .min(2, "O nome do serviço é obrigatório.")
    .max(80, "O nome do serviço é muito grande."),

  descricao: z
    .string()
    .trim()
    .max(500, "A descrição é muito grande.")
    .optional()
    .or(z.literal("")),

  duracaoMinutos: z
    .number()
    .int("A duração precisa ser um número inteiro.")
    .min(10, "A duração mínima é de 10 minutos.")
    .max(480, "A duração máxima é de 480 minutos."),

  precoCentavos: z
    .number()
    .int("O preço precisa estar em centavos.")
    .min(0, "O preço não pode ser negativo."),

  ativo: z.boolean().default(true),
});

const profissionalSchema = z.object({
  usuarioId: z
    .string()
    .trim()
    .optional()
    .or(z.literal("")),

  nome: z
    .string()
    .trim()
    .min(2, "O nome do profissional é obrigatório.")
    .max(100, "O nome é muito grande."),

  telefone: z
    .string()
    .trim()
    .max(20, "Telefone inválido.")
    .optional()
    .or(z.literal("")),

  descricao: z
    .string()
    .trim()
    .max(500, "A descrição é muito grande.")
    .optional()
    .or(z.literal("")),

  fotoUrl: z
    .string()
    .trim()
    .max(400000, "A foto ficou muito grande.")
    .refine(
      (valor) =>
        !valor ||
        /^data:image\/(jpeg|png|webp);base64,/.test(valor),
      "Formato de foto inválido.",
    )
    .optional()
    .or(z.literal("")),

  ativo: z.boolean().default(true),
});

const desativarItemCatalogoSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1, "Item inválido."),
});

const atualizarFotoProfissionalSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1, "Profissional inválido."),

  fotoUrl: z
    .string()
    .trim()
    .max(400000, "A foto ficou muito grande.")
    .refine(
      (valor) =>
        !valor ||
        /^data:image\/(jpeg|png|webp);base64,/.test(valor),
      "Formato de foto inválido.",
    ),
});

export const listarServicos = createServerFn({
  method: "GET",
}).handler(async () => {
  await exigirDonoCatalogo();

  const prisma = await getPrisma();

  return prisma.servico.findMany({
    where: {
      ativo: true,
    },
    orderBy: {
      criadoEm: "desc",
    },
  });
});

export const listarServicosAtivos = createServerFn({
  method: "GET",
}).handler(async () => {
  const prisma = await getPrisma();

  return prisma.servico.findMany({
    where: {
      ativo: true,
    },
    orderBy: {
      nome: "asc",
    },
  });
});

export const cadastrarServico = createServerFn({
  method: "POST",
})
  .validator(servicoSchema)
  .handler(async ({ data }) => {
    await exigirDonoCatalogo();
    const prisma = await getPrisma();
    const ativo = await prisma.servico.findFirst({
      where: { ativo: true, nome: { equals: data.nome, mode: "insensitive" } },
      select: { id: true },
    });
    if (ativo) return { sucesso: false, mensagem: "Já existe um serviço ativo com este nome." };

    try {
      await prisma.servico.create({
        data: {
          nome: data.nome,
          descricao: data.descricao?.trim() || null,
          duracaoMinutos: data.duracaoMinutos,
          precoCentavos: data.precoCentavos,
          ativo: true,
        },
      });
      return { sucesso: true, mensagem: "Serviço cadastrado com sucesso." };
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
        return { sucesso: false, mensagem: "Já existe um serviço ativo com este nome." };
      }
      throw error;
    }
  });

export const listarProfissionais = createServerFn({
  method: "GET",
}).handler(async () => {
  await exigirDonoCatalogo();

  const prisma = await getPrisma();
  const { garantirPerfisProfissionaisDosDonos } =
    await import("../session.server");

  await garantirPerfisProfissionaisDosDonos();

  return prisma.profissional.findMany({
    where: {
      ativo: true,
    },
    orderBy: {
      criadoEm: "desc",
    },
    include: {
      usuario: {
        select: {
          papel: true,
        },
      },
    },
  });
});

async function exigirOperacionalCatalogo() {
  const { obterUsuarioAtual } = await import("../session.server");

  const usuario = await obterUsuarioAtual();

  if (!usuario) {
    throw new Error("Você precisa estar logado.");
  }

  if (usuario.papel !== "FUNCIONARIO" && usuario.papel !== "DONO") {
    throw new Error("Acesso negado.");
  }

  return usuario;
}

/**
 * Todos os profissionais ativos, inclusive os que não aparecem no
 * agendamento online (ex.: perfil da conta administrativa). Uso interno da
 * equipe (bloqueios de agenda, agendamentos internos).
 */
export const listarProfissionaisAtivos = createServerFn({
  method: "GET",
}).handler(async () => {
  await exigirOperacionalCatalogo();

  const prisma = await getPrisma();
  const { garantirPerfisProfissionaisDosDonos } =
    await import("../session.server");

  await garantirPerfisProfissionaisDosDonos();

  return prisma.profissional.findMany({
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
      agendamentoPublico: true,
    },
  });
});

/**
 * Profissionais exibidos no agendamento online (clientes e visitantes).
 * Somente ativos E habilitados para agendamento público, e somente os
 * campos do card (sem telefone, usuário ou papel). A mesma condição é
 * validada novamente no servidor ao criar o agendamento.
 */
export const listarProfissionaisAgendamentoOnline = createServerFn({
  method: "GET",
}).handler(async () => {
  const prisma = await getPrisma();
  const { listarProfissionaisPublicos } = await import(
    "../agendamento-publico.server"
  );

  return listarProfissionaisPublicos(prisma);
});

const disponibilidadePublicaSchema = z.object({
  profissionalId: z.string().trim().min(1, "Profissional inválido."),
  agendamentoPublico: z.boolean(),
});

/**
 * Habilita/desabilita o profissional no agendamento online. Não altera
 * status, permissões, agenda interna nem agendamentos existentes.
 */
export const adminDefinirAgendamentoPublicoProfissional = createServerFn({
  method: "POST",
})
  .validator(disponibilidadePublicaSchema)
  .handler(async ({ data }) => {
    const usuario = await exigirDonoCatalogo();
    const prisma = await getPrisma();
    const { registrarAuditoria } = await import("../auditoria.server");

    const profissional = await prisma.profissional.findUnique({
      where: { id: data.profissionalId },
      select: { id: true, nome: true, ativo: true, agendamentoPublico: true },
    });

    if (!profissional || !profissional.ativo) {
      return {
        sucesso: false,
        mensagem: "Profissional não encontrado ou inativo.",
      };
    }

    if (profissional.agendamentoPublico === data.agendamentoPublico) {
      return { sucesso: true, mensagem: "Nenhuma alteração." };
    }

    await prisma.$transaction(async (tx) => {
      await tx.profissional.update({
        where: { id: profissional.id },
        data: { agendamentoPublico: data.agendamentoPublico },
      });

      await registrarAuditoria(tx, {
        entidade: "Profissional",
        entidadeId: profissional.id,
        acao: "AGENDAMENTO_PUBLICO_ALTERADO",
        usuarioId: usuario.id,
        antes: { agendamentoPublico: profissional.agendamentoPublico },
        depois: { agendamentoPublico: data.agendamentoPublico },
      });
    });

    return {
      sucesso: true,
      mensagem: data.agendamentoPublico
        ? `${profissional.nome} agora aparece no agendamento online.`
        : `${profissional.nome} não aparece mais no agendamento online. Agenda interna e agendamentos existentes continuam iguais.`,
    };
  });

export const cadastrarProfissional = createServerFn({
  method: "POST",
})
  .validator(profissionalSchema)
  .handler(async ({ data }) => {
    await exigirDonoCatalogo();

    const prisma = await getPrisma();

    const profissionalExistente =
      await prisma.profissional.findFirst({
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

    if (profissionalExistente?.ativo) {
      return {
        sucesso: false,
        mensagem:
          "Já existe um profissional ativo com esse nome.",
      };
    }

    if (profissionalExistente && !profissionalExistente.ativo) {
      await prisma.profissional.update({
        where: {
          id: profissionalExistente.id,
        },
        data: {
          usuarioId: data.usuarioId?.trim() || null,
          nome: data.nome,
          telefone: data.telefone?.trim() || null,
          descricao: data.descricao?.trim() || null,
          fotoUrl: data.fotoUrl?.trim() || null,
          ativo: true,
        },
      });

      return {
        sucesso: true,
        mensagem: `Profissional "${data.nome}" foi reativado com sucesso.`,
      };
    }

    await prisma.profissional.create({
      data: {
        usuarioId: data.usuarioId?.trim() || null,
        nome: data.nome,
        telefone: data.telefone?.trim() || null,
        descricao: data.descricao?.trim() || null,
        fotoUrl: data.fotoUrl?.trim() || null,
        ativo: true,
      },
    });

    return {
      sucesso: true,
      mensagem: "Profissional cadastrado com sucesso.",
    };
  });

export const adminAtualizarFotoProfissional = createServerFn({
  method: "POST",
})
  .validator(atualizarFotoProfissionalSchema)
  .handler(async ({ data }) => {
    await exigirDonoCatalogo();

    const prisma = await getPrisma();

    const profissional = await prisma.profissional.findUnique({
      where: {
        id: data.id,
      },
      select: {
        id: true,
        nome: true,
      },
    });

    if (!profissional) {
      return {
        sucesso: false,
        mensagem: "Profissional não encontrado.",
      };
    }

    await prisma.profissional.update({
      where: {
        id: profissional.id,
      },
      data: {
        fotoUrl: data.fotoUrl.trim() || null,
      },
    });

    return {
      sucesso: true,
      mensagem: data.fotoUrl
        ? `Foto de ${profissional.nome} atualizada.`
        : `Foto de ${profissional.nome} removida.`,
    };
  });

/**
 * Edição por versionamento: cada agendamento anterior continua apontando ao
 * serviço original, inclusive os agendamentos futuros já reservados.
 * A nova versão fica ativa para novas reservas.
 */
export const adminEditarServico = createServerFn({ method: "POST" })
  .validator(servicoSchema.extend({ id: z.string().trim().min(1) }))
  .handler(async ({ data }) => {
    const dono = await exigirDonoCatalogo();
    const prisma = await getPrisma();
    try {
      return await prisma.$transaction(async (tx) => {
        // Evita duas edições simultâneas do mesmo serviço.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`servico:${data.id}`}))`;
        const anterior = await tx.servico.findUnique({
          where: { id: data.id },
          include: {
            cupons: { select: { cupomId: true } },
            regrasComissao: {
              where: { chaveAtiva: { not: null } },
              select: { profissionalId: true, tipoItem: true, percentualBps: true },
            },
          },
        });
        if (!anterior || !anterior.ativo) {
          return { sucesso: false, mensagem: "Serviço indisponível. Atualize a página." };
        }
        const duplicado = await tx.servico.findFirst({
          where: { id: { not: anterior.id }, ativo: true, nome: { equals: data.nome, mode: "insensitive" } },
          select: { id: true },
        });
        if (duplicado) return { sucesso: false, mensagem: "Já existe outro serviço ativo com esse nome." };

        // Atualizar o antigo somente quanto à disponibilidade, preservando nome,
        // preço, descrição, duração e relações dos agendamentos anteriores.
        await tx.servico.update({ where: { id: anterior.id }, data: { ativo: false } });
        const novo = await tx.servico.create({
          data: {
            nome: data.nome,
            descricao: data.descricao?.trim() || null,
            duracaoMinutos: data.duracaoMinutos,
            precoCentavos: data.precoCentavos,
            custoVariavelCentavos: anterior.custoVariavelCentavos,
            ativo: true,
            cupons: anterior.cupons.length ? {
              create: anterior.cupons.map((item) => ({ cupomId: item.cupomId })),
            } : undefined,
          },
        });
        // Replicar regras especiais para novos atendimentos SEM encerrar as
        // antigas: reservas anteriores ainda podem ser concluídas.
        for (const regra of anterior.regrasComissao) {
          await tx.regraComissao.create({
            data: {
              profissionalId: regra.profissionalId,
              tipoItem: regra.tipoItem,
              servicoId: novo.id,
              percentualBps: regra.percentualBps,
              vigenteDesde: new Date(),
              chaveAtiva: `${regra.profissionalId}:${regra.tipoItem}:${novo.id}`,
              criadoPorUsuarioId: dono.id,
            },
          });
        }
        return { sucesso: true, mensagem: `Serviço "${novo.nome}" atualizado. Agendamentos existentes preservados.` };
      }, { isolationLevel: "Serializable", timeout: 15000 });
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
        return { sucesso: false, mensagem: "Já existe um serviço ativo com este nome. Atualize a lista." };
      }
      throw error;
    }
  });

export const adminDesativarServico = createServerFn({ method: "POST" })
  .validator(desativarItemCatalogoSchema)
  .handler(async ({ data }) => {
    await exigirDonoCatalogo();
    const prisma = await getPrisma();
    const servico = await prisma.servico.findUnique({
      where: { id: data.id }, select: { id: true, nome: true, ativo: true },
    });
    if (!servico) return { sucesso: false, mensagem: "Serviço não encontrado." };
    if (!servico.ativo) return { sucesso: false, mensagem: "Serviço já retirado do catálogo." };
    // Soft delete: não excluir fisicamente ou cancelar reservas existentes.
    await prisma.servico.update({ where: { id: servico.id }, data: { ativo: false } });
    return { sucesso: true, mensagem: `Serviço "${servico.nome}" retirado das novas opções. Reservas anteriores permanecem válidas.` };
  });

export const adminDesativarProfissional = createServerFn({
  method: "POST",
})
  .validator(desativarItemCatalogoSchema)
  .handler(async ({ data }) => {
    await exigirDonoCatalogo();

    const prisma = await getPrisma();

    const profissional = await prisma.profissional.findUnique({
      where: {
        id: data.id,
      },
      select: {
        id: true,
        nome: true,
        ativo: true,
      },
    });

    if (!profissional) {
      return {
        sucesso: false,
        mensagem: "Funcionário/profissional não encontrado.",
      };
    }

    if (!profissional.ativo) {
      return {
        sucesso: false,
        mensagem: "Esse profissional já está desativado.",
      };
    }

    const agendamentoFuturo = await prisma.agendamento.findFirst({
      where: {
        profissionalId: profissional.id,
        status: {
          in: ["SOLICITADO", "CONFIRMADO"],
        },
        inicio: {
          gte: new Date(),
        },
      },
      select: {
        id: true,
      },
    });

    if (agendamentoFuturo) {
      return {
        sucesso: false,
        mensagem:
          "Não é possível excluir este profissional porque existem agendamentos futuros solicitados ou confirmados.",
      };
    }

    await prisma.profissional.update({
      where: {
        id: profissional.id,
      },
      data: {
        ativo: false,
      },
    });

    return {
      sucesso: true,
      mensagem: `Profissional "${profissional.nome}" desativado com sucesso.`,
    };
  });