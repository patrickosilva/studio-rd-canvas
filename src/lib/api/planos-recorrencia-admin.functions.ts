import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { prisma } from "@/lib/prisma.server";
import { obterUsuarioAtual } from "@/lib/session.server";

const editar = z.object({
  planoId: z.string().min(1),
  nome: z.string().trim().min(2).max(80),
  descricao: z.string().max(500),
  precoCentavos: z.number().int().min(0),
  cortesPorCiclo: z.number().int().min(1),
  duracaoMeses: z.number().int().min(1).max(365),
  permiteRecorrencia: z.boolean(),
  linkRecorrencia: z.string().trim().max(2048),
});

function linkOficial(valor: string) {
  try {
    const url = new URL(valor);
    const host = url.hostname.toLowerCase();
    return url.protocol === "https:" &&
      (host === "infinitepay.io" || host.endsWith(".infinitepay.io"));
  } catch {
    return false;
  }
}

async function exigirDono() {
  const usuario = await obterUsuarioAtual();
  if (!usuario || usuario.papel !== "DONO") throw new Error("Acesso negado.");
}

export const adminListarPlanosRecorrencia = createServerFn({ method: "GET" })
  .handler(async () => {
    await exigirDono();
    return prisma.planoAssinatura.findMany({
      where: { ativo: true }, orderBy: { criadoEm: "desc" },
      select: {
        id: true, nome: true, descricao: true, precoCentavos: true,
        cortesPorCiclo: true, duracaoMeses: true,
        permiteRecorrencia: true, linkRecorrencia: true,
      },
    });
  });

export const adminEditarPlanoRecorrencia = createServerFn({ method: "POST" })
  .validator(editar)
  .handler(async ({ data }) => {
    await exigirDono();
    const url = data.linkRecorrencia.trim();
    if (url && !linkOficial(url)) return {
      sucesso: false, mensagem: "Informe um link HTTPS oficial da InfinitePay.",
    };
    if (data.permiteRecorrencia && !url) return {
      sucesso: false, mensagem: "Cadastre o link InfinitePay antes de habilitar a recorrência.",
    };
    return prisma.$transaction(async (tx) => {
      const atual = await tx.planoAssinatura.findUnique({
        where: { id: data.planoId },
        select: { id: true, precoCentavos: true, cortesPorCiclo: true, duracaoMeses: true },
      });
      if (!atual) return { sucesso: false, mensagem: "Plano não encontrado." };
      const mudouCondicao = atual.precoCentavos !== data.precoCentavos ||
        atual.cortesPorCiclo !== data.cortesPorCiclo || atual.duracaoMeses !== data.duracaoMeses;
      if (mudouCondicao) {
        const [assinaturas, pedidos] = await Promise.all([
          tx.assinaturaCliente.count({ where: { planoId: atual.id } }),
          tx.pedidoAssinatura.count({ where: { planoId: atual.id } }),
        ]);
        if (assinaturas > 0 || pedidos > 0) return {
          sucesso: false,
          mensagem: "Este plano já possui vendas ou pedidos. Crie outro plano para alterar preço, cortes ou duração, preservando contratos anteriores.",
        };
      }
      const nomeExistente = await tx.planoAssinatura.findFirst({
        where: { nome: { equals: data.nome, mode: "insensitive" }, id: { not: data.planoId } },
        select: { id: true },
      });
      if (nomeExistente) return { sucesso: false, mensagem: "Já existe um plano com esse nome." };
      await tx.planoAssinatura.update({
        where: { id: data.planoId },
        data: {
          nome: data.nome, descricao: data.descricao.trim() || null,
          precoCentavos: data.precoCentavos, cortesPorCiclo: data.cortesPorCiclo,
          duracaoMeses: data.duracaoMeses,
          permiteRecorrencia: data.permiteRecorrencia,
          linkRecorrencia: data.permiteRecorrencia ? url : null,
        },
      });
      return { sucesso: true, mensagem: "Plano atualizado com sucesso." };
    });
  });
