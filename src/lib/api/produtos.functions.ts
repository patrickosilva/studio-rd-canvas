import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { calcularItensVenda } from "../financeiro-calculo";
import { obterLimitesConsultaUtc, validarPeriodoFinanceiro } from "../financeiro-periodo";

/*
 * Catálogo de produtos e registro de vendas.
 *
 * Segurança:
 * - preços e custos vêm SEMPRE do banco (o navegador envia só produto e quantidade);
 * - barbeiro só pode atribuir itens ao próprio perfil profissional;
 * - cancelamento/estorno somente pelo administrador, com motivo e auditoria;
 * - chave de idempotência impede registrar a mesma venda duas vezes.
 */

async function deps() {
  const [{ prisma }, permissoes, apuracao, auditoria] = await Promise.all([
    import("../prisma.server"),
    import("../permissoes.server"),
    import("../apuracao-financeira.server"),
    import("../auditoria.server"),
  ]);

  return { prisma, ...permissoes, ...apuracao, ...auditoria };
}

const centavos = z.number().int("Valor inválido.").min(0, "Valor inválido.").max(100_000_000);

// ---------------------------------------------------------------------------
// Catálogo
// ---------------------------------------------------------------------------

export const adminListarProdutos = createServerFn({ method: "GET" }).handler(async () => {
  const { prisma, exigirDono } = await deps();
  await exigirDono();

  return prisma.produto.findMany({
    orderBy: [{ ativo: "desc" }, { nome: "asc" }],
    select: {
      id: true,
      nome: true,
      descricao: true,
      precoCentavos: true,
      custoCentavos: true,
      ativo: true,
      _count: { select: { itensVenda: true } },
    },
  });
});

const salvarProdutoSchema = z.object({
  id: z.string().trim().max(60).optional(),
  nome: z.string().trim().min(2, "Informe o nome do produto.").max(120),
  descricao: z.string().trim().max(500).optional().or(z.literal("")),
  precoCentavos: centavos,
  custoCentavos: centavos.nullable(),
  ativo: z.boolean().default(true),
});

export const adminSalvarProduto = createServerFn({ method: "POST" })
  .validator(salvarProdutoSchema)
  .handler(async ({ data }) => {
    const { prisma, exigirDono, registrarAuditoria } = await deps();
    const usuario = await exigirDono();

    const duplicado = await prisma.produto.findFirst({
      where: {
        nome: { equals: data.nome, mode: "insensitive" },
        ...(data.id ? { NOT: { id: data.id } } : {}),
      },
      select: { id: true },
    });

    if (duplicado) {
      return { sucesso: false as const, mensagem: "Já existe um produto com esse nome." };
    }

    const dados = {
      nome: data.nome,
      descricao: data.descricao || null,
      precoCentavos: data.precoCentavos,
      custoCentavos: data.custoCentavos,
      ativo: data.ativo,
    };

    const produto = await prisma.$transaction(async (tx) => {
      const anterior = data.id
        ? await tx.produto.findUnique({ where: { id: data.id } })
        : null;

      if (data.id && !anterior) {
        return null;
      }

      // Alterar preço/custo não afeta vendas anteriores: cada item guarda o
      // preço e o custo do momento da venda.
      const salvo = data.id
        ? await tx.produto.update({ where: { id: data.id }, data: dados })
        : await tx.produto.create({ data: dados });

      await registrarAuditoria(tx, {
        entidade: "Produto",
        entidadeId: salvo.id,
        acao: data.id ? "ALTERACAO" : "CRIACAO",
        usuarioId: usuario.id,
        antes: anterior
          ? {
              nome: anterior.nome,
              precoCentavos: anterior.precoCentavos,
              custoCentavos: anterior.custoCentavos,
              ativo: anterior.ativo,
            }
          : null,
        depois: dados,
      });

      return salvo;
    });

    if (!produto) {
      return { sucesso: false as const, mensagem: "Produto não encontrado." };
    }

    return { sucesso: true as const, mensagem: "Produto salvo.", produto };
  });

// ---------------------------------------------------------------------------
// Venda
// ---------------------------------------------------------------------------

/** Dados para a tela de venda (admin e barbeiro). */
export const operacionalDadosVenda = createServerFn({ method: "GET" }).handler(async () => {
  const { prisma, exigirOperacional, obterProfissionalDoUsuario } = await deps();
  const usuario = await exigirOperacional();

  const [produtos, profissionais, meuPerfil] = await Promise.all([
    prisma.produto.findMany({
      where: { ativo: true },
      orderBy: { nome: "asc" },
      select: { id: true, nome: true, precoCentavos: true },
    }),
    prisma.profissional.findMany({
      where: { ativo: true },
      orderBy: { nome: "asc" },
      select: { id: true, nome: true },
    }),
    obterProfissionalDoUsuario(usuario.id),
  ]);

  return {
    produtos,
    // Barbeiro só vende em nome próprio; administrador escolhe o vendedor.
    profissionais:
      usuario.papel === "DONO"
        ? profissionais
        : profissionais.filter((profissional) => profissional.id === meuPerfil?.id),
    meuProfissionalId: meuPerfil?.ativo ? meuPerfil.id : null,
    podeEscolherVendedor: usuario.papel === "DONO",
  };
});

const FORMAS_VENDA = ["PIX", "DINHEIRO", "CARTAO_DEBITO", "CARTAO_CREDITO", "CORTESIA", "OUTRO"] as const;

const registrarVendaSchema = z.object({
  clienteId: z.string().trim().max(60).optional().or(z.literal("")),
  itens: z
    .array(
      z.object({
        produtoId: z.string().trim().min(1).max(60),
        quantidade: z.number().int().min(1, "Quantidade inválida.").max(999),
        profissionalId: z.string().trim().min(1, "Informe o vendedor.").max(60),
      }),
    )
    .min(1, "Adicione ao menos um produto.")
    .max(50),
  descontoCentavos: centavos.default(0),
  formaPagamento: z.enum(FORMAS_VENDA),
  observacao: z.string().trim().max(500).optional().or(z.literal("")),
  chaveIdempotencia: z.string().trim().min(8).max(100),
});

export const operacionalRegistrarVenda = createServerFn({ method: "POST" })
  .validator(registrarVendaSchema)
  .handler(async ({ data }) => {
    const { prisma, exigirOperacional, obterProfissionalDoUsuario, apurarVendaProduto, registrarAuditoria } =
      await deps();
    const usuario = await exigirOperacional();

    const repetida = await prisma.vendaProduto.findUnique({
      where: { chaveIdempotencia: data.chaveIdempotencia },
      select: { id: true, totalCentavos: true },
    });

    if (repetida) {
      return { sucesso: true as const, mensagem: "Venda já registrada.", vendaId: repetida.id };
    }

    if (usuario.papel !== "DONO") {
      const meuPerfil = await obterProfissionalDoUsuario(usuario.id);

      if (!meuPerfil?.ativo) {
        return { sucesso: false as const, mensagem: "Seu perfil profissional não está ativo." };
      }

      if (data.itens.some((item) => item.profissionalId !== meuPerfil.id)) {
        return { sucesso: false as const, mensagem: "Você só pode registrar vendas em seu nome." };
      }
    }

    const idsProdutos = [...new Set(data.itens.map((item) => item.produtoId))];
    const idsProfissionais = [...new Set(data.itens.map((item) => item.profissionalId))];

    const [produtos, profissionais, cliente] = await Promise.all([
      prisma.produto.findMany({
        where: { id: { in: idsProdutos }, ativo: true },
        select: { id: true, nome: true, precoCentavos: true, custoCentavos: true },
      }),
      prisma.profissional.findMany({
        where: { id: { in: idsProfissionais }, ativo: true },
        select: { id: true },
      }),
      data.clienteId
        ? prisma.usuario.findFirst({
            where: { id: data.clienteId, papel: "CLIENTE" },
            select: { id: true },
          })
        : Promise.resolve(null),
    ]);

    if (produtos.length !== idsProdutos.length) {
      return { sucesso: false as const, mensagem: "Algum produto não existe ou está inativo." };
    }

    if (profissionais.length !== idsProfissionais.length) {
      return { sucesso: false as const, mensagem: "Algum vendedor não existe ou está inativo." };
    }

    if (data.clienteId && !cliente) {
      return { sucesso: false as const, mensagem: "Cliente não encontrado." };
    }

    const produtoPorId = new Map(produtos.map((produto) => [produto.id, produto]));

    const subtotalPrevio = data.itens.reduce(
      (soma, item) => soma + item.quantidade * produtoPorId.get(item.produtoId)!.precoCentavos,
      0,
    );

    // Cortesia = desconto integral explícito (receita zero, registro preservado).
    const desconto = data.formaPagamento === "CORTESIA" ? subtotalPrevio : data.descontoCentavos;

    if (desconto > subtotalPrevio) {
      return { sucesso: false as const, mensagem: "O desconto não pode ser maior que o subtotal." };
    }

    const calculo = calcularItensVenda(
      data.itens.map((item) => ({
        quantidade: item.quantidade,
        precoUnitarioCentavos: produtoPorId.get(item.produtoId)!.precoCentavos,
      })),
      desconto,
    );

    try {
      const venda = await prisma.$transaction(async (tx) => {
        const criada = await tx.vendaProduto.create({
          data: {
            clienteId: cliente?.id ?? null,
            registradoPorUsuarioId: usuario.id,
            formaPagamento: data.formaPagamento,
            subtotalCentavos: calculo.subtotalCentavos,
            descontoCentavos: desconto,
            totalCentavos: calculo.totalCentavos,
            vendidoEm: new Date(),
            observacao: data.observacao || null,
            chaveIdempotencia: data.chaveIdempotencia,
            itens: {
              create: data.itens.map((item, indice) => {
                const produto = produtoPorId.get(item.produtoId)!;

                return {
                  produtoId: produto.id,
                  profissionalId: item.profissionalId,
                  nomeProduto: produto.nome,
                  custoUnitarioCentavos: produto.custoCentavos,
                  ...calculo.itens[indice],
                };
              }),
            },
          },
          select: { id: true, totalCentavos: true },
        });

        await apurarVendaProduto(tx, { vendaId: criada.id, usuarioId: usuario.id });

        await registrarAuditoria(tx, {
          entidade: "VendaProduto",
          entidadeId: criada.id,
          acao: "REGISTRO",
          usuarioId: usuario.id,
          depois: {
            totalCentavos: calculo.totalCentavos,
            descontoCentavos: desconto,
            itens: data.itens.length,
          },
        });

        return criada;
      });

      return { sucesso: true as const, mensagem: "Venda registrada.", vendaId: venda.id };
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
        return { sucesso: true as const, mensagem: "Venda já registrada.", vendaId: null };
      }

      throw error;
    }
  });

const periodoSchema = z
  .object({
    dataInicial: z.string().trim(),
    dataFinal: z.string().trim(),
  })
  .superRefine((valor, contexto) => {
    const validacao = validarPeriodoFinanceiro(valor.dataInicial, valor.dataFinal);

    if (!validacao.valido) {
      contexto.addIssue({ code: z.ZodIssueCode.custom, message: validacao.mensagem });
    }
  });

/**
 * Vendas do período. Administrador: todas, com custos. Barbeiro: somente
 * vendas que registrou ou em que é vendedor, sem custos nem comissões.
 */
export const operacionalListarVendas = createServerFn({ method: "GET" })
  .validator(periodoSchema)
  .handler(async ({ data }) => {
    const { prisma, exigirOperacional, obterProfissionalDoUsuario } = await deps();
    const usuario = await exigirOperacional();
    const { inicio, fimExclusivo } = obterLimitesConsultaUtc(data);
    const ehDono = usuario.papel === "DONO";
    const meuPerfil = ehDono ? null : await obterProfissionalDoUsuario(usuario.id);

    const vendas = await prisma.vendaProduto.findMany({
      where: {
        vendidoEm: { gte: inicio, lt: fimExclusivo },
        ...(ehDono
          ? {}
          : {
              OR: [
                { registradoPorUsuarioId: usuario.id },
                ...(meuPerfil ? [{ itens: { some: { profissionalId: meuPerfil.id } } }] : []),
              ],
            }),
      },
      orderBy: { vendidoEm: "desc" },
      take: 500,
      select: {
        id: true,
        status: true,
        formaPagamento: true,
        subtotalCentavos: true,
        descontoCentavos: true,
        totalCentavos: true,
        vendidoEm: true,
        observacao: true,
        motivoCancelamento: true,
        cliente: { select: { nome: true } },
        itens: {
          select: {
            id: true,
            nomeProduto: true,
            quantidade: true,
            precoUnitarioCentavos: true,
            subtotalCentavos: true,
            descontoCentavos: true,
            totalCentavos: true,
            custoUnitarioCentavos: true,
            profissionalId: true,
            profissional: { select: { nome: true } },
          },
        },
      },
    });

    return vendas.map((venda) => {
      // Barbeiro vê somente os próprios itens: numa venda com vários
      // vendedores (registrada pelo administrador), os itens e valores dos
      // demais profissionais não são expostos e os totais são refeitos.
      const itensVisiveis = ehDono
        ? venda.itens
        : venda.itens.filter((item) => item.profissionalId === meuPerfil?.id);
      const parcial = itensVisiveis.length !== venda.itens.length;

      return {
        ...venda,
        ...(parcial
          ? {
              subtotalCentavos: itensVisiveis.reduce((s, item) => s + item.subtotalCentavos, 0),
              descontoCentavos: itensVisiveis.reduce((s, item) => s + item.descontoCentavos, 0),
              totalCentavos: itensVisiveis.reduce((s, item) => s + item.totalCentavos, 0),
            }
          : {}),
        itens: itensVisiveis.map(({ profissionalId: _profissionalId, subtotalCentavos: _s, descontoCentavos: _d, ...item }) => ({
          ...item,
          custoUnitarioCentavos: ehDono ? item.custoUnitarioCentavos : null,
        })),
        podeCancelar: ehDono && venda.status === "CONCLUIDA",
      };
    });
  });

const cancelarVendaSchema = z.object({
  vendaId: z.string().trim().min(1).max(60),
  tipo: z.enum(["CANCELADA", "ESTORNADA"]),
  motivo: z.string().trim().min(5, "Descreva o motivo (mínimo 5 caracteres).").max(500),
});

/** Cancelamento (não houve venda) ou estorno (valor devolvido ao cliente). */
export const adminCancelarVenda = createServerFn({ method: "POST" })
  .validator(cancelarVendaSchema)
  .handler(async ({ data }) => {
    const { prisma, exigirDono, estornarApuracoesVenda, registrarAuditoria } = await deps();
    const usuario = await exigirDono();

    const resultado = await prisma.$transaction(async (tx) => {
      const { count } = await tx.vendaProduto.updateMany({
        where: { id: data.vendaId, status: "CONCLUIDA" },
        data: {
          status: data.tipo,
          canceladoEm: new Date(),
          canceladoPorUsuarioId: usuario.id,
          motivoCancelamento: data.motivo,
        },
      });

      if (count !== 1) {
        return false;
      }

      await estornarApuracoesVenda(tx, {
        vendaId: data.vendaId,
        motivo: `${data.tipo === "CANCELADA" ? "Venda cancelada" : "Venda estornada"}: ${data.motivo}`,
      });

      await registrarAuditoria(tx, {
        entidade: "VendaProduto",
        entidadeId: data.vendaId,
        acao: data.tipo === "CANCELADA" ? "CANCELAMENTO" : "ESTORNO",
        usuarioId: usuario.id,
        antes: { status: "CONCLUIDA" },
        depois: { status: data.tipo },
        observacao: data.motivo,
      });

      return true;
    });

    if (!resultado) {
      return { sucesso: false as const, mensagem: "Venda não encontrada ou já cancelada." };
    }

    return {
      sucesso: true as const,
      mensagem:
        "Venda atualizada. Comissões e participações foram estornadas (valores já pagos ficam a compensar).",
    };
  });
