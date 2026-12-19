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
 *
 * Serviços e produtos são avaliados de forma independente: a falta de
 * configuração de produtos nunca é apontada como bloqueio de serviços.
 */

/** ASSISTENTE = abrir o assistente "Configurar comissões e distribuição". */
export type DestinoCorrecao = "COMISSOES" | "DISTRIBUICAO" | "BENEFICIARIOS" | "CUSTOS" | "ASSISTENTE";

export const ROTULO_CODIGO: Record<
  CodigoPendencia,
  { titulo: string; destino: DestinoCorrecao; impacto: string; orientacao: string }
> = {
  SEM_COMISSAO: {
    titulo: "Comissão do profissional não definida",
    destino: "COMISSOES",
    impacto: "Sem saber a comissão, o sistema não consegue dividir o valor dessas transações.",
    orientacao:
      "Defina a comissão do profissional (0% também é aceito). Depois, regularize as pendências.",
  },
  SEM_DISTRIBUICAO: {
    titulo: "Falta definir quem fica com o valor restante",
    destino: "ASSISTENTE",
    impacto: "Sem essa definição, nenhuma transação desse tipo consegue ser dividida.",
    orientacao:
      "Use “Configurar comissões e distribuição” e escolha quem recebe o restante (por exemplo, a própria barbearia).",
  },
  DISTRIBUICAO_INVALIDA: {
    titulo: "Distribuição incompleta",
    destino: "DISTRIBUICAO",
    impacto: "A divisão não pode ser feita com a regra atual.",
    orientacao: "Abra Distribuição, confira as parcelas e quem recebe o restante e salve novamente.",
  },
  PERCENTUAIS_INCOMPATIVEIS: {
    titulo: "Comissão + parcelas passam de 100%",
    destino: "COMISSOES",
    impacto: "A divisão daria mais do que o valor recebido, então não é feita.",
    orientacao:
      "Reduza a comissão do profissional ou as parcelas fixas da distribuição para que a soma não passe de 100%.",
  },
  BASE_INVALIDA: {
    titulo: "Valor da transação inválido",
    destino: "COMISSOES",
    impacto: "O valor registrado não permite o cálculo.",
    orientacao: "Revise o valor do atendimento ou da venda e salve novamente.",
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
  impacto: string;
  orientacao: string;
  profissionalId?: string;
};

/** Agrupa motivos (codigo + mensagem) mantendo a contagem. */
export function agruparMotivos(
  motivos: { codigo: CodigoPendencia; mensagem: string; profissionalId?: string }[],
): GrupoMotivo[] {
  const mapa = new Map<string, GrupoMotivo>();

  for (const motivo of motivos) {
    const chave = `${motivo.codigo}|${motivo.mensagem}`;
    const atual = mapa.get(chave);

    if (atual) {
      atual.quantidade += 1;
    } else {
      mapa.set(chave, { ...ROTULO_CODIGO[motivo.codigo], ...motivo, quantidade: 1 });
    }
  }

  return [...mapa.values()].sort((a, b) => b.quantidade - a.quantidade);
}

export type ResumoPendenciasProfissional = {
  profissionalId: string;
  nome: string;
  total: number;
  semComissao: number;
};

/** Pendências reais avaliadas com as regras vigentes agora. */
export function diagnosticarPendencias(
  pendencias: PendenciaParaDiagnostico[],
  regras: RegrasAtuais,
) {
  let regularizaveis = 0;
  let valorTotalCentavos = 0;
  let valorRegularizavelCentavos = 0;
  const porTipo: Record<TipoItemFinanceiro, { total: number; regularizaveis: number }> = {
    SERVICO: { total: 0, regularizaveis: 0 },
    PRODUTO: { total: 0, regularizaveis: 0 },
  };
  const porProfissional = new Map<string, ResumoPendenciasProfissional>();
  const motivos: { codigo: CodigoPendencia; mensagem: string; profissionalId?: string }[] = [];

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

    const prof = porProfissional.get(p.profissional.id) ?? {
      profissionalId: p.profissional.id,
      nome: p.profissional.nome,
      total: 0,
      semComissao: 0,
    };
    prof.total += 1;
    porProfissional.set(p.profissional.id, prof);

    porTipo[p.tipoItem].total += 1;
    valorTotalCentavos += Math.max(0, p.baseCalculoCentavos || 0);

    if (resultado.pendencias.length === 0 && resultado.distribuicao?.ok) {
      regularizaveis += 1;
      porTipo[p.tipoItem].regularizaveis += 1;
      valorRegularizavelCentavos += p.baseCalculoCentavos;
    } else {
      if (resultado.pendencias.some((x) => x.codigo === "SEM_COMISSAO")) {
        prof.semComissao += 1;
      }

      motivos.push(...resultado.pendencias);
    }
  }

  return {
    total: pendencias.length,
    regularizaveis,
    bloqueadas: pendencias.length - regularizaveis,
    valorTotalCentavos,
    valorRegularizavelCentavos,
    porTipo,
    porProfissional: [...porProfissional.values()].sort((a, b) => b.total - a.total),
    motivos: agruparMotivos(motivos),
  };
}

export type AlertaConfiguracao = {
  nivel: "BLOQUEIO" | "ALERTA";
  /** O que está faltando. */
  titulo: string;
  /** Qual é o impacto. */
  detalhe: string;
  /** Como resolver. */
  acao: string;
  destino: DestinoCorrecao;
  profissionalId?: string;
};

/**
 * Situação geral da configuração (independe de existir pendência).
 * Um profissional com regras específicas mas sem padrão gera ALERTA (afeta
 * apenas itens sem regra específica), nunca bloqueio genérico.
 *
 * - `profissionais`: ativos e inativos; inativos só entram quando têm
 *   pendências (precisam de comissão para regularizá-las).
 * - `pendenciasPorTipo`/`pendenciasPorProfissional`: pendências ativas.
 * - `usaProdutos`: há produtos ativos ou transações de produtos. Sem uso,
 *   nada de produtos é exigido.
 * - `beneficiariosInativosEmUso`: nomes de beneficiários inativos que ainda
 *   constam de uma regra vigente (o cálculo continua usando a regra).
 */
export function diagnosticarConfiguracaoGeral(params: {
  profissionais: { id: string; nome: string; ativo: boolean }[];
  regras: RegrasAtuais;
  beneficiariosAtivos: number;
  usaProdutos?: boolean;
  pendenciasPorTipo?: Partial<Record<TipoItemFinanceiro, number>>;
  pendenciasPorProfissional?: { profissionalId: string; tipoItem: TipoItemFinanceiro; quantidade: number }[];
  beneficiariosInativosEmUso?: string[];
}): AlertaConfiguracao[] {
  const alertas: AlertaConfiguracao[] = [];
  const usaProdutos = params.usaProdutos ?? true;
  const pendenciasTipo = (tipo: TipoItemFinanceiro) => params.pendenciasPorTipo?.[tipo] ?? 0;
  const pendenciasDe = (profissionalId: string, tipo: TipoItemFinanceiro) =>
    (params.pendenciasPorProfissional ?? [])
      .filter((p) => p.profissionalId === profissionalId && p.tipoItem === tipo)
      .reduce((s, p) => s + p.quantidade, 0);

  if (params.beneficiariosAtivos === 0) {
    alertas.push({
      nivel: "BLOQUEIO",
      titulo: "Nenhum beneficiário cadastrado",
      detalhe: "Sem beneficiário, não há para onde destinar o valor que sobra de cada transação.",
      acao: "Use “Configurar comissões e distribuição” para cadastrar a própria barbearia em um clique.",
      destino: "ASSISTENTE",
    });
  }

  for (const nome of params.beneficiariosInativosEmUso ?? []) {
    alertas.push({
      nivel: "ALERTA",
      titulo: `Beneficiário inativo em uma distribuição vigente: ${nome}`,
      detalhe: "As transações continuam sendo divididas com a regra atual, incluindo esse beneficiário.",
      acao: "Se ele não deve mais receber, salve uma nova distribuição sem ele.",
      destino: "DISTRIBUICAO",
    });
  }

  for (const tipo of ["SERVICO", "PRODUTO"] as const) {
    const rotulo = tipo === "SERVICO" ? "serviços" : "produtos";
    const distribuicao = params.regras.distribuicao[tipo];
    const pendentesDoTipo = pendenciasTipo(tipo);

    // Produtos sem uso e sem pendências: nada a exigir.
    if (tipo === "PRODUTO" && !usaProdutos && pendentesDoTipo === 0) {
      continue;
    }

    if (!distribuicao) {
      const bloqueia = tipo === "SERVICO" || pendentesDoTipo > 0;
      alertas.push({
        nivel: bloqueia ? "BLOQUEIO" : "ALERTA",
        titulo: `Falta definir quem recebe o restante dos ${rotulo}`,
        detalhe: bloqueia
          ? `As transações de ${rotulo} ficam pendentes até essa definição${
              pendentesDoTipo > 0 ? ` (${pendentesDoTipo} aguardando agora)` : ""
            }.${tipo === "PRODUTO" ? " Serviços não são afetados." : ""}`
          : "Necessário apenas quando houver venda de produtos. Serviços não são afetados.",
        acao: "Use “Configurar comissões e distribuição” e escolha quem recebe o restante.",
        destino: "ASSISTENTE",
      });
      continue;
    }

    if (!distribuicao.restante) {
      alertas.push({
        nivel: "BLOQUEIO",
        titulo: `Distribuição de ${rotulo} sem quem recebe o restante`,
        detalhe: `As transações de ${rotulo} ficam pendentes.`,
        acao: "Abra Distribuição, escolha quem recebe o restante e salve.",
        destino: "DISTRIBUICAO",
      });
    }

    const parcelas = distribuicao.parcelas.reduce((s, p) => s + p.percentualBps, 0);

    for (const profissional of params.profissionais) {
      const pendentes = pendenciasDe(profissional.id, tipo);

      if (!profissional.ativo && pendentes === 0) {
        continue;
      }

      // Comissão de produtos só é exigida de quem tem pendência de produtos.
      if (tipo === "PRODUTO" && pendentes === 0) {
        continue;
      }

      const regras = (params.regras.comissoesPorProfissional.get(profissional.id) ?? []).filter(
        (r) => r.tipoItem === tipo,
      );
      const padrao = regras.find((r) => !r.servicoId && !r.produtoId);
      const especificas = regras.filter((r) => r.servicoId || r.produtoId);
      const sufixo = profissional.ativo ? "" : " (inativo)";

      if (!padrao) {
        alertas.push({
          nivel: "ALERTA",
          titulo: `${profissional.nome}${sufixo}: comissão de ${rotulo} não definida`,
          detalhe:
            especificas.length > 0
              ? `Há ${especificas.length} regra(s) por item, que continuam valendo. Itens sem regra própria ficam pendentes.`
              : pendentes > 0
                ? `${pendentes} transação(ões) de ${rotulo} deste profissional aguardam essa definição.`
                : `Os próximos ${rotulo} deste profissional ficarão pendentes até a comissão ser definida.`,
          acao: "Defina a comissão (0% também é aceito).",
          destino: "COMISSOES",
          profissionalId: profissional.id,
        });
      }

      for (const regra of regras) {
        if (regra.percentualBps + parcelas > BPS_TOTAL) {
          alertas.push({
            nivel: "BLOQUEIO",
            titulo: `${profissional.nome}${sufixo}: comissão de ${formatarBps(regra.percentualBps)} incompatível`,
            detalhe: `Somada às parcelas fixas (${formatarBps(parcelas)}) passa de 100%. As transações afetadas ficam pendentes.`,
            acao: "Reduza a comissão ou as parcelas fixas da distribuição.",
            destino: "COMISSOES",
            profissionalId: profissional.id,
          });
        }
      }
    }
  }

  return alertas;
}

// ---------------------------------------------------------------------------
// Situação da configuração (assistente e cartão de orientação)
// ---------------------------------------------------------------------------

export type SituacaoDistribuicao = "OK" | "FALTA" | "OPCIONAL" | "NAO_USADO";

export type ProfissionalConfiguracao = {
  id: string;
  nome: string;
  ativo: boolean;
  /** Comissão padrão; null = não definida (diferente de 0%). */
  servicoBps: number | null;
  produtoBps: number | null;
  especificas: number;
  pendencias: { SERVICO: number; PRODUTO: number };
  faltaServico: boolean;
  faltaProduto: boolean;
};

export type SituacaoConfiguracao = {
  completa: boolean;
  usaProdutos: boolean;
  beneficiarioAtivo: boolean;
  distribuicao: Record<TipoItemFinanceiro, SituacaoDistribuicao>;
  profissionais: ProfissionalConfiguracao[];
  /** Itens que ainda faltam, em linguagem simples. */
  faltando: string[];
};

/**
 * Avalia o que falta para o módulo funcionar, a partir dos dados salvos.
 *
 * Exigido: um beneficiário ativo, a distribuição de serviços e a comissão
 * padrão de serviços de cada profissional ativo (e de inativos com
 * pendências). Produtos só são exigidos quando houver pendências de
 * produtos; com produtos ativos e sem pendências, a configuração é opcional.
 *
 * O perfil profissional criado automaticamente para a conta administrativa
 * (`ehAdministrador`) só é exigido quando tiver pendências: o dono que não
 * atende não precisa definir a própria comissão para concluir a configuração.
 */
export function avaliarConfiguracao(params: {
  profissionais: { id: string; nome: string; ativo: boolean; ehAdministrador?: boolean }[];
  regrasComissao: (RegraComissaoResumo & { profissionalId: string })[];
  beneficiarios: { id: string; ativo: boolean }[];
  distribuicoes: { tipoItem: TipoItemFinanceiro }[];
  pendenciasPorProfissional: { profissionalId: string; tipoItem: TipoItemFinanceiro; quantidade: number }[];
  produtosAtivos: number;
}): SituacaoConfiguracao {
  const pend = (id: string, tipo: TipoItemFinanceiro) =>
    params.pendenciasPorProfissional
      .filter((p) => p.profissionalId === id && p.tipoItem === tipo)
      .reduce((s, p) => s + p.quantidade, 0);
  const pendenciasProdutos = params.pendenciasPorProfissional
    .filter((p) => p.tipoItem === "PRODUTO")
    .reduce((s, p) => s + p.quantidade, 0);
  const usaProdutos = params.produtosAtivos > 0 || pendenciasProdutos > 0;
  const temDistribuicao = (tipo: TipoItemFinanceiro) =>
    params.distribuicoes.some((d) => d.tipoItem === tipo);

  const distribuicao: Record<TipoItemFinanceiro, SituacaoDistribuicao> = {
    SERVICO: temDistribuicao("SERVICO") ? "OK" : "FALTA",
    PRODUTO: temDistribuicao("PRODUTO")
      ? "OK"
      : pendenciasProdutos > 0
        ? "FALTA"
        : usaProdutos
          ? "OPCIONAL"
          : "NAO_USADO",
  };

  const profissionais: ProfissionalConfiguracao[] = params.profissionais
    .map((p) => {
      const regras = params.regrasComissao.filter((r) => r.profissionalId === p.id);
      const padrao = (tipo: TipoItemFinanceiro) =>
        regras.find((r) => r.tipoItem === tipo && !r.servicoId && !r.produtoId)?.percentualBps ?? null;
      const pendencias = { SERVICO: pend(p.id, "SERVICO"), PRODUTO: pend(p.id, "PRODUTO") };
      const servicoBps = padrao("SERVICO");
      const produtoBps = padrao("PRODUTO");

      return {
        id: p.id,
        nome: p.nome,
        ativo: p.ativo,
        servicoBps,
        produtoBps,
        especificas: regras.filter((r) => r.servicoId || r.produtoId).length,
        pendencias,
        faltaServico: servicoBps === null && ((p.ativo && !p.ehAdministrador) || pendencias.SERVICO > 0),
        faltaProduto: produtoBps === null && pendencias.PRODUTO > 0,
        _relevante: p.ativo || pendencias.SERVICO + pendencias.PRODUTO > 0 || regras.length > 0,
      };
    })
    .filter((p) => p._relevante)
    .map(({ _relevante, ...p }) => p);

  const beneficiarioAtivo = params.beneficiarios.some((b) => b.ativo);
  const faltando: string[] = [];

  if (!beneficiarioAtivo) faltando.push("Cadastrar quem recebe o valor restante (por exemplo, a barbearia).");
  if (distribuicao.SERVICO === "FALTA") faltando.push("Definir quem fica com o restante dos serviços.");
  if (distribuicao.PRODUTO === "FALTA") faltando.push("Definir quem fica com o restante dos produtos.");

  const semServico = profissionais.filter((p) => p.faltaServico);
  const semProduto = profissionais.filter((p) => p.faltaProduto);

  if (semServico.length > 0) {
    faltando.push(`Definir a comissão de serviços de: ${semServico.map((p) => p.nome).join(", ")}.`);
  }

  if (semProduto.length > 0) {
    faltando.push(`Definir a comissão de produtos de: ${semProduto.map((p) => p.nome).join(", ")}.`);
  }

  return {
    completa: faltando.length === 0,
    usaProdutos,
    beneficiarioAtivo,
    distribuicao,
    profissionais,
    faltando,
  };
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
