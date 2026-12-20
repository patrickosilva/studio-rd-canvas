import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { BPS_TOTAL, type CodigoPendencia } from "../financeiro-calculo";
import {
  obterLimitesConsultaUtc,
  somarDias,
  inicioDoDiaSaoPauloUtc,
  validarPeriodoFinanceiro,
} from "../financeiro-periodo";
import {
  agruparMotivos,
  diagnosticarConfiguracaoGeral,
  diagnosticarPendencias,
  type RegrasAtuais,
} from "../diagnostico-comissoes";
import { calcularIndicadoresFinanceiros } from "../financeiro-profissional";
import {
  montarDistribuicao,
  montarEvolucao,
  montarResumoLancamentos,
  montarSaldosRepasse,
} from "../financeiro-visao-geral";

/*
 * Comissões, distribuição financeira, apurações e repasses.
 * Todas as operações exigem o perfil DONO (administrador) no servidor.
 * Regras são versionadas: nunca editadas, sempre encerradas e recriadas.
 */

async function deps() {
  const [{ prisma }, permissoes, apuracao, auditoria, configuracao, indicadores] =
    await Promise.all([
      import("../prisma.server"),
      import("../permissoes.server"),
      import("../apuracao-financeira.server"),
      import("../auditoria.server"),
      import("../configuracao-financeira.server"),
      import("../financeiro-profissional.server"),
    ]);

  return { prisma, ...permissoes, ...apuracao, ...auditoria, ...configuracao, ...indicadores };
}

/** Erro de validação do assistente: lançado dentro da transação para desfazer tudo. */
class ErroAssistente extends Error {}

const MENSAGEM_CONCORRENCIA = "A configuração foi alterada ao mesmo tempo por outra pessoa. Nada foi salvo; confira e tente novamente.";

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
          beneficiarioRestante: { select: { id: true, nome: true, tipo: true, ativo: true } },
          parcelas: {
            orderBy: { percentualBps: "desc" },
            select: {
              percentualBps: true,
              beneficiario: { select: { id: true, nome: true, tipo: true, ativo: true } },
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

    const [pendenciasAgrupadas, transacoesProdutos] = await Promise.all([
      prisma.apuracaoFinanceira.groupBy({
        by: ["profissionalId", "tipoItem"],
        where: { status: "PENDENTE_CONFIGURACAO", chaveAtiva: { not: null } },
        _count: { _all: true },
      }),
      prisma.apuracaoFinanceira.count({ where: { tipoItem: "PRODUTO" } }),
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
      pendenciasPorProfissional: pendenciasAgrupadas.map((g) => ({
        profissionalId: g.profissionalId,
        tipoItem: g.tipoItem,
        quantidade: g._count._all,
      })),
      // Produtos ativos ou já vendidos: só então a configuração de produtos é oferecida.
      produtosEmUso: produtos.length + transacoesProdutos,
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
    const d = await deps();
    const { prisma } = d;
    const usuario = await d.exigirDono();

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

    try {
      const resultado = await prisma.$transaction(async (tx) => {
        if (data.percentualBps !== null) {
          const erro = d.erroComissaoComParcelas(data.percentualBps, await d.parcelasVigentesBps(tx, data.tipoItem));

          if (erro) {
            return { erro };
          }
        }

        return {
          situacao: await d.aplicarRegraComissao(tx, {
            profissional,
            tipoItem: data.tipoItem,
            item: itemId && item ? item : null,
            percentualBps: data.percentualBps,
            usuarioId: usuario.id,
            agora: new Date(),
          }),
        };
      });

      if ("erro" in resultado && resultado.erro) {
        return { sucesso: false as const, mensagem: resultado.erro };
      }

      return {
        sucesso: true as const,
        mensagem:
          resultado.situacao === "SEM_ALTERACAO"
            ? "Nenhuma alteração: o percentual já era esse."
            : data.percentualBps === null
              ? "Comissão removida. Os próximos itens sem outra regra ficarão pendentes."
              : "Comissão salva. Vale a partir de agora; pendências antigas podem ser regularizadas com ela.",
      };
    } catch (error) {
      if (d.erroConcorrenciaRegra(error)) {
        return { sucesso: false as const, mensagem: MENSAGEM_CONCORRENCIA };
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
    const d = await deps();
    const usuario = await d.exigirDono();

    try {
      const resultado = await d.prisma.$transaction(async (tx) => {
        const validacao = await d.validarNovaDistribuicao(tx, data);

        if (!validacao.ok) {
          return { erro: validacao.mensagem };
        }

        await d.aplicarRegraDistribuicao(tx, {
          tipoItem: data.tipoItem,
          parcelas: validacao.parcelas,
          beneficiarioRestanteId: data.beneficiarioRestanteId,
          nomes: validacao.nomes,
          observacao: data.observacao || null,
          usuarioId: usuario.id,
          agora: new Date(),
        });

        return { erro: null };
      });

      if (resultado.erro) {
        return { sucesso: false as const, mensagem: resultado.erro };
      }
    } catch (error) {
      if (d.erroConcorrenciaRegra(error)) {
        return { sucesso: false as const, mensagem: MENSAGEM_CONCORRENCIA };
      }

      throw error;
    }

    return {
      sucesso: true as const,
      mensagem: "Distribuição salva. Vale a partir de agora; pendências antigas podem ser regularizadas com ela.",
    };
  });

// ---------------------------------------------------------------------------
// Assistente de configuração (tudo numa única transação)
// ---------------------------------------------------------------------------

const assistenteSchema = z.object({
  // Beneficiário a cadastrar agora (ex.: a própria barbearia).
  novoBeneficiario: z
    .object({
      nome: z.string().trim().min(2, "Informe o nome.").max(100),
      tipo: z.enum(["BARBEARIA", "PROPRIETARIO", "ADMINISTRADOR", "SOCIO", "OUTRO"]),
    })
    .optional()
    .nullable(),
  // Quem recebe o restante, por tipo: id de beneficiário ou "NOVO" (o
  // cadastrado acima). Tipos omitidos não são alterados.
  restante: z.object({
    SERVICO: z.string().trim().max(60).optional().nullable(),
    PRODUTO: z.string().trim().max(60).optional().nullable(),
  }),
  // Comissões padrão a definir (somente as alteradas). Nunca remove regra.
  comissoes: z
    .array(z.object({ profissionalId: z.string().trim().min(1).max(60), tipoItem: tipoItemSchema, percentualBps: bpsSchema }))
    .max(400),
});

/**
 * Salva a configuração básica informada no assistente: beneficiário,
 * destino do restante (sem parcelas fixas) e comissões padrão. Tudo ou nada.
 * Não inventa valores: grava somente o que o administrador informou.
 */
export const adminConfigurarAssistente = createServerFn({ method: "POST" })
  .validator(assistenteSchema)
  .handler(async ({ data }) => {
    const d = await deps();
    const usuario = await d.exigirDono();
    const tipos = (["SERVICO", "PRODUTO"] as const).filter((t) => data.restante[t]);

    if (tipos.some((t) => data.restante[t] === "NOVO") && !data.novoBeneficiario) {
      return { sucesso: false as const, mensagem: "Informe o nome do beneficiário a cadastrar." };
    }

    if (!data.novoBeneficiario && tipos.length === 0 && data.comissoes.length === 0) {
      return { sucesso: false as const, mensagem: "Nada para salvar." };
    }

    const chaves = new Set<string>();

    for (const c of data.comissoes) {
      const chave = `${c.profissionalId}:${c.tipoItem}`;
      if (chaves.has(chave)) {
        return { sucesso: false as const, mensagem: "Há comissões repetidas para o mesmo profissional." };
      }
      chaves.add(chave);
    }

    try {
      const resultado = await d.prisma.$transaction(async (tx) => {
        const agora = new Date();
        const resumo = { beneficiario: null as string | null, distribuicoes: 0, comissoes: 0 };
        let novoId: string | null = null;

        if (data.novoBeneficiario) {
          const b = await d.obterOuCriarBeneficiario(tx, { ...data.novoBeneficiario, usuarioId: usuario.id });
          novoId = b.id;
          if (b.criado) resumo.beneficiario = b.nome;
        }

        for (const tipo of tipos) {
          const escolhido = data.restante[tipo] === "NOVO" ? novoId : (data.restante[tipo] as string);

          if (!escolhido) {
            throw new ErroAssistente("Escolha quem recebe o valor restante.");
          }

          const vigente = await tx.regraDistribuicao.findUnique({
            where: { chaveAtiva: tipo },
            select: { beneficiarioRestanteId: true, parcelas: { select: { id: true } } },
          });

          // Repetição do assistente com a mesma escolha: nada a fazer.
          if (vigente && vigente.beneficiarioRestanteId === escolhido && vigente.parcelas.length === 0) {
            continue;
          }

          if (vigente) {
            throw new ErroAssistente(`A distribuição de ${tipo === "SERVICO" ? "serviços" : "produtos"} já está configurada. Para alterá-la, use a aba Distribuição.`);
          }

          const validacao = await d.validarNovaDistribuicao(tx, {
            tipoItem: tipo,
            parcelas: [],
            beneficiarioRestanteId: escolhido,
          });

          if (!validacao.ok) {
            throw new ErroAssistente(validacao.mensagem);
          }

          await d.aplicarRegraDistribuicao(tx, {
            tipoItem: tipo,
            parcelas: [],
            beneficiarioRestanteId: escolhido,
            nomes: validacao.nomes,
            observacao: "Configurada pelo assistente: o restante fica com o beneficiário escolhido.",
            usuarioId: usuario.id,
            agora,
          });
          resumo.distribuicoes += 1;
        }

        if (data.comissoes.length > 0) {
          const ids = [...new Set(data.comissoes.map((c) => c.profissionalId))];
          const profissionais = await tx.profissional.findMany({
            where: { id: { in: ids } },
            select: { id: true, nome: true },
          });
          const porId = new Map(profissionais.map((p) => [p.id, p]));
          const parcelas = {
            SERVICO: await d.parcelasVigentesBps(tx, "SERVICO"),
            PRODUTO: await d.parcelasVigentesBps(tx, "PRODUTO"),
          };

          for (const c of data.comissoes) {
            const profissional = porId.get(c.profissionalId);

            if (!profissional) {
              throw new ErroAssistente("Profissional não encontrado.");
            }

            const erro = d.erroComissaoComParcelas(c.percentualBps, parcelas[c.tipoItem]);

            if (erro) {
              throw new ErroAssistente(`${profissional.nome}: ${erro}`);
            }

            const situacao = await d.aplicarRegraComissao(tx, {
              profissional,
              tipoItem: c.tipoItem,
              item: null,
              percentualBps: c.percentualBps,
              usuarioId: usuario.id,
              agora,
            });

            if (situacao === "SALVO") resumo.comissoes += 1;
          }
        }

        return resumo;
      });

      const partes = [
        resultado.beneficiario ? `beneficiário “${resultado.beneficiario}”` : null,
        resultado.distribuicoes ? `${resultado.distribuicoes} distribuição(ões)` : null,
        resultado.comissoes ? `${resultado.comissoes} comissão(ões)` : null,
      ].filter(Boolean);

      return {
        sucesso: true as const,
        mensagem: partes.length ? `Configuração salva: ${partes.join(", ")}.` : "Nenhuma alteração: tudo já estava assim.",
      };
    } catch (error) {
      if (error instanceof ErroAssistente) {
        return { sucesso: false as const, mensagem: `${error.message} Nada foi salvo.` };
      }

      if (d.erroConcorrenciaRegra(error)) {
        return { sucesso: false as const, mensagem: MENSAGEM_CONCORRENCIA };
      }

      console.error("[Assistente de comissões] falha ao salvar", error);
      return { sucesso: false as const, mensagem: "Não foi possível salvar agora. Nada foi alterado; tente novamente." };
    }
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

/** Limita somente a lista detalhada; os totais são calculados no banco. */
const LIMITE_LISTA_APURACOES = 1000;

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

    const whereApuracao = {
      dataCompetencia: { gte: inicio, lt: fimExclusivo },
      // Versões substituídas ficam no histórico, fora da listagem.
      status: data.somentePendencias
        ? ("PENDENTE_CONFIGURACAO" as const)
        : { in: ["APURADA" as const, "PENDENTE_CONFIGURACAO" as const, "ESTORNADA" as const] },
      ...(data.somentePendencias ? { chaveAtiva: { not: null } } : {}),
      ...(data.profissionalId ? { profissionalId: data.profissionalId } : {}),
      ...(data.tipoItem ? { tipoItem: data.tipoItem } : {}),
      ...(data.servicoId ? { servicoId: data.servicoId } : {}),
      ...(data.produtoId ? { produtoId: data.produtoId } : {}),
      ...(temFiltroLancamento ? { lancamentos: { some: filtroLancamento } } : {}),
    };

    // Lançamentos que atendem aos filtros (somente eles entram no resumo).
    const whereLancamento = { apuracao: { is: whereApuracao }, ...filtroLancamento };

    // Totais completos calculados no banco: não dependem do limite da lista.
    const [
      apuracoes,
      totalApuracoes,
      pendencias,
      valores,
      grupos,
      aCompensar,
      nomesProf,
      nomesBenef,
    ] = await Promise.all([
      prisma.apuracaoFinanceira.findMany({
        where: whereApuracao,
        orderBy: { dataCompetencia: "desc" },
        take: LIMITE_LISTA_APURACOES,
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
      }),
      prisma.apuracaoFinanceira.count({ where: whereApuracao }),
      prisma.apuracaoFinanceira.count({
        where: { AND: [whereApuracao, { status: "PENDENTE_CONFIGURACAO" }] },
      }),
      // Estornadas não compõem a base de cálculo.
      prisma.apuracaoFinanceira.aggregate({
        where: { AND: [whereApuracao, { status: { not: "ESTORNADA" } }] },
        _sum: { valorEfetivoCentavos: true, descontoCentavos: true, valorOriginalCentavos: true },
      }),
      prisma.lancamentoDistribuicao.groupBy({
        by: ["profissionalId", "beneficiarioId", "status"],
        where: whereLancamento,
        _sum: { valorCentavos: true },
      }),
      prisma.lancamentoDistribuicao.groupBy({
        by: ["profissionalId", "beneficiarioId"],
        where: {
          AND: [
            whereLancamento,
            { status: "ESTORNADO", pagoEm: { not: null }, compensadoEm: null },
          ],
        },
        _sum: { valorCentavos: true },
      }),
      prisma.profissional.findMany({ select: { id: true, nome: true } }),
      prisma.beneficiarioFinanceiro.findMany({ select: { id: true, nome: true } }),
    ]);

    const porBeneficiario = montarResumoLancamentos({
      grupos: grupos.map((g) => ({
        profissionalId: g.profissionalId,
        beneficiarioId: g.beneficiarioId,
        status: g.status,
        valorCentavos: g._sum.valorCentavos ?? 0,
      })),
      aCompensar: aCompensar.map((g) => ({
        profissionalId: g.profissionalId,
        beneficiarioId: g.beneficiarioId,
        valorCentavos: g._sum.valorCentavos ?? 0,
      })),
      nomesProfissionais: new Map(nomesProf.map((p) => [p.id, p.nome])),
      nomesBeneficiarios: new Map(nomesBenef.map((b) => [b.id, b.nome])),
    });

    return {
      apuracoes,
      resumo: {
        quantidade: totalApuracoes,
        pendencias,
        valorOriginalCentavos: valores._sum.valorOriginalCentavos ?? 0,
        descontosCentavos: valores._sum.descontoCentavos ?? 0,
        valorEfetivoCentavos: valores._sum.valorEfetivoCentavos ?? 0,
        porBeneficiario,
      },
      limiteAtingido: totalApuracoes > apuracoes.length,
      limiteLista: LIMITE_LISTA_APURACOES,
    };
  });

// ---------------------------------------------------------------------------
// Regularização de pendências
// ---------------------------------------------------------------------------

function erroDeConcorrencia(error: unknown): boolean {
  return (
    (error instanceof Error && error.message === "APURACAO_CONCORRENTE") ||
    (typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "P2002")
  );
}

// Tipo declarado só com imports de tipo: referenciar `typeof deps` mantinha
// deps() (e os módulos .server) no bundle do navegador.
type Deps = { prisma: typeof import("../prisma.server").prisma } & typeof import("../permissoes.server") &
  typeof import("../apuracao-financeira.server") &
  typeof import("../auditoria.server");

/**
 * Tenta regularizar uma pendência em transação própria. Nunca grava nada se
 * continuar pendente; audita somente regularizações efetivas.
 */
async function regularizarUma(d: Deps, apuracaoId: string, usuarioId: string) {
  try {
    return await d.prisma.$transaction(async (tx) => {
      const r = await d.regularizarApuracaoPendente(tx, { apuracaoId, usuarioId });

      if (r.resultado === "REGULARIZADA") {
        await d.registrarAuditoria(tx, {
          entidade: "ApuracaoFinanceira",
          entidadeId: apuracaoId,
          acao: "REGULARIZACAO",
          usuarioId,
          depois: { novaApuracaoId: r.apuracao.id, status: r.apuracao.status },
        });
      }

      return r;
    });
  } catch (error) {
    if (erroDeConcorrencia(error)) {
      return {
        resultado: "NAO_PENDENTE" as const,
        sucesso: false as const,
        mensagem: "Esta pendência foi processada por outra operação ao mesmo tempo.",
      };
    }

    throw error;
  }
}

export const adminRegularizarApuracao = createServerFn({ method: "POST" })
  .validator(z.object({ apuracaoId: z.string().trim().min(1).max(60) }))
  .handler(async ({ data }) => {
    const d = await deps();
    const usuario = await d.exigirDono();

    const resultado = await regularizarUma(d, data.apuracaoId, usuario.id);

    if (resultado.resultado === "REGULARIZADA") {
      return { sucesso: true as const, situacao: "REGULARIZADA" as const, mensagem: "Pendência regularizada com as regras vigentes hoje." };
    }

    if (resultado.resultado === "AINDA_PENDENTE") {
      return {
        sucesso: false as const,
        situacao: "AINDA_PENDENTE" as const,
        mensagem: `Continua pendente, nada foi alterado: ${resultado.mensagem}`,
        motivos: agruparMotivos(resultado.pendencias),
      };
    }

    return { sucesso: false as const, situacao: "NAO_PENDENTE" as const, mensagem: resultado.mensagem };
  });

const filtrosPendenciaSchema = z.object({
  dataInicial: z.string().trim(),
  dataFinal: z.string().trim(),
  profissionalId: z.string().trim().max(60).optional().or(z.literal("")),
  tipoItem: tipoItemSchema.optional().or(z.literal("")),
  servicoId: z.string().trim().max(60).optional().or(z.literal("")),
  produtoId: z.string().trim().max(60).optional().or(z.literal("")),
});

const escopoRegularizacaoSchema = z
  .object({
    escopo: z.enum(["GLOBAL", "FILTRADO"]),
    filtros: filtrosPendenciaSchema.optional(),
  })
  .superRefine((v, ctx) => {
    if (v.escopo === "FILTRADO") {
      if (!v.filtros) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Informe os filtros." });
        return;
      }

      validarPeriodo(v.filtros, ctx);
    }
  });

type EscopoRegularizacao = z.infer<typeof escopoRegularizacaoSchema>;

/** Pendências ativas no escopo (global ou somente as transações filtradas). */
function filtroPendencias(escopo: EscopoRegularizacao) {
  const base = { status: "PENDENTE_CONFIGURACAO" as const, chaveAtiva: { not: null } };

  if (escopo.escopo === "GLOBAL" || !escopo.filtros) {
    return base;
  }

  const f = escopo.filtros;
  const { inicio, fimExclusivo } = obterLimitesConsultaUtc(f);

  return {
    ...base,
    dataCompetencia: { gte: inicio, lt: fimExclusivo },
    ...(f.profissionalId ? { profissionalId: f.profissionalId } : {}),
    ...(f.tipoItem ? { tipoItem: f.tipoItem } : {}),
    ...(f.servicoId ? { servicoId: f.servicoId } : {}),
    ...(f.produtoId ? { produtoId: f.produtoId } : {}),
  };
}

type Prisma = Deps["prisma"];

/**
 * Regras vigentes agora, no formato do diagnóstico. Mesmo critério do motor
 * (apuracao-financeira.server): o beneficiário do restante é usado mesmo se
 * estiver inativo, pois a regra vigente continua valendo no cálculo.
 */
async function carregarRegrasAtuais(prisma: Prisma) {
  const [regrasComissao, distribuicoes] = await Promise.all([
    prisma.regraComissao.findMany({
      where: { chaveAtiva: { not: null } },
      select: { id: true, profissionalId: true, tipoItem: true, servicoId: true, produtoId: true, percentualBps: true },
    }),
    prisma.regraDistribuicao.findMany({
      where: { chaveAtiva: { not: null } },
      select: {
        tipoItem: true,
        beneficiarioRestante: { select: { id: true, nome: true, ativo: true } },
        parcelas: { select: { percentualBps: true, beneficiario: { select: { id: true, nome: true, ativo: true } } } },
      },
    }),
  ]);

  const comissoesPorProfissional = new Map<string, typeof regrasComissao>();

  for (const regra of regrasComissao) {
    const lista = comissoesPorProfissional.get(regra.profissionalId) ?? [];
    lista.push(regra);
    comissoesPorProfissional.set(regra.profissionalId, lista);
  }

  const regras: RegrasAtuais = {
    comissoesPorProfissional,
    distribuicao: Object.fromEntries(
      distribuicoes.map((d) => [
        d.tipoItem,
        {
          parcelas: d.parcelas.map((p) => ({
            beneficiarioId: p.beneficiario.id,
            nome: p.beneficiario.nome,
            percentualBps: p.percentualBps,
          })),
          restante: { beneficiarioId: d.beneficiarioRestante.id, nome: d.beneficiarioRestante.nome },
        },
      ]),
    ),
  };

  const beneficiariosInativosEmUso = [
    ...new Set(
      distribuicoes.flatMap((d) => [
        ...(d.beneficiarioRestante.ativo ? [] : [d.beneficiarioRestante.nome]),
        ...d.parcelas.filter((p) => !p.beneficiario.ativo).map((p) => p.beneficiario.nome),
      ]),
    ),
  ];

  return { regras, beneficiariosInativosEmUso };
}

const LIMITE_DIAGNOSTICO = 5000;

async function carregarPendencias(prisma: Prisma, where: ReturnType<typeof filtroPendencias>) {
  return prisma.apuracaoFinanceira.findMany({
    where,
    orderBy: { id: "asc" },
    take: LIMITE_DIAGNOSTICO,
    select: {
      id: true,
      tipoItem: true,
      servicoId: true,
      produtoId: true,
      baseCalculoCentavos: true,
      profissional: { select: { id: true, nome: true } },
    },
  });
}

/**
 * Prévia exibida antes da confirmação (global e do filtro atual): quantas
 * pendências existem, quantas já podem ser regularizadas com as regras de
 * hoje, os valores envolvidos e os motivos das que continuam bloqueadas.
 */
export const adminContarPendencias = createServerFn({ method: "GET" })
  .validator(z.object({ filtros: filtrosPendenciaSchema.optional() }))
  .handler(async ({ data }) => {
    const { prisma, exigirDono } = await deps();
    await exigirDono();

    const filtroValido =
      data.filtros && validarPeriodoFinanceiro(data.filtros.dataInicial, data.filtros.dataFinal).valido;

    const [{ regras }, pendentesGlobal, pendentesFiltro] = await Promise.all([
      carregarRegrasAtuais(prisma),
      carregarPendencias(prisma, filtroPendencias({ escopo: "GLOBAL" })),
      filtroValido
        ? carregarPendencias(prisma, filtroPendencias({ escopo: "FILTRADO", filtros: data.filtros }))
        : Promise.resolve(null),
    ]);

    const previaGlobal = diagnosticarPendencias(pendentesGlobal, regras);
    const previaFiltro = pendentesFiltro ? diagnosticarPendencias(pendentesFiltro, regras) : null;

    return {
      global: previaGlobal.total,
      filtradas: previaFiltro?.total ?? null,
      previaGlobal,
      previaFiltro,
      limiteAtingido: pendentesGlobal.length === LIMITE_DIAGNOSTICO,
    };
  });

/** Tamanho de cada consulta e tempo máximo de uma chamada (limite do ambiente). */
const TAMANHO_LOTE = 50;
const ORCAMENTO_TEMPO_MS = 15_000;

/**
 * Regulariza pendências em lotes determinísticos (ordem por id, cursor).
 *
 * - Cada chamada processa até ORCAMENTO_TEMPO_MS e devolve `proximoCursor`;
 *   o cliente chama de novo até `concluido`. Pendências permanentes ficam
 *   para trás do cursor e não são repetidas na mesma execução.
 * - Cada item roda em transação própria: uma falha técnica não desfaz os
 *   demais nem interrompe o lote; é contada e informada.
 * - Repetição/concorrência: item já regularizado volta como "já processado"
 *   (sem nova versão), graças ao encerramento condicional da apuração.
 * - Usa as regras vigentes na data da regularização.
 */
export const adminRegularizarPendenciasLote = createServerFn({ method: "POST" })
  .validator(
    z.object({
      escopo: z.enum(["GLOBAL", "FILTRADO"]),
      filtros: filtrosPendenciaSchema.optional(),
      cursor: z.string().trim().max(60).optional().nullable(),
      confirmado: z.literal(true),
    }),
  )
  .handler(async ({ data }) => {
    const d = await deps();
    const usuario = await d.exigirDono();
    const escopo = escopoRegularizacaoSchema.parse({ escopo: data.escopo, filtros: data.filtros });
    const where = filtroPendencias(escopo);
    const inicioExecucao = Date.now();

    const totais = { processadas: 0, regularizadas: 0, aindaPendentes: 0, jaProcessadas: 0, falhas: 0 };
    const motivos: { codigo: CodigoPendencia; mensagem: string }[] = [];
    const falhas: { apuracaoId: string; mensagem: string }[] = [];
    let cursor = data.cursor ?? null;
    let esgotou = false;

    while (Date.now() - inicioExecucao < ORCAMENTO_TEMPO_MS) {
      const lote = await d.prisma.apuracaoFinanceira.findMany({
        where: { ...where, ...(cursor ? { id: { gt: cursor } } : {}) },
        orderBy: { id: "asc" },
        take: TAMANHO_LOTE,
        select: { id: true },
      });

      if (lote.length === 0) {
        esgotou = true;
        break;
      }

      for (const pendente of lote) {
        if (Date.now() - inicioExecucao >= ORCAMENTO_TEMPO_MS) {
          break;
        }

        totais.processadas += 1;

        try {
          const r = await regularizarUma(d, pendente.id, usuario.id);

          if (r.resultado === "REGULARIZADA") totais.regularizadas += 1;
          else if (r.resultado === "AINDA_PENDENTE") {
            totais.aindaPendentes += 1;
            motivos.push(...r.pendencias);
          } else totais.jaProcessadas += 1;
        } catch (error) {
          console.error("[Regularização em lote] falha técnica", pendente.id, error);
          totais.falhas += 1;
          falhas.push({
            apuracaoId: pendente.id,
            mensagem: error instanceof Error ? error.message : "Erro desconhecido.",
          });
        }

        cursor = pendente.id;
      }

      if (lote.length < TAMANHO_LOTE && cursor === lote[lote.length - 1].id) {
        esgotou = true;
        break;
      }
    }

    const restantes = esgotou
      ? 0
      : await d.prisma.apuracaoFinanceira.count({ where: { ...where, ...(cursor ? { id: { gt: cursor } } : {}) } });

    return {
      ...totais,
      motivos: agruparMotivos(motivos),
      falhasDetalhe: falhas.slice(0, 20),
      proximoCursor: restantes > 0 ? cursor : null,
      restantes,
      concluido: restantes === 0,
    };
  });

// ---------------------------------------------------------------------------
// Diagnóstico administrativo
// ---------------------------------------------------------------------------

export const adminDiagnosticoComissoes = createServerFn({ method: "GET" }).handler(async () => {
  const { prisma, exigirDono } = await deps();
  await exigirDono();

  const [profissionais, { regras, beneficiariosInativosEmUso }, beneficiariosAtivos, pendentes, semApuracao, produtosEmUso] =
    await Promise.all([
      prisma.profissional.findMany({ select: { id: true, nome: true, ativo: true } }),
      carregarRegrasAtuais(prisma),
      prisma.beneficiarioFinanceiro.count({ where: { ativo: true } }),
      carregarPendencias(prisma, filtroPendencias({ escopo: "GLOBAL" })),
      prisma.agendamento.count({ where: { status: "CONCLUIDO", apuracoes: { none: {} } } }),
      Promise.all([
        prisma.produto.count({ where: { ativo: true } }),
        prisma.apuracaoFinanceira.count({ where: { tipoItem: "PRODUTO" } }),
      ]).then(([a, b]) => a + b),
    ]);

  const pendenciasPorProfissional = new Map<string, { profissionalId: string; tipoItem: "SERVICO" | "PRODUTO"; quantidade: number }>();

  for (const p of pendentes) {
    const chave = `${p.profissional.id}:${p.tipoItem}`;
    const atual = pendenciasPorProfissional.get(chave) ?? { profissionalId: p.profissional.id, tipoItem: p.tipoItem, quantidade: 0 };
    atual.quantidade += 1;
    pendenciasPorProfissional.set(chave, atual);
  }

  const diagnostico = diagnosticarPendencias(pendentes, regras);

  return {
    geral: diagnosticarConfiguracaoGeral({
      profissionais,
      regras,
      beneficiariosAtivos,
      usaProdutos: produtosEmUso > 0,
      pendenciasPorTipo: { SERVICO: diagnostico.porTipo.SERVICO.total, PRODUTO: diagnostico.porTipo.PRODUTO.total },
      pendenciasPorProfissional: [...pendenciasPorProfissional.values()],
      beneficiariosInativosEmUso,
    }),
    pendencias: diagnostico,
    pendenciasAvaliadasLimite: pendentes.length === LIMITE_DIAGNOSTICO,
    atendimentosSemApuracao: semApuracao,
  };
});

// ---------------------------------------------------------------------------
// Histórico (auditoria) com filtros e paginação
// ---------------------------------------------------------------------------

export const adminListarAuditoriaFinanceira = createServerFn({ method: "GET" })
  .validator(
    z.object({
      entidade: z.enum(["", ...ENTIDADES_AUDITADAS] as [string, ...string[]]).optional(),
      acao: z.string().trim().max(60).optional().or(z.literal("")),
      pagina: z.number().int().min(1).max(10_000).default(1),
    }),
  )
  .handler(async ({ data }) => {
    const { prisma, exigirDono } = await deps();
    await exigirDono();

    const porPagina = 25;
    const where = {
      entidade: data.entidade ? data.entidade : { in: ENTIDADES_AUDITADAS },
      ...(data.acao ? { acao: data.acao } : {}),
    };

    const [registros, total, porAcao] = await Promise.all([
      prisma.registroAuditoria.findMany({
        where,
        orderBy: [{ criadoEm: "desc" }, { id: "desc" }],
        skip: (data.pagina - 1) * porPagina,
        take: porPagina,
        select: {
          id: true,
          entidade: true,
          entidadeId: true,
          acao: true,
          antes: true,
          depois: true,
          observacao: true,
          criadoEm: true,
          usuarioId: true,
        },
      }),
      prisma.registroAuditoria.count({ where }),
      prisma.registroAuditoria.groupBy({
        by: ["entidade", "acao"],
        where: { entidade: { in: ENTIDADES_AUDITADAS } },
        _count: { _all: true },
      }),
    ]);

    const ids = [...new Set(registros.map((r) => r.usuarioId).filter(Boolean))] as string[];
    const usuarios = ids.length
      ? await prisma.usuario.findMany({ where: { id: { in: ids } }, select: { id: true, nome: true } })
      : [];
    const nomes = new Map(usuarios.map((u) => [u.id, u.nome]));

    return {
      registros: registros.map((r) => ({
        ...r,
        usuarioNome: r.usuarioId ? (nomes.get(r.usuarioId) ?? "—") : "Sistema",
      })),
      total,
      pagina: data.pagina,
      totalPaginas: Math.max(1, Math.ceil(total / porPagina)),
      eventos: porAcao
        .map((g) => ({ entidade: g.entidade, acao: g.acao, quantidade: g._count._all }))
        .sort((a, b) => b.quantidade - a.quantidade),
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

/**
 * Saldos a repassar até a data de corte (competência anterior a `ate`), por
 * profissional e beneficiário, exceto a barbearia. Mesma regra usada pelo
 * registro de pagamento (calcularSaldoRepasse): líquido = pendente − valores
 * pagos e depois estornados ainda não compensados (estes, sem corte de data).
 * Com `profissionalId`, somente esse profissional.
 */
async function carregarSaldosRepasse(
  prisma: Prisma,
  ate: Date,
  profissionalId: string | null = null,
) {
  const alvo = profissionalId ? { profissionalId } : {};

  const [pendentes, aCompensar, profissionais, beneficiarios] = await Promise.all([
    prisma.lancamentoDistribuicao.groupBy({
      by: ["profissionalId", "beneficiarioId"],
      where: { ...alvo, status: "PENDENTE", dataCompetencia: { lt: ate } },
      _sum: { valorCentavos: true },
      _count: { _all: true },
    }),
    prisma.lancamentoDistribuicao.groupBy({
      by: ["profissionalId", "beneficiarioId"],
      where: { ...alvo, status: "ESTORNADO", pagoEm: { not: null }, compensadoEm: null },
      _sum: { valorCentavos: true },
    }),
    prisma.profissional.findMany({ select: { id: true, nome: true } }),
    prisma.beneficiarioFinanceiro.findMany({ select: { id: true, nome: true, tipo: true } }),
  ]);

  return montarSaldosRepasse({
    pendentes: pendentes.map((g) => ({
      profissionalId: g.profissionalId,
      beneficiarioId: g.beneficiarioId,
      valorCentavos: g._sum.valorCentavos ?? 0,
      quantidade: g._count._all,
    })),
    aCompensar: aCompensar.map((g) => ({
      profissionalId: g.profissionalId,
      beneficiarioId: g.beneficiarioId,
      valorCentavos: g._sum.valorCentavos ?? 0,
    })),
    nomesProfissionais: new Map(profissionais.map((p) => [p.id, p.nome])),
    beneficiarios: new Map(beneficiarios.map((b) => [b.id, { nome: b.nome, tipo: b.tipo }])),
  });
}

/** Saldos a repassar por profissional e beneficiário (exceto a própria barbearia). */
export const adminObterSaldosRepasse = createServerFn({ method: "GET" })
  .validator(saldosSchema)
  .handler(async ({ data }) => {
    const { prisma, exigirDono } = await deps();
    await exigirDono();

    return carregarSaldosRepasse(prisma, limiteAte(data.dataFinal));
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

// ---------------------------------------------------------------------------
// Visão gerencial (somente leitura)
// ---------------------------------------------------------------------------

const visaoGeralSchema = periodoBase
  .extend({ profissionalId: z.string().trim().max(60).optional().nullable().or(z.literal("")) })
  .superRefine(validarPeriodo);

/**
 * Visão gerencial de comissões e repasses de um período.
 *
 * Reutiliza o cálculo oficial dos indicadores (financeiro-profissional) sobre
 * os mesmos registros; nada é recalculado nem gravado. Datas:
 * - faturamento: data do atendimento / da venda / do pagamento da assinatura;
 * - comissões e distribuição: dataCompetencia das apurações ativas, com a
 *   situação ATUAL de cada lançamento (paga, pendente...);
 * - repasses pagos: PagamentoRepasse.pagoEm dentro do período (caixa);
 * - saldo a repassar: acumulado com competência até a data final (corte),
 *   o mesmo critério usado ao registrar um pagamento.
 */
export const adminVisaoGeralComissoes = createServerFn({ method: "GET" })
  .validator(visaoGeralSchema)
  .handler(async ({ data }) => {
    const { prisma, exigirDono, carregarEntradaIndicadores } = await deps();
    await exigirDono();

    const { inicio, fimExclusivo } = obterLimitesConsultaUtc(data);

    const profissional = data.profissionalId
      ? await prisma.profissional.findUnique({
          where: { id: data.profissionalId },
          select: { id: true, nome: true, ativo: true },
        })
      : null;

    if (data.profissionalId && !profissional) {
      throw new Error("Profissional não encontrado.");
    }

    const profissionalId = profissional?.id ?? null;

    const [entrada, repassesPagos, saldos] = await Promise.all([
      carregarEntradaIndicadores(prisma, { inicio, fimExclusivo, profissionalId }),
      // Caixa: tudo o que foi pago no período, a profissionais e beneficiários.
      // No recorte individual, somente os pagamentos a esse profissional.
      prisma.pagamentoRepasse.groupBy({
        by: ["profissionalId", "beneficiarioId"],
        where: {
          pagoEm: { gte: inicio, lt: fimExclusivo },
          ...(profissionalId ? { profissionalId } : {}),
        },
        _sum: { valorCentavos: true, valorCompensadoCentavos: true },
        _count: { _all: true },
      }),
      carregarSaldosRepasse(prisma, limiteAte(data.dataFinal), profissionalId),
    ]);

    const indicadores = calcularIndicadoresFinanceiros(entrada);
    const base = profissional
      ? indicadores.profissionais.find((p) => p.profissional.id === profissional.id)
      : null;
    const c = indicadores.consolidado;

    const distribuicao = montarDistribuicao(
      base
        ? {
            faturamentoCentavos: base.receita.liquidoCentavos,
            comissoesCentavos: base.comissoes.geradasCentavos,
            barbeariaCentavos: base.participacoes.barbeariaCentavos,
            demaisCentavos: base.participacoes.proprietarioEDemaisCentavos,
            semDefinicaoCentavos: base.pendencias.valorSemDefinicaoCentavos,
          }
        : {
            faturamentoCentavos: c.receitaTotalCentavos,
            comissoesCentavos: c.comissoesGeradasCentavos,
            barbeariaCentavos: c.participacaoBarbeariaCentavos,
            demaisCentavos: c.participacaoDemaisCentavos,
            semDefinicaoCentavos: c.valorSemDefinicaoCentavos,
          },
    );

    // Participações por beneficiário: soma, por beneficiário, das participações
    // já calculadas para cada profissional (mesmos lançamentos).
    const porBeneficiario = new Map<
      string,
      { beneficiarioId: string; nome: string; tipo: string; valorCentavos: number }
    >();
    for (const p of base ? [base] : indicadores.profissionais) {
      for (const b of p.participacoes.porBeneficiario) {
        const atual = porBeneficiario.get(b.beneficiarioId) ?? { ...b, valorCentavos: 0 };
        atual.valorCentavos += b.valorCentavos;
        porBeneficiario.set(b.beneficiarioId, atual);
      }
    }

    const totalRepasses = repassesPagos.reduce((s, g) => s + (g._sum.valorCentavos ?? 0), 0);
    const repassesProfissionais = repassesPagos
      .filter((g) => g.profissionalId)
      .reduce((s, g) => s + (g._sum.valorCentavos ?? 0), 0);

    return {
      periodo: { dataInicial: data.dataInicial, dataFinal: data.dataFinal },
      profissional,
      indicadores,
      evolucao: montarEvolucao(entrada, data),
      distribuicao,
      participacoesPorBeneficiario: [...porBeneficiario.values()].sort(
        (a, b) => b.valorCentavos - a.valorCentavos,
      ),
      repassesPagos: {
        totalCentavos: totalRepasses,
        profissionaisCentavos: repassesProfissionais,
        beneficiariosCentavos: totalRepasses - repassesProfissionais,
        compensadoCentavos: repassesPagos.reduce(
          (s, g) => s + (g._sum.valorCompensadoCentavos ?? 0),
          0,
        ),
        quantidade: repassesPagos.reduce((s, g) => s + g._count._all, 0),
      },
      saldos: {
        dataCorte: data.dataFinal,
        itens: saldos,
        liquidoTotalCentavos: saldos.reduce((s, i) => s + Math.max(0, i.liquidoCentavos), 0),
        aCompensarTotalCentavos: saldos.reduce((s, i) => s + i.aCompensarCentavos, 0),
      },
    };
  });
