import { createServerFn } from "@tanstack/react-start";
import { prisma } from "@/lib/prisma.server";
import { obterUsuarioAtual } from "@/lib/session.server";

export const clienteLinksPlanosRecorrentes = createServerFn({ method: "GET" })
  .handler(async () => {
    const usuario = await obterUsuarioAtual();
    if (!usuario || usuario.papel !== "CLIENTE") throw new Error("Acesso negado.");
    const acesso = await prisma.solicitacaoAssinatura.findFirst({
      where: { clienteId: usuario.id, status: "APROVADA" }, select: { id: true },
    });
    if (!acesso) return {} as Record<string, string>;
    const planos = await prisma.planoAssinatura.findMany({
      where: { ativo: true, permiteRecorrencia: true, linkRecorrencia: { not: null } },
      select: { id: true, linkRecorrencia: true },
    });
    const links: Record<string, string> = {};
    for (const plano of planos) {
      if (!plano.linkRecorrencia) continue;
      try {
        const url = new URL(plano.linkRecorrencia);
        const host = url.hostname.toLowerCase();
        if (url.protocol === "https:" && (host === "infinitepay.io" || host.endsWith(".infinitepay.io"))) links[plano.id] = url.toString();
      } catch { /* Link inválido fica indisponível */ }
    }
    return links;
  });
