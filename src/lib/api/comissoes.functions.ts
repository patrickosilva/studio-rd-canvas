import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { BPS_TOTAL, formatarBps, validarRegraDistribuicao } from "../financeiro-calculo";
import {
  obterLimitesConsultaUtc,
  somarDias,
  inicioDoDiaSaoPauloUtc,
  validarPeriodoFinanceiro,
} from "../financeiro-periodo";

/*
 * Comissões, distribuição financeira, apurações e repasses.
 * Todas as operações exigem o perfil DONO (administrador) no servidor.
 * Regras são versionadas: nunca editadas, sempre encerradas e recriadas.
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

const ENTIDADES_AUDITADAS = [
  "RegraComissao",
  "RegraDistribuicao",
  "BeneficiarioFinanceiro",
  "ServicoCusto",
  "PagamentoRepasse",
  "ApuracaoFinanceira",
];

const tipoItemSchema = z.enum(["SERVICO", "PRODUTO"]);
const bpsSchema = z
  .number()
  .int("Percentual inválido.")
  .min(0, "O percentual não pode ser negativo.")
  .max(BPS_TOTAL, "O percentual não pode passar de 100%.");

function chaveRegraComissao(profissionalId: string, tipoItem: string, itemId?: string | null) {
  return `${profissionalId}:${tipoItem}:${itemId || "PADRAO"}`;
}

// ---------------------------------------------------------------------------
// Configuração (leitura)
// ---------------------------------------------------------------------------

export const adminObterConfiguracaoFinanceira = createServerFn({ method: "GET" }).handler(
  async () => {
    const { prisma, exigirDono } = await deps();
    await exigirDono();

    const [
      profissionais,
      servicos,
      produtos,
      regrasComissao,
      beneficiarios,
      regrasDistribuicao,
      pendencias,
      auditoria,
      semApuracao,
    ] = await Promise.all([
      prisma.profissional.findMany({
        orderBy: [{ ativo: "desc" }, { nome: "asc" }],
        select: { id: true, nome: true, ativo: true, usuario: { select: { papel: true } } },
      }),
      prisma.servico.findMany({
        where: { ativo: true },
        orderBy: { nome: "asc" },
        select: { id: true, nome: true, precoCentavos: true, custoVariavelCentavos: true },
      }),
      prisma.produto.findMany({
        where: { ativo: true },
        orderBy: { nome: "asc" },
        select: { id: true, nome: true, precoCentavos: true, custoCentavos: true },
      }),
      prisma.regraComissao.findMany({
        where: { chaveAtiva: { not: null } },
        select: {
          id: true,
          profissionalId: true,
          tipoItem: true,
          servicoId: true,
          produtoId: true,
          percentualBps: true,
          vigenteDesde: true,
        },
      }),
      prisma.beneficiarioFinanceiro.findMany({
        orderBy: [{ ativo: "desc" }, { nome: "asc" }],
        select: { id: true, nome: true, tipo: true, ativo: true },
      }),
      prisma.regraDistribuicao.findMany({
        where: { chaveAtiva: { not: null } },
        select: {
          id: true,
          tipoItem: true,
          versao: true,
          vigenteDesde: true,
          observacao: true,
          beneficiarioRestante: { select: { id: true, nome: true, tipo: true } },
          parcelas: {
            orderBy: { percentualBps: "desc" },
            select: {
              percentualBps: true,
              beneficiario: { select: { id: true, nome: true, tipo: true } },
            },
          },
        },
      }),
      prisma.apuracaoFinanceira.count({
        where: { status: "PENDENTE_CONFIGURACAO", chaveAtiva: { not: null } },
      }),
      prisma.registroAuditoria.findMany({
        where: { entidade: { in: ENTIDADES_AUDITADAS } },
        orderBy: { criadoEm: "desc" },
        take: 40,
        select: {
          id: true,
          entidade: true,
          acao: true,
          antes: true,
          depois: true,
          observacao: true,
          criadoEm: true,
          usuarioId: true,
        },
      }),
      // Atendimentos concluídos antes desta versão: sem apuração e sem
      // comissão retroativa (informativo).
      prisma.agendamento.count({
        where: { status: "CONCLUIDO", apuracoes: { none: {} } },
      }),
    ]);

    const idsUsuarios = [...new Set(auditoria.map((a) => a.usuarioId).filter(Boolean))] as string[];
    const usuarios = idsUsuarios.length
      ? await prisma.usuario.findMany({
          where: { id: { in: idsUsuarios } },
          select: { id: true, nome: true },
        })
      : [];
    const nomeUsuario = new Map(usuarios.map((u) => [u.id, u.nome]));

    return {
      profissionais: profissionais.map((p) => ({
        id: p.id,
        nome: p.nome,
        ativo: p.ativo,
        ehAdministrador: p.usuario?.papel === "DONO",
      })),
      servicos,
      produtos,
      regrasComissao,
      beneficiarios,
      regrasDistribuicao,
      pendencias,
      atendimentosSemApuracao: semApuracao,
      auditoria: auditoria.map((a) => ({
        ...a,
        usuarioNome: a.usuarioId ? (nomeUsuario.get(a.usuarioId) ?? "—") : "Sistema",
      })),
    };
  },
);

// ---------------------------------------------------------------------------
// Regras de comissão
// ---------------------------------------------------------------------------

const salvarRegraComissaoSchema = z
  .object({
    profissionalId: z.string().trim().min(1).max(60),
    tipoItem: tipoItemSchema,
    servicoId: z.string().trim().max(60).optional().nullable(),
    produtoId: z.string().trim().max(60).optional().nullable(),
    // null = remover a regra (padrão ou específica).
    percentualBps: bpsSchema.nullable(),
  })
  .refine((v) => !(v.servicoId && v.produtoId), "Informe apenas um item.")
  .refine((v) => (v.tipoItem === "SERVICO" ? !v.produtoId : !v.servicoId), "Item incompatível com o tipo.");

export const adminSalvarRegraComissao = createServerFn({ method: "POST" })
  .validator(salvarRegraComissaoSchema)
  .handler(async ({ data }) => {
    const { prisma, exigirDono, registrarAuditoria } = await deps();
    const usuario = await exigirDono();

    const itemId = data.tipoItem === "SERVICO" ? data.servicoId : data.produtoId;

    const [profissional, item] = await Promise.all([
      prisma.profissional.findUnique({ where: { id: data.profissionalId }, select: { id: true, nome: true } }),
      itemId
        ? data.tipoItem === "SERVICO"
          ? prisma.servico.findUnique({ where: { id: itemId }, select: { id: true, nome: true } })
          : prisma.produto.findUnique({ where: { id: itemId }, select: { id: true, nome: true } })
        : Promise.resolve(null),
    ]);

    if (!profissional) {
      return { sucesso: false as const, mensagem: "Profissional não encontrado." };
    }

    if (itemId && !item) {
      return { sucesso: false as const, mensagem: "Serviço ou produto não encontrado." };
    }

    if (data.percentualBps !== null) {
      const distribuicao = await prisma.regraDistribuicao.findFirst({
        where: { tipoItem: data.tipoItem, chaveAtiva: { not: null } },
        select: { parcelas: { select: { percentualBps: true } } },
      });

      const parcelas = distribuicao?.parcelas.reduce((s, p) => s + p.percentualBps, 0) ?? 0;

      if (data.percentualBps + parcelas > BPS_TOTAL) {
        return {
          sucesso: false as const,
          mensagem: `Com ${formatarBps(data.percentualBps)} de comissão, a soma com as parcelas fixas da distribuição (${formatarBps(
            parcelas,
          )}) passaria de 100%. Máximo permitido: ${formatarBps(BPS_TOTAL - parcelas)}.`,
        };
      }
    }

    const chave = chaveRegraComissao(profissional.id, data.tipoItem, itemId);
    const descricao = `${profissional.nome} · ${data.tipoItem === "SERVICO" ? "Serviços" : "Produtos"} · ${
      item ? item.nome : "Padrão"
    }`;

    try {
      const resultado = await prisma.$transaction(async (tx) => {
        const atual = await tx.regraComissao.findUnique({
          where: { chaveAtiva: chave },
          select: { id: true, percentualBps: true },
        });

        if ((atual?.percentualBps ?? null) === data.percentualBps) {
          return "SEM_ALTERACAO" as const;
        }

        const agora = new Date();

        if (atual) {
          await tx.regraComissao.update({
            where: { id: atual.id },
            data: { vigenteAte: agora, chaveAtiva: null, encerradoPorUsuarioId: usuario.id },
          });
        }

        if (data.percentualBps !== null) {
          await tx.regraComissao.create({
            data: {
              profissionalId: profissional.id,
              tipoItem: data.tipoItem,
              servicoId: data.tipoItem === "SERVICO" ? (itemId ?? null) : null,
              produtoId: data.tipoItem === "PRODUTO" ? (itemId ?? null) : null,
              percentualBps: data.percentualBps,
              vigenteDesde: agora,
              chaveAtiva: chave,
              criadoPorUsuarioId: usuario.id,
            },
          });
        }

        await registrarAuditoria(tx, {
          entidade: "RegraComissao",
          entidadeId: chave,
          acao: data.percentualBps === null ? "REMOCAO" : atual ? "ALTERACAO" : "CRIACAO",
          usuarioId: usuario.id,
          antes: atual ? { regra: descricao, percentual: formatarBps(atual.percentualBps) } : null,
          depois:
            data.percentualBps === null
              ? null
              : { regra: descricao, percentual: formatarBps(data.percentualBps) },
        });

        return "SALVO" as const;
      });

      return {
        sucesso: true as const,
        mensagem:
          resultado === "SEM_ALTERACAO"
            ? "Nenhuma alteração."
            : "Regra salva. Vale para transações efetivadas a partir de agora; as anteriores não mudam.",
      };
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
        return { sucesso: false as const, mensagem: "A regra foi alterada ao mesmo tempo por outra pessoa. Recarregue." };
      }

      throw error;
    }
  });

// ---------------------------------------------------------------------------
// Beneficiários
// ---------------------------------------------------------------------------

const salvarBeneficiarioSchema = z.object({
  id: z.string().trim().max(60).optional(),
  nome: z.string().trim().min(2, "Informe o nome.").max(100),
  tipo: z.enum(["BARBEARIA", "PROPRIETARIO", "ADMINISTRADOR", "SOCIO", "OUTRO"]),
  ativo: z.boolean().default(true),
});

export const adminSalvarBeneficiario = createServerFn({ method: "POST" })
  .validator(salvarBeneficiarioSchema)
  .handler(async ({ data }) => {
    const { prisma, exigirDono, registrarAuditoria } = await deps();
    const usuario = await exigirDono();

    if (data.id && !data.ativo) {
      const emUso = await prisma.regraDistribuicao.count({
        where: {
          chaveAtiva: { not: null },
          OR: [
            { beneficiarioRestanteId: data.id },
            { parcelas: { some: { beneficiarioId: data.id } } },
          ],
        },
      });

      if (emUso > 0) {
        return {
          sucesso: false as const,
          mensagem: "Este beneficiário está em uma regra de distribuição vigente. Retire-o da regra antes de desativar.",
        };
      }
    }

    const salvo = await prisma.$transaction(async (tx) => {
      const anterior = data.id
        ? await tx.beneficiarioFinanceiro.findUnique({ where: { id: data.id } })
        : null;

      if (data.id && !anterior) {
        return null;
      }

      const dados = { nome: data.nome, tipo: data.tipo, ativo: data.ativo };
      const registro = data.id
        ? await tx.beneficiarioFinanceiro.update({ where: { id: data.id }, data: dados })
        : await tx.beneficiarioFinanceiro.create({ data: dados });

      await registrarAuditoria(tx, {
        entidade: "BeneficiarioFinanceiro",
        entidadeId: registro.id,
        acao: data.id ? "ALTERACAO" : "CRIACAO",
        usuarioId: usuario.id,
        antes: anterior ? { nome: anterior.nome, tipo: anterior.tipo, ativo: anterior.ativo } : null,
        depois: dados,
      });

      return registro;
    });

    if (!salvo) {
      return { sucesso: false as const, mensagem: "Beneficiário não encontrado." };
    }

    return { sucesso: true as const, mensagem: "Beneficiário salvo." };
  });

// ---------------------------------------------------------------------------
// Regras de distribuição
// ---------------------------------------------------------------------------

const salvarRegraDistribuicaoSchema = z.object({
  tipoItem: tipoItemSchema,
  parcelas: z
    .array(z.object({ beneficiarioId: z.string().trim().min(1).max(60), percentualBps: bpsSchema }))
    .max(20),
  beneficiarioRestanteId: z.string().trim().min(1, "Defina quem recebe o valor restante.").max(60),
  observacao: z.string().trim().max(300).optional().or(z.literal("")),
});

export const adminSalvarRegraDistribuicao = createServerFn({ method: "POST" })
  .validator(salvarRegraDistribuicaoSchema)
  .handler(async ({ data }) => {
    const { prisma, exigirDono, registrarAuditoria } = await deps();
    const usuario = await exigirDono();

    const parcelas = data.parcelas.filter((p) => p.percentualBps > 0);
    const validacao = validarRegraDistribuicao(parcelas, data.beneficiarioRestanteId);

    if (!validacao.valida) {
      return { sucesso: false as const, mensagem: validacao.erros.join(" ") };
    }

    if (parcelas.some((p) => p.beneficiarioId === data.beneficiarioRestanteId)) {
      return {
        sucesso: false as const,
        mensagem: "Quem recebe o restante não pode ter também uma parcela fixa.",
      };
    }

    const ids = [...new Set([...parcelas.map((p) => p.beneficiarioId), data.beneficiarioRestanteId])];
    const beneficiarios = await prisma.beneficiarioFinanceiro.findMany({
      where: { id: { in: ids }, ativo: true },
      select: { id: true, nome: true },
    });

    if (beneficiarios.length !== ids.length) {
      return { sucesso: false as const, mensagem: "Algum beneficiário não existe ou está inativo." };
    }

    // A regra precisa comportar a maior comissão vigente de cada profissional ativo.
    const comissoes = await prisma.regraComissao.findMany({
      where: { chaveAtiva: { not: null }, tipoItem: data.tipoItem, profissional: { ativo: true } },
      select: { percentualBps: true, profissional: { select: { nome: true } } },
    });

    const excedentes = comissoes.filter(
      (c) => c.percentualBps + validacao.percentualParcelasBps > BPS_TOTAL,
    );

    if (excedentes.length > 0) {
      const nomes = [...new Set(excedentes.map((c) => `${c.profissional.nome} (${formatarBps(c.percentualBps)})`))];

      return {
        sucesso: false as const,
        mensagem: `As parcelas somam ${formatarBps(validacao.percentualParcelasBps)} e não comportam a comissão de: ${nomes.join(
          ", ",
        )}. Máximo de parcelas fixas possível: ${formatarBps(
          BPS_TOTAL - Math.max(...comissoes.map((c) => c.percentualBps)),
        )}.`,
      };
    }

    const nomes = new Map(beneficiarios.map((b) => [b.id, b.nome]));

    try {
      await prisma.$transaction(async (tx) => {
        const atual = await tx.regraDistribuicao.findUnique({
          where: { chaveAtiva: data.tipoItem },
          select: {
            id: true,
            versao: true,
            beneficiarioRestante: { select: { nome: true } },
            parcelas: { select: { percentualBps: true, beneficiario: { select: { nome: true } } } },
          },
        });

        const ultima = await tx.regraDistribuicao.findFirst({
          where: { tipoItem: data.tipoItem },
          orderBy: { versao: "desc" },
          select: { versao: true },
        });

        const agora = new Date();

        if (atual) {
          await tx.regraDistribuicao.update({
            where: { id: atual.id },
            data: { vigenteAte: agora, chaveAtiva: null, encerradoPorUsuarioId: usuario.id },
          });
        }

        const nova = await tx.regraDistribuicao.create({
          data: {
            tipoItem: data.tipoItem,
            versao: (ultima?.versao ?? 0) + 1,
            beneficiarioRestanteId: data.beneficiarioRestanteId,
            vigenteDesde: agora,
            chaveAtiva: data.tipoItem,
            observacao: data.observacao || null,
            criadoPorUsuarioId: usuario.id,
            parcelas: { create: parcelas },
          },
          select: { id: true, versao: true },
        });

        await registrarAuditoria(tx, {
          entidade: "RegraDistribuicao",
          entidadeId: nova.id,
          acao: atual ? "NOVA_VERSAO" : "CRIACAO",
          usuarioId: usuario.id,
          antes: atual
            ? {
                tipo: data.tipoItem,
                versao: atual.versao,
                parcelas: atual.parcelas.map((p) => `${p.beneficiario.nome}: ${formatarBps(p.percentualBps)}`),
                restante: atual.beneficiarioRestante.nome,
              }
            : null,
          depois: {
            tipo: data.tipoItem,
            versao: nova.versao,
            parcelas: parcelas.map((p) => `${nomes.get(p.beneficiarioId)}: ${formatarBps(p.percentualBps)}`),
            restante: nomes.get(data.beneficiarioRestanteId) ?? "",
          },
        });
      });
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
        return { sucesso: false as const, mensagem: "A regra foi alterada ao mesmo tempo por outra pessoa. Recarregue." };
      }

      throw error;
    }

    return {
      sucesso: true as const,
      mensagem: "Distribuição salva. Vale para transações efetivadas a partir de agora.",
    };
  });

// ---------------------------------------------------------------------------
// Custo variável de serviços
// ---------------------------------------------------------------------------

export const adminSalvarCustoVariavelServico = createServerFn({ method: "POST" })
  .validator(
    z.object({
      servicoId: z.string().trim().min(1).max(60),
      custoVariavelCentavos: z.number().int().min(0).max(100_000_000).nullable(),
    }),
  )
  .handler(async ({ data }) => {
    const { prisma, exigirDono, registrarAuditoria } = await deps();
    const usuario = await exigirDono();

    const servico = await prisma.servico.findUnique({
      where: { id: data.servicoId },
      select: { id: true, nome: true, custoVariavelCentavos: true },
    });

    if (!servico) {
      return { sucesso: false as const, mensagem: "Serviço não encontrado." };
    }

    await prisma.$transaction(async (tx) => {
      await tx.servico.update({
        where: { id: servico.id },
        data: { custoVariavelCentavos: data.custoVariavelCentavos },
      });

      await registrarAuditoria(tx, {
        entidade: "ServicoCusto",
        entidadeId: servico.id,
        acao: "ALTERACAO",
        usuarioId: usuario.id,
        antes: { servico: servico.nome, custoVariavelCentavos: servico.custoVariavelCentavos },
        depois: { servico: servico.nome, custoVariavelCentavos: data.custoVariavelCentavos },
      });
    });

    return { sucesso: true as const, mensagem: "Custo atualizado para os próximos atendimentos." };
  });

// ---------------------------------------------------------------------------
// Apurações
// ---------------------------------------------------------------------------

const periodoBase = z.object({
  dataInicial: z.string().trim(),
  dataFinal: z.string().trim(),
});

function validarPeriodo<T extends { dataInicial: string; dataFinal: string }>(
  valor: T,
  contexto: z.RefinementCtx,
) {
  const validacao = validarPeriodoFinanceiro(valor.dataInicial, valor.dataFinal);

  if (!validacao.valido) {
    contexto.addIssue({ code: z.ZodIssueCode.custom, message: validacao.mensagem });
  }
}

const STATUS_LANCAMENTO = ["PENDENTE", "PAGO", "RETIDO", "ESTORNADO"] as const;

const listarApuracoesSchema = periodoBase
  .extend({
    profissionalId: z.string().trim().max(60).optional().or(z.literal("")),
    tipoItem: tipoItemSchema.optional().or(z.literal("")),
    servicoId: z.string().trim().max(60).optional().or(z.literal("")),
    produtoId: z.string().trim().max(60).optional().or(z.literal("")),
    beneficiarioId: z.string().trim().max(60).optional().or(z.literal("")),
    statusLancamento: z.enum(STATUS_LANCAMENTO).optional().or(z.literal("")),
    somentePendencias: z.boolean().default(false),
  })
  .superRefine(validarPeriodo);

export const adminListarApuracoes = createServerFn({ method: "GET" })
  .validator(listarApuracoesSchema)
  .handler(async ({ data }) => {
    const { prisma, exigirDono } = await deps();
    await exigirDono();

    const { inicio, fimExclusivo } = obterLimitesConsultaUtc(data);

    const filtroLancamento = {
      ...(data.beneficiarioId === "__PROFISSIONAIS__"
        ? { papel: "COMISSAO_PROFISSIONAL" as const }
        : data.beneficiarioId
          ? { beneficiarioId: data.beneficiarioId }
          : {}),
      ...(data.statusLancamento ? { status: data.statusLancamento } : {}),
    };

    const temFiltroLancamento = Object.keys(filtroLancamento).length > 0;

    const apuracoes = await prisma.apuracaoFinanceira.findMany({
      where: {
        dataCompetencia: { gte: inicio, lt: fimExclusivo },
        // Versões substituídas ficam no histórico, fora da listagem.
        status: data.somentePendencias
          ? "PENDENTE_CONFIGURACAO"
          : { in: ["APURADA", "PENDENTE_CONFIGURACAO", "ESTORNADA"] },
        ...(data.somentePendencias ? { chaveAtiva: { not: null } } : {}),
        ...(data.profissionalId ? { profissionalId: data.profissionalId } : {}),
        ...(data.tipoItem ? { tipoItem: data.tipoItem } : {}),
        ...(data.servicoId ? { servicoId: data.servicoId } : {}),
        ...(data.produtoId ? { produtoId: data.produtoId } : {}),
        ...(temFiltroLancamento ? { lancamentos: { some: filtroLancamento } } : {}),
      },
      orderBy: { dataCompetencia: "desc" },
      take: 1000,
      select: {
        id: true,
        origem: true,
        tipoItem: true,
        descricaoItem: true,
        quantidade: true,
        valorOriginalCentavos: true,
        descontoCentavos: true,
        valorEfetivoCentavos: true,
        baseCalculoCentavos: true,
        custoDiretoCentavos: true,
        formaPagamento: true,
        dataCompetencia: true,
        efetivadoEm: true,
        status: true,
        motivoPendencia: true,
        percentualComissaoBps: true,
        versao: true,
        motivoEstorno: true,
        snapshotRegras: true,
        profissional: { select: { id: true, nome: true } },
        cliente: { select: { nome: true } },
        lancamentos: {
          orderBy: { criadoEm: "asc" },
          select: {
            id: true,
            papel: true,
            nomeBeneficiario: true,
            beneficiarioId: true,
            profissionalId: true,
            percentualBps: true,
            valorCentavos: true,
            status: true,
            pagoEm: true,
            compensadoEm: true,
          },
        },
      },
    });

    // Resumo calculado no servidor a partir dos lançamentos (fonte única).
    const porBeneficiario = new Map<
      string,
      {
        chave: string;
        nome: string;
        tipo: "PROFISSIONAL" | "BENEFICIARIO";
        apurado: number;
        pendente: number;
        pago: number;
        retido: number;
        estornado: number;
        aCompensar: number;
      }
    >();

    let baseTotal = 0;
    let descontoTotal = 0;
    let originalTotal = 0;
    let pendencias = 0;

    for (const apuracao of apuracoes) {
      if (apuracao.status === "PENDENTE_CONFIGURACAO") {
        pendencias += 1;
      }

      if (apuracao.status !== "ESTORNADA") {
        baseTotal += apuracao.valorEfetivoCentavos;
        descontoTotal += apuracao.descontoCentavos;
        originalTotal += apuracao.valorOriginalCentavos;
      }

      for (const l of apuracao.lancamentos) {
        const chave = l.profissionalId ? `P:${l.profissionalId}` : `B:${l.beneficiarioId}`;
        const r = porBeneficiario.get(chave) ?? {
          chave,
          nome: l.nomeBeneficiario,
          tipo: l.profissionalId ? ("PROFISSIONAL" as const) : ("BENEFICIARIO" as const),
          apurado: 0,
          pendente: 0,
          pago: 0,
          retido: 0,
          estornado: 0,
          aCompensar: 0,
        };

        if (l.status === "ESTORNADO") {
          r.estornado += l.valorCentavos;
          if (l.pagoEm && !l.compensadoEm) r.aCompensar += l.valorCentavos;
        } else {
          r.apurado += l.valorCentavos;
          if (l.status === "PENDENTE") r.pendente += l.valorCentavos;
          if (l.status === "PAGO") r.pago += l.valorCentavos;
          if (l.status === "RETIDO") r.retido += l.valorCentavos;
        }

        porBeneficiario.set(chave, r);
      }
    }

    return {
      apuracoes,
      resumo: {
        quantidade: apuracoes.length,
        pendencias,
        valorOriginalCentavos: originalTotal,
        descontosCentavos: descontoTotal,
        valorEfetivoCentavos: baseTotal,
        porBeneficiario: [...porBeneficiario.values()].sort((a, b) => b.apurado - a.apurado),
      },
      limiteAtingido: apuracoes.length === 1000,
    };
  });

export const adminRegularizarApuracao = createServerFn({ method: "POST" })
  .validator(z.object({ apuracaoId: z.string().trim().min(1).max(60) }))
  .handler(async ({ data }) => {
    const { prisma, exigirDono, regularizarApuracaoPendente, registrarAuditoria } = await deps();
    const usuario = await exigirDono();

    const resultado = await prisma.$transaction(async (tx) => {
      const r = await regularizarApuracaoPendente(tx, { apuracaoId: data.apuracaoId, usuarioId: usuario.id });

      if ("apuracao" in r && r.apuracao) {
        await registrarAuditoria(tx, {
          entidade: "ApuracaoFinanceira",
          entidadeId: data.apuracaoId,
          acao: "REGULARIZACAO",
          usuarioId: usuario.id,
          depois: { novaApuracaoId: r.apuracao.id, status: r.apuracao.status },
        });
      }

      return r;
    });

    if (!("apuracao" in resultado)) {
      return { sucesso: false as const, mensagem: resultado.mensagem };
    }

    return resultado.sucesso
      ? { sucesso: true as const, mensagem: "Pendência regularizada com as regras vigentes." }
      : {
          sucesso: false as const,
          mensagem: `Ainda pendente: ${resultado.mensagem} Configure as regras e tente novamente.`,
        };
  });

export const adminRegularizarTodasPendencias = createServerFn({ method: "POST" }).handler(async () => {
  const { prisma, exigirDono, regularizarApuracaoPendente, registrarAuditoria } = await deps();
  const usuario = await exigirDono();

  const pendentes = await prisma.apuracaoFinanceira.findMany({
    where: { status: "PENDENTE_CONFIGURACAO", chaveAtiva: { not: null } },
    select: { id: true },
    take: 500,
  });

  let regularizadas = 0;

  for (const pendente of pendentes) {
    const r = await prisma.$transaction(async (tx) => {
      const resultado = await regularizarApuracaoPendente(tx, { apuracaoId: pendente.id, usuarioId: usuario.id });

      if ("apuracao" in resultado && resultado.apuracao) {
        await registrarAuditoria(tx, {
          entidade: "ApuracaoFinanceira",
          entidadeId: pendente.id,
          acao: "REGULARIZACAO",
          usuarioId: usuario.id,
          depois: { novaApuracaoId: resultado.apuracao.id, status: resultado.apuracao.status },
        });
      }

      return resultado;
    });

    if (r.sucesso) {
      regularizadas += 1;
    }
  }

  const restantes = pendentes.length - regularizadas;

  return {
    sucesso: true as const,
    mensagem:
      restantes > 0
        ? `${regularizadas} regularizada(s). ${restantes} continuam pendentes por falta de regra.`
        : `${regularizadas} pendência(s) regularizada(s).`,
  };
});

// ---------------------------------------------------------------------------
// Repasses
// ---------------------------------------------------------------------------

const saldosSchema = z.object({ dataFinal: z.string().trim() }).superRefine((v, ctx) => {
  const validacao = validarPeriodoFinanceiro(v.dataFinal, v.dataFinal);

  if (!validacao.valido) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: validacao.mensagem });
  }
});

function limiteAte(dataFinal: string): Date {
  return inicioDoDiaSaoPauloUtc(somarDias(dataFinal, 1));
}

/** Saldos a repassar por profissional e beneficiário (exceto a própria barbearia). */
export const adminObterSaldosRepasse = createServerFn({ method: "GET" })
  .validator(saldosSchema)
  .handler(async ({ data }) => {
    const { prisma, exigirDono } = await deps();
    await exigirDono();

    const ate = limiteAte(data.dataFinal);

    const [pendentes, aCompensar, profissionais, beneficiarios] = await Promise.all([
      prisma.lancamentoDistribuicao.groupBy({
        by: ["profissionalId", "beneficiarioId"],
        where: { status: "PENDENTE", dataCompetencia: { lt: ate } },
        _sum: { valorCentavos: true },
        _count: { _all: true },
      }),
      prisma.lancamentoDistribuicao.groupBy({
        by: ["profissionalId", "beneficiarioId"],
        where: { status: "ESTORNADO", pagoEm: { not: null }, compensadoEm: null },
        _sum: { valorCentavos: true },
      }),
      prisma.profissional.findMany({ select: { id: true, nome: true } }),
      prisma.beneficiarioFinanceiro.findMany({ select: { id: true, nome: true, tipo: true } }),
    ]);

    const nomesProf = new Map(profissionais.map((p) => [p.id, p.nome]));
    const benef = new Map(beneficiarios.map((b) => [b.id, b]));
    const chave = (p: string | null, b: string | null) => (p ? `P:${p}` : `B:${b}`);

    const saldos = new Map<
      string,
      {
        chave: string;
        profissionalId: string | null;
        beneficiarioId: string | null;
        nome: string;
        tipo: string;
        pendenteCentavos: number;
        quantidade: number;
        aCompensarCentavos: number;
      }
    >();

    const garantir = (p: string | null, b: string | null) => {
      const k = chave(p, b);
      const atual = saldos.get(k) ?? {
        chave: k,
        profissionalId: p,
        beneficiarioId: b,
        nome: p ? (nomesProf.get(p) ?? "Profissional") : (benef.get(b ?? "")?.nome ?? "Beneficiário"),
        tipo: p ? "PROFISSIONAL" : (benef.get(b ?? "")?.tipo ?? "OUTRO"),
        pendenteCentavos: 0,
        quantidade: 0,
        aCompensarCentavos: 0,
      };
      saldos.set(k, atual);
      return atual;
    };

    for (const g of pendentes) {
      const s = garantir(g.profissionalId, g.beneficiarioId);
      s.pendenteCentavos += g._sum.valorCentavos ?? 0;
      s.quantidade += g._count._all;
    }

    for (const g of aCompensar) {
      garantir(g.profissionalId, g.beneficiarioId).aCompensarCentavos += g._sum.valorCentavos ?? 0;
    }

    return [...saldos.values()]
      .filter((s) => s.tipo !== "BARBEARIA")
      .map((s) => ({ ...s, liquidoCentavos: s.pendenteCentavos - s.aCompensarCentavos }))
      .sort((a, b) => b.liquidoCentavos - a.liquidoCentavos);
  });

const registrarRepasseSchema = z
  .object({
    profissionalId: z.string().trim().max(60).optional().nullable(),
    beneficiarioId: z.string().trim().max(60).optional().nullable(),
    dataFinal: z.string().trim(),
    formaPagamento: z
      .enum(["PIX", "DINHEIRO", "CARTAO_DEBITO", "CARTAO_CREDITO", "OUTRO"])
      .optional()
      .nullable(),
    observacao: z.string().trim().max(300).optional().or(z.literal("")),
    chaveIdempotencia: z.string().trim().min(8).max(100),
  })
  .refine((v) => Boolean(v.profissionalId) !== Boolean(v.beneficiarioId), "Informe um único beneficiário.")
  .superRefine((v, ctx) => {
    const validacao = validarPeriodoFinanceiro(v.dataFinal, v.dataFinal);

    if (!validacao.valido) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: validacao.mensagem });
    }
  });

export const adminRegistrarRepasse = createServerFn({ method: "POST" })
  .validator(registrarRepasseSchema)
  .handler(async ({ data }) => {
    const { prisma, exigirDono, registrarPagamentoRepasse, registrarAuditoria } = await deps();
    const usuario = await exigirDono();

    if (data.beneficiarioId) {
      const b = await prisma.beneficiarioFinanceiro.findUnique({
        where: { id: data.beneficiarioId },
        select: { tipo: true },
      });

      if (!b || b.tipo === "BARBEARIA") {
        return { sucesso: false as const, mensagem: "A parte da barbearia não é repassada." };
      }
    }

    const alvo = data.profissionalId
      ? { profissionalId: data.profissionalId }
      : { beneficiarioId: data.beneficiarioId as string };

    try {
      const resultado = await prisma.$transaction(async (tx) => {
        const r = await registrarPagamentoRepasse(tx, {
          alvo,
          ateExclusivo: limiteAte(data.dataFinal),
          formaPagamento: data.formaPagamento ?? null,
          observacao: data.observacao || null,
          chaveIdempotencia: data.chaveIdempotencia,
          usuarioId: usuario.id,
        });

        if (r.sucesso && !r.repetido) {
          await registrarAuditoria(tx, {
            entidade: "PagamentoRepasse",
            entidadeId: r.pagamento.id,
            acao: "PAGAMENTO",
            usuarioId: usuario.id,
            depois: { ...alvo, valorCentavos: r.pagamento.valorCentavos, ate: data.dataFinal },
          });
        }

        return r;
      });

      if (!resultado.sucesso) {
        return { sucesso: false as const, mensagem: resultado.mensagem };
      }

      return {
        sucesso: true as const,
        mensagem: resultado.repetido ? "Pagamento já registrado." : "Pagamento registrado.",
      };
    } catch (error) {
      if (error instanceof Error && error.message === "REPASSE_CONCORRENTE") {
        return {
          sucesso: false as const,
          mensagem: "Outro pagamento foi registrado ao mesmo tempo. Atualize a página e confira.",
        };
      }

      throw error;
    }
  });

export const adminListarRepasses = createServerFn({ method: "GET" })
  .validator(periodoBase.superRefine(validarPeriodo))
  .handler(async ({ data }) => {
    const { prisma, exigirDono } = await deps();
    await exigirDono();

    const { inicio, fimExclusivo } = obterLimitesConsultaUtc(data);

    return prisma.pagamentoRepasse.findMany({
      where: { pagoEm: { gte: inicio, lt: fimExclusivo } },
      orderBy: { pagoEm: "desc" },
      take: 300,
      select: {
        id: true,
        valorCentavos: true,
        valorLancamentosCentavos: true,
        valorCompensadoCentavos: true,
        pagoEm: true,
        formaPagamento: true,
        observacao: true,
        profissional: { select: { nome: true } },
        beneficiario: { select: { nome: true } },
        _count: { select: { lancamentos: true } },
      },
    });
  });

