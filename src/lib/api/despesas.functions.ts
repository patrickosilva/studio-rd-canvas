import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import {
  dataIsoValida,
  inicioDoDiaSaoPauloUtc,
  obterLimitesConsultaUtc,
  validarPeriodoFinanceiro,
} from "../financeiro-periodo";

/*
 * Custos, despesas e investimentos em aquisição de clientes (CAC).
 * Somente administrador. Despesas nunca são apagadas: são canceladas com motivo.
 */

async function deps() {
  const [{ prisma }, permissoes, auditoria] = await Promise.all([
    import("../prisma.server"),
    import("../permissoes.server"),
    import("../auditoria.server"),
  ]);

  return { prisma, ...permissoes, ...auditoria };
}

const TIPOS_CATEGORIA = [
  "AQUISICAO_CLIENTES",
  "CUSTO_VARIAVEL",
  "TAXA_TRANSACAO",
  "TRIBUTO",
  "DESPESA_OPERACIONAL",
  "OUTRO",
] as const;

const periodoSchema = z
  .object({ dataInicial: z.string().trim(), dataFinal: z.string().trim() })
  .superRefine((v, ctx) => {
    const validacao = validarPeriodoFinanceiro(v.dataInicial, v.dataFinal);

    if (!validacao.valido) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: validacao.mensagem });
    }
  });

export const adminListarDespesas = createServerFn({ method: "GET" })
  .validator(periodoSchema)
  .handler(async ({ data }) => {
    const { prisma, exigirDono } = await deps();
    await exigirDono();

    const { inicio, fimExclusivo } = obterLimitesConsultaUtc(data);

    const [despesas, categorias, origens] = await Promise.all([
      prisma.despesaFinanceira.findMany({
        where: { competenciaEm: { gte: inicio, lt: fimExclusivo } },
        orderBy: { competenciaEm: "desc" },
        take: 1000,
        select: {
          id: true,
          descricao: true,
          valorCentavos: true,
          pagoEm: true,
          competenciaEm: true,
          campanha: true,
          observacao: true,
          status: true,
          motivoCancelamento: true,
          categoria: { select: { id: true, nome: true, tipo: true } },
          origemAquisicao: { select: { id: true, nome: true } },
          cliente: { select: { id: true, nome: true } },
        },
      }),
      prisma.categoriaDespesa.findMany({
        orderBy: [{ ativo: "desc" }, { nome: "asc" }],
        select: { id: true, nome: true, tipo: true, ativo: true },
      }),
      prisma.origemAquisicao.findMany({
        orderBy: [{ ativo: "desc" }, { ordem: "asc" }, { nome: "asc" }],
        select: { id: true, nome: true, ativo: true, ordem: true, _count: { select: { clientes: true } } },
      }),
    ]);

    return { despesas, categorias, origens };
  });

const dataSchema = z
  .string()
  .trim()
  .refine((v) => dataIsoValida(v), "Data inválida.");

const salvarDespesaSchema = z.object({
  descricao: z.string().trim().min(2, "Descreva a despesa.").max(200),
  valorCentavos: z.number().int().min(1, "Informe um valor maior que zero.").max(100_000_000),
  pagoEm: dataSchema,
  competenciaEm: dataSchema,
  categoriaId: z.string().trim().min(1, "Escolha a categoria.").max(60),
  origemAquisicaoId: z.string().trim().max(60).optional().or(z.literal("")),
  campanha: z.string().trim().max(120).optional().or(z.literal("")),
  clienteId: z.string().trim().max(60).optional().or(z.literal("")),
  observacao: z.string().trim().max(500).optional().or(z.literal("")),
});

export const adminRegistrarDespesa = createServerFn({ method: "POST" })
  .validator(salvarDespesaSchema)
  .handler(async ({ data }) => {
    const { prisma, exigirDono, registrarAuditoria } = await deps();
    const usuario = await exigirDono();

    const [categoria, origem, cliente] = await Promise.all([
      prisma.categoriaDespesa.findFirst({
        where: { id: data.categoriaId, ativo: true },
        select: { id: true, tipo: true, nome: true },
      }),
      data.origemAquisicaoId
        ? prisma.origemAquisicao.findUnique({ where: { id: data.origemAquisicaoId }, select: { id: true } })
        : Promise.resolve(null),
      data.clienteId
        ? prisma.usuario.findFirst({ where: { id: data.clienteId, papel: "CLIENTE" }, select: { id: true } })
        : Promise.resolve(null),
    ]);

    if (!categoria) {
      return { sucesso: false as const, mensagem: "Categoria inválida ou inativa." };
    }

    if (data.origemAquisicaoId && !origem) {
      return { sucesso: false as const, mensagem: "Canal de aquisição inválido." };
    }

    if (data.clienteId && !cliente) {
      return { sucesso: false as const, mensagem: "Cliente não encontrado." };
    }

    // Custo atribuído a um cliente só faz sentido para custos variáveis diretos;
    // canal/campanha só para aquisição. Evita a mesma despesa contar em dois indicadores.
    const ehAquisicao = categoria.tipo === "AQUISICAO_CLIENTES";
    const ehCustoDireto = ["CUSTO_VARIAVEL", "TAXA_TRANSACAO", "TRIBUTO"].includes(categoria.tipo);

    if (cliente && !ehCustoDireto) {
      return {
        sucesso: false as const,
        mensagem: "Somente custos variáveis, taxas ou tributos podem ser atribuídos a um cliente.",
      };
    }

    const despesa = await prisma.$transaction(async (tx) => {
      const criada = await tx.despesaFinanceira.create({
        data: {
          descricao: data.descricao,
          valorCentavos: data.valorCentavos,
          pagoEm: inicioDoDiaSaoPauloUtc(data.pagoEm),
          competenciaEm: inicioDoDiaSaoPauloUtc(data.competenciaEm),
          categoriaId: categoria.id,
          origemAquisicaoId: ehAquisicao ? (origem?.id ?? null) : null,
          campanha: ehAquisicao ? data.campanha || null : null,
          clienteId: ehCustoDireto ? (cliente?.id ?? null) : null,
          observacao: data.observacao || null,
          registradoPorUsuarioId: usuario.id,
        },
        select: { id: true },
      });

      await registrarAuditoria(tx, {
        entidade: "DespesaFinanceira",
        entidadeId: criada.id,
        acao: "REGISTRO",
        usuarioId: usuario.id,
        depois: {
          descricao: data.descricao,
          valorCentavos: data.valorCentavos,
          categoria: categoria.nome,
          competencia: data.competenciaEm,
        },
      });

      return criada;
    });

    return { sucesso: true as const, mensagem: "Despesa registrada.", id: despesa.id };
  });

export const adminCancelarDespesa = createServerFn({ method: "POST" })
  .validator(
    z.object({
      despesaId: z.string().trim().min(1).max(60),
      motivo: z.string().trim().min(5, "Descreva o motivo (mínimo 5 caracteres).").max(300),
    }),
  )
  .handler(async ({ data }) => {
    const { prisma, exigirDono, registrarAuditoria } = await deps();
    const usuario = await exigirDono();

    const ok = await prisma.$transaction(async (tx) => {
      const { count } = await tx.despesaFinanceira.updateMany({
        where: { id: data.despesaId, status: "ATIVA" },
        data: {
          status: "CANCELADA",
          canceladoEm: new Date(),
          canceladoPorUsuarioId: usuario.id,
          motivoCancelamento: data.motivo,
        },
      });

      if (count === 1) {
        await registrarAuditoria(tx, {
          entidade: "DespesaFinanceira",
          entidadeId: data.despesaId,
          acao: "CANCELAMENTO",
          usuarioId: usuario.id,
          observacao: data.motivo,
        });
      }

      return count === 1;
    });

    return ok
      ? { sucesso: true as const, mensagem: "Despesa cancelada." }
      : { sucesso: false as const, mensagem: "Despesa não encontrada ou já cancelada." };
  });

export const adminSalvarCategoriaDespesa = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: z.string().trim().max(60).optional(),
      nome: z.string().trim().min(2).max(80),
      tipo: z.enum(TIPOS_CATEGORIA),
      ativo: z.boolean().default(true),
    }),
  )
  .handler(async ({ data }) => {
    const { prisma, exigirDono, registrarAuditoria } = await deps();
    const usuario = await exigirDono();

    const duplicada = await prisma.categoriaDespesa.findFirst({
      where: { nome: { equals: data.nome, mode: "insensitive" }, ...(data.id ? { NOT: { id: data.id } } : {}) },
      select: { id: true },
    });

    if (duplicada) {
      return { sucesso: false as const, mensagem: "Já existe uma categoria com esse nome." };
    }

    if (data.id) {
      const usada = await prisma.despesaFinanceira.count({ where: { categoriaId: data.id } });
      const atual = await prisma.categoriaDespesa.findUnique({ where: { id: data.id }, select: { tipo: true } });

      if (!atual) {
        return { sucesso: false as const, mensagem: "Categoria não encontrada." };
      }

      // Mudar o tipo de uma categoria já usada reclassificaria despesas antigas.
      if (usada > 0 && atual.tipo !== data.tipo) {
        return {
          sucesso: false as const,
          mensagem: "Esta categoria já possui despesas. Crie outra categoria em vez de mudar o tipo.",
        };
      }
    }

    await prisma.$transaction(async (tx) => {
      const dados = { nome: data.nome, tipo: data.tipo, ativo: data.ativo };
      const salva = data.id
        ? await tx.categoriaDespesa.update({ where: { id: data.id }, data: dados })
        : await tx.categoriaDespesa.create({ data: dados });

      await registrarAuditoria(tx, {
        entidade: "CategoriaDespesa",
        entidadeId: salva.id,
        acao: data.id ? "ALTERACAO" : "CRIACAO",
        usuarioId: usuario.id,
        depois: dados,
      });
    });

    return { sucesso: true as const, mensagem: "Categoria salva." };
  });

export const adminSalvarOrigemAquisicao = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: z.string().trim().max(60).optional(),
      nome: z.string().trim().min(2).max(60),
      ativo: z.boolean().default(true),
      ordem: z.number().int().min(0).max(9999).default(100),
    }),
  )
  .handler(async ({ data }) => {
    const { prisma, exigirDono, registrarAuditoria } = await deps();
    const usuario = await exigirDono();

    const duplicada = await prisma.origemAquisicao.findFirst({
      where: { nome: { equals: data.nome, mode: "insensitive" }, ...(data.id ? { NOT: { id: data.id } } : {}) },
      select: { id: true },
    });

    if (duplicada) {
      return { sucesso: false as const, mensagem: "Já existe um canal com esse nome." };
    }

    await prisma.$transaction(async (tx) => {
      const dados = { nome: data.nome, ativo: data.ativo, ordem: data.ordem };
      const salva = data.id
        ? await tx.origemAquisicao.update({ where: { id: data.id }, data: dados })
        : await tx.origemAquisicao.create({ data: dados });

      await registrarAuditoria(tx, {
        entidade: "OrigemAquisicao",
        entidadeId: salva.id,
        acao: data.id ? "ALTERACAO" : "CRIACAO",
        usuarioId: usuario.id,
        depois: dados,
      });
    });

    return { sucesso: true as const, mensagem: "Canal salvo." };
  });
