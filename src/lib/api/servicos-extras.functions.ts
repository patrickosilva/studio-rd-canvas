import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { validarPeriodoFinanceiro } from "../financeiro-periodo";

/*
 * Métricas de Serviços Extras (somente leitura, exclusivas do administrador).
 * A permissão é verificada no servidor em cada chamada, antes de qualquer consulta.
 */

async function deps() {
  const [{ prisma }, { exigirDono }, metricas] = await Promise.all([
    import("../prisma.server"),
    import("../permissoes.server"),
    import("../servicos-extras-metricas.server"),
  ]);

  return { prisma, exigirDono, ...metricas };
}

const camposFiltro = {
  dataInicial: z.string().trim(),
  dataFinal: z.string().trim(),
  // Identificadores técnicos, nunca nomes. Vazio/ausente = todos.
  profissionalId: z.string().trim().max(60).optional().nullable(),
  servicoId: z.string().trim().max(60).optional().nullable(),
};

function conferirPeriodo(
  valor: { dataInicial: string; dataFinal: string },
  contexto: z.RefinementCtx,
) {
  const validacao = validarPeriodoFinanceiro(valor.dataInicial, valor.dataFinal);

  if (!validacao.valido) {
    contexto.addIssue({ code: z.ZodIssueCode.custom, message: validacao.mensagem });
  }
}

const filtroSchema = z.object(camposFiltro).superRefine(conferirPeriodo);
const listagemSchema = z
  .object({ ...camposFiltro, pagina: z.number().int().min(1).max(100_000).default(1) })
  .superRefine(conferirPeriodo);

export const adminMetricasServicosExtras = createServerFn({ method: "GET" })
  .validator(filtroSchema)
  .handler(async ({ data }) => {
    const { prisma, exigirDono, consultarMetricasExtras } = await deps();
    await exigirDono();

    return consultarMetricasExtras(prisma, data);
  });

export const adminListarServicosExtras = createServerFn({ method: "GET" })
  .validator(listagemSchema)
  .handler(async ({ data }) => {
    const { prisma, exigirDono, listarExtrasRealizados } = await deps();
    await exigirDono();

    return listarExtrasRealizados(prisma, data);
  });

export const adminOpcoesServicosExtras = createServerFn({ method: "GET" }).handler(async () => {
  const { prisma, exigirDono, listarOpcoesFiltroExtras } = await deps();
  await exigirDono();

  return listarOpcoesFiltroExtras(prisma);
});
