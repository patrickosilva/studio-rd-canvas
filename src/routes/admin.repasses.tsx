import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  BadgeDollarSign,
  ChevronDown,
  HandCoins,
  LayoutDashboard,
  ListChecks,
  Loader2,
  Receipt,
  Wallet,
} from "lucide-react";

import { PageHeader } from "@/components/dashboard/Sidebar";
import {
  FiltroPeriodo,
  periodoRapido,
  type PeriodoSelecionado,
} from "@/components/financeiro/FiltroPeriodo";
import {
  Aviso,
  EstadoVazio,
  Etiqueta,
  Indicador,
  Painel,
  classeBotaoPrimario,
  classeBotaoSecundario,
  classeCampo,
  classePagina,
  classeRotulo,
  novaChaveIdempotencia,
} from "@/components/financeiro/ui";
import {
  VisaoGeralComissoes,
  type FiltrosLancamentosExternos,
} from "@/components/financeiro/visao-geral/VisaoGeralComissoes";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  adminListarApuracoes,
  adminListarRepasses,
  adminObterConfiguracaoFinanceira,
  adminObterSaldosRepasse,
  adminRegistrarRepasse,
  adminRegularizarApuracao,
} from "@/lib/api/comissoes.functions";
import {
  ListaMotivos,
  PainelDiagnosticoComissoes,
  RegularizacaoGlobal,
} from "@/components/financeiro/RegularizacaoPendencias";
import type { GrupoMotivo } from "@/lib/diagnostico-comissoes";
import { formatarBps } from "@/lib/financeiro-calculo";
import { RAPIDOS_GERENCIAIS, formatarDataIso } from "@/lib/financeiro-periodo";
import { ROTULO_FORMA_PAGAMENTO, formatarDataHora, formatarMoedaCentavos } from "@/lib/formatacao";

export const Route = createFileRoute("/admin/repasses")({
  component: AdminRepassesPage,
});

type Apuracoes = Awaited<ReturnType<typeof adminListarApuracoes>>;
type Apuracao = Apuracoes["apuracoes"][number];
type Saldos = Awaited<ReturnType<typeof adminObterSaldosRepasse>>;
type Repasses = Awaited<ReturnType<typeof adminListarRepasses>>;
type Config = Awaited<ReturnType<typeof adminObterConfiguracaoFinanceira>>;

type Aba = "visao" | "lancamentos";

const ROTULO_STATUS_LANC: Record<string, string> = {
  PENDENTE: "A pagar",
  PAGO: "Pago",
  RETIDO: "Retido na barbearia",
  ESTORNADO: "Estornado",
};

const TOM_STATUS_LANC: Record<string, "neutro" | "ouro" | "verde" | "vermelho"> = {
  PENDENTE: "ouro",
  PAGO: "verde",
  RETIDO: "neutro",
  ESTORNADO: "vermelho",
};

const ROTULO_STATUS_APURACAO: Record<string, string> = {
  APURADA: "Apurada",
  PENDENTE_CONFIGURACAO: "Pendente de configuração",
  ESTORNADA: "Estornada",
  SUBSTITUIDA: "Substituída",
};

/** Filtros exclusivos da aba de lançamentos (período e profissional são da página). */
type Filtros = {
  tipoItem: "" | "SERVICO" | "PRODUTO";
  servicoId: string;
  produtoId: string;
  beneficiarioId: string;
  statusLancamento: "" | "PENDENTE" | "PAGO" | "RETIDO" | "ESTORNADO";
  somentePendencias: boolean;
};

const FILTROS_VAZIOS: Filtros = {
  tipoItem: "",
  servicoId: "",
  produtoId: "",
  beneficiarioId: "",
  statusLancamento: "",
  somentePendencias: false,
};

function AdminRepassesPage() {
  const obterConfig = useServerFn(adminObterConfiguracaoFinanceira);

  // Contexto compartilhado pelas duas abas: alternar de aba não muda os critérios.
  const [aba, setAba] = useState<Aba>("visao");
  const [periodo, setPeriodo] = useState<PeriodoSelecionado>(() => periodoRapido("mesAtual"));
  const [profissionalId, setProfissionalId] = useState("");
  const [filtros, setFiltros] = useState<Filtros>(FILTROS_VAZIOS);
  const [config, setConfig] = useState<Config | null>(null);
  const [carregandoAba, setCarregandoAba] = useState(false);

  useEffect(() => {
    obterConfig()
      .then(setConfig)
      .catch(() => setConfig(null));
  }, [obterConfig]);

  const abrirLancamentos = useCallback((externos: FiltrosLancamentosExternos) => {
    if (externos.profissionalId !== undefined) setProfissionalId(externos.profissionalId);
    setFiltros({
      ...FILTROS_VAZIOS,
      beneficiarioId: externos.beneficiarioId ?? "",
      somentePendencias: externos.somentePendencias ?? false,
    });
    setAba("lancamentos");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const profissionalSelecionado = config?.profissionais.find((p) => p.id === profissionalId);

  return (
    <div className={classePagina}>
      <PageHeader
        title="Comissões e repasses"
        subtitle="Acompanhe o resultado da barbearia e de cada profissional, e registre os pagamentos de comissões."
        actions={
          <Link to="/admin/comissoes" className={classeBotaoSecundario}>
            Configurar regras
          </Link>
        }
      />

      <FiltroPeriodo
        periodo={periodo}
        onAlterar={setPeriodo}
        carregando={carregandoAba}
        opcoes={RAPIDOS_GERENCIAIS}
      >
        <div className="grid gap-3 sm:grid-cols-[minmax(0,20rem)_1fr] sm:items-end">
          <label className="min-w-0 space-y-1.5">
            <span className={classeRotulo}>Profissional</span>
            <select
              value={profissionalId}
              onChange={(e) => setProfissionalId(e.target.value)}
              className={classeCampo}
            >
              <option value="">Todos os profissionais</option>
              {config?.profissionais.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                  {p.ativo ? "" : " (inativo)"}
                </option>
              ))}
            </select>
          </label>
          {profissionalSelecionado && (
            <p className="text-xs text-muted-foreground sm:pb-3">
              Mostrando somente operações de {profissionalSelecionado.nome}.{" "}
              <button
                type="button"
                onClick={() => setProfissionalId("")}
                className="text-gold underline-offset-2 hover:underline"
              >
                Ver todos
              </button>
            </p>
          )}
        </div>
      </FiltroPeriodo>

      <Tabs value={aba} onValueChange={(v) => setAba(v as Aba)}>
        <TabsList className="mb-6 h-auto w-full justify-start gap-1 rounded-full border border-border bg-surface p-1 sm:w-auto">
          <TabsTrigger
            value="visao"
            className="flex-1 rounded-full px-4 py-2 data-[state=active]:bg-gold-soft data-[state=active]:text-gold sm:flex-none"
          >
            <LayoutDashboard className="mr-2 h-4 w-4" />
            Visão geral
          </TabsTrigger>
          <TabsTrigger
            value="lancamentos"
            className="flex-1 rounded-full px-4 py-2 data-[state=active]:bg-gold-soft data-[state=active]:text-gold sm:flex-none"
          >
            <Receipt className="mr-2 h-4 w-4" />
            <span className="sm:hidden">Lançamentos</span>
            <span className="hidden sm:inline">Lançamentos e pagamentos</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="visao" className="mt-0">
          <VisaoGeralComissoes
            periodo={periodo}
            profissionalId={profissionalId || null}
            onSelecionarProfissional={setProfissionalId}
            onAbrirLancamentos={abrirLancamentos}
            onCarregando={setCarregandoAba}
          />
        </TabsContent>

        <TabsContent value="lancamentos" className="mt-0">
          <LancamentosEPagamentos
            periodo={periodo}
            profissionalId={profissionalId}
            filtros={filtros}
            onAlterarFiltros={setFiltros}
            config={config}
            onCarregando={setCarregandoAba}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}

/**
 * Aba de operação: apurações, regularização, saldos e registro de pagamentos.
 * Mesmas consultas e ações de antes; período e profissional vêm da página.
 */
function LancamentosEPagamentos({
  periodo,
  profissionalId,
  filtros,
  onAlterarFiltros,
  config,
  onCarregando,
}: {
  periodo: PeriodoSelecionado;
  profissionalId: string;
  filtros: Filtros;
  onAlterarFiltros: (filtros: Filtros) => void;
  config: Config | null;
  onCarregando: (carregando: boolean) => void;
}) {
  const listarApuracoes = useServerFn(adminListarApuracoes);
  const obterSaldos = useServerFn(adminObterSaldosRepasse);
  const listarRepasses = useServerFn(adminListarRepasses);
  const regularizar = useServerFn(adminRegularizarApuracao);
  const [versaoDados, setVersaoDados] = useState(0);

  const [dados, setDados] = useState<Apuracoes | null>(null);
  const [saldos, setSaldos] = useState<Saldos | null>(null);
  const [repasses, setRepasses] = useState<Repasses | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [feedback, setFeedback] = useState<{ sucesso: boolean; mensagem: string; motivos?: GrupoMotivo[] } | null>(null);
  const [processando, setProcessando] = useState(false);
  const requisicao = useRef(0);

  useEffect(() => {
    onCarregando(carregando);
  }, [carregando, onCarregando]);

  useEffect(() => () => onCarregando(false), [onCarregando]);

  const carregar = useCallback(async () => {
    const id = ++requisicao.current;
    setCarregando(true);
    setErro("");
    setDados(null);
    setSaldos(null);
    setRepasses(null);

    try {
      const [a, s, r] = await Promise.all([
        listarApuracoes({
          data: {
            dataInicial: periodo.dataInicial,
            dataFinal: periodo.dataFinal,
            profissionalId,
            ...filtros,
          },
        }),
        obterSaldos({ data: { dataFinal: periodo.dataFinal } }),
        listarRepasses({ data: { dataInicial: periodo.dataInicial, dataFinal: periodo.dataFinal } }),
      ]);

      if (id !== requisicao.current) return;
      setDados(a);
      setSaldos(s);
      setRepasses(r);
      setVersaoDados((v) => v + 1);
    } catch (error) {
      console.error(error);
      if (id === requisicao.current) setErro("Não foi possível carregar as apurações.");
    } finally {
      if (id === requisicao.current) setCarregando(false);
    }
  }, [listarApuracoes, obterSaldos, listarRepasses, periodo, profissionalId, filtros]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function acao(fn: () => Promise<{ sucesso: boolean; mensagem: string; motivos?: GrupoMotivo[] }>) {
    setProcessando(true);
    setFeedback(null);
    try {
      setFeedback(await fn());
      await carregar();
    } catch (error) {
      console.error(error);
      setFeedback({ sucesso: false, mensagem: "Operação não concluída. Tente novamente." });
    } finally {
      setProcessando(false);
    }
  }

  const alterarFiltro = <K extends keyof Filtros>(campo: K, valor: Filtros[K]) =>
    onAlterarFiltros({ ...filtros, [campo]: valor });

  const resumo = dados?.resumo;
  const totalComissoes = useMemo(
    () => resumo?.porBeneficiario.filter((b) => b.tipo === "PROFISSIONAL").reduce((s, b) => s + b.apurado, 0) ?? 0,
    [resumo],
  );
  const temFiltroLancamento = Boolean(filtros.beneficiarioId || filtros.statusLancamento);

  return (
    <>
      <div className="mb-6">
        <Painel titulo="Filtros dos lançamentos" icone={ListChecks}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <SelectFiltro
              rotulo="Tipo de transação"
              valor={filtros.tipoItem}
              onChange={(v) => alterarFiltro("tipoItem", v as Filtros["tipoItem"])}
              opcoes={[
                { valor: "SERVICO", rotulo: "Serviços" },
                { valor: "PRODUTO", rotulo: "Produtos" },
              ]}
            />
            <SelectFiltro
              rotulo="Serviço"
              valor={filtros.servicoId}
              onChange={(v) => alterarFiltro("servicoId", v)}
              opcoes={config?.servicos.map((s) => ({ valor: s.id, rotulo: s.nome })) ?? []}
            />
            <SelectFiltro
              rotulo="Produto"
              valor={filtros.produtoId}
              onChange={(v) => alterarFiltro("produtoId", v)}
              opcoes={config?.produtos.map((p) => ({ valor: p.id, rotulo: p.nome })) ?? []}
            />
            <SelectFiltro
              rotulo="Beneficiário"
              valor={filtros.beneficiarioId}
              onChange={(v) => alterarFiltro("beneficiarioId", v)}
              opcoes={[
                { valor: "__PROFISSIONAIS__", rotulo: "Comissões de profissionais" },
                ...(config?.beneficiarios.map((b) => ({ valor: b.id, rotulo: b.nome })) ?? []),
              ]}
            />
            <SelectFiltro
              rotulo="Situação do pagamento"
              valor={filtros.statusLancamento}
              onChange={(v) => alterarFiltro("statusLancamento", v as Filtros["statusLancamento"])}
              opcoes={Object.entries(ROTULO_STATUS_LANC).map(([valor, rotulo]) => ({
                valor,
                rotulo,
              }))}
            />
            <label className="flex min-h-11 items-center gap-2 text-sm sm:col-span-2 lg:col-span-1">
              <input
                type="checkbox"
                checked={filtros.somentePendencias}
                onChange={(e) => alterarFiltro("somentePendencias", e.target.checked)}
                className="h-4 w-4 accent-[var(--gold)]"
              />
              Somente pendências de configuração
            </label>
            <button
              type="button"
              onClick={() => onAlterarFiltros(FILTROS_VAZIOS)}
              className={`${classeBotaoSecundario} lg:col-span-1`}
            >
              Limpar filtros
            </button>
          </div>
        </Painel>
      </div>

      {erro && (
        <div className="mb-6">
          <Aviso tipo="erro">
            <span className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              {erro}
              <button
                type="button"
                onClick={() => void carregar()}
                className="text-xs underline underline-offset-2"
              >
                Tentar novamente
              </button>
            </span>
          </Aviso>
        </div>
      )}
      {feedback && (
        <div className="mb-6">
          <Aviso tipo={feedback.sucesso ? "sucesso" : feedback.motivos ? "atencao" : "erro"}>
            {feedback.mensagem}
            {feedback.motivos && <ListaMotivos motivos={feedback.motivos} />}
          </Aviso>
        </div>
      )}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Indicador
          rotulo="Base de cálculo"
          icone={Receipt}
          valor={resumo ? formatarMoedaCentavos(resumo.valorEfetivoCentavos) : "…"}
          descricao={
            resumo
              ? `Valor original ${formatarMoedaCentavos(resumo.valorOriginalCentavos)} − descontos ${formatarMoedaCentavos(resumo.descontosCentavos)}`
              : undefined
          }
        />
        <Indicador
          rotulo="Comissões apuradas"
          icone={HandCoins}
          valor={resumo ? formatarMoedaCentavos(totalComissoes) : "…"}
          descricao={
            temFiltroLancamento
              ? "Somente lançamentos que atendem aos filtros."
              : "Profissionais, excluindo estornos."
          }
        />
        <Indicador
          rotulo="Transações"
          icone={ListChecks}
          valor={resumo ? resumo.quantidade : "…"}
          descricao="Itens apurados no período (filtros aplicados)."
        />
        <Indicador
          rotulo="Pendências"
          icone={AlertTriangle}
          destaque={Boolean(resumo?.pendencias)}
          valor={resumo ? resumo.pendencias : "…"}
          descricao="Sem regra configurada: sem comissão definitiva."
        />
      </div>

      <div className="mb-6">
        <PainelDiagnosticoComissoes atualizarEm={versaoDados} />
      </div>

      <div className="mb-6">
        <Aviso tipo="info">
          <span className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span>
              Transações sem regra ficam pendentes de definição financeira. Configure as regras e regularize: o cálculo
              usa as regras vigentes na data da regularização e fica registrado no histórico. A regularização global
              considera todo o sistema, não apenas o período e os filtros desta tela.
            </span>
            <RegularizacaoGlobal
              filtros={{
                dataInicial: periodo.dataInicial,
                dataFinal: periodo.dataFinal,
                profissionalId,
                tipoItem: filtros.tipoItem,
                servicoId: filtros.servicoId,
                produtoId: filtros.produtoId,
              }}
              onConcluir={() => void carregar()}
            />
          </span>
        </Aviso>
      </div>

      <div className="mb-6 grid gap-6 xl:grid-cols-2">
        <Painel
          titulo="Resumo por beneficiário"
          icone={BadgeDollarSign}
          semPadding
          descricao={
            <>
              Apurado = válido (não estornado). “A compensar” = pago e depois estornado; é abatido
              no próximo repasse.
              {temFiltroLancamento && " Considera somente os lançamentos que atendem aos filtros."}
            </>
          }
        >
          {!resumo ? (
            <p className="p-6 text-sm text-muted-foreground">{carregando ? "Carregando..." : "—"}</p>
          ) : resumo.porBeneficiario.length === 0 ? (
            <EstadoVazio icone={BadgeDollarSign} titulo="Nada apurado no período" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr className="border-b border-border">
                    <th className="px-4 py-2 text-left font-normal">Beneficiário</th>
                    <th className="px-3 py-2 text-right font-normal">Apurado</th>
                    <th className="px-3 py-2 text-right font-normal">A pagar</th>
                    <th className="px-3 py-2 text-right font-normal">Pago</th>
                    <th className="px-3 py-2 text-right font-normal">Retido</th>
                    <th className="px-3 py-2 text-right font-normal">Estornado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {resumo.porBeneficiario.map((b) => (
                    <tr key={b.chave}>
                      <td className="max-w-[180px] px-4 py-2 [overflow-wrap:anywhere]">
                        {b.nome}
                        <span className="block text-xs text-muted-foreground">{b.tipo === "PROFISSIONAL" ? "Comissão" : "Participação"}</span>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatarMoedaCentavos(b.apurado)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatarMoedaCentavos(b.pendente)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatarMoedaCentavos(b.pago)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatarMoedaCentavos(b.retido)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatarMoedaCentavos(b.estornado)}
                        {b.aCompensar > 0 && <span className="block text-xs text-gold">a compensar {formatarMoedaCentavos(b.aCompensar)}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Painel>

        <PainelSaldos saldos={saldos} dataFinal={periodo.dataFinal} processando={processando} acao={acao} />
      </div>

      <Painel
        titulo="Transações apuradas"
        icone={Receipt}
        semPadding
        descricao={
          dados?.limiteAtingido
            ? `Mostrando as ${dados.limiteLista} mais recentes de ${dados.resumo.quantidade}. Os totais acima consideram todas. Refine o período ou os filtros para ver as demais.`
            : "Cada item mostra a base, o percentual aplicado e a divisão gravada."
        }
      >
        {carregando && !dados ? (
          <p className="p-6 text-sm text-muted-foreground">Carregando...</p>
        ) : !dados || dados.apuracoes.length === 0 ? (
          <EstadoVazio icone={Receipt} titulo="Nenhuma transação apurada">
            Atendimentos concluídos e vendas registradas a partir desta versão aparecem aqui. Transações anteriores não
            recebem comissão retroativa.
          </EstadoVazio>
        ) : (
          <ul className="divide-y divide-border">
            {dados.apuracoes.map((a) => (
              <LinhaApuracao key={a.id} apuracao={a} processando={processando}
                onRegularizar={() => void acao(() => regularizar({ data: { apuracaoId: a.id } }))} />
            ))}
          </ul>
        )}
      </Painel>

      <div className="mt-6">
        <Painel titulo="Pagamentos registrados no período" icone={Wallet} semPadding>
          {!repasses || repasses.length === 0 ? (
            <EstadoVazio
              icone={Wallet}
              titulo={repasses ? "Nenhum pagamento registrado no período" : "Carregando..."}
            />
          ) : (
            <ul className="divide-y divide-border">
              {repasses.map((r) => (
                <li key={r.id} className="flex flex-col gap-1 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between sm:px-6">
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    <strong>{r.profissional?.nome ?? r.beneficiario?.nome}</strong>
                    <span className="block text-xs text-muted-foreground">
                      {formatarDataHora(r.pagoEm)} · {r._count.lancamentos} lançamento(s)
                      {r.formaPagamento ? ` · ${ROTULO_FORMA_PAGAMENTO[r.formaPagamento]}` : ""}
                      {r.valorCompensadoCentavos > 0 ? ` · compensado ${formatarMoedaCentavos(r.valorCompensadoCentavos)}` : ""}
                      {r.observacao ? ` · ${r.observacao}` : ""}
                    </span>
                  </span>
                  <span className="shrink-0 font-display tabular-nums">{formatarMoedaCentavos(r.valorCentavos)}</span>
                </li>
              ))}
            </ul>
          )}
        </Painel>
      </div>
    </>
  );
}

function SelectFiltro({
  rotulo,
  valor,
  onChange,
  opcoes,
}: {
  rotulo: string;
  valor: string;
  onChange: (valor: string) => void;
  opcoes: { valor: string; rotulo: string }[];
}) {
  return (
    <label className="min-w-0 space-y-1.5">
      <span className={classeRotulo}>{rotulo}</span>
      <select value={valor} onChange={(e) => onChange(e.target.value)} className={classeCampo}>
        <option value="">Todos</option>
        {opcoes.map((o) => (
          <option key={o.valor} value={o.valor}>{o.rotulo}</option>
        ))}
      </select>
    </label>
  );
}

function LinhaApuracao({
  apuracao: a,
  processando,
  onRegularizar,
}: {
  apuracao: Apuracao;
  processando: boolean;
  onRegularizar: () => void;
}) {
  const [aberto, setAberto] = useState(false);
  const coberturaAssinatura = a.formaPagamento === "ASSINATURA";

  return (
    <li className="px-4 py-4 sm:px-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="min-w-0 font-medium [overflow-wrap:anywhere]">{a.descricaoItem}</h3>
            <Etiqueta>{a.tipoItem === "SERVICO" ? "Serviço" : "Produto"}</Etiqueta>
            <Etiqueta tom={a.status === "APURADA" ? "verde" : a.status === "ESTORNADA" ? "vermelho" : "ouro"}>
              {ROTULO_STATUS_APURACAO[a.status]}
            </Etiqueta>
            {a.versao > 1 && <Etiqueta>Versão {a.versao}</Etiqueta>}
            {coberturaAssinatura && <Etiqueta>Coberto por assinatura</Etiqueta>}
          </div>
          <p className="mt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">
            {formatarDataHora(a.dataCompetencia)} · {a.profissional.nome}
            {a.cliente ? ` · Cliente: ${a.cliente.nome}` : ""}
            {a.formaPagamento ? ` · ${ROTULO_FORMA_PAGAMENTO[a.formaPagamento]}` : ""}
          </p>
          {a.motivoPendencia && <p className="mt-1 text-xs text-gold [overflow-wrap:anywhere]">{a.motivoPendencia}</p>}
          {a.motivoEstorno && a.status === "ESTORNADA" && (
            <p className="mt-1 text-xs text-destructive [overflow-wrap:anywhere]">{a.motivoEstorno}</p>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-3 text-sm">
          <span className="tabular-nums">
            {coberturaAssinatura ? (
              <span className="text-muted-foreground">Base R$ 0,00</span>
            ) : (
              <>
                {a.descontoCentavos > 0 && (
                  <span className="mr-2 text-xs text-muted-foreground line-through">{formatarMoedaCentavos(a.valorOriginalCentavos)}</span>
                )}
                <strong>{formatarMoedaCentavos(a.valorEfetivoCentavos)}</strong>
              </>
            )}
          </span>
          {a.percentualComissaoBps !== null && <Etiqueta tom="ouro">Comissão {formatarBps(a.percentualComissaoBps)}</Etiqueta>}
          {a.status === "PENDENTE_CONFIGURACAO" && (
            <button type="button" disabled={processando} onClick={onRegularizar} className={classeBotaoPrimario}>
              Regularizar
            </button>
          )}
          {a.lancamentos.length > 0 && (
            <button
              type="button"
              aria-expanded={aberto}
              onClick={() => setAberto((v) => !v)}
              className="inline-flex h-9 items-center rounded-full border border-border px-3 text-xs text-muted-foreground hover:bg-surface-elevated"
            >
              Divisão <ChevronDown className={`ml-1 h-3.5 w-3.5 transition ${aberto ? "rotate-180" : ""}`} />
            </button>
          )}
        </div>
      </div>

      {aberto && (
        <ul className="mt-3 divide-y divide-border rounded-xl border border-border text-sm">
          {a.lancamentos.map((l) => (
            <li key={l.id} className="flex flex-col gap-1 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {l.nomeBeneficiario}{" "}
                <span className="text-xs text-muted-foreground">
                  ({l.papel === "COMISSAO_PROFISSIONAL" ? "comissão" : l.papel === "RESTANTE" ? "restante" : "parcela"} ·{" "}
                  {formatarBps(l.percentualBps)})
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <Etiqueta tom={TOM_STATUS_LANC[l.status]}>
                  {ROTULO_STATUS_LANC[l.status]}
                  {l.status === "ESTORNADO" && l.pagoEm && !l.compensadoEm ? " (a compensar)" : ""}
                </Etiqueta>
                <span className="tabular-nums">{formatarMoedaCentavos(l.valorCentavos)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function PainelSaldos({
  saldos,
  dataFinal,
  processando,
  acao,
}: {
  saldos: Saldos | null;
  dataFinal: string;
  processando: boolean;
  acao: (fn: () => Promise<{ sucesso: boolean; mensagem: string }>) => Promise<void>;
}) {
  const registrar = useServerFn(adminRegistrarRepasse);
  const [selecionado, setSelecionado] = useState<string | null>(null);
  const [forma, setForma] = useState("PIX");
  const [observacao, setObservacao] = useState("");
  const chave = useRef(novaChaveIdempotencia());
  const dataCorte = formatarDataIso(dataFinal);

  return (
    <Painel
      titulo="Saldos a repassar"
      icone={HandCoins}
      semPadding
      descricao={`Pendentes com competência até ${dataCorte} (data final do período), menos valores a compensar. A parte da barbearia não entra.`}
    >
      {!saldos ? (
        <p className="p-6 text-sm text-muted-foreground">Carregando...</p>
      ) : saldos.length === 0 ? (
        <EstadoVazio icone={HandCoins} titulo="Nenhum valor pendente" />
      ) : (
        <ul className="divide-y divide-border">
          {saldos.map((s) => (
            <li key={s.chave} className="px-4 py-3 sm:px-6">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <span className="min-w-0 text-sm [overflow-wrap:anywhere]">
                  <strong>{s.nome}</strong>
                  <span className="block text-xs text-muted-foreground">
                    {s.quantidade} lançamento(s) · pendente {formatarMoedaCentavos(s.pendenteCentavos)}
                    {s.aCompensarCentavos > 0 ? ` · a compensar ${formatarMoedaCentavos(s.aCompensarCentavos)}` : ""}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-3">
                  <span className={`font-display tabular-nums ${s.liquidoCentavos <= 0 ? "text-muted-foreground" : ""}`}>
                    {formatarMoedaCentavos(s.liquidoCentavos)}
                  </span>
                  <button
                    type="button"
                    disabled={processando || s.liquidoCentavos <= 0 || s.quantidade === 0}
                    onClick={() => {
                      setSelecionado(selecionado === s.chave ? null : s.chave);
                      chave.current = novaChaveIdempotencia();
                    }}
                    className={classeBotaoSecundario}
                  >
                    Registrar pagamento
                  </button>
                </span>
              </div>

              {selecionado === s.chave && (
                <div className="mt-3 grid gap-2 rounded-xl border border-gold/30 bg-gold-soft/20 p-3 sm:grid-cols-[10rem_minmax(0,1fr)_auto]">
                  <select aria-label="Forma de pagamento" value={forma} onChange={(e) => setForma(e.target.value)} className={classeCampo}>
                    {["PIX", "DINHEIRO", "CARTAO_DEBITO", "CARTAO_CREDITO", "OUTRO"].map((f) => (
                      <option key={f} value={f}>{ROTULO_FORMA_PAGAMENTO[f]}</option>
                    ))}
                  </select>
                  <input aria-label="Observação" placeholder="Observação (opcional)" value={observacao} onChange={(e) => setObservacao(e.target.value)} maxLength={300} className={classeCampo} />
                  <button
                    type="button"
                    disabled={processando}
                    className={classeBotaoPrimario}
                    onClick={() => {
                      if (
                        !window.confirm(
                          `Confirmar pagamento de ${formatarMoedaCentavos(s.liquidoCentavos)} para ${s.nome}?\n\nInclui os valores pendentes com competência até ${dataCorte}.`,
                        )
                      )
                        return;
                      void acao(async () => {
                        const r = await registrar({
                          data: {
                            profissionalId: s.profissionalId,
                            beneficiarioId: s.beneficiarioId,
                            dataFinal,
                            formaPagamento: forma as "PIX",
                            observacao,
                            chaveIdempotencia: chave.current,
                          },
                        });
                        if (r.sucesso) {
                          setSelecionado(null);
                          setObservacao("");
                        }
                        return r;
                      });
                    }}
                  >
                    {processando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Confirmar
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Painel>
  );
}
