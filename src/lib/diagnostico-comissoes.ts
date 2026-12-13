import {
  BPS_TOTAL,
  diagnosticarRegrasItem,
  formatarBps,
  type CodigoPendencia,
  type ParcelaDistribuicao,
  type RegraComissaoResumo,
  type TipoItemFinanceiro,
} from "./financeiro-calculo.ts";

/*
 * Diagnóstico administrativo de comissões (arquivo puro).
 *
 * Distingue:
 * - configuração GERAL ausente (ex.: profissional sem comissão padrão), que
 *   só afeta itens sem regra específica: é um alerta, não um bloqueio;
 * - configuração que IMPEDE uma apuração concreta (pendência real), avaliada
 *   com o mesmo critério do motor (regra específica prevalece sobre a padrão).
 */

export type DestinoCorrecao = "COMISSOES" | "DISTRIBUICAO" | "BENEFICIARIOS" | "CUSTOS";

export const ROTULO_CODIGO: Record<
  CodigoPendencia,
  { titulo: string; destino: DestinoCorrecao; orientacao: string }
> = {
  SEM_COMISSAO: {
    titulo: "Comissão do profissional não configurada",
    destino: "COMISSOES",
    orientacao:
      "Em Comissões, defina a comissão padrão de serviços/produtos do profissional (0% é válido) ou uma comissão específica para o item.",
  },
  SEM_DISTRIBUICAO: {
    titulo: "Regra de distribuição ausente",
    destino: "DISTRIBUICAO",
    orientacao:
      "Em Distribuição, crie a regra do tipo (serviços ou produtos) e defina quem recebe o restante.",
  },
  DISTRIBUICAO_INVALIDA: {
    titulo: "Regra de distribuição incompleta",
    destino: "DISTRIBUICAO",
    orientacao:
      "Em Distribuição, confira as parcelas e o beneficiário do restante (obrigatório e ativo).",
  },
  PERCENTUAIS_INCOMPATIVEIS: {
    titulo: "Comissão + parcelas acima de 100%",
    destino: "COMISSOES",
    orientacao:
      "Reduza a comissão do profissional ou as parcelas fixas da distribuição para que a soma não passe de 100%.",
  },
  BASE_INVALIDA: {
    titulo: "Valor da transação inválido",
    destino: "COMISSOES",
    orientacao:
      "O valor registrado da transação é inválido. Revise o atendimento ou a venda em Ajustes.",
  },
};

export type PendenciaParaDiagnostico = {
  id: string;
  tipoItem: TipoItemFinanceiro;
  servicoId: string | null;
  produtoId: string | null;
  profissional: { id: string; nome: string };
  baseCalculoCentavos: number;
};

export type RegrasAtuais = {
  comissoesPorProfissional: Map<string, RegraComissaoResumo[]>;
  distribuicao: Partial<
    Record<
      TipoItemFinanceiro,
      { parcelas: ParcelaDistribuicao[]; restante: { beneficiarioId: string; nome: string } | null }
    >
  >;
};

export type GrupoMotivo = {
  codigo: CodigoPendencia;
  mensagem: string;
  quantidade: number;
  titulo: string;
  destino: DestinoCorrecao;
  orientacao: string;
};

/** Agrupa motivos (codigo + mensagem) mantendo a contagem. */
export function agruparMotivos(
  motivos: { codigo: CodigoPendencia; mensagem: string }[],
): GrupoMotivo[] {
  const mapa = new Map<string, GrupoMotivo>();

  for (const motivo of motivos) {
    const chave = `${motivo.codigo}|${motivo.mensagem}`;
    const atual = mapa.get(chave);

    if (atual) {
      atual.quantidade += 1;
    } else {
      mapa.set(chave, { ...motivo, quantidade: 1, ...ROTULO_CODIGO[motivo.codigo] });
    }
  }

  return [...mapa.values()].sort((a, b) => b.quantidade - a.quantidade);
}

/** Pendências reais avaliadas com as regras vigentes agora. */
export function diagnosticarPendencias(
  pendencias: PendenciaParaDiagnostico[],
  regras: RegrasAtuais,
) {
  let regularizaveis = 0;
  const motivos: { codigo: CodigoPendencia; mensagem: string }[] = [];

  for (const p of pendencias) {
    const resultado = diagnosticarRegrasItem({
      tipoItem: p.tipoItem,
      servicoId: p.servicoId,
      produtoId: p.produtoId,
      profissional: p.profissional,
      baseCalculoCentavos: p.baseCalculoCentavos,
      regrasComissao: regras.comissoesPorProfissional.get(p.profissional.id) ?? [],
      distribuicao: regras.distribuicao[p.tipoItem] ?? null,
    });

    if (resultado.pendencias.length === 0 && resultado.distribuicao?.ok) {
      regularizaveis += 1;
    } else {
      motivos.push(...resultado.pendencias);
    }
  }

  return { total: pendencias.length, regularizaveis, motivos: agruparMotivos(motivos) };
}

export type AlertaConfiguracao = {
  nivel: "BLOQUEIO" | "ALERTA";
  titulo: string;
  detalhe: string;
  destino: DestinoCorrecao;
};

/**
 * Situação geral da configuração (independe de existir pendência).
 * Um profissional com regras específicas mas sem padrão gera ALERTA (afeta
 * apenas itens sem regra específica), nunca bloqueio genérico.
 */
export function diagnosticarConfiguracaoGeral(params: {
  profissionais: { id: string; nome: string; ativo: boolean }[];
  regras: RegrasAtuais;
  beneficiariosAtivos: number;
}): AlertaConfiguracao[] {
  const alertas: AlertaConfiguracao[] = [];

  if (params.beneficiariosAtivos === 0) {
    alertas.push({
      nivel: "BLOQUEIO",
      titulo: "Nenhum beneficiário cadastrado",
      detalhe:
        "Cadastre ao menos quem recebe o restante (ex.: a própria barbearia) antes de criar as regras de distribuição.",
      destino: "BENEFICIARIOS",
    });
  }

  for (const tipo of ["SERVICO", "PRODUTO"] as const) {
    const rotulo = tipo === "SERVICO" ? "serviços" : "produtos";
    const distribuicao = params.regras.distribuicao[tipo];

    if (!distribuicao) {
      alertas.push({
        nivel: "BLOQUEIO",
        titulo: `Sem regra de distribuição de ${rotulo}`,
        detalhe: `Nenhuma transação de ${rotulo} consegue ser apurada sem essa regra.`,
        destino: "DISTRIBUICAO",
      });
      continue;
    }

    if (!distribuicao.restante) {
      alertas.push({
        nivel: "BLOQUEIO",
        titulo: `Distribuição de ${rotulo} sem beneficiário do restante`,
        detalhe: "Defina quem recebe o valor que sobra após a comissão e as parcelas.",
        destino: "DISTRIBUICAO",
      });
    }

    const parcelas = distribuicao.parcelas.reduce((s, p) => s + p.percentualBps, 0);

    for (const profissional of params.profissionais.filter((p) => p.ativo)) {
      const regras = (params.regras.comissoesPorProfissional.get(profissional.id) ?? []).filter(
        (r) => r.tipoItem === tipo,
      );
      const padrao = regras.find((r) => !r.servicoId && !r.produtoId);
      const especificas = regras.filter((r) => r.servicoId || r.produtoId);

      if (!padrao) {
        alertas.push({
          nivel: "ALERTA",
          titulo: `${profissional.nome}: sem comissão padrão de ${rotulo}`,
          detalhe:
            especificas.length > 0
              ? `Há ${especificas.length} regra(s) específica(s), que continuam valendo. Itens sem regra específica ficarão pendentes.`
              : `Todas as transações de ${rotulo} deste profissional ficarão pendentes até haver regra (0% é válido).`,
          destino: "COMISSOES",
        });
      }

      for (const regra of regras) {
        if (regra.percentualBps + parcelas > BPS_TOTAL) {
          alertas.push({
            nivel: "BLOQUEIO",
            titulo: `${profissional.nome}: comissão de ${formatarBps(regra.percentualBps)} incompatível`,
            detalhe: `Somada às parcelas fixas (${formatarBps(parcelas)}) passa de 100%. As transações afetadas ficarão pendentes.`,
            destino: "COMISSOES",
          });
        }
      }
    }
  }

  return alertas;
}

export type TotaisLote = {
  processadas: number;
  regularizadas: number;
  aindaPendentes: number;
  jaProcessadas: number;
  falhas: number;
};

export type SituacaoRegularizacao =
  | "SEM_PENDENCIAS"
  | "SUCESSO_COMPLETO"
  | "SUCESSO_PARCIAL"
  | "NENHUMA_REGULARIZADA"
  | "ERRO_TECNICO";

/** Classificação exibida ao administrador ao fim do processamento. */
export function classificarRegularizacao(
  totais: TotaisLote & { encontradas: number },
): SituacaoRegularizacao {
  if (totais.encontradas === 0 && totais.processadas === 0) {
    return "SEM_PENDENCIAS";
  }

  if (totais.falhas > 0 && totais.regularizadas === 0) {
    return "ERRO_TECNICO";
  }

  if (totais.regularizadas === 0) {
    return "NENHUMA_REGULARIZADA";
  }

  if (totais.aindaPendentes > 0 || totais.falhas > 0) {
    return "SUCESSO_PARCIAL";
  }

  return "SUCESSO_COMPLETO";
}
