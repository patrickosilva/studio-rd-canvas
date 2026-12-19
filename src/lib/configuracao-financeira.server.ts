import type { Prisma, TipoBeneficiario, TipoItemFinanceiro } from "../generated/prisma/client";
import { registrarAuditoria } from "./auditoria.server";
import { BPS_TOTAL, formatarBps, validarRegraDistribuicao } from "./financeiro-calculo";

/*
 * Gravação das regras financeiras (comissões, beneficiários e distribuição).
 *
 * Fonte única usada pelas telas avulsas e pelo assistente de configuração.
 * Todas as funções recebem o client da transação do chamador: o assistente
 * grava tudo numa única transação (ou nada, em caso de erro).
 * Regras são versionadas: nunca editadas, sempre encerradas e recriadas.
 */

type Tx = Prisma.TransactionClient;

export function chaveRegraComissao(profissionalId: string, tipoItem: string, itemId?: string | null) {
  return `${profissionalId}:${tipoItem}:${itemId || "PADRAO"}`;
}

/** Soma das parcelas fixas da distribuição vigente do tipo (0 se não houver). */
export async function parcelasVigentesBps(tx: Tx, tipoItem: TipoItemFinanceiro): Promise<number> {
  const distribuicao = await tx.regraDistribuicao.findFirst({
    where: { tipoItem, chaveAtiva: { not: null } },
    select: { parcelas: { select: { percentualBps: true } } },
  });

  return distribuicao?.parcelas.reduce((s, p) => s + p.percentualBps, 0) ?? 0;
}

/** Mensagem de erro se a comissão não couber com as parcelas fixas; senão null. */
export function erroComissaoComParcelas(percentualBps: number, parcelasBps: number): string | null {
  if (percentualBps + parcelasBps <= BPS_TOTAL) {
    return null;
  }

  return `Com ${formatarBps(percentualBps)} de comissão, a soma com as parcelas fixas da distribuição (${formatarBps(
    parcelasBps,
  )}) passaria de 100%. Máximo permitido: ${formatarBps(BPS_TOTAL - parcelasBps)}.`;
}

/**
 * Cria, altera (nova versão) ou remove (percentualBps null) uma regra de
 * comissão. Não valida percentuais contra a distribuição: o chamador faz isso.
 */
export async function aplicarRegraComissao(
  tx: Tx,
  params: {
    profissional: { id: string; nome: string };
    tipoItem: TipoItemFinanceiro;
    item: { id: string; nome: string } | null;
    percentualBps: number | null;
    usuarioId: string;
    agora: Date;
  },
): Promise<"SALVO" | "SEM_ALTERACAO"> {
  const itemId = params.item?.id ?? null;
  const chave = chaveRegraComissao(params.profissional.id, params.tipoItem, itemId);
  const descricao = `${params.profissional.nome} · ${params.tipoItem === "SERVICO" ? "Serviços" : "Produtos"} · ${
    params.item ? params.item.nome : "Padrão"
  }`;

  const atual = await tx.regraComissao.findUnique({
    where: { chaveAtiva: chave },
    select: { id: true, percentualBps: true },
  });

  if ((atual?.percentualBps ?? null) === params.percentualBps) {
    return "SEM_ALTERACAO";
  }

  if (atual) {
    // Encerramento condicional: se outra operação já encerrou esta versão,
    // a contagem não bate e a transação inteira é desfeita.
    const { count } = await tx.regraComissao.updateMany({
      where: { id: atual.id, chaveAtiva: chave },
      data: { vigenteAte: params.agora, chaveAtiva: null, encerradoPorUsuarioId: params.usuarioId },
    });

    if (count !== 1) {
      throw new Error("REGRA_CONCORRENTE");
    }
  }

  if (params.percentualBps !== null) {
    await tx.regraComissao.create({
      data: {
        profissionalId: params.profissional.id,
        tipoItem: params.tipoItem,
        servicoId: params.tipoItem === "SERVICO" ? itemId : null,
        produtoId: params.tipoItem === "PRODUTO" ? itemId : null,
        percentualBps: params.percentualBps,
        vigenteDesde: params.agora,
        chaveAtiva: chave,
        criadoPorUsuarioId: params.usuarioId,
      },
    });
  }

  await registrarAuditoria(tx, {
    entidade: "RegraComissao",
    entidadeId: chave,
    acao: params.percentualBps === null ? "REMOCAO" : atual ? "ALTERACAO" : "CRIACAO",
    usuarioId: params.usuarioId,
    antes: atual ? { regra: descricao, percentual: formatarBps(atual.percentualBps) } : null,
    depois:
      params.percentualBps === null ? null : { regra: descricao, percentual: formatarBps(params.percentualBps) },
  });

  return "SALVO";
}

export type ParcelaEntrada = { beneficiarioId: string; percentualBps: number };

/**
 * Valida uma nova regra de distribuição com os dados atuais (beneficiários
 * ativos e comissões vigentes de profissionais ativos).
 */
export async function validarNovaDistribuicao(
  tx: Tx,
  params: { tipoItem: TipoItemFinanceiro; parcelas: ParcelaEntrada[]; beneficiarioRestanteId: string },
): Promise<
  | { ok: false; mensagem: string }
  | { ok: true; parcelas: ParcelaEntrada[]; nomes: Map<string, string> }
> {
  const parcelas = params.parcelas.filter((p) => p.percentualBps > 0);
  const validacao = validarRegraDistribuicao(parcelas, params.beneficiarioRestanteId);

  if (!validacao.valida) {
    return { ok: false, mensagem: validacao.erros.join(" ") };
  }

  if (parcelas.some((p) => p.beneficiarioId === params.beneficiarioRestanteId)) {
    return { ok: false, mensagem: "Quem recebe o restante não pode ter também uma parcela fixa." };
  }

  const ids = [...new Set([...parcelas.map((p) => p.beneficiarioId), params.beneficiarioRestanteId])];
  const beneficiarios = await tx.beneficiarioFinanceiro.findMany({
    where: { id: { in: ids }, ativo: true },
    select: { id: true, nome: true },
  });

  if (beneficiarios.length !== ids.length) {
    return { ok: false, mensagem: "Algum beneficiário não existe ou está inativo." };
  }

  // A regra precisa comportar a maior comissão vigente de cada profissional ativo.
  const comissoes = await tx.regraComissao.findMany({
    where: { chaveAtiva: { not: null }, tipoItem: params.tipoItem, profissional: { ativo: true } },
    select: { percentualBps: true, profissional: { select: { nome: true } } },
  });

  const excedentes = comissoes.filter((c) => c.percentualBps + validacao.percentualParcelasBps > BPS_TOTAL);

  if (excedentes.length > 0) {
    const nomes = [...new Set(excedentes.map((c) => `${c.profissional.nome} (${formatarBps(c.percentualBps)})`))];

    return {
      ok: false,
      mensagem: `As parcelas somam ${formatarBps(validacao.percentualParcelasBps)} e não comportam a comissão de: ${nomes.join(
        ", ",
      )}. Máximo de parcelas fixas possível: ${formatarBps(
        BPS_TOTAL - Math.max(...comissoes.map((c) => c.percentualBps)),
      )}.`,
    };
  }

  return { ok: true, parcelas, nomes: new Map(beneficiarios.map((b) => [b.id, b.nome])) };
}

/** Encerra a distribuição vigente do tipo (se houver) e cria a nova versão. */
export async function aplicarRegraDistribuicao(
  tx: Tx,
  params: {
    tipoItem: TipoItemFinanceiro;
    parcelas: ParcelaEntrada[];
    beneficiarioRestanteId: string;
    nomes: Map<string, string>;
    observacao: string | null;
    usuarioId: string;
    agora: Date;
  },
) {
  const atual = await tx.regraDistribuicao.findUnique({
    where: { chaveAtiva: params.tipoItem },
    select: {
      id: true,
      versao: true,
      beneficiarioRestante: { select: { nome: true } },
      parcelas: { select: { percentualBps: true, beneficiario: { select: { nome: true } } } },
    },
  });

  const ultima = await tx.regraDistribuicao.findFirst({
    where: { tipoItem: params.tipoItem },
    orderBy: { versao: "desc" },
    select: { versao: true },
  });

  if (atual) {
    const { count } = await tx.regraDistribuicao.updateMany({
      where: { id: atual.id, chaveAtiva: params.tipoItem },
      data: { vigenteAte: params.agora, chaveAtiva: null, encerradoPorUsuarioId: params.usuarioId },
    });

    if (count !== 1) {
      throw new Error("REGRA_CONCORRENTE");
    }
  }

  const nova = await tx.regraDistribuicao.create({
    data: {
      tipoItem: params.tipoItem,
      versao: (ultima?.versao ?? 0) + 1,
      beneficiarioRestanteId: params.beneficiarioRestanteId,
      vigenteDesde: params.agora,
      chaveAtiva: params.tipoItem,
      observacao: params.observacao,
      criadoPorUsuarioId: params.usuarioId,
      parcelas: { create: params.parcelas },
    },
    select: { id: true, versao: true },
  });

  await registrarAuditoria(tx, {
    entidade: "RegraDistribuicao",
    entidadeId: nova.id,
    acao: atual ? "NOVA_VERSAO" : "CRIACAO",
    usuarioId: params.usuarioId,
    antes: atual
      ? {
          tipo: params.tipoItem,
          versao: atual.versao,
          parcelas: atual.parcelas.map((p) => `${p.beneficiario.nome}: ${formatarBps(p.percentualBps)}`),
          restante: atual.beneficiarioRestante.nome,
        }
      : null,
    depois: {
      tipo: params.tipoItem,
      versao: nova.versao,
      parcelas: params.parcelas.map((p) => `${params.nomes.get(p.beneficiarioId)}: ${formatarBps(p.percentualBps)}`),
      restante: params.nomes.get(params.beneficiarioRestanteId) ?? "",
    },
  });

  return nova;
}

/**
 * Cadastra um beneficiário. Se já existir um ativo com o mesmo nome e tipo
 * (ex.: assistente repetido após falha de rede), reaproveita-o em vez de
 * duplicar.
 */
export async function obterOuCriarBeneficiario(
  tx: Tx,
  params: { nome: string; tipo: TipoBeneficiario; usuarioId: string },
) {
  const existente = await tx.beneficiarioFinanceiro.findFirst({
    where: { nome: { equals: params.nome, mode: "insensitive" }, tipo: params.tipo, ativo: true },
    select: { id: true, nome: true },
  });

  if (existente) {
    return { ...existente, criado: false };
  }

  const dados = { nome: params.nome, tipo: params.tipo, ativo: true };
  const registro = await tx.beneficiarioFinanceiro.create({ data: dados, select: { id: true, nome: true } });

  await registrarAuditoria(tx, {
    entidade: "BeneficiarioFinanceiro",
    entidadeId: registro.id,
    acao: "CRIACAO",
    usuarioId: params.usuarioId,
    antes: null,
    depois: dados,
  });

  return { ...registro, criado: true };
}

/** Erros esperados de concorrência (violação de chave única ou encerramento condicional). */
export function erroConcorrenciaRegra(error: unknown): boolean {
  return (
    (error instanceof Error && error.message === "REGRA_CONCORRENTE") ||
    (typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "P2002")
  );
}
