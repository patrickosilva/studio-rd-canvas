import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { mascararCpf, normalizarCpf, validarCpf } from "../cpf";

async function getPrisma() {
  const { prisma } = await import("../prisma.server");

  return prisma;
}

async function exigirDonoClientes() {
  const { exigirDono } = await import("../permissoes.server");

  return exigirDono();
}

async function exigirOperacionalClientes() {
  const { exigirOperacional } = await import("../permissoes.server");

  return exigirOperacional();
}

export const adminListarClientesResumo = createServerFn({
  method: "GET",
}).handler(async () => {
  await exigirDonoClientes();

  const prisma = await getPrisma();

  const agora = new Date();

  const clientes = await prisma.usuario.findMany({
    where: {
      papel: "CLIENTE",
    },
    orderBy: {
      criadoEm: "desc",
    },
    select: {
      id: true,
      nome: true,
      email: true,
      telefone: true,
      criadoEm: true,
      cpfFinal: true,
      senhaHash: true,
      canalCadastro: true,
      origemAquisicao: { select: { nome: true } },
      cadastradoPor: { select: { nome: true } },
      contasOAuth: { select: { id: true } },
      agendamentos: {
        orderBy: {
          inicio: "desc",
        },
        select: {
          id: true,
          inicio: true,
          status: true,
          valorPagoCentavos: true,
          servico: {
            select: {
              nome: true,
              precoCentavos: true,
            },
          },
          itens: {
            where: { status: "ATIVO" },
            orderBy: [{ origem: "asc" }, { incluidoEm: "asc" }],
            select: { nomeServico: true },
          },
        },
      },
      assinaturas: {
        orderBy: {
          criadoEm: "desc",
        },
        select: {
          id: true,
          status: true,
          vigenciaFim: true,
          saldoCortes: true,
          plano: {
            select: {
              nome: true,
            },
          },
        },
      },
    },
  });

  return clientes.map((cliente) => {
    const agendamentosConcluidos = cliente.agendamentos.filter(
      (agendamento) => agendamento.status === "CONCLUIDO",
    );

    const totalGastoCentavos = agendamentosConcluidos.reduce(
      (total, agendamento) =>
        total +
        (agendamento.valorPagoCentavos ??
          agendamento.servico.precoCentavos),
      0,
    );

    const assinaturaAtiva = cliente.assinaturas.find(
      (assinatura) =>
        assinatura.status === "ATIVA" &&
        assinatura.vigenciaFim >= agora,
    );

    const ultimoAgendamento = cliente.agendamentos[0] ?? null;

    return {
      id: cliente.id,
      nome: cliente.nome,
      email: cliente.email,
      telefone: cliente.telefone,
      criadoEm: cliente.criadoEm,
      cpfMascarado: mascararCpf(cliente.cpfFinal),
      cadastroIncompleto: !cliente.cpfFinal,
      // Conta sem senha e sem Google: cadastro feito pela equipe, acesso ainda não ativado.
      acessoAtivado: Boolean(cliente.senhaHash) || cliente.contasOAuth.length > 0,
      canalCadastro: cliente.canalCadastro,
      origemAquisicao: cliente.origemAquisicao?.nome ?? null,
      cadastradoPor: cliente.cadastradoPor?.nome ?? null,
      totalAgendamentos: cliente.agendamentos.length,
      totalConcluidos: agendamentosConcluidos.length,
      totalGastoCentavos,
      ultimoAgendamento,
      assinaturaAtiva: assinaturaAtiva
        ? {
            id: assinaturaAtiva.id,
            status: assinaturaAtiva.status,
            vigenciaFim: assinaturaAtiva.vigenciaFim,
            saldoCortes: assinaturaAtiva.saldoCortes,
            planoNome: assinaturaAtiva.plano.nome,
          }
        : null,
    };
  });
});

// ---------------------------------------------------------------------------
// Busca de clientes (equipe)
// ---------------------------------------------------------------------------

const buscarClientesSchema = z.object({
  termo: z.string().trim().max(100).default(""),
});

/**
 * Busca de clientes para agendamento, venda e atendimento.
 * - Nome, e-mail ou telefone: busca parcial.
 * - CPF (11 dígitos válidos): somente correspondência EXATA via hash, com
 *   limite de tentativas. O CPF nunca é retornado completo.
 */
export const operacionalBuscarClientes = createServerFn({
  method: "GET",
})
  .validator(buscarClientesSchema)
  .handler(async ({ data }) => {
    const usuario = await exigirOperacionalClientes();
    const prisma = await getPrisma();
    const termo = data.termo.trim();
    const digitos = normalizarCpf(termo);

    const select = {
      id: true,
      nome: true,
      email: true,
      telefone: true,
      cpfFinal: true,
    } as const;

    let clientes: {
      id: string;
      nome: string;
      email: string | null;
      telefone: string | null;
      cpfFinal: string | null;
    }[] = [];

    if (digitos.length === 11 && validarCpf(digitos).valido && !/[a-z@]/i.test(termo)) {
      const { verificarRateLimit } = await import("../security.server");
      const limite = await verificarRateLimit({
        acao: "CONSULTA_CPF",
        identificador: usuario.id,
        rota: "/clientes/busca",
      });

      if (!limite.permitido) {
        return {
          sucesso: false as const,
          mensagem: "Muitas consultas por CPF. Aguarde alguns minutos.",
          clientes: [],
        };
      }

      const { hashCpf } = await import("../dados-pessoais.server");

      clientes = await prisma.usuario.findMany({
        where: { papel: "CLIENTE", ativo: true, cpfHash: hashCpf(digitos) },
        select,
        take: 1,
      });
    } else if (termo.length >= 2) {
      clientes = await prisma.usuario.findMany({
        where: {
          papel: "CLIENTE",
          ativo: true,
          OR: [
            { nome: { contains: termo, mode: "insensitive" } },
            { email: { contains: termo, mode: "insensitive" } },
            ...(digitos.length >= 4 ? [{ telefone: { contains: digitos } }] : []),
          ],
        },
        orderBy: { nome: "asc" },
        select,
        take: 20,
      });
    }

    return {
      sucesso: true as const,
      mensagem: "",
      clientes: clientes.map((cliente) => ({
        id: cliente.id,
        nome: cliente.nome,
        email: cliente.email,
        telefone: cliente.telefone,
        cpfMascarado: mascararCpf(cliente.cpfFinal),
        cadastroIncompleto: !cliente.cpfFinal,
      })),
    };
  });

// ---------------------------------------------------------------------------
// Cadastro de cliente pela equipe
// ---------------------------------------------------------------------------

const cadastroInternoSchema = z.object({
  nome: z
    .string()
    .trim()
    .min(3, "O nome precisa ter pelo menos 3 caracteres.")
    .max(100, "O nome é muito grande."),
  email: z.string().trim().toLowerCase().email("Informe um e-mail válido.").max(200),
  telefone: z
    .string()
    .trim()
    .max(20, "Telefone inválido.")
    .optional()
    .or(z.literal("")),
  cpf: z.string().trim().max(20),
  origemAquisicaoId: z.string().trim().max(60).optional().or(z.literal("")),
  confirmarTelefoneRepetido: z.boolean().default(false),
});

/**
 * Cadastra um cliente a partir do painel do administrador ou do barbeiro.
 *
 * - Usa a mesma tabela de usuários do restante do sistema (sem cadastro paralelo).
 * - A conta é criada SEM senha: a equipe nunca define nem conhece a senha do
 *   cliente. Para acessar, o cliente usa "Esqueci minha senha" com o próprio
 *   e-mail (comprovando a titularidade) ou "Entrar com Google" após vincular.
 * - Duplicidade: CPF e e-mail bloqueiam; telefone repetido exige confirmação
 *   (o sistema já permite telefone compartilhado).
 */
export const operacionalCadastrarCliente = createServerFn({
  method: "POST",
})
  .validator(cadastroInternoSchema)
  .handler(async ({ data }) => {
    const usuario = await exigirOperacionalClientes();
    const prisma = await getPrisma();

    const validacao = validarCpf(data.cpf);

    if (!validacao.valido) {
      return { sucesso: false as const, campo: "cpf", mensagem: validacao.mensagem };
    }

    const { verificarRateLimit } = await import("../security.server");
    const limite = await verificarRateLimit({
      acao: "CADASTRO_INTERNO",
      identificador: usuario.id,
      rota: "/clientes/cadastro-interno",
    });

    if (!limite.permitido) {
      return {
        sucesso: false as const,
        campo: null,
        mensagem: "Muitos cadastros em sequência. Aguarde alguns minutos.",
      };
    }

    const { camposCpfParaArmazenar, hashCpf } = await import("../dados-pessoais.server");
    const cpfHash = hashCpf(validacao.cpf);
    const telefone = data.telefone?.replace(/\D/g, "") || null;

    const [porCpf, porEmail] = await Promise.all([
      prisma.usuario.findUnique({
        where: { cpfHash },
        select: { id: true, nome: true, papel: true },
      }),
      prisma.usuario.findFirst({
        where: { email: { equals: data.email, mode: "insensitive" } },
        select: { id: true, nome: true, papel: true },
      }),
    ]);

    if (porCpf) {
      return {
        sucesso: false as const,
        campo: "cpf",
        mensagem:
          porCpf.papel === "CLIENTE"
            ? `Este CPF já pertence ao cliente ${porCpf.nome}. Selecione o cadastro existente.`
            : "Este CPF já está vinculado a uma conta da equipe.",
        clienteExistente: porCpf.papel === "CLIENTE" ? { id: porCpf.id, nome: porCpf.nome } : null,
      };
    }

    if (porEmail) {
      return {
        sucesso: false as const,
        campo: "email",
        mensagem:
          porEmail.papel === "CLIENTE"
            ? `Este e-mail já pertence ao cliente ${porEmail.nome}. Selecione o cadastro existente.`
            : "Este e-mail já está em uso por uma conta da equipe.",
        clienteExistente:
          porEmail.papel === "CLIENTE" ? { id: porEmail.id, nome: porEmail.nome } : null,
      };
    }

    if (telefone && !data.confirmarTelefoneRepetido) {
      const comMesmoTelefone = await prisma.usuario.count({
        where: { papel: "CLIENTE", telefone },
      });

      if (comMesmoTelefone > 0) {
        return {
          sucesso: false as const,
          campo: "telefone",
          exigeConfirmacaoTelefone: true,
          mensagem:
            "Já existe cliente com este telefone. Confirme se é outra pessoa (ex.: familiar) antes de continuar.",
        };
      }
    }

    let origemAquisicaoId: string | null = null;

    if (data.origemAquisicaoId) {
      const origem = await prisma.origemAquisicao.findFirst({
        where: { id: data.origemAquisicaoId, ativo: true },
        select: { id: true },
      });
      origemAquisicaoId = origem?.id ?? null;
    }

    const { registrarAuditoria } = await import("../auditoria.server");

    try {
      const criado = await prisma.$transaction(async (tx) => {
        const novo = await tx.usuario.create({
          data: {
            nome: data.nome.trim(),
            email: data.email,
            telefone,
            senhaHash: null,
            papel: "CLIENTE",
            canalCadastro: usuario.papel === "DONO" ? "ADMINISTRADOR" : "FUNCIONARIO",
            cadastradoPorUsuarioId: usuario.id,
            origemAquisicaoId,
            ...camposCpfParaArmazenar(validacao.cpf),
          },
          select: { id: true, nome: true, email: true, telefone: true, cpfFinal: true },
        });

        await registrarAuditoria(tx, {
          entidade: "Cliente",
          entidadeId: novo.id,
          acao: "CADASTRO_INTERNO",
          usuarioId: usuario.id,
          depois: {
            nome: novo.nome,
            cpf: mascararCpf(novo.cpfFinal),
            origemAquisicaoId,
            canal: usuario.papel === "DONO" ? "ADMINISTRADOR" : "FUNCIONARIO",
          },
        });

        return novo;
      });

      return {
        sucesso: true as const,
        mensagem:
          "Cliente cadastrado. Para acessar a própria conta, o cliente deve usar “Esqueci minha senha” com este e-mail.",
        cliente: {
          id: criado.id,
          nome: criado.nome,
          email: criado.email,
          telefone: criado.telefone,
          cpfMascarado: mascararCpf(criado.cpfFinal),
          cadastroIncompleto: false,
        },
      };
    } catch (error) {
      // Corrida: outro cadastro com o mesmo CPF/e-mail entrou entre a checagem e a gravação.
      if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
        return {
          sucesso: false as const,
          campo: null,
          mensagem: "Já existe um cadastro com este CPF ou e-mail.",
        };
      }

      throw error;
    }
  });

// ---------------------------------------------------------------------------
// Atualização cadastral (CPF e origem) pela equipe
// ---------------------------------------------------------------------------

const atualizarCadastroSchema = z.object({
  clienteId: z.string().trim().min(1).max(60),
  cpf: z.string().trim().max(20).optional().or(z.literal("")),
  origemAquisicaoId: z.string().trim().max(60).optional().nullable(),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Informe um e-mail válido.")
    .max(200)
    .optional()
    .or(z.literal("")),
});

/**
 * Completa o cadastro de um cliente (principalmente clientes antigos sem CPF).
 * - Barbeiro: só pode INFORMAR CPF de quem ainda não tem.
 * - Administrador: pode também corrigir um CPF já informado.
 * - E-mail: a equipe só pode INFORMAR o e-mail de quem ainda não tem (cliente
 *   criado pelo agendamento sem conta), após conferir a identidade
 *   pessoalmente. O e-mail não dá acesso sozinho: o cliente ativa a conta por
 *   "Esqueci minha senha", comprovando a posse do e-mail. E-mail já
 *   existente nunca é trocado por aqui.
 */
export const operacionalAtualizarCadastroCliente = createServerFn({
  method: "POST",
})
  .validator(atualizarCadastroSchema)
  .handler(async ({ data }) => {
    const usuario = await exigirOperacionalClientes();
    const prisma = await getPrisma();

    const cliente = await prisma.usuario.findFirst({
      where: { id: data.clienteId, papel: "CLIENTE" },
      select: {
        id: true,
        nome: true,
        email: true,
        cpfFinal: true,
        cpfHash: true,
        origemAquisicaoId: true,
      },
    });

    if (!cliente) {
      return { sucesso: false as const, mensagem: "Cliente não encontrado." };
    }

    const alteracoes: Record<string, unknown> = {};
    const antes: Record<string, string | null> = {};
    const depois: Record<string, string | null> = {};

    if (data.cpf) {
      const validacao = validarCpf(data.cpf);

      if (!validacao.valido) {
        return { sucesso: false as const, mensagem: validacao.mensagem };
      }

      if (cliente.cpfHash && usuario.papel !== "DONO") {
        return {
          sucesso: false as const,
          mensagem: "Este cliente já possui CPF. Somente o administrador pode corrigi-lo.",
        };
      }

      const { camposCpfParaArmazenar, hashCpf } = await import("../dados-pessoais.server");
      const cpfHash = hashCpf(validacao.cpf);

      if (cpfHash !== cliente.cpfHash) {
        const outro = await prisma.usuario.findUnique({ where: { cpfHash }, select: { id: true } });

        if (outro) {
          return { sucesso: false as const, mensagem: "Este CPF já está cadastrado em outra conta." };
        }

        Object.assign(alteracoes, camposCpfParaArmazenar(validacao.cpf));
        antes.cpf = mascararCpf(cliente.cpfFinal);
        depois.cpf = mascararCpf(validacao.cpf.slice(-4));
      }
    }

    if (data.email) {
      if (cliente.email) {
        return {
          sucesso: false as const,
          mensagem: "Este cliente já possui e-mail de acesso. Ele não é alterado por aqui.",
        };
      }

      const emailEmUso = await prisma.usuario.findFirst({
        where: { email: { equals: data.email, mode: "insensitive" } },
        select: { id: true },
      });

      if (emailEmUso) {
        return { sucesso: false as const, mensagem: "Este e-mail já está em uso por outra conta." };
      }

      alteracoes.email = data.email;
      antes.email = null;
      // Auditoria sem o e-mail completo.
      depois.email = `${data.email.slice(0, 2)}***@${data.email.split("@")[1] ?? ""}`;
    }

    if (data.origemAquisicaoId !== undefined && data.origemAquisicaoId !== cliente.origemAquisicaoId) {
      if (data.origemAquisicaoId) {
        const origem = await prisma.origemAquisicao.findUnique({
          where: { id: data.origemAquisicaoId },
          select: { id: true },
        });

        if (!origem) {
          return { sucesso: false as const, mensagem: "Origem de aquisição inválida." };
        }
      }

      alteracoes.origemAquisicaoId = data.origemAquisicaoId || null;
      antes.origemAquisicaoId = cliente.origemAquisicaoId;
      depois.origemAquisicaoId = data.origemAquisicaoId || null;
    }

    if (Object.keys(alteracoes).length === 0) {
      return { sucesso: true as const, mensagem: "Nenhuma alteração." };
    }

    const { registrarAuditoria } = await import("../auditoria.server");

    try {
      await prisma.$transaction(async (tx) => {
        await tx.usuario.update({ where: { id: cliente.id }, data: alteracoes });
        await registrarAuditoria(tx, {
          entidade: "Cliente",
          entidadeId: cliente.id,
          acao: "ATUALIZACAO_CADASTRAL",
          usuarioId: usuario.id,
          antes,
          depois,
        });
      });
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
        return {
          sucesso: false as const,
          mensagem: "Este CPF ou e-mail já está cadastrado em outra conta.",
        };
      }

      throw error;
    }

    return {
      sucesso: true as const,
      mensagem: alteracoes.email
        ? "E-mail cadastrado. Para ativar o acesso, o cliente deve usar “Esqueci minha senha” com este e-mail."
        : "Cadastro atualizado.",
    };
  });

// ---------------------------------------------------------------------------
// CPF completo (somente administrador, com auditoria)
// ---------------------------------------------------------------------------

export const adminRevelarCpfCliente = createServerFn({
  method: "POST",
})
  .validator(z.object({ clienteId: z.string().trim().min(1).max(60) }))
  .handler(async ({ data }) => {
    const usuario = await exigirDonoClientes();
    const prisma = await getPrisma();

    const cliente = await prisma.usuario.findFirst({
      where: { id: data.clienteId, papel: "CLIENTE" },
      select: { id: true, cpfCriptografado: true },
    });

    if (!cliente?.cpfCriptografado) {
      return { sucesso: false as const, mensagem: "Cliente sem CPF cadastrado." };
    }

    const { descriptografarCpf } = await import("../dados-pessoais.server");
    const { registrarAuditoria } = await import("../auditoria.server");
    const { formatarCpf } = await import("../cpf");

    await registrarAuditoria(prisma, {
      entidade: "Cliente",
      entidadeId: cliente.id,
      acao: "CPF_VISUALIZADO",
      usuarioId: usuario.id,
      observacao: "CPF completo exibido para finalidade fiscal.",
    });

    return { sucesso: true as const, cpf: formatarCpf(descriptografarCpf(cliente.cpfCriptografado)) };
  });

// ---------------------------------------------------------------------------
// Origens de aquisição (lista pública: somente nomes, sem dados pessoais)
// ---------------------------------------------------------------------------

export const listarOrigensAquisicaoAtivas = createServerFn({
  method: "GET",
}).handler(async () => {
  const prisma = await getPrisma();

  return prisma.origemAquisicao.findMany({
    where: { ativo: true },
    orderBy: [{ ordem: "asc" }, { nome: "asc" }],
    select: { id: true, nome: true },
  });
});
