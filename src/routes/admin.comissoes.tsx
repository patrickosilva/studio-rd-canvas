import { useCallback, useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  CheckCircle2,
  History,
  Landmark,
  Loader2,
  Percent,
  Plus,
  RefreshCw,
  Scissors,
  Settings2,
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
import {
  PainelDiagnosticoComissoes,
  RegularizacaoGlobal,
  type Diagnostico,
} from "@/components/financeiro/RegularizacaoPendencias";
import { AssistenteConfiguracao, NOME_BARBEARIA } from "@/components/financeiro/AssistenteConfiguracao";
import {
  adminDiagnosticoComissoes,
  adminListarAuditoriaFinanceira,
  adminObterConfiguracaoFinanceira,
  adminSalvarBeneficiario,
  adminSalvarCustoVariavelServico,
  adminSalvarRegraComissao,
  adminSalvarRegraDistribuicao,
} from "@/lib/api/comissoes.functions";
import { avaliarConfiguracao, type SituacaoConfiguracao } from "@/lib/diagnostico-comissoes";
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

type BuscaComissoes = { aba?: Aba; profissional?: string; configurar?: boolean };

export const Route = createFileRoute("/admin/comissoes")({
  // Atalhos do diagnóstico abrem a aba certa, o profissional certo ou o assistente.
  validateSearch: (search: Record<string, unknown>): BuscaComissoes => ({
    aba: ABAS.includes(search.aba as Aba) ? (search.aba as Aba) : undefined,
    profissional:
      typeof search.profissional === "string" && /^[\w-]{1,60}$/.test(search.profissional)
        ? search.profissional
        : undefined,
    configurar: search.configurar === true || search.configurar === "true" ? true : undefined,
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

function situacaoDe(config: Config): SituacaoConfiguracao {
  return avaliarConfiguracao({
    profissionais: config.profissionais,
    regrasComissao: config.regrasComissao,
    beneficiarios: config.beneficiarios,
    distribuicoes: config.regrasDistribuicao,
    pendenciasPorProfissional: config.pendenciasPorProfissional,
    produtosAtivos: config.produtosEmUso,
  });
}

function AdminComissoesPage() {
  const carregar = useServerFn(adminObterConfiguracaoFinanceira);
  const carregarDiagnostico = useServerFn(adminDiagnosticoComissoes);
  const [config, setConfig] = useState<Config | null>(null);
  const [diagnostico, setDiagnostico] = useState<Diagnostico | null>(null);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [feedback, setFeedback] = useState<Retorno | null>(null);
  const [assistenteAberto, setAssistenteAberto] = useState(false);
  const { aba, profissional, configurar } = Route.useSearch();
  const navigate = Route.useNavigate();

  // Configuração e diagnóstico são recarregados juntos após qualquer gravação:
  // avisos, indicadores e pendências refletem sempre o que está salvo.
  const recarregar = useCallback(async () => {
    setCarregando(true);
    setErro("");
    try {
      const [c, d] = await Promise.all([carregar(), carregarDiagnostico().catch(() => null)]);
      setConfig(c);
      setDiagnostico(d);
    } catch (error) {
      console.error(error);
      setErro("Não foi possível carregar as configurações financeiras. Verifique a conexão e use Atualizar.");
    } finally {
      setCarregando(false);
    }
  }, [carregar, carregarDiagnostico]);

  useEffect(() => {
    void recarregar();
  }, [recarregar]);

  const situacao = useMemo(() => (config ? situacaoDe(config) : null), [config]);

  // ?configurar=true (atalhos do diagnóstico) abre o assistente.
  useEffect(() => {
    if (configurar && config) {
      setAssistenteAberto(true);
      void navigate({ search: (s: BuscaComissoes) => ({ ...s, configurar: undefined }), replace: true });
    }
  }, [configurar, config, navigate]);

  // Atalhos: posiciona a tela no profissional ou na aba indicada.
  useEffect(() => {
    if (!config) return;
    const alvo = profissional ? `comissao-${profissional}` : aba ? "abas-comissoes" : null;
    if (!alvo) return;
    const t = window.setTimeout(() => {
      document.getElementById(alvo)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
    return () => window.clearTimeout(t);
  }, [aba, profissional, config]);

  async function executar(acao: () => Promise<Retorno>, opcoes: { local?: boolean } = {}): Promise<Retorno> {
    if (!opcoes.local) setFeedback(null);
    try {
      const r = await acao();
      if (!opcoes.local) setFeedback(r);
      if (r.sucesso) await recarregar();
      return r;
    } catch (error) {
      console.error(error);
      const r = { sucesso: false, mensagem: "Não foi possível salvar (falha de comunicação). Nada foi alterado; tente novamente." };
      if (!opcoes.local) setFeedback(r);
      return r;
    }
  }

  return (
    <div className={classePagina}>
      <PageHeader
        title="Comissões e distribuição"
        subtitle="Defina quanto cada profissional recebe e quem fica com o restante de cada atendimento e venda. Alterações valem a partir de agora."
        actions={
          <>
            {config && (
              <button type="button" onClick={() => setAssistenteAberto(true)} className={classeBotaoSecundario}>
                <Settings2 className="mr-2 h-4 w-4" />
                Assistente
              </button>
            )}
            <button type="button" onClick={() => void recarregar()} className={classeBotaoSecundario} disabled={carregando}>
              <RefreshCw className={`mr-2 h-4 w-4 ${carregando ? "animate-spin" : ""}`} />
              Atualizar
            </button>
          </>
        }
      />

      {erro && <div className="mb-6"><Aviso tipo="erro">{erro}</Aviso></div>}

      {feedback && (
        <div className="mb-6">
          <Aviso tipo={feedback.sucesso ? "sucesso" : "erro"}>{feedback.mensagem}</Aviso>
        </div>
      )}

      {config && situacao && (
        <div className="mb-6 space-y-4">
          <CartaoSituacao
            situacao={situacao}
            diagnostico={diagnostico}
            onConfigurar={() => setAssistenteAberto(true)}
            onRegularizado={() => void recarregar()}
          />
          <PainelDiagnosticoComissoes dados={diagnostico} recolhido />
        </div>
      )}

      {carregando && !config ? (
        <div className="flex min-h-40 items-center justify-center text-sm text-muted-foreground">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Carregando configurações...
        </div>
      ) : config && situacao ? (
        <Tabs
          id="abas-comissoes"
          value={aba ?? "comissoes"}
          onValueChange={(v) => void navigate({ search: { aba: v as Aba }, replace: true })}
          className="min-w-0 scroll-mt-6"
        >
          <TabsList className="mb-4 flex h-auto w-full flex-wrap justify-start gap-1 bg-surface p-1">
            <TabsTrigger value="comissoes">Comissões</TabsTrigger>
            <TabsTrigger value="distribuicao">Distribuição</TabsTrigger>
            <TabsTrigger value="beneficiarios">Beneficiários</TabsTrigger>
            <TabsTrigger value="custos">Custos de serviços</TabsTrigger>
            <TabsTrigger value="historico">Histórico</TabsTrigger>
          </TabsList>

          <TabsContent value="comissoes">
            <SecaoComissoes config={config} situacao={situacao} destacado={profissional} executar={executar} />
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

      {config && situacao && (
        <AssistenteConfiguracao
          aberto={assistenteAberto}
          onAbertoChange={setAssistenteAberto}
          config={config}
          situacao={situacao}
          diagnostico={diagnostico}
          onSalvo={recarregar}
          onIrParaDistribuicao={() => {
            setAssistenteAberto(false);
            void navigate({ search: { aba: "distribuicao" }, replace: true });
          }}
        />
      )}
    </div>
  );
}

/**
 * Cartão principal: diz em linguagem simples o que falta, o impacto e a ação.
 * Some (vira confirmação) quando tudo está configurado e sem pendências.
 */
function CartaoSituacao({
  situacao,
  diagnostico,
  onConfigurar,
  onRegularizado,
}: {
  situacao: SituacaoConfiguracao;
  diagnostico: Diagnostico | null;
  onConfigurar: () => void;
  onRegularizado: () => void;
}) {
  const p = diagnostico?.pendencias;

  if (!situacao.completa) {
    return (
      <section className="rounded-2xl border border-gold/50 bg-gold-soft/20 p-4 sm:p-6" aria-labelledby="titulo-situacao">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <h2 id="titulo-situacao" className="font-display text-lg">Configuração necessária</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Enquanto isso não for definido, os atendimentos continuam normalmente, mas a divisão dos
              valores fica pendente
              {p && p.total > 0 ? ` (${p.total} transação(ões) aguardando agora, ${formatarMoedaCentavos(p.valorTotalCentavos)})` : ""}.
            </p>
            <ul className="mt-3 space-y-1.5 text-sm">
              {situacao.faltando.map((f) => (
                <li key={f} className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-gold" aria-hidden />
                  <span className="[overflow-wrap:anywhere]">{f}</span>
                </li>
              ))}
            </ul>
          </div>
          <button type="button" onClick={onConfigurar} className={`${classeBotaoPrimario} shrink-0`}>
            <Settings2 className="mr-2 h-4 w-4" />
            Configurar comissões e distribuição
          </button>
        </div>
      </section>
    );
  }

  if (p && p.regularizaveis > 0) {
    return (
      <section className="rounded-2xl border border-gold/50 bg-gold-soft/20 p-4 sm:p-6" aria-labelledby="titulo-situacao">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <h2 id="titulo-situacao" className="font-display text-lg">
              {p.regularizaveis} transação(ões) prontas para regularizar
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              A configuração está completa. Falta aplicar as regras às transações que ficaram pendentes
              ({formatarMoedaCentavos(p.valorRegularizavelCentavos)}).
              {p.bloqueadas > 0 ? ` ${p.bloqueadas} ainda dependem de algum ajuste (veja os detalhes abaixo).` : ""}
            </p>
          </div>
          <RegularizacaoGlobal rotulo="Regularizar pendências" onConcluir={onRegularizado} />
        </div>
      </section>
    );
  }

  return (
    <Aviso tipo="sucesso">
      <span className="inline-flex items-start gap-2">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          Comissões e distribuição configuradas.
          {p && p.total > 0
            ? ` ${p.total} transação(ões) ainda dependem de algum ajuste: veja os detalhes do diagnóstico.`
            : " Nenhuma transação pendente."}
        </span>
      </span>
    </Aviso>
  );
}

type PropsSecao = {
  config: Config;
  executar: (acao: () => Promise<Retorno>, opcoes?: { local?: boolean }) => Promise<Retorno>;
};

// ---------------------------------------------------------------------------
// Comissões por profissional
// ---------------------------------------------------------------------------

function SecaoComissoes({
  config,
  situacao,
  destacado,
  executar,
}: PropsSecao & { situacao: SituacaoConfiguracao; destacado?: string }) {
  // Ativos, inativos com pendências e inativos que ainda têm regras.
  const profissionais = situacao.profissionais;

  if (profissionais.length === 0) {
    return (
      <Painel titulo="Comissões" icone={Percent}>
        <EstadoVazio icone={UsersRound} titulo="Nenhum profissional cadastrado">
          Cadastre profissionais em Equipe para configurar comissões.
        </EstadoVazio>
      </Painel>
    );
  }

  const irPara = (id: string) =>
    document.getElementById(`comissao-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const textoBps = (bps: number | null) =>
    bps === null ? <span className="text-gold">Não definida</span> : formatarBps(bps);

  return (
    <div className="space-y-4">
      <Painel
        titulo="Resumo das comissões"
        icone={Percent}
        semPadding
        descricao="Comissão padrão de cada profissional. “Não definida” é diferente de 0%: sem definição, as transações ficam aguardando."
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr className="border-b border-border">
                <th className="px-4 py-2 text-left font-normal">Profissional</th>
                <th className="px-3 py-2 text-left font-normal">Serviços</th>
                {situacao.usaProdutos && <th className="px-3 py-2 text-left font-normal">Produtos</th>}
                <th className="px-3 py-2 text-left font-normal">Tipo</th>
                <th className="px-3 py-2 text-left font-normal">Pendências</th>
                <th className="px-3 py-2 text-right font-normal"><span className="sr-only">Ação</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {profissionais.map((p) => {
                const pendentes = p.pendencias.SERVICO + p.pendencias.PRODUTO;
                return (
                  <tr key={p.id}>
                    <td className="max-w-[200px] px-4 py-2 [overflow-wrap:anywhere]">
                      {p.nome} {!p.ativo && <Etiqueta tom="vermelho">Inativo</Etiqueta>}
                    </td>
                    <td className="px-3 py-2 tabular-nums">{textoBps(p.servicoBps)}</td>
                    {situacao.usaProdutos && <td className="px-3 py-2 tabular-nums">{textoBps(p.produtoBps)}</td>}
                    <td className="px-3 py-2 text-xs text-muted-foreground">
                      {p.especificas > 0 ? `Padrão + ${p.especificas} por item` : "Padrão"}
                    </td>
                    <td className="px-3 py-2">
                      {pendentes > 0 ? <Etiqueta tom="ouro">{pendentes}</Etiqueta> : <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button type="button" onClick={() => irPara(p.id)} className="text-xs font-medium text-gold underline underline-offset-2">
                        {p.faltaServico || p.faltaProduto ? "Configurar" : "Editar"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Painel>

      <Aviso tipo="info">
        Base de cálculo: {DESCRICAO_BASE_CALCULO} Uma regra para um serviço ou produto específico
        prevalece sobre a padrão. Sem regra, a transação fica aguardando (nenhum percentual é
        inventado) e pode ser regularizada depois.
      </Aviso>
      <div className="grid gap-4 xl:grid-cols-2">
        {profissionais.map((profissional) => (
          <CardComissaoProfissional
            key={profissional.id}
            profissional={profissional}
            destacado={destacado === profissional.id}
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
  destacado,
  config,
  executar,
}: PropsSecao & { profissional: SituacaoConfiguracao["profissionais"][number]; destacado: boolean }) {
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
  const [retorno, setRetorno] = useState<Retorno | null>(null);
  const [salvando, setSalvando] = useState(false);
  const servicoSalvo = padrao("SERVICO")?.percentualBps ?? null;
  const produtoSalvo = padrao("PRODUTO")?.percentualBps ?? null;

  // Reflete o valor salvo somente quando ELE muda: salvar outro profissional
  // não apaga o que foi digitado (e ainda não salvo) neste cartão.
  useEffect(() => {
    setServicoTexto(bpsParaTexto(servicoSalvo));
  }, [servicoSalvo]);
  useEffect(() => {
    setProdutoTexto(bpsParaTexto(produtoSalvo));
  }, [produtoSalvo]);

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

    setRetorno(null);

    if (!vazio && bps === null) {
      setErroLocal("Percentual inválido: use um número de 0 a 100, com até 2 casas decimais.");
      return false;
    }

    if (vazio && params.servicoId == null && params.produtoId == null && (params.tipoItem === "SERVICO" ? servicoSalvo : produtoSalvo) === null) {
      setErroLocal("Informe um percentual (0 é aceito).");
      return false;
    }

    if (vazio && !window.confirm("Remover esta comissão? Novas transações sem outra regra ficarão aguardando definição.")) {
      return false;
    }

    setSalvando(true);
    const r = await executar(
      () =>
        salvar({
          data: {
            profissionalId: profissional.id,
            tipoItem: params.tipoItem,
            servicoId: params.servicoId ?? null,
            produtoId: params.produtoId ?? null,
            percentualBps: bps,
          },
        }),
      { local: true },
    );
    setRetorno(r);
    setSalvando(false);
    return r.sucesso;
  }

  const itensDisponiveis = novoTipo === "SERVICO" ? config.servicos : config.produtos;
  const ehAdministrador = config.profissionais.find((p) => p.id === profissional.id)?.ehAdministrador;
  const pendentes = profissional.pendencias.SERVICO + profissional.pendencias.PRODUTO;

  return (
    <div id={`comissao-${profissional.id}`} className={`scroll-mt-6 rounded-2xl ${destacado ? "ring-2 ring-gold" : ""}`}>
    <Painel
      titulo={profissional.nome}
      icone={Percent}
      descricao={
        <span className="flex flex-wrap gap-1.5">
          {!profissional.ativo && <Etiqueta tom="vermelho">Inativo (continua inativo)</Etiqueta>}
          {ehAdministrador && <Etiqueta>Conta administrativa que também atende</Etiqueta>}
          {pendentes > 0 && <Etiqueta tom="ouro">{pendentes} transação(ões) aguardando</Etiqueta>}
          {servicoSalvo === null && <Etiqueta tom="ouro">Comissão de serviços não definida</Etiqueta>}
          {produtoSalvo === null && (profissional.pendencias.PRODUTO > 0 || config.produtosEmUso > 0) && (
            <Etiqueta tom={profissional.pendencias.PRODUTO > 0 ? "ouro" : "neutro"}>Comissão de produtos não definida</Etiqueta>
          )}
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
                  placeholder="—"
                  title="Não definida (diferente de 0%)"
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
        {retorno && (
          <div className="mt-3">
            <Aviso tipo={retorno.sucesso ? "sucesso" : "erro"}>{retorno.mensagem}</Aviso>
          </div>
        )}
      </div>
    </Painel>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Distribuição
// ---------------------------------------------------------------------------

function SecaoDistribuicao({ config, executar }: PropsSecao) {
  const ativos = config.beneficiarios.filter((b) => b.ativo);
  const usaProdutos = config.produtosEmUso > 0;

  if (ativos.length === 0) {
    return (
      <Painel
        titulo="Distribuição financeira"
        icone={Landmark}
        descricao="Primeiro, cadastre quem recebe o valor que sobra após a comissão. Normalmente é a própria barbearia."
      >
        <FormNovoBeneficiario config={config} executar={executar} rotuloBotao="Cadastrar e continuar" />
      </Painel>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-2">
        <EditorDistribuicao tipo="SERVICO" config={config} executar={executar} />
        <EditorDistribuicao tipo="PRODUTO" config={config} executar={executar} opcional={!usaProdutos} />
      </div>
      <details className="rounded-2xl border border-border bg-surface">
        <summary className="cursor-pointer px-4 py-3 text-sm text-gold sm:px-6">+ Cadastrar outro beneficiário (sócio, proprietário...)</summary>
        <div className="border-t border-border p-4 sm:p-6">
          <FormNovoBeneficiario config={config} executar={executar} rotuloBotao="Cadastrar" />
        </div>
      </details>
    </div>
  );
}

/** Cadastro rápido de beneficiário; sugere a barbearia quando ela ainda não existe. */
function FormNovoBeneficiario({
  config,
  executar,
  rotuloBotao,
}: PropsSecao & { rotuloBotao: string }) {
  const salvar = useServerFn(adminSalvarBeneficiario);
  const existeBarbearia = config.beneficiarios.some((b) => b.ativo && b.tipo === "BARBEARIA");
  const [nome, setNome] = useState(existeBarbearia ? "" : NOME_BARBEARIA);
  const [tipo, setTipo] = useState(existeBarbearia ? "SOCIO" : "BARBEARIA");
  const [salvando, setSalvando] = useState(false);
  const [retorno, setRetorno] = useState<Retorno | null>(null);

  return (
    <form
      className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_11rem_auto] sm:items-end"
      onSubmit={async (e) => {
        e.preventDefault();
        setSalvando(true);
        const r = await executar(() => salvar({ data: { nome, tipo: tipo as "BARBEARIA", ativo: true } }), { local: true });
        setSalvando(false);
        setRetorno(r);
        if (r.sucesso) setNome("");
      }}
    >
      <label className="min-w-0 space-y-1.5">
        <span className={classeRotulo}>Nome</span>
        <input value={nome} onChange={(e) => setNome(e.target.value)} required minLength={2} maxLength={100} className={classeCampo} />
      </label>
      <label className="min-w-0 space-y-1.5">
        <span className={classeRotulo}>Tipo</span>
        <select value={tipo} onChange={(e) => setTipo(e.target.value)} className={classeCampo}>
          {Object.entries(ROTULO_TIPO_BENEFICIARIO).map(([valor, rotulo]) => (
            <option key={valor} value={valor}>{rotulo}</option>
          ))}
        </select>
      </label>
      <button type="submit" disabled={salvando} className={classeBotaoPrimario}>
        {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {rotuloBotao}
      </button>
      <p className="text-xs text-muted-foreground sm:col-span-3">
        A parte do tipo “Barbearia” fica no caixa (retida) e não entra em repasses.
      </p>
      {retorno && (
        <div className="sm:col-span-3">
          <Aviso tipo={retorno.sucesso ? "sucesso" : "erro"}>{retorno.mensagem}</Aviso>
        </div>
      )}
    </form>
  );
}

function EditorDistribuicao({ tipo, config, executar, opcional = false }: PropsSecao & { tipo: TipoItem; opcional?: boolean }) {
  const salvar = useServerFn(adminSalvarRegraDistribuicao);
  const vigente = config.regrasDistribuicao.find((r) => r.tipoItem === tipo) ?? null;
  const beneficiarios = config.beneficiarios.filter((b) => b.ativo);

  const estadoInicial = useCallback(
    () => ({
      parcelas: vigente?.parcelas.map((p) => ({ beneficiarioId: p.beneficiario.id, texto: bpsParaTexto(p.percentualBps) })) ?? [],
      restanteId: vigente?.beneficiarioRestante.id ?? "",
    }),
    // Só uma nova versão salva redefine o formulário: recarregar após salvar
    // a outra distribuição não apaga o que foi digitado aqui.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vigente?.id],
  );

  const [parcelas, setParcelas] = useState(estadoInicial().parcelas);
  const [restanteId, setRestanteId] = useState(estadoInicial().restanteId);
  const [observacao, setObservacao] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [retorno, setRetorno] = useState<Retorno | null>(null);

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
          : opcional
            ? "Opcional: só é necessária se a barbearia vender produtos. Serviços não dependem dela."
            : "Ainda não configurada: transações deste tipo ficam aguardando até você salvar."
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
            setRetorno(null);
            const r = await executar(
              () => salvar({ data: { tipoItem: tipo, parcelas: validas, beneficiarioRestanteId: restanteId, observacao } }),
              { local: true },
            );
            setSalvando(false);
            setRetorno(r);
            if (r.sucesso) setObservacao("");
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
      {retorno && (
        <div className="mt-3">
          <Aviso tipo={retorno.sucesso ? "sucesso" : "erro"}>{retorno.mensagem}</Aviso>
        </div>
      )}
    </Painel>
  );
}

// ---------------------------------------------------------------------------
// Beneficiários
// ---------------------------------------------------------------------------

function SecaoBeneficiarios({ config, executar }: PropsSecao) {
  const salvar = useServerFn(adminSalvarBeneficiario);

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_1.2fr]">
      <Painel
        titulo="Novo beneficiário"
        icone={Plus}
        descricao="Beneficiários financeiros são independentes dos perfis de acesso: uma conta de administrador não recebe participação automaticamente."
      >
        <FormNovoBeneficiario config={config} executar={executar} rotuloBotao="Cadastrar" />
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
