import { useCallback, useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  History,
  Landmark,
  Loader2,
  Percent,
  Plus,
  RefreshCw,
  Scissors,
  Trash2,
  UsersRound,
  Wrench,
} from "lucide-react";

import { PageHeader } from "@/components/dashboard/Sidebar";
import {
  Aviso,
  EstadoVazio,
  Etiqueta,
  Painel,
  classeBotaoPrimario,
  classeBotaoSecundario,
  classeCampo,
  classePagina,
  classeRotulo,
} from "@/components/financeiro/ui";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PainelDiagnosticoComissoes } from "@/components/financeiro/RegularizacaoPendencias";
import {
  adminListarAuditoriaFinanceira,
  adminObterConfiguracaoFinanceira,
  adminSalvarBeneficiario,
  adminSalvarCustoVariavelServico,
  adminSalvarRegraComissao,
  adminSalvarRegraDistribuicao,
} from "@/lib/api/comissoes.functions";
import {
  BPS_TOTAL,
  DESCRICAO_BASE_CALCULO,
  calcularDistribuicao,
  formatarBps,
  percentualTextoParaBps,
  validarRegraDistribuicao,
} from "@/lib/financeiro-calculo";
import {
  centavosParaTexto,
  formatarDataHora,
  formatarMoedaCentavos,
  textoParaCentavos,
} from "@/lib/formatacao";

const ABAS = ["comissoes", "distribuicao", "beneficiarios", "custos", "historico"] as const;
type Aba = (typeof ABAS)[number];

export const Route = createFileRoute("/admin/comissoes")({
  // Aba aberta (atalhos do diagnóstico em Repasses apontam para a aba certa).
  validateSearch: (search: Record<string, unknown>): { aba?: Aba } => ({
    aba: ABAS.includes(search.aba as Aba) ? (search.aba as Aba) : undefined,
  }),
  component: AdminComissoesPage,
});

type Config = Awaited<ReturnType<typeof adminObterConfiguracaoFinanceira>>;
type TipoItem = "SERVICO" | "PRODUTO";

const ROTULO_TIPO_BENEFICIARIO: Record<string, string> = {
  BARBEARIA: "Barbearia",
  PROPRIETARIO: "Proprietário",
  ADMINISTRADOR: "Administrador",
  SOCIO: "Sócio",
  OUTRO: "Outro",
};

function bpsParaTexto(bps: number | null | undefined): string {
  if (bps === null || bps === undefined) return "";
  return formatarBps(bps).replace("%", "");
}

type Retorno = { sucesso: boolean; mensagem: string };

function AdminComissoesPage() {
  const carregar = useServerFn(adminObterConfiguracaoFinanceira);
  const [config, setConfig] = useState<Config | null>(null);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [feedback, setFeedback] = useState<Retorno | null>(null);
  const { aba } = Route.useSearch();
  const navigate = Route.useNavigate();

  const recarregar = useCallback(async () => {
    setCarregando(true);
    setErro("");
    try {
      setConfig(await carregar());
    } catch (error) {
      console.error(error);
      setErro("Não foi possível carregar as configurações financeiras.");
    } finally {
      setCarregando(false);
    }
  }, [carregar]);

  useEffect(() => {
    void recarregar();
  }, [recarregar]);

  async function executar(acao: () => Promise<Retorno>) {
    setFeedback(null);
    try {
      const r = await acao();
      setFeedback(r);
      if (r.sucesso) await recarregar();
      return r.sucesso;
    } catch (error) {
      console.error(error);
      setFeedback({ sucesso: false, mensagem: "Não foi possível salvar. Tente novamente." });
      return false;
    }
  }

  return (
    <div className={classePagina}>
      <PageHeader
        title="Comissões e distribuição"
        subtitle="Defina quanto cada profissional recebe e como o restante de cada venda e atendimento é distribuído. Alterações valem só para transações futuras."
        actions={
          <button type="button" onClick={() => void recarregar()} className={classeBotaoSecundario} disabled={carregando}>
            <RefreshCw className={`mr-2 h-4 w-4 ${carregando ? "animate-spin" : ""}`} />
            Atualizar
          </button>
        }
      />

      {erro && <div className="mb-6"><Aviso tipo="erro">{erro}</Aviso></div>}

      {feedback && (
        <div className="mb-6">
          <Aviso tipo={feedback.sucesso ? "sucesso" : "erro"}>{feedback.mensagem}</Aviso>
        </div>
      )}

      <div className="mb-6">
        <PainelDiagnosticoComissoes atualizarEm={config} />
      </div>

      {config && config.pendencias > 0 && (
        <div className="mb-6">
          <Aviso tipo="atencao">
            <span className="inline-flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {config.pendencias} transação(ões) aguardam configuração de comissão ou distribuição.
                As operações não foram bloqueadas.{" "}
                <Link to="/admin/repasses" className="underline">
                  Regularizar pendências
                </Link>
              </span>
            </span>
          </Aviso>
        </div>
      )}

      {carregando && !config ? (
        <div className="flex min-h-40 items-center justify-center text-sm text-muted-foreground">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Carregando configurações...
        </div>
      ) : config ? (
        <Tabs
          value={aba ?? "comissoes"}
          onValueChange={(v) => void navigate({ search: { aba: v as Aba }, replace: true })}
          className="min-w-0"
        >
          <TabsList className="mb-4 flex h-auto w-full flex-wrap justify-start gap-1 bg-surface p-1">
            <TabsTrigger value="comissoes">Comissões</TabsTrigger>
            <TabsTrigger value="distribuicao">Distribuição</TabsTrigger>
            <TabsTrigger value="beneficiarios">Beneficiários</TabsTrigger>
            <TabsTrigger value="custos">Custos de serviços</TabsTrigger>
            <TabsTrigger value="historico">Histórico</TabsTrigger>
          </TabsList>

          <TabsContent value="comissoes">
            <SecaoComissoes config={config} executar={executar} />
          </TabsContent>
          <TabsContent value="distribuicao">
            <SecaoDistribuicao config={config} executar={executar} />
          </TabsContent>
          <TabsContent value="beneficiarios">
            <SecaoBeneficiarios config={config} executar={executar} />
          </TabsContent>
          <TabsContent value="custos">
            <SecaoCustos config={config} executar={executar} />
          </TabsContent>
          <TabsContent value="historico">
            <SecaoHistorico atendimentosSemApuracao={config.atendimentosSemApuracao} />
          </TabsContent>
        </Tabs>
      ) : null}
    </div>
  );
}

type PropsSecao = {
  config: Config;
  executar: (acao: () => Promise<Retorno>) => Promise<boolean>;
};

// ---------------------------------------------------------------------------
// Comissões por profissional
// ---------------------------------------------------------------------------

function SecaoComissoes({ config, executar }: PropsSecao) {
  const profissionais = config.profissionais.filter(
    (p) => p.ativo || config.regrasComissao.some((r) => r.profissionalId === p.id),
  );

  if (profissionais.length === 0) {
    return (
      <Painel titulo="Comissões" icone={Percent}>
        <EstadoVazio icone={UsersRound} titulo="Nenhum profissional cadastrado">
          Cadastre profissionais em Equipe para configurar comissões.
        </EstadoVazio>
      </Painel>
    );
  }

  return (
    <div className="space-y-4">
      <Aviso tipo="info">
        Base de cálculo: {DESCRICAO_BASE_CALCULO} Regra específica de um serviço ou produto
        prevalece sobre a padrão. Sem regra, a transação fica pendente (sem inventar percentual) e
        pode ser regularizada depois.
      </Aviso>
      <div className="grid gap-4 xl:grid-cols-2">
        {profissionais.map((profissional) => (
          <CardComissaoProfissional
            key={profissional.id}
            profissional={profissional}
            config={config}
            executar={executar}
          />
        ))}
      </div>
    </div>
  );
}

function CardComissaoProfissional({
  profissional,
  config,
  executar,
}: PropsSecao & { profissional: Config["profissionais"][number] }) {
  const salvar = useServerFn(adminSalvarRegraComissao);
  const regras = config.regrasComissao.filter((r) => r.profissionalId === profissional.id);
  const padrao = (tipo: TipoItem) => regras.find((r) => r.tipoItem === tipo && !r.servicoId && !r.produtoId);
  const especificas = regras.filter((r) => r.servicoId || r.produtoId);

  const [servicoTexto, setServicoTexto] = useState(bpsParaTexto(padrao("SERVICO")?.percentualBps));
  const [produtoTexto, setProdutoTexto] = useState(bpsParaTexto(padrao("PRODUTO")?.percentualBps));
  const [novoTipo, setNovoTipo] = useState<TipoItem>("SERVICO");
  const [novoItem, setNovoItem] = useState("");
  const [novoTexto, setNovoTexto] = useState("");
  const [erroLocal, setErroLocal] = useState("");
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    setServicoTexto(bpsParaTexto(padrao("SERVICO")?.percentualBps));
    setProdutoTexto(bpsParaTexto(padrao("PRODUTO")?.percentualBps));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config]);

  const nomeItem = (r: (typeof regras)[number]) =>
    r.servicoId
      ? (config.servicos.find((s) => s.id === r.servicoId)?.nome ?? "Serviço inativo")
      : (config.produtos.find((p) => p.id === r.produtoId)?.nome ?? "Produto inativo");

  async function salvarRegra(params: {
    tipoItem: TipoItem;
    servicoId?: string | null;
    produtoId?: string | null;
    texto: string;
  }) {
    setErroLocal("");
    const vazio = params.texto.trim() === "";
    const bps = vazio ? null : percentualTextoParaBps(params.texto);

    if (!vazio && bps === null) {
      setErroLocal("Percentual inválido: use um número de 0 a 100, com até 2 casas decimais.");
      return false;
    }

    if (vazio && !window.confirm("Remover esta regra? Novas transações ficarão pendentes até haver outra regra.")) {
      return false;
    }

    setSalvando(true);
    const ok = await executar(() =>
      salvar({
        data: {
          profissionalId: profissional.id,
          tipoItem: params.tipoItem,
          servicoId: params.servicoId ?? null,
          produtoId: params.produtoId ?? null,
          percentualBps: bps,
        },
      }),
    );
    setSalvando(false);
    return ok;
  }

  const itensDisponiveis = novoTipo === "SERVICO" ? config.servicos : config.produtos;

  return (
    <Painel
      titulo={profissional.nome}
      icone={Percent}
      descricao={
        <span className="flex flex-wrap gap-1.5">
          {!profissional.ativo && <Etiqueta tom="vermelho">Inativo</Etiqueta>}
          {profissional.ehAdministrador && <Etiqueta>Conta administrativa que também atende</Etiqueta>}
          {!padrao("SERVICO") && <Etiqueta tom="ouro">Sem comissão padrão de serviços</Etiqueta>}
          {!padrao("PRODUTO") && <Etiqueta tom="ouro">Sem comissão padrão de produtos</Etiqueta>}
        </span>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {(
          [
            ["SERVICO", "Padrão sobre serviços", servicoTexto, setServicoTexto],
            ["PRODUTO", "Padrão sobre produtos", produtoTexto, setProdutoTexto],
          ] as const
        ).map(([tipo, rotulo, valor, setValor]) => (
          <div key={tipo} className="min-w-0">
            <label className={classeRotulo} htmlFor={`pct-${profissional.id}-${tipo}`}>
              {rotulo}
            </label>
            <div className="mt-1.5 flex gap-2">
              <div className="relative min-w-0 flex-1">
                <input
                  id={`pct-${profissional.id}-${tipo}`}
                  inputMode="decimal"
                  value={valor}
                  onChange={(e) => setValor(e.target.value)}
                  placeholder="Não definido"
                  className={`${classeCampo} pr-8`}
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">%</span>
              </div>
              <button
                type="button"
                disabled={salvando}
                onClick={() => void salvarRegra({ tipoItem: tipo, texto: valor })}
                className={classeBotaoPrimario}
              >
                Salvar
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-6">
        <p className={classeRotulo}>Regras específicas</p>
        {especificas.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">Nenhuma. A regra padrão vale para todos os itens.</p>
        ) : (
          <ul className="mt-2 divide-y divide-border rounded-xl border border-border">
            {especificas.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  <span className="text-muted-foreground">{r.tipoItem === "SERVICO" ? "Serviço" : "Produto"}:</span>{" "}
                  {nomeItem(r)}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <strong className="tabular-nums">{formatarBps(r.percentualBps)}</strong>
                  <button
                    type="button"
                    aria-label={`Remover regra específica de ${nomeItem(r)}`}
                    disabled={salvando}
                    onClick={() =>
                      void salvarRegra({
                        tipoItem: r.tipoItem,
                        servicoId: r.servicoId,
                        produtoId: r.produtoId,
                        texto: "",
                      })
                    }
                    className="grid h-9 w-9 place-items-center rounded-full border border-border text-muted-foreground transition hover:text-destructive"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-3 grid gap-2 sm:grid-cols-[auto_minmax(0,1fr)_6rem_auto]">
          <select
            aria-label="Tipo do item"
            value={novoTipo}
            onChange={(e) => {
              setNovoTipo(e.target.value as TipoItem);
              setNovoItem("");
            }}
            className={classeCampo}
          >
            <option value="SERVICO">Serviço</option>
            <option value="PRODUTO">Produto</option>
          </select>
          <select
            aria-label="Item"
            value={novoItem}
            onChange={(e) => setNovoItem(e.target.value)}
            className={classeCampo}
          >
            <option value="">Escolha o {novoTipo === "SERVICO" ? "serviço" : "produto"}</option>
            {itensDisponiveis.map((item) => (
              <option key={item.id} value={item.id}>
                {item.nome}
              </option>
            ))}
          </select>
          <input
            aria-label="Percentual específico"
            inputMode="decimal"
            value={novoTexto}
            onChange={(e) => setNovoTexto(e.target.value)}
            placeholder="%"
            className={classeCampo}
          />
          <button
            type="button"
            disabled={salvando || !novoItem || !novoTexto.trim()}
            onClick={async () => {
              const ok = await salvarRegra({
                tipoItem: novoTipo,
                servicoId: novoTipo === "SERVICO" ? novoItem : null,
                produtoId: novoTipo === "PRODUTO" ? novoItem : null,
                texto: novoTexto,
              });
              if (ok) {
                setNovoItem("");
                setNovoTexto("");
              }
            }}
            className={classeBotaoSecundario}
          >
            <Plus className="mr-1 h-4 w-4" /> Adicionar
          </button>
        </div>
        {erroLocal && <p role="alert" className="mt-2 text-xs text-destructive">{erroLocal}</p>}
      </div>
    </Painel>
  );
}

// ---------------------------------------------------------------------------
// Distribuição
// ---------------------------------------------------------------------------

function SecaoDistribuicao({ config, executar }: PropsSecao) {
  const ativos = config.beneficiarios.filter((b) => b.ativo);

  if (ativos.length === 0) {
    return (
      <Painel titulo="Distribuição financeira" icone={Landmark}>
        <EstadoVazio icone={Landmark} titulo="Cadastre os beneficiários primeiro">
          Crie na aba Beneficiários quem participa dos valores (ex.: a própria barbearia, o
          proprietário, sócios). Ter acesso de administrador não gera participação automática.
        </EstadoVazio>
      </Painel>
    );
  }

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <EditorDistribuicao tipo="SERVICO" config={config} executar={executar} />
      <EditorDistribuicao tipo="PRODUTO" config={config} executar={executar} />
    </div>
  );
}

function EditorDistribuicao({ tipo, config, executar }: PropsSecao & { tipo: TipoItem }) {
  const salvar = useServerFn(adminSalvarRegraDistribuicao);
  const vigente = config.regrasDistribuicao.find((r) => r.tipoItem === tipo) ?? null;
  const beneficiarios = config.beneficiarios.filter((b) => b.ativo);

  const estadoInicial = useCallback(
    () => ({
      parcelas: vigente?.parcelas.map((p) => ({ beneficiarioId: p.beneficiario.id, texto: bpsParaTexto(p.percentualBps) })) ?? [],
      restanteId: vigente?.beneficiarioRestante.id ?? "",
    }),
    [vigente],
  );

  const [parcelas, setParcelas] = useState(estadoInicial().parcelas);
  const [restanteId, setRestanteId] = useState(estadoInicial().restanteId);
  const [observacao, setObservacao] = useState("");
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    const inicial = estadoInicial();
    setParcelas(inicial.parcelas);
    setRestanteId(inicial.restanteId);
  }, [estadoInicial]);

  const parcelasBps = parcelas.map((p) => ({ beneficiarioId: p.beneficiarioId, percentualBps: percentualTextoParaBps(p.texto) }));
  const invalidas = parcelasBps.some((p) => p.percentualBps === null || !p.beneficiarioId);
  const validas = parcelasBps.filter((p): p is { beneficiarioId: string; percentualBps: number } => p.percentualBps !== null && Boolean(p.beneficiarioId));
  const validacao = validarRegraDistribuicao(validas, restanteId || null);
  const restanteDuplicado = validas.some((p) => p.beneficiarioId === restanteId);

  const nomeBenef = (id: string) => beneficiarios.find((b) => b.id === id)?.nome ?? "—";

  // Simulação por profissional ativo, com a comissão padrão vigente.
  const simulacao = useMemo(
    () =>
      config.profissionais
        .filter((p) => p.ativo)
        .map((p) => {
          const regras = config.regrasComissao.filter((r) => r.profissionalId === p.id && r.tipoItem === tipo);
          const padraoBps = regras.find((r) => !r.servicoId && !r.produtoId)?.percentualBps ?? null;
          const maiorBps = regras.length ? Math.max(...regras.map((r) => r.percentualBps)) : null;
          const restante = padraoBps === null ? null : BPS_TOTAL - padraoBps - validacao.percentualParcelasBps;
          return { id: p.id, nome: p.nome, padraoBps, maiorBps, restante };
        }),
    [config, tipo, validacao.percentualParcelasBps],
  );

  const exemplo = useMemo(() => {
    const prof = simulacao.find((s) => s.padraoBps !== null);
    if (!prof || !restanteId || !validacao.valida || restanteDuplicado) return null;
    return {
      nome: prof.nome,
      resultado: calcularDistribuicao({
        baseCentavos: 10000,
        profissional: { id: prof.id, nome: prof.nome },
        comissaoBps: prof.padraoBps as number,
        parcelas: validas.map((p) => ({ ...p, nome: nomeBenef(p.beneficiarioId) })),
        restante: { beneficiarioId: restanteId, nome: nomeBenef(restanteId) },
      }),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [simulacao, restanteId, validacao.valida, restanteDuplicado, JSON.stringify(validas)]);

  const podeSalvar = !invalidas && validacao.valida && !restanteDuplicado && !salvando;

  return (
    <Painel
      titulo={tipo === "SERVICO" ? "Distribuição de serviços" : "Distribuição de produtos"}
      icone={Landmark}
      descricao={
        vigente
          ? `Versão ${vigente.versao} vigente desde ${formatarDataHora(vigente.vigenteDesde)}.`
          : "Ainda não configurada: transações deste tipo ficarão pendentes."
      }
    >
      <p className="text-sm text-muted-foreground">
        Ordem do cálculo: 1) comissão do profissional (configurada por profissional); 2) parcelas
        fixas abaixo; 3) o que sobrar vai para quem recebe o restante.
      </p>

      <div className="mt-4 space-y-2">
        <p className={classeRotulo}>Parcelas fixas (% da base)</p>
        {parcelas.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma parcela fixa.</p>}
        {parcelas.map((p, indice) => (
          <div key={indice} className="grid grid-cols-[minmax(0,1fr)_5.5rem_auto] gap-2">
            <select
              aria-label="Beneficiário"
              value={p.beneficiarioId}
              onChange={(e) =>
                setParcelas((atual) => atual.map((x, i) => (i === indice ? { ...x, beneficiarioId: e.target.value } : x)))
              }
              className={classeCampo}
            >
              <option value="">Beneficiário</option>
              {beneficiarios.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.nome} ({ROTULO_TIPO_BENEFICIARIO[b.tipo]})
                </option>
              ))}
            </select>
            <input
              aria-label="Percentual"
              inputMode="decimal"
              value={p.texto}
              onChange={(e) => setParcelas((atual) => atual.map((x, i) => (i === indice ? { ...x, texto: e.target.value } : x)))}
              placeholder="%"
              className={classeCampo}
            />
            <button
              type="button"
              aria-label="Remover parcela"
              onClick={() => setParcelas((atual) => atual.filter((_, i) => i !== indice))}
              className="grid h-11 w-11 place-items-center rounded-full border border-border text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => setParcelas((atual) => [...atual, { beneficiarioId: "", texto: "" }])}
          className={classeBotaoSecundario}
        >
          <Plus className="mr-1 h-4 w-4" /> Adicionar parcela
        </button>
      </div>

      <div className="mt-5">
        <label className={classeRotulo} htmlFor={`restante-${tipo}`}>
          Quem recebe o valor restante (obrigatório)
        </label>
        <select
          id={`restante-${tipo}`}
          value={restanteId}
          onChange={(e) => setRestanteId(e.target.value)}
          className={`mt-1.5 ${classeCampo}`}
        >
          <option value="">Escolha o beneficiário do restante</option>
          {beneficiarios.map((b) => (
            <option key={b.id} value={b.id}>
              {b.nome} ({ROTULO_TIPO_BENEFICIARIO[b.tipo]})
            </option>
          ))}
        </select>
      </div>

      <div className="mt-5 space-y-2">
        {invalidas && <Aviso tipo="erro">Há parcela sem beneficiário ou com percentual inválido (0 a 100%, até 2 casas).</Aviso>}
        {!invalidas && validacao.erros.map((e) => <Aviso key={e} tipo={e.includes("restante") ? "atencao" : "erro"}>{e === "Defina quem recebe o valor restante." ? "Configuração incompleta: o valor restante ainda não tem destino." : e}</Aviso>)}
        {restanteDuplicado && <Aviso tipo="erro">Quem recebe o restante não pode ter também parcela fixa.</Aviso>}
        {!invalidas && validacao.percentualParcelasBps <= BPS_TOTAL && (
          <p className="text-sm text-muted-foreground">
            Parcelas fixas: <strong className="text-foreground">{formatarBps(validacao.percentualParcelasBps)}</strong>. Sobra
            para comissão + restante: <strong className="text-foreground">{formatarBps(BPS_TOTAL - validacao.percentualParcelasBps)}</strong>.
          </p>
        )}
      </div>

      <div className="mt-5 overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[440px] text-sm">
          <caption className="px-3 pt-3 text-left text-xs text-muted-foreground">
            Simulação por profissional (comissão padrão vigente)
          </caption>
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b border-border">
              <th className="px-3 py-2 text-left font-normal">Profissional</th>
              <th className="px-3 py-2 text-right font-normal">Comissão</th>
              <th className="px-3 py-2 text-right font-normal">Restante</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {simulacao.map((s) => (
              <tr key={s.id}>
                <td className="max-w-[200px] px-3 py-2 [overflow-wrap:anywhere]">{s.nome}</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {s.padraoBps === null ? <span className="text-gold">Não definida</span> : formatarBps(s.padraoBps)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {s.restante === null ? "—" : s.restante < 0 ? (
                    <span className="text-destructive">Excede 100%</span>
                  ) : (
                    <>
                      {formatarBps(s.restante)}
                      {restanteId ? <span className="text-muted-foreground"> → {nomeBenef(restanteId)}</span> : <span className="text-gold"> sem destino</span>}
                    </>
                  )}
                  {s.maiorBps !== null && s.maiorBps + validacao.percentualParcelasBps > BPS_TOTAL && s.restante !== null && s.restante >= 0 && (
                    <span className="block text-xs text-destructive">Regra específica de {formatarBps(s.maiorBps)} excede 100%</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {exemplo?.resultado.ok && (
        <div className="mt-4 rounded-xl border border-border bg-background/40 p-3 text-sm">
          <p className="text-xs text-muted-foreground">
            Exemplo ilustrativo: {tipo === "SERVICO" ? "serviço" : "venda"} de R$ 100,00 feito por {exemplo.nome}
          </p>
          <ul className="mt-2 space-y-1">
            {exemplo.resultado.linhas.map((l) => (
              <li key={`${l.papel}-${l.beneficiarioId ?? l.profissionalId}`} className="flex justify-between gap-3">
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {l.nome} <span className="text-muted-foreground">({l.papel === "COMISSAO_PROFISSIONAL" ? "comissão" : l.papel === "RESTANTE" ? "restante" : "parcela"})</span>
                </span>
                <span className="shrink-0 tabular-nums">
                  {formatarBps(l.percentualBps)} · {formatarMoedaCentavos(l.valorCentavos)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-5">
        <label className={classeRotulo} htmlFor={`obs-${tipo}`}>Observação da alteração (opcional)</label>
        <input id={`obs-${tipo}`} value={observacao} onChange={(e) => setObservacao(e.target.value)} maxLength={300} className={`mt-1.5 ${classeCampo}`} />
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!podeSalvar}
          onClick={async () => {
            if (!window.confirm("Salvar nova versão da distribuição? Ela vale apenas para transações efetivadas a partir de agora.")) return;
            setSalvando(true);
            await executar(() =>
              salvar({ data: { tipoItem: tipo, parcelas: validas, beneficiarioRestanteId: restanteId, observacao } }),
            );
            setSalvando(false);
            setObservacao("");
          }}
          className={classeBotaoPrimario}
        >
          {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Salvar distribuição
        </button>
        <button
          type="button"
          onClick={() => {
            const inicial = estadoInicial();
            setParcelas(inicial.parcelas);
            setRestanteId(inicial.restanteId);
          }}
          className={classeBotaoSecundario}
        >
          Descartar alterações
        </button>
      </div>
    </Painel>
  );
}

// ---------------------------------------------------------------------------
// Beneficiários
// ---------------------------------------------------------------------------

function SecaoBeneficiarios({ config, executar }: PropsSecao) {
  const salvar = useServerFn(adminSalvarBeneficiario);
  const [nome, setNome] = useState("");
  const [tipo, setTipo] = useState("BARBEARIA");

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_1.2fr]">
      <Painel
        titulo="Novo beneficiário"
        icone={Plus}
        descricao="Beneficiários financeiros são independentes dos perfis de acesso: uma conta de administrador não recebe participação automaticamente."
      >
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await executar(() => salvar({ data: { nome, tipo: tipo as "BARBEARIA", ativo: true } }));
            if (ok) setNome("");
          }}
        >
          <div>
            <label className={classeRotulo} htmlFor="benef-nome">Nome</label>
            <input id="benef-nome" value={nome} onChange={(e) => setNome(e.target.value)} required minLength={2} maxLength={100} className={`mt-1.5 ${classeCampo}`} />
          </div>
          <div>
            <label className={classeRotulo} htmlFor="benef-tipo">Tipo</label>
            <select id="benef-tipo" value={tipo} onChange={(e) => setTipo(e.target.value)} className={`mt-1.5 ${classeCampo}`}>
              {Object.entries(ROTULO_TIPO_BENEFICIARIO).map(([valor, rotulo]) => (
                <option key={valor} value={valor}>{rotulo}</option>
              ))}
            </select>
            <p className="mt-1 text-xs text-muted-foreground">
              A parte do tipo “Barbearia” fica no caixa (retida) e não entra em repasses.
            </p>
          </div>
          <button type="submit" className={classeBotaoPrimario}>Cadastrar</button>
        </form>
      </Painel>

      <Painel titulo="Beneficiários" icone={Landmark} semPadding>
        {config.beneficiarios.length === 0 ? (
          <EstadoVazio icone={Landmark} titulo="Nenhum beneficiário cadastrado" />
        ) : (
          <ul className="divide-y divide-border">
            {config.beneficiarios.map((b) => (
              <li key={b.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  <span className="font-medium">{b.nome}</span>{" "}
                  <span className="text-xs text-muted-foreground">{ROTULO_TIPO_BENEFICIARIO[b.tipo]}</span>
                  {!b.ativo && <span className="ml-2"><Etiqueta tom="vermelho">Inativo</Etiqueta></span>}
                </span>
                <span className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    className={classeBotaoSecundario}
                    onClick={() => {
                      const novo = window.prompt("Novo nome do beneficiário:", b.nome);
                      if (novo && novo.trim() && novo.trim() !== b.nome) {
                        void executar(() => salvar({ data: { id: b.id, nome: novo.trim(), tipo: b.tipo, ativo: b.ativo } }));
                      }
                    }}
                  >
                    Renomear
                  </button>
                  <button
                    type="button"
                    className={classeBotaoSecundario}
                    onClick={() => void executar(() => salvar({ data: { id: b.id, nome: b.nome, tipo: b.tipo, ativo: !b.ativo } }))}
                  >
                    {b.ativo ? "Desativar" : "Reativar"}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Painel>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Custos variáveis de serviços
// ---------------------------------------------------------------------------

function SecaoCustos({ config, executar }: PropsSecao) {
  return (
    <Painel
      titulo="Custo variável por serviço"
      icone={Wrench}
      descricao="Custo direto de cada atendimento (insumos, descartáveis). Usado na margem de contribuição (LTV). Fica registrado em cada atendimento no momento da conclusão. Custos de produtos são definidos em Produtos."
      semPadding
    >
      {config.servicos.length === 0 ? (
        <EstadoVazio icone={Scissors} titulo="Nenhum serviço ativo" />
      ) : (
        <ul className="divide-y divide-border">
          {config.servicos.map((s) => (
            <LinhaCustoServico key={s.id} servico={s} executar={executar} />
          ))}
        </ul>
      )}
    </Painel>
  );
}

function LinhaCustoServico({
  servico,
  executar,
}: {
  servico: Config["servicos"][number];
  executar: PropsSecao["executar"];
}) {
  const salvar = useServerFn(adminSalvarCustoVariavelServico);
  const [texto, setTexto] = useState(centavosParaTexto(servico.custoVariavelCentavos));
  const [erro, setErro] = useState("");

  return (
    <li className="grid gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_9rem_auto] sm:items-center sm:px-6">
      <span className="min-w-0 text-sm [overflow-wrap:anywhere]">
        {servico.nome} <span className="text-xs text-muted-foreground">· preço {formatarMoedaCentavos(servico.precoCentavos)}</span>
      </span>
      <input
        aria-label={`Custo variável de ${servico.nome}`}
        inputMode="decimal"
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value);
          setErro("");
        }}
        placeholder="Não informado"
        className={classeCampo}
      />
      <button
        type="button"
        className={classeBotaoSecundario}
        onClick={() => {
          const centavos = texto.trim() ? textoParaCentavos(texto) : null;
          if (texto.trim() && centavos === null) {
            setErro("Valor inválido.");
            return;
          }
          void executar(() => salvar({ data: { servicoId: servico.id, custoVariavelCentavos: centavos } }));
        }}
      >
        Salvar
      </button>
      {erro && <p className="text-xs text-destructive sm:col-span-3">{erro}</p>}
    </li>
  );
}

// ---------------------------------------------------------------------------
// Histórico (auditoria)
// ---------------------------------------------------------------------------

const ROTULO_ENTIDADE: Record<string, string> = {
  RegraComissao: "Comissão",
  RegraDistribuicao: "Distribuição",
  BeneficiarioFinanceiro: "Beneficiário",
  ServicoCusto: "Custo de serviço",
  PagamentoRepasse: "Repasse",
  ApuracaoFinanceira: "Apuração",
};

function resumirJson(valor: unknown): string {
  if (valor === null || valor === undefined) return "—";
  if (typeof valor !== "object") return String(valor);
  return Object.entries(valor as Record<string, unknown>)
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join("; ") : typeof v === "object" && v !== null ? JSON.stringify(v) : String(v)}`)
    .join(" · ");
}

const ROTULO_ACAO: Record<string, string> = {
  CRIACAO: "Criação",
  ALTERACAO: "Alteração",
  REMOCAO: "Remoção",
  NOVA_VERSAO: "Nova versão",
  REGULARIZACAO: "Regularização de pendência",
  PAGAMENTO: "Pagamento",
};

type Auditoria = Awaited<ReturnType<typeof adminListarAuditoriaFinanceira>>;

/**
 * Histórico completo (nada é apagado), com filtro por tipo e evento e
 * paginação. Regularizações e repasses aparecem separados das alterações de
 * regras pelo filtro de evento.
 */
function SecaoHistorico({ atendimentosSemApuracao }: { atendimentosSemApuracao: number }) {
  const listar = useServerFn(adminListarAuditoriaFinanceira);
  const [entidade, setEntidade] = useState("");
  const [acao, setAcao] = useState("");
  const [pagina, setPagina] = useState(1);
  const [dados, setDados] = useState<Auditoria | null>(null);
  const [erro, setErro] = useState("");

  useEffect(() => {
    let ativo = true;
    setErro("");
    listar({ data: { entidade, acao, pagina } })
      .then((d) => ativo && setDados(d))
      .catch((e) => {
        console.error(e);
        if (ativo) setErro("Não foi possível carregar o histórico.");
      });
    return () => {
      ativo = false;
    };
  }, [listar, entidade, acao, pagina]);

  const acoes = useMemo(
    () => [...new Set((dados?.eventos ?? []).filter((e) => !entidade || e.entidade === entidade).map((e) => e.acao))],
    [dados, entidade],
  );

  return (
    <Painel
      titulo="Histórico de alterações"
      icone={History}
      descricao={`Todas as alterações de regras, beneficiários, custos, regularizações e repasses, da mais recente para a mais antiga. ${atendimentosSemApuracao} atendimento(s) concluído(s) antes desta versão permanecem sem comissão apurada (sem cálculo retroativo).`}
      semPadding
    >
      <div className="grid gap-3 border-b border-border px-4 py-3 sm:grid-cols-3 sm:px-6">
        <label className="min-w-0 space-y-1.5">
          <span className={classeRotulo}>Tipo</span>
          <select
            value={entidade}
            onChange={(e) => {
              setEntidade(e.target.value);
              setAcao("");
              setPagina(1);
            }}
            className={classeCampo}
          >
            <option value="">Todos</option>
            {Object.entries(ROTULO_ENTIDADE).map(([valor, rotulo]) => (
              <option key={valor} value={valor}>{rotulo}</option>
            ))}
          </select>
        </label>
        <label className="min-w-0 space-y-1.5">
          <span className={classeRotulo}>Evento</span>
          <select
            value={acao}
            onChange={(e) => {
              setAcao(e.target.value);
              setPagina(1);
            }}
            className={classeCampo}
          >
            <option value="">Todos</option>
            {acoes.map((a) => (
              <option key={a} value={a}>{ROTULO_ACAO[a] ?? a}</option>
            ))}
          </select>
        </label>
        <p className="self-end text-xs text-muted-foreground">
          {dados ? `${dados.total} registro(s) · página ${dados.pagina} de ${dados.totalPaginas}` : "Carregando..."}
        </p>
      </div>

      {erro && <div className="p-4"><Aviso tipo="erro">{erro}</Aviso></div>}

      {dados && dados.registros.length === 0 ? (
        <EstadoVazio icone={History} titulo="Nenhum registro para estes filtros" />
      ) : (
        <ul className="divide-y divide-border">
          {(dados?.registros ?? []).map((a) => (
            <li key={a.id} className="px-4 py-3 text-sm sm:px-6">
              <div className="flex flex-wrap items-center gap-2">
                <Etiqueta tom="ouro">{ROTULO_ENTIDADE[a.entidade] ?? a.entidade}</Etiqueta>
                <span className="text-xs text-muted-foreground">
                  {ROTULO_ACAO[a.acao] ?? a.acao} · {formatarDataHora(a.criadoEm)} · por {a.usuarioNome}
                </span>
              </div>
              {a.observacao && <p className="mt-1.5 text-xs [overflow-wrap:anywhere]">{a.observacao}</p>}
              <p className="mt-1.5 text-xs text-muted-foreground [overflow-wrap:anywhere]">
                <span className="text-foreground">Antes:</span> {resumirJson(a.antes)}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground [overflow-wrap:anywhere]">
                <span className="text-foreground">Depois:</span> {resumirJson(a.depois)}
              </p>
            </li>
          ))}
        </ul>
      )}

      {dados && dados.totalPaginas > 1 && (
        <div className="flex items-center justify-between border-t border-border px-4 py-3 sm:px-6">
          <button type="button" className={classeBotaoSecundario} disabled={pagina <= 1} onClick={() => setPagina((p) => p - 1)}>
            Anterior
          </button>
          <button
            type="button"
            className={classeBotaoSecundario}
            disabled={pagina >= dados.totalPaginas}
            onClick={() => setPagina((p) => p + 1)}
          >
            Próxima
          </button>
        </div>
      )}
    </Painel>
  );
}
