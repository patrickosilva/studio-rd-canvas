import { createServerFn } from "@tanstack/react-start";

import { prisma } from "../prisma.server";
import { obterUsuarioAtual } from "../session.server";

/**
 * Links públicos de planos criados pelo estabelecimento em
 * InfinitePay > Planos e Recorrências.
 *
 * INFINITEPAY_RECORRENCIA_LINKS_JSON='{"id-do-plano-studio-rd":"https://..."}'
 *
 * AVISO: estes links NÃO utilizam a API de Checkout Integrado.
 * A InfinitePay gerencia a cobrança; não existe conciliação automática
 * de parcelas recorrentes pela API atual do checkout.
 */
export const clienteLinksPlanosRecorrentes = createServerFn({
  method: "GET",
}).handler(async () => {
  const usuario = await obterUsuarioAtual();
  if (!usuario || usuario.papel !== "CLIENTE") {
    throw new Error("Acesso negado.");
  }

  const ids = await prisma.planoAssinatura.findMany({
    where: { ativo: true },
    select: { id: true },
  });
  const permitidos = new Set(ids.map((plano) => plano.id));

  let configuracao: unknown = {};
  try {
    configuracao = JSON.parse(process.env.INFINITEPAY_RECORRENCIA_LINKS_JSON || "{}");
  } catch {
    console.error("[AssinaturaRecorrencia] JSON de links inválido.");
    return {} as Record<string, string>;
  }

  if (!configuracao || typeof configuracao !== "object" || Array.isArray(configuracao)) {
    return {} as Record<string, string>;
  }

  const links: Record<string, string> = {};
  for (const [id, valor] of Object.entries(configuracao)) {
    if (!permitidos.has(id) || typeof valor !== "string") continue;
    try {
      const url = new URL(valor);
      const hostname = url.hostname.toLowerCase();
      if (url.protocol !== "https:" ||
          !(hostname === "infinitepay.io" || hostname.endsWith(".infinitepay.io"))) {
        console.warn("[AssinaturaRecorrencia] Link inválido configurado para plano.");
        continue;
      }
      links[id] = url.toString();
    } catch {
      console.warn("[AssinaturaRecorrencia] URL recorrente malformada.");
    }
  }
  return links;
});
