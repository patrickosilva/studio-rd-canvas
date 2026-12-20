/*
 * Indicadores financeiros por profissional e consolidação da barbearia.
 *
 * Arquivo puro (sem banco, sem React). Recebe os registros já filtrados por
 * período (e, opcionalmente, por profissional) e devolve os indicadores.
 *
 * Fontes (uma única fonte de verdade para cada número):
 * - receita de serviços: Agendamento CONCLUIDO (valor pago), data = início do
 *   atendimento, atribuída ao `profissionalId` do agendamento;
 * - receita de produtos: ItemVendaProduto de vendas CONCLUIDAS, data = data da
 *   venda, atribuída ao `profissionalId` do item (vendedor escolhido na venda);
 * - comissões, participações e custos diretos: lançamentos/snapshot das
 *   ApuracaoFinanceira ATIVAS (as regras vigentes na efetivação ficam
 *   congeladas; alterações posteriores de percentual não mudam o histórico);
 * - pagamentos de assinatura: receita da barbearia NÃO atribuída a nenhum
 *   profissional (o uso do benefício no atendimento entra com valor zero,
 *   então o plano não é contado duas vezes).
 *
 * Valores sempre em centavos inteiros.
 */

export type StatusAgendamentoFinanceiro =
  | "SOLICITADO"
  | "CONFIRMADO"
  | "RECUSADO"
  | "CANCELADO_CLIENTE"
  | "CANCELADO_FUNCIONARIO"
  | "CONCLUIDO"
  | "FALTOU";

export type ProfissionalFinanceiro = { id: string; nome: string; ativo: boolean };

export type AtendimentoParaIndicadores = {
  id: string;
  profissionalId: string;
  clienteId: string | null;
  servicoId: string;
  servicoNome: string;
  status: StatusAgendamentoFinanceiro | string;
  formaPagamento: string | null;
  valorPagoCentavos: number | null;
  precoOriginalCentavos: number | null;
  precoTabelaCentavos: number;
  /** Existe apuração ativa (comissão calculada) para este atendimento. */
  temApuracao: boolean;
  /** Início do atendimento (data de competência). Usado na evolução do período. */
  data?: Date | string;
  /**
   * Serviços ativos da visita (principal + extras). Vazio/ausente = somente
   * o serviço agendado (registros anteriores aos extras). A soma de
   * valorRecebidoCentavos dos itens é igual a valorPagoCentavos.
   */
  itens?: ItemAtendimentoParaIndicadores[];
};

export type ItemAtendimentoParaIndicadores = {
  servicoId: string;
  /** AGENDADO (serviço principal) ou EXTRA. Ausente = tratado como principal. */
  origem?: "AGENDADO" | "EXTRA" | string;
  nome: string;
  /** Preço de tabela congelado × quantidade. */
  valorOriginalCentavos: number;
  valorFinalCentavos: number;
  valorRecebidoCentavos: number | null;
  cobertoAssinatura: boolean;
};

export type ItemVendaParaIndicadores = {
  id: string;
  vendaId: string;
  profissionalId: string;
  clienteId: string | null;
  produtoId: string;
  nomeProduto: string;
  quantidade: number;
  subtotalCentavos: number;
  descontoCentavos: number;
  totalCentavos: number;
  statusVenda: "CONCLUIDA" | "CANCELADA" | "ESTORNADA" | string;
  /** Data da venda. Usada na evolução do período. */
  data?: Date | string;
};

export type LancamentoParaIndicadores = {
  papel: "COMISSAO_PROFISSIONAL" | "PARTICIPACAO" | "RESTANTE" | string;
  status: "PENDENTE" | "PAGO" | "RETIDO" | "ESTORNADO" | string;
  valorCentavos: number;
  beneficiarioId: string | null;
  nomeBeneficiario: string;
  tipoBeneficiario: string | null;
};

/** Somente apurações ATIVAS (chaveAtiva preenchida) do período. */
export type ApuracaoParaIndicadores = {
  profissionalId: string;
  tipoItem: "SERVICO" | "PRODUTO" | string;
  status: "APURADA" | "PENDENTE_CONFIGURACAO" | string;
  valorEfetivoCentavos: number;
  custoDiretoCentavos: number | null;
  lancamentos: LancamentoParaIndicadores[];
  /** Data de competência. Usada na evolução do período. */
  dataCompetencia?: Date | string;
};

export type EntradaIndicadores = {
  profissionais: ProfissionalFinanceiro[];
  atendimentos: AtendimentoParaIndicadores[];
  itensVenda: ItemVendaParaIndicadores[];
  apuracoes: ApuracaoParaIndicadores[];
  /** Comissões pagas e depois estornadas, ainda não compensadas. */
  comissoesACompensar: { profissionalId: string; valorCentavos: number }[];
  /** Repasses efetivamente pagos ao profissional no período (data do pagamento). */
  repasses: { profissionalId: string; valorCentavos: number }[];
  /** Receitas sem profissional responsável (pagamentos de assinatura). */
  pagamentosAssinatura: { valorCentavos: number; data?: Date | string }[];
  /** false quando o recorte é de um único profissional. */
  incluirNaoAtribuido: boolean;
};

export const STATUS_EM_ABERTO = ["SOLICITADO", "CONFIRMADO"];
export const STATUS_PERDIDOS = ["RECUSADO", "CANCELADO_CLIENTE", "CANCELADO_FUNCIONARIO", "FALTOU"];

/** Valor realizado de um atendimento concluído (mesma regra do Financeiro). */
export function valorRealizadoAtendimento(a: {
  valorPagoCentavos: number | null;
  precoTabelaCentavos: number;
}): number {
  // "??" preserva zero (atendimento coberto por assinatura).
  return a.valorPagoCentavos ?? a.precoTabelaCentavos;
}

/**
 * Desconto comercial de um atendimento concluído. Atendimento por assinatura
 * não é desconto: a receita está no pagamento do plano.
 */
export function descontoAtendimento(a: {
  formaPagamento: string | null;
  valorPagoCentavos: number | null;
  precoOriginalCentavos: number | null;
  precoTabelaCentavos: number;
}): number {
  if (a.formaPagamento === "ASSINATURA") {
    return 0;
  }

  const original = a.precoOriginalCentavos ?? a.precoTabelaCentavos;

  return Math.max(0, original - valorRealizadoAtendimento(a));
}

/**
 * Desconto comercial de uma visita com itens: soma, por serviço não coberto
 * pela assinatura, do preço de tabela menos o valor recebido. O serviço
 * coberto pela assinatura não é desconto (a receita está no plano).
 */
export function descontoItens(itens: ItemAtendimentoParaIndicadores[]): number {
  return itens.reduce(
    (soma, item) =>
      item.cobertoAssinatura
        ? soma
        : soma + Math.max(0, item.valorOriginalCentavos - (item.valorRecebidoCentavos ?? 0)),
    0,
  );
}

/** Parte do valor recebido de uma visita que corresponde a serviços extras. */
export function receitaExtrasVisita(a: AtendimentoParaIndicadores): number {
  return (a.itens ?? []).reduce(
    (soma, item) => (item.origem === "EXTRA" ? soma + (item.valorRecebidoCentavos ?? 0) : soma),
    0,
  );
}

/**
 * Desconto comercial de uma visita concluída: por item quando a visita tem
 * itens (principal + extras), senão pelo critério do serviço único. Usada no
 * individual E no consolidado, para que o desconto seja contado uma única vez
 * e pela mesma regra nos dois recortes.
 */
export function descontoVisita(a: AtendimentoParaIndicadores): number {
  const itens = a.itens ?? [];

  return itens.length > 0 ? descontoItens(itens) : descontoAtendimento(a);
}

type Totais = {
  atendimentosRealizados: number;
  atendimentosPorAssinatura: number;
  atendimentosEmAberto: number;
  atendimentosPerdidos: number;
  receitaServicosCentavos: number;
  receitaProdutosCentavos: number;
  receitaExtrasCentavos: number;
  descontosCentavos: number;
  /** Vendas canceladas/estornadas no período (já fora da receita). */
  vendasEstornadasCentavos: number;
  previstoEmAbertoCentavos: number;
  comissoesServicosCentavos: number;
  comissoesProdutosCentavos: number;
  comissoesPagasCentavos: number;
  comissoesPendentesCentavos: number;
  comissoesACompensarCentavos: number;
  repassesPagosCentavos: number;
  participacaoBarbeariaCentavos: number;
  participacaoDemaisCentavos: number;
  custosDiretosCentavos: number;
  itensSemCusto: number;
  apuracoesPendentes: number;
  valorSemDefinicaoCentavos: number;
  atendimentosSemApuracao: number;
  quantidadeProdutos: number;
};

function totaisVazios(): Totais {
  return {
    atendimentosRealizados: 0,
    atendimentosPorAssinatura: 0,
    atendimentosEmAberto: 0,
    atendimentosPerdidos: 0,
    receitaServicosCentavos: 0,
    receitaProdutosCentavos: 0,
    receitaExtrasCentavos: 0,
    descontosCentavos: 0,
    vendasEstornadasCentavos: 0,
    previstoEmAbertoCentavos: 0,
    comissoesServicosCentavos: 0,
    comissoesProdutosCentavos: 0,
    comissoesPagasCentavos: 0,
    comissoesPendentesCentavos: 0,
    comissoesACompensarCentavos: 0,
    repassesPagosCentavos: 0,
    participacaoBarbeariaCentavos: 0,
    participacaoDemaisCentavos: 0,
    custosDiretosCentavos: 0,
    itensSemCusto: 0,
    apuracoesPendentes: 0,
    valorSemDefinicaoCentavos: 0,
    atendimentosSemApuracao: 0,
    quantidadeProdutos: 0,
  };
}

export type ParticipacaoBeneficiario = {
  beneficiarioId: string;
  nome: string;
  tipo: string;
  valorCentavos: number;
};

export type IndicadoresProfissional = {
  profissional: ProfissionalFinanceiro;
  atendimentos: {
    realizados: number;
    porAssinatura: number;
    emAberto: number;
    perdidos: number;
  };
  clientesAtendidos: number;
  receita: {
    servicosCentavos: number;
    /** Parte da receita de serviços que veio de serviços extras (já incluída em servicosCentavos). */
    extrasCentavos: number;
    produtosCentavos: number;
    /** Antes dos descontos comerciais. */
    brutoCentavos: number;
    descontosCentavos: number;
    /** Faturamento após descontos e estornos (= serviços + produtos). */
    liquidoCentavos: number;
    /** Valor efetivamente recebido dos clientes (conclusão exige pagamento). */
    recebidoCentavos: number;
    /** Agendamentos solicitados/confirmados: previsão, não é faturamento. */
    pendenteRecebimentoCentavos: number;
    vendasEstornadasCentavos: number;
  };
  ticketMedioCentavos: number;
  comissoes: {
    servicosCentavos: number;
    produtosCentavos: number;
    geradasCentavos: number;
    pagasCentavos: number;
    pendentesCentavos: number;
    aCompensarCentavos: number;
    repassesPagosNoPeriodoCentavos: number;
  };
  /** Faturamento líquido menos comissões geradas (antes de custos e despesas gerais). */
  restanteAposComissaoCentavos: number;
  participacoes: {
    barbeariaCentavos: number;
    proprietarioEDemaisCentavos: number;
    porBeneficiario: ParticipacaoBeneficiario[];
  };
  custos: { diretosCentavos: number; itensSemCustoInformado: number };
  margemContribuicao: { valorCentavos: number | null; motivoIndisponivel: string | null };
  servicos: { servicoId: string; nome: string; quantidade: number; receitaCentavos: number }[];
  produtos: { produtoId: string; nome: string; quantidade: number; receitaCentavos: number }[];
  pendencias: {
    apuracoesPendentes: number;
    /** Valor das transações sem regra configurada (sem comissão nem distribuição definidas). */
    valorSemDefinicaoCentavos: number;
    atendimentosSemApuracao: number;
  };
};

export type ResultadoIndicadores = {
  profissionais: IndicadoresProfissional[];
  naoAtribuido: { assinaturasCentavos: number; quantidadeAssinaturas: number } | null;
  consolidado: {
    receitaServicosCentavos: number;
    receitaProdutosCentavos: number;
    receitaNaoAtribuidaCentavos: number;
    receitaTotalCentavos: number;
    /** Parte da receita de serviços vinda de extras (já incluída em receitaServicosCentavos). */
    receitaExtrasCentavos: number;
    descontosCentavos: number;
    comissoesGeradasCentavos: number;
    comissoesPagasCentavos: number;
    comissoesPendentesCentavos: number;
    comissoesACompensarCentavos: number;
    participacaoBarbeariaCentavos: number;
    participacaoDemaisCentavos: number;
    valorSemDefinicaoCentavos: number;
    restanteAposComissoesCentavos: number;
    atendimentosRealizados: number;
    clientesAtendidos: number;
  };
  /**
   * Conciliação: o consolidado é calculado de forma independente (direto dos
   * registros) e comparado com a soma dos profissionais + não atribuído.
   */
  conciliacao: {
    ok: boolean;
    diferencaReceitaCentavos: number;
    diferencaComissoesCentavos: number;
    diferencaDescontosCentavos: number;
  };
};

function motivoMargem(t: Totais): string | null {
  const motivos: string[] = [];

  if (t.itensSemCusto > 0) motivos.push(`${t.itensSemCusto} item(ns) sem custo informado`);
  if (t.apuracoesPendentes > 0)
    motivos.push(`${t.apuracoesPendentes} comissão(ões) pendente(s) de configuração`);
  if (t.atendimentosSemApuracao > 0)
    motivos.push(`${t.atendimentosSemApuracao} atendimento(s) sem apuração`);

  return motivos.length > 0 ? `Dados insuficientes: ${motivos.join(", ")}.` : null;
}

export function calcularIndicadoresFinanceiros(entrada: EntradaIndicadores): ResultadoIndicadores {
  const totais = new Map<string, Totais>();
  const clientes = new Map<string, Set<string>>();
  const servicos = new Map<
    string,
    Map<string, { nome: string; quantidade: number; receitaCentavos: number }>
  >();
  const produtos = new Map<
    string,
    Map<string, { nome: string; quantidade: number; receitaCentavos: number }>
  >();
  const participacoes = new Map<string, Map<string, ParticipacaoBeneficiario>>();
  const conhecidos = new Map(entrada.profissionais.map((p) => [p.id, p]));

  function t(profissionalId: string): Totais {
    let registro = totais.get(profissionalId);

    if (!registro) {
      registro = totaisVazios();
      totais.set(profissionalId, registro);
    }

    return registro;
  }

  function sub<V>(mapa: Map<string, Map<string, V>>, profissionalId: string): Map<string, V> {
    let registro = mapa.get(profissionalId);

    if (!registro) {
      registro = new Map();
      mapa.set(profissionalId, registro);
    }

    return registro;
  }

  function registrarCliente(profissionalId: string, clienteId: string | null) {
    if (!clienteId) return;
    let conjunto = clientes.get(profissionalId);
    if (!conjunto) {
      conjunto = new Set();
      clientes.set(profissionalId, conjunto);
    }
    conjunto.add(clienteId);
  }

  for (const a of entrada.atendimentos) {
    const r = t(a.profissionalId);
    const itens = a.itens ?? [];

    if (a.status === "CONCLUIDO") {
      // Uma visita = um atendimento realizado, com um ou vários serviços.
      const valor = valorRealizadoAtendimento(a);

      r.atendimentosRealizados += 1;
      r.receitaServicosCentavos += valor;
      r.receitaExtrasCentavos += receitaExtrasVisita(a);
      r.descontosCentavos += descontoVisita(a);
      if (a.formaPagamento === "ASSINATURA") r.atendimentosPorAssinatura += 1;
      if (!a.temApuracao) r.atendimentosSemApuracao += 1;
      registrarCliente(a.profissionalId, a.clienteId);

      const porServico = sub(servicos, a.profissionalId);
      const linhas =
        itens.length > 0
          ? itens.map((item) => ({
              servicoId: item.servicoId,
              nome: item.nome,
              receita: item.valorRecebidoCentavos ?? 0,
            }))
          : [{ servicoId: a.servicoId, nome: a.servicoNome, receita: valor }];

      for (const linha of linhas) {
        const s = porServico.get(linha.servicoId) ?? {
          nome: linha.nome,
          quantidade: 0,
          receitaCentavos: 0,
        };
        s.quantidade += 1;
        s.receitaCentavos += linha.receita;
        porServico.set(linha.servicoId, s);
      }
    } else if (STATUS_EM_ABERTO.includes(a.status)) {
      r.atendimentosEmAberto += 1;
      r.previstoEmAbertoCentavos +=
        itens.length > 0
          ? itens.reduce(
              (soma, item) => soma + (item.cobertoAssinatura ? 0 : item.valorFinalCentavos),
              0,
            )
          : a.precoTabelaCentavos;
    } else if (STATUS_PERDIDOS.includes(a.status)) {
      r.atendimentosPerdidos += 1;
    }
  }

  for (const item of entrada.itensVenda) {
    const r = t(item.profissionalId);

    if (item.statusVenda !== "CONCLUIDA") {
      r.vendasEstornadasCentavos += item.totalCentavos;
      continue;
    }

    r.receitaProdutosCentavos += item.totalCentavos;
    r.descontosCentavos += item.descontoCentavos;
    r.quantidadeProdutos += item.quantidade;
    registrarCliente(item.profissionalId, item.clienteId);

    const porProduto = sub(produtos, item.profissionalId);
    const p = porProduto.get(item.produtoId) ?? {
      nome: item.nomeProduto,
      quantidade: 0,
      receitaCentavos: 0,
    };
    p.quantidade += item.quantidade;
    p.receitaCentavos += item.totalCentavos;
    porProduto.set(item.produtoId, p);
  }

  for (const ap of entrada.apuracoes) {
    const r = t(ap.profissionalId);

    if (ap.status === "PENDENTE_CONFIGURACAO") {
      r.apuracoesPendentes += 1;
      r.valorSemDefinicaoCentavos += ap.valorEfetivoCentavos;
    }

    if (ap.custoDiretoCentavos === null) {
      if (ap.valorEfetivoCentavos > 0) r.itensSemCusto += 1;
    } else {
      r.custosDiretosCentavos += ap.custoDiretoCentavos;
    }

    for (const l of ap.lancamentos) {
      if (l.status === "ESTORNADO") continue;

      if (l.papel === "COMISSAO_PROFISSIONAL") {
        if (ap.tipoItem === "PRODUTO") r.comissoesProdutosCentavos += l.valorCentavos;
        else r.comissoesServicosCentavos += l.valorCentavos;
        if (l.status === "PAGO") r.comissoesPagasCentavos += l.valorCentavos;
        if (l.status === "PENDENTE") r.comissoesPendentesCentavos += l.valorCentavos;
        continue;
      }

      if (l.tipoBeneficiario === "BARBEARIA") r.participacaoBarbeariaCentavos += l.valorCentavos;
      else r.participacaoDemaisCentavos += l.valorCentavos;

      if (l.beneficiarioId) {
        const porBenef = sub(participacoes, ap.profissionalId);
        const b = porBenef.get(l.beneficiarioId) ?? {
          beneficiarioId: l.beneficiarioId,
          nome: l.nomeBeneficiario,
          tipo: l.tipoBeneficiario ?? "OUTRO",
          valorCentavos: 0,
        };
        b.valorCentavos += l.valorCentavos;
        porBenef.set(l.beneficiarioId, b);
      }
    }
  }

  for (const c of entrada.comissoesACompensar)
    t(c.profissionalId).comissoesACompensarCentavos += c.valorCentavos;
  for (const r of entrada.repasses) t(r.profissionalId).repassesPagosCentavos += r.valorCentavos;

  // Todos os profissionais informados aparecem (mesmo sem movimento), e
  // também quem tem movimento mas não veio na lista (ex.: excluído do filtro).
  const ids = new Set<string>([...conhecidos.keys(), ...totais.keys()]);

  const profissionais: IndicadoresProfissional[] = [...ids].map((id) => {
    const r = totais.get(id) ?? totaisVazios();
    const liquido = r.receitaServicosCentavos + r.receitaProdutosCentavos;
    const geradas = r.comissoesServicosCentavos + r.comissoesProdutosCentavos;
    const motivo = motivoMargem(r);
    const atendimentosPagos = r.atendimentosRealizados - r.atendimentosPorAssinatura;

    return {
      profissional: conhecidos.get(id) ?? { id, nome: "Profissional removido", ativo: false },
      atendimentos: {
        realizados: r.atendimentosRealizados,
        porAssinatura: r.atendimentosPorAssinatura,
        emAberto: r.atendimentosEmAberto,
        perdidos: r.atendimentosPerdidos,
      },
      clientesAtendidos: clientes.get(id)?.size ?? 0,
      receita: {
        servicosCentavos: r.receitaServicosCentavos,
        extrasCentavos: r.receitaExtrasCentavos,
        produtosCentavos: r.receitaProdutosCentavos,
        brutoCentavos: liquido + r.descontosCentavos,
        descontosCentavos: r.descontosCentavos,
        liquidoCentavos: liquido,
        recebidoCentavos: liquido,
        pendenteRecebimentoCentavos: r.previstoEmAbertoCentavos,
        vendasEstornadasCentavos: r.vendasEstornadasCentavos,
      },
      // Média por atendimento pago: atendimentos cobertos por assinatura
      // (valor zero no atendimento) não entram no denominador.
      ticketMedioCentavos:
        atendimentosPagos > 0 ? Math.round(r.receitaServicosCentavos / atendimentosPagos) : 0,
      comissoes: {
        servicosCentavos: r.comissoesServicosCentavos,
        produtosCentavos: r.comissoesProdutosCentavos,
        geradasCentavos: geradas,
        pagasCentavos: r.comissoesPagasCentavos,
        pendentesCentavos: r.comissoesPendentesCentavos,
        aCompensarCentavos: r.comissoesACompensarCentavos,
        repassesPagosNoPeriodoCentavos: r.repassesPagosCentavos,
      },
      restanteAposComissaoCentavos: liquido - geradas,
      participacoes: {
        barbeariaCentavos: r.participacaoBarbeariaCentavos,
        proprietarioEDemaisCentavos: r.participacaoDemaisCentavos,
        porBeneficiario: [...(participacoes.get(id)?.values() ?? [])].sort(
          (a, b) => b.valorCentavos - a.valorCentavos,
        ),
      },
      custos: { diretosCentavos: r.custosDiretosCentavos, itensSemCustoInformado: r.itensSemCusto },
      margemContribuicao: motivo
        ? { valorCentavos: null, motivoIndisponivel: motivo }
        : { valorCentavos: liquido - geradas - r.custosDiretosCentavos, motivoIndisponivel: null },
      servicos: [...(servicos.get(id)?.entries() ?? [])]
        .map(([servicoId, s]) => ({ servicoId, ...s }))
        .sort((a, b) => b.receitaCentavos - a.receitaCentavos),
      produtos: [...(produtos.get(id)?.entries() ?? [])]
        .map(([produtoId, p]) => ({ produtoId, ...p }))
        .sort((a, b) => b.receitaCentavos - a.receitaCentavos),
      pendencias: {
        apuracoesPendentes: r.apuracoesPendentes,
        valorSemDefinicaoCentavos: r.valorSemDefinicaoCentavos,
        atendimentosSemApuracao: r.atendimentosSemApuracao,
      },
    };
  });

  profissionais.sort(
    (a, b) =>
      b.receita.liquidoCentavos - a.receita.liquidoCentavos ||
      a.profissional.nome.localeCompare(b.profissional.nome, "pt-BR"),
  );

  const naoAtribuido = entrada.incluirNaoAtribuido
    ? {
        assinaturasCentavos: entrada.pagamentosAssinatura.reduce((s, p) => s + p.valorCentavos, 0),
        quantidadeAssinaturas: entrada.pagamentosAssinatura.length,
      }
    : null;

  // Consolidado calculado direto dos registros (não pela soma dos profissionais).
  const concluidos = entrada.atendimentos.filter((a) => a.status === "CONCLUIDO");
  const itensConcluidos = entrada.itensVenda.filter((i) => i.statusVenda === "CONCLUIDA");
  const receitaServicos = concluidos.reduce((s, a) => s + valorRealizadoAtendimento(a), 0);
  const receitaProdutos = itensConcluidos.reduce((s, i) => s + i.totalCentavos, 0);
  const receitaNaoAtribuida = naoAtribuido?.assinaturasCentavos ?? 0;
  const lancamentosAtivos = entrada.apuracoes.flatMap((ap) =>
    ap.lancamentos.filter((l) => l.status !== "ESTORNADO"),
  );
  const comissoes = lancamentosAtivos.filter((l) => l.papel === "COMISSAO_PROFISSIONAL");
  const participacoesAtivas = lancamentosAtivos.filter((l) => l.papel !== "COMISSAO_PROFISSIONAL");
  const somar = (lista: { valorCentavos: number }[]) =>
    lista.reduce((s, l) => s + l.valorCentavos, 0);
  const comissoesGeradas = comissoes.reduce((s, l) => s + l.valorCentavos, 0);
  const receitaTotal = receitaServicos + receitaProdutos + receitaNaoAtribuida;
  const clientesConsolidados = new Set(
    [...concluidos.map((a) => a.clienteId), ...itensConcluidos.map((i) => i.clienteId)].filter(
      Boolean,
    ),
  );

  const somaReceitaPartes =
    profissionais.reduce((s, p) => s + p.receita.liquidoCentavos, 0) + receitaNaoAtribuida;
  const somaComissoesPartes = profissionais.reduce((s, p) => s + p.comissoes.geradasCentavos, 0);
  const descontosConsolidados =
    concluidos.reduce((s, a) => s + descontoVisita(a), 0) +
    itensConcluidos.reduce((s, i) => s + i.descontoCentavos, 0);
  const somaDescontosPartes = profissionais.reduce((s, p) => s + p.receita.descontosCentavos, 0);

  return {
    profissionais,
    naoAtribuido,
    consolidado: {
      receitaServicosCentavos: receitaServicos,
      receitaProdutosCentavos: receitaProdutos,
      receitaNaoAtribuidaCentavos: receitaNaoAtribuida,
      receitaTotalCentavos: receitaTotal,
      receitaExtrasCentavos: concluidos.reduce((s, a) => s + receitaExtrasVisita(a), 0),
      descontosCentavos: descontosConsolidados,
      comissoesGeradasCentavos: comissoesGeradas,
      comissoesPagasCentavos: comissoes
        .filter((l) => l.status === "PAGO")
        .reduce((s, l) => s + l.valorCentavos, 0),
      comissoesPendentesCentavos: comissoes
        .filter((l) => l.status === "PENDENTE")
        .reduce((s, l) => s + l.valorCentavos, 0),
      comissoesACompensarCentavos: somar(entrada.comissoesACompensar),
      participacaoBarbeariaCentavos: somar(
        participacoesAtivas.filter((l) => l.tipoBeneficiario === "BARBEARIA"),
      ),
      participacaoDemaisCentavos: somar(
        participacoesAtivas.filter((l) => l.tipoBeneficiario !== "BARBEARIA"),
      ),
      valorSemDefinicaoCentavos: somar(
        entrada.apuracoes
          .filter((ap) => ap.status === "PENDENTE_CONFIGURACAO")
          .map((ap) => ({ valorCentavos: ap.valorEfetivoCentavos })),
      ),
      restanteAposComissoesCentavos: receitaTotal - comissoesGeradas,
      atendimentosRealizados: concluidos.length,
      clientesAtendidos: clientesConsolidados.size,
    },
    conciliacao: {
      ok:
        somaReceitaPartes === receitaTotal &&
        somaComissoesPartes === comissoesGeradas &&
        somaDescontosPartes === descontosConsolidados,
      diferencaReceitaCentavos: receitaTotal - somaReceitaPartes,
      diferencaComissoesCentavos: comissoesGeradas - somaComissoesPartes,
      diferencaDescontosCentavos: descontosConsolidados - somaDescontosPartes,
    },
  };
}

/** Dados que o barbeiro pode ver sobre si mesmo (sem custos, margens ou participações de terceiros). */
export function indicadoresVisiveisAoBarbeiro(p: IndicadoresProfissional) {
  return {
    profissional: p.profissional,
    atendimentos: p.atendimentos,
    clientesAtendidos: p.clientesAtendidos,
    receita: {
      servicosCentavos: p.receita.servicosCentavos,
      produtosCentavos: p.receita.produtosCentavos,
      descontosCentavos: p.receita.descontosCentavos,
      liquidoCentavos: p.receita.liquidoCentavos,
      pendenteRecebimentoCentavos: p.receita.pendenteRecebimentoCentavos,
    },
    ticketMedioCentavos: p.ticketMedioCentavos,
    comissoes: p.comissoes,
    servicos: p.servicos,
    produtos: p.produtos,
    pendencias: p.pendencias,
  };
}
