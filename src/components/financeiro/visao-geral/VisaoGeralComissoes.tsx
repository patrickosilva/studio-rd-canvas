import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  BarChart3,
  CalendarClock,
  HandCoins,
  Info,
  Landmark,
  PieChart,
  Receipt,
  Scissors,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";

import { Aviso, EstadoVazio, Painel } from "@/components/financeiro/ui";
import { Skeleton } from "@/components/ui/skeleton";
import { adminVisaoGeralComissoes } from "@/lib/api/comissoes.functions";
import {
  formatarDataIso,
  formatarIntervaloDatas,
  type IntervaloDatasFinanceiro,
} from "@/lib/financeiro-periodo";
import { formatarMoedaCentavos } from "@/lib/formatacao";

import { DetalheProfissional } from "./DetalheProfissional";
import { BarraDistribuicao, GraficoComparacao, GraficoEvolucao } from "./GraficosVisaoGeral";
import { TabelaResumoProfissionais } from "./TabelaResumoProfissionais";

export type VisaoGeral = Awaited<ReturnType<typeof adminVisaoGeralComissoes>>;

export type FiltrosLancamentosExternos = {
  profissionalId?: string;
  beneficiarioId?: string;
  somentePendencias?: boolean;
};

const moeda = formatarMoedaCentavos;

const ROTULO_BENEFICIARIO: Record<string, string> = {
  BARBEARIA: "Barbearia",
  PROPRIETARIO: "Proprietário",
  ADMINISTRADOR: "Administrador",
  SOCIO: "Sócio",
  OUTRO: "Outro",
};

/**
 * Visão gerencial (somente leitura) de comissões e repasses do período.
 * Todos os números vêm de uma única consulta ao servidor, que reutiliza o
 * cálculo oficial dos indicadores.
 */
export function VisaoGeralComissoes({
  periodo,
  profissionalId,
  onSelecionarProfissional,
  onAbrirLancamentos,
  onCarregando,
}: {
  periodo: IntervaloDatasFinanceiro;
  profissionalId: string | null;
  onSelecionarProfissional: (id: string) => void;
  onAbrirLancamentos: (filtros: FiltrosLancamentosExternos) => void;
  onCarregando: (carregando: boolean) => void;
}) {
  const carregarVisao = useServerFn(adminVisaoGeralComissoes);
  const [dados, setDados] = useState<VisaoGeral | null>(null);
  const [erro, setErro] = useState("");
  const [tentativa, setTentativa] = useState(0);
  const [detalheId, setDetalheId] = useState<string | null>(null);
  const requisicao = useRef(0);
  const { dataInicial, dataFinal } = periodo;

  useEffect(() => {
    const id = ++requisicao.current;
    // Nunca exibir números de outro período/profissional durante a troca.
    setDados(null);
    setErro("");
    onCarregando(true);

    carregarVisao({ data: { dataInicial, dataFinal, profissionalId } })
      .then((r) => {
        if (id === requisicao.current) setDados(r);
      })
      .catch((error: unknown) => {
        console.error(error);
        if (id === requisicao.current) {
          setErro("Não foi possível carregar a visão geral deste período.");
        }
      })
      .finally(() => {
        if (id === requisicao.current) onCarregando(false);
      });
  }, [carregarVisao, dataInicial, dataFinal, profissionalId, tentativa, onCarregando]);

  useEffect(() => () => onCarregando(false), [onCarregando]);

  const abrirDetalhe = useCallback((id: string) => setDetalheId(id), []);

  if (erro) {
    return (
      <Aviso tipo="erro">
        <span className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          {erro}
          <button
            type="button"
            onClick={() => setTentativa((t) => t + 1)}
            className="inline-flex h-9 items-center justify-center rounded-full border border-destructive/40 px-4 text-xs transition hover:bg-destructive/10"
          >
            Tentar novamente
          </button>
        </span>
      </Aviso>
    );
  }

  if (!dados) {
    return <CarregandoVisao />;
  }

  const individual = dados.profissional
    ? (dados.indicadores.profissionais.find((p) => p.profissional.id === dados.profissional?.id) ??
      null)
    : null;
  const c = dados.indicadores.consolidado;

  // Recorte exibido: consolidado da barbearia ou somente o profissional.
  const r = individual
    ? {
        faturamento: individual.receita.liquidoCentavos,
        atendimentos: individual.atendimentos.realizados,
        servicos: individual.receita.servicosCentavos,
        extras: individual.receita.extrasCentavos,
        produtos: individual.receita.produtosCentavos,
        assinaturas: 0,
        comissoes: individual.comissoes.geradasCentavos,
        pagas: individual.comissoes.pagasCentavos,
        pendentes: individual.comissoes.pendentesCentavos,
        barbearia: individual.participacoes.barbeariaCentavos,
        demais: individual.participacoes.proprietarioEDemaisCentavos,
        semDefinicao: individual.pendencias.valorSemDefinicaoCentavos,
        quantidadeSemDefinicao: individual.pendencias.apuracoesPendentes,
      }
    : {
        faturamento: c.receitaTotalCentavos,
        atendimentos: c.atendimentosRealizados,
        servicos: c.receitaServicosCentavos,
        extras: c.receitaExtrasCentavos,
        produtos: c.receitaProdutosCentavos,
        assinaturas: c.receitaNaoAtribuidaCentavos,
        comissoes: c.comissoesGeradasCentavos,
        pagas: c.comissoesPagasCentavos,
        pendentes: c.comissoesPendentesCentavos,
        barbearia: c.participacaoBarbeariaCentavos,
        demais: c.participacaoDemaisCentavos,
        semDefinicao: c.valorSemDefinicaoCentavos,
        quantidadeSemDefinicao: dados.indicadores.profissionais.reduce(
          (s, p) => s + p.pendencias.apuracoesPendentes,
          0,
        ),
      };

  const dataCorte = formatarDataIso(dados.saldos.dataCorte);
  // Mesma regra do total (soma dos líquidos positivos), separada por tipo.
  const saldoProfissionais = dados.saldos.itens
    .filter((s) => s.profissionalId)
    .reduce((t, s) => t + Math.max(0, s.liquidoCentavos), 0);
  const saldoBeneficiarios = dados.saldos.liquidoTotalCentavos - saldoProfissionais;
  const semMovimento =
    r.faturamento === 0 &&
    r.comissoes === 0 &&
    r.semDefinicao === 0 &&
    dados.repassesPagos.totalCentavos === 0;
  const detalhe = detalheId
    ? (dados.indicadores.profissionais.find((p) => p.profissional.id === detalheId) ?? null)
    : null;

  return (
    <div className="space-y-6">
      {/* 1. Indicadores principais (competência: atendimentos e vendas do período) */}
      <section
        aria-label="Indicadores principais"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <CartaoPrincipal
          rotulo="Faturamento"
          icone={Receipt}
          valor={moeda(r.faturamento)}
          descricao={`${r.atendimentos} ${r.atendimentos === 1 ? "atendimento concluído" : "atendimentos concluídos"}. Valor recebido, não é lucro.`}
        />
        <CartaoPrincipal
          rotulo="Comissões geradas"
          icone={HandCoins}
          valor={moeda(r.comissoes)}
          descricao={
            <>
              <span className="text-emerald-500">Pagas {moeda(r.pagas)}</span> ·{" "}
              <span className="text-gold">Pendentes {moeda(r.pendentes)}</span>
            </>
          }
        />
        <CartaoPrincipal
          rotulo="Parte da barbearia"
          icone={Landmark}
          valor={moeda(r.barbearia)}
          descricao="Valor que fica na barbearia após as comissões. Antes de custos e despesas: não é lucro."
        />
        <CartaoPrincipal
          rotulo="Demais beneficiários"
          icone={Users}
          valor={moeda(r.demais)}
          descricao="Proprietário, sócios e outros beneficiários configurados."
        />
      </section>

      {r.semDefinicao > 0 && (
        <Aviso tipo="atencao">
          <span className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <span className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {moeda(r.semDefinicao)} em {r.quantidadeSemDefinicao}{" "}
                {r.quantidadeSemDefinicao === 1 ? "transação ainda sem" : "transações ainda sem"}{" "}
                definição financeira (sem regra de comissão). Esse valor não entra em comissões nem
                na parte da barbearia até ser regularizado.
              </span>
            </span>
            <button
              type="button"
              onClick={() => onAbrirLancamentos({ somentePendencias: true })}
              className="shrink-0 text-xs underline underline-offset-2"
            >
              Ver pendências
            </button>
          </span>
        </Aviso>
      )}

      {/* 2. Caixa e saldo: datas diferentes, explicadas */}
      <Painel
        titulo="Pagamentos de comissões"
        icone={Wallet}
        descricao="O que já saiu do caixa e o que ainda falta pagar."
      >
        <div className="grid gap-4 sm:grid-cols-3">
          <NumeroCaixa
            rotulo="Pagos no período"
            valor={moeda(dados.repassesPagos.totalCentavos)}
            descricao={
              dados.repassesPagos.quantidade === 0
                ? "Nenhum pagamento registrado nestas datas."
                : `${dados.repassesPagos.quantidade} ${dados.repassesPagos.quantidade === 1 ? "pagamento" : "pagamentos"} feitos entre ${formatarIntervaloDatas(dados.periodo)}.`
            }
          />
          <NumeroCaixa
            rotulo={`Saldo total a pagar até ${dataCorte}`}
            valor={moeda(dados.saldos.liquidoTotalCentavos)}
            destaque={dados.saldos.liquidoTotalCentavos > 0}
            descricao={`Profissionais ${moeda(saldoProfissionais)} + demais beneficiários ${moeda(saldoBeneficiarios)}. Acumulado: inclui pendências de períodos anteriores. A parte da barbearia não entra.`}
          />
          <NumeroCaixa
            rotulo="A compensar"
            valor={moeda(dados.saldos.aCompensarTotalCentavos)}
            descricao="Comissões pagas e depois estornadas. São descontadas no próximo pagamento."
          />
        </div>

        <details className="group mt-4 rounded-xl border border-border bg-background/40 px-4 py-3 text-sm">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-muted-foreground [&::-webkit-details-marker]:hidden">
            <Info className="h-4 w-4 shrink-0 text-gold" />
            Como ler estes números
          </summary>
          <ul className="mt-3 space-y-2 text-xs leading-5 text-muted-foreground">
            <li>
              <strong className="text-foreground">Faturamento e comissões</strong> pertencem aos
              atendimentos e vendas realizados entre {formatarIntervaloDatas(dados.periodo)}. A
              situação (paga ou pendente) é a de hoje.
            </li>
            <li>
              <strong className="text-foreground">Pagos no período</strong> é o dinheiro que
              efetivamente saiu nestas datas. Pode incluir comissões de meses anteriores, por isso
              não precisa ser igual às comissões pagas acima.
            </li>
            <li>
              <strong className="text-foreground">Saldo total a pagar</strong> soma tudo o que está
              pendente com data até {dataCorte} para profissionais e demais beneficiários, inclusive
              de períodos anteriores, menos os valores a compensar. É o mesmo critério usado ao
              registrar um pagamento. O resumo por profissional mostra só a parte dos profissionais.
            </li>
            <li>
              <strong className="text-foreground">Parte da barbearia</strong> e{" "}
              <strong className="text-foreground">restante</strong> não são lucro: custos, taxas e
              despesas ainda não foram descontados.
            </li>
          </ul>
        </details>
      </Painel>

      {semMovimento ? (
        <Painel titulo="Resultado do período" icone={BarChart3} semPadding>
          <EstadoVazio icone={CalendarClock} titulo="Nenhuma movimentação neste período">
            Não há atendimentos concluídos, vendas ou comissões entre{" "}
            {formatarIntervaloDatas(dados.periodo)}
            {dados.profissional ? ` para ${dados.profissional.nome}` : ""}. Experimente outro
            período.
          </EstadoVazio>
        </Painel>
      ) : (
        <>
          {/* 3. Gráficos de leitura rápida */}
          <div className="grid gap-6 xl:grid-cols-5">
            <Painel
              titulo="Evolução no período"
              icone={TrendingUp}
              className="xl:col-span-3"
              descricao="Faturamento e comissões geradas, pela data do atendimento ou da venda."
            >
              <GraficoEvolucao evolucao={dados.evolucao} />
            </Painel>
            <Painel
              titulo="Para onde foi o valor"
              icone={PieChart}
              className="xl:col-span-2"
              descricao="Divisão do valor das transações apuradas no período."
            >
              <BarraDistribuicao distribuicao={dados.distribuicao} />
            </Painel>
          </div>

          {/* 4. Resumo por profissional */}
          <TabelaResumoProfissionais
            dados={dados}
            onAbrirDetalhe={abrirDetalhe}
            onSelecionarProfissional={onSelecionarProfissional}
          />

          {/* 5. Comparação e composição */}
          <div className="grid gap-6 xl:grid-cols-5">
            {!individual ? (
              <Painel
                titulo="Comparação entre profissionais"
                icone={BarChart3}
                className="xl:col-span-3"
                descricao="Faturamento gerado e comissão de cada profissional no período."
              >
                <GraficoComparacao profissionais={dados.indicadores.profissionais} />
              </Painel>
            ) : (
              <Painel
                titulo={`Serviços de ${individual.profissional.nome}`}
                icone={Scissors}
                className="xl:col-span-3"
                semPadding
              >
                <ListaSimples
                  vazio="Nenhum serviço realizado no período."
                  itens={individual.servicos.map((s) => ({
                    chave: s.servicoId,
                    rotulo: s.nome,
                    detalhe: `${s.quantidade}×`,
                    valor: s.receitaCentavos,
                  }))}
                />
              </Painel>
            )}

            <Painel
              titulo="De onde veio o faturamento"
              icone={Receipt}
              className="xl:col-span-2"
              semPadding
            >
              <ComposicaoReceita
                total={r.faturamento}
                linhas={[
                  { rotulo: "Serviços principais", valor: r.servicos - r.extras },
                  { rotulo: "Serviços extras", valor: r.extras },
                  { rotulo: "Produtos", valor: r.produtos },
                  ...(individual
                    ? []
                    : [
                        {
                          rotulo: "Assinaturas",
                          valor: r.assinaturas,
                          nota: "sem profissional responsável",
                        },
                      ]),
                ]}
              />
            </Painel>
          </div>

          {/* 6. Barbearia e demais beneficiários */}
          <Painel
            titulo="Barbearia e beneficiários"
            icone={Landmark}
            semPadding
            descricao={
              dados.repassesPagos.beneficiariosCentavos > 0
                ? `Pagos a beneficiários no período: ${moeda(dados.repassesPagos.beneficiariosCentavos)}.`
                : "Participações calculadas sobre as transações do período."
            }
          >
            {dados.participacoesPorBeneficiario.length === 0 ? (
              <EstadoVazio icone={Landmark} titulo="Nenhuma participação no período" />
            ) : (
              <ul className="divide-y divide-border">
                {dados.participacoesPorBeneficiario.map((b) => (
                  <li
                    key={b.beneficiarioId}
                    className="flex flex-col gap-2 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between sm:px-6"
                  >
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      <strong className="font-medium">{b.nome}</strong>
                      <span className="block text-xs text-muted-foreground">
                        {ROTULO_BENEFICIARIO[b.tipo] ?? b.tipo}
                        {b.tipo === "BARBEARIA" ? " · fica no caixa, não é repassado" : ""}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-3">
                      <span className="font-display tabular-nums">{moeda(b.valorCentavos)}</span>
                      <button
                        type="button"
                        onClick={() =>
                          onAbrirLancamentos({
                            beneficiarioId: b.beneficiarioId,
                            profissionalId: profissionalId ?? "",
                          })
                        }
                        className="text-xs text-gold underline-offset-2 hover:underline"
                      >
                        Ver lançamentos
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Painel>
        </>
      )}

      <DetalheProfissional
        aberto={Boolean(detalhe)}
        onFechar={() => setDetalheId(null)}
        indicadores={detalhe}
        saldo={
          detalhe
            ? (dados.saldos.itens.find((s) => s.profissionalId === detalhe.profissional.id) ?? null)
            : null
        }
        dataCorte={dados.saldos.dataCorte}
        periodo={dados.periodo}
        onAbrirLancamentos={(id) => {
          setDetalheId(null);
          onAbrirLancamentos({ profissionalId: id });
        }}
      />
    </div>
  );
}

function CartaoPrincipal({
  rotulo,
  valor,
  descricao,
  icone: Icone,
}: {
  rotulo: string;
  valor: string;
  descricao: React.ReactNode;
  icone: React.ComponentType<{ className?: string }>;
}) {
  return (
    <section className="min-w-0 rounded-2xl border border-border bg-surface p-4 sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <span className="min-w-0 text-xs uppercase tracking-widest text-muted-foreground">
          {rotulo}
        </span>
        <Icone className="h-4 w-4 shrink-0 text-gold" />
      </div>
      <div className="mt-3 font-display text-2xl tabular-nums [overflow-wrap:anywhere] sm:text-3xl">
        {valor}
      </div>
      <div className="mt-1 text-xs leading-5 text-muted-foreground">{descricao}</div>
    </section>
  );
}

function NumeroCaixa({
  rotulo,
  valor,
  descricao,
  destaque = false,
}: {
  rotulo: string;
  valor: string;
  descricao: string;
  destaque?: boolean;
}) {
  return (
    <div
      className={`min-w-0 rounded-xl border p-4 ${destaque ? "border-gold/40 bg-gold-soft/30" : "border-border bg-background/40"}`}
    >
      <p className="text-xs uppercase tracking-widest text-muted-foreground">{rotulo}</p>
      <p className="mt-2 font-display text-xl tabular-nums [overflow-wrap:anywhere]">{valor}</p>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">{descricao}</p>
    </div>
  );
}

function ComposicaoReceita({
  total,
  linhas,
}: {
  total: number;
  linhas: { rotulo: string; valor: number; nota?: string }[];
}) {
  return (
    <dl className="divide-y divide-border">
      {linhas.map((l) => {
        const fracao = total > 0 ? l.valor / total : 0;
        return (
          <div key={l.rotulo} className="px-4 py-3 sm:px-6">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <dt className="min-w-0 text-muted-foreground">
                {l.rotulo}
                {l.nota && <span className="block text-xs">{l.nota}</span>}
              </dt>
              <dd className="shrink-0 tabular-nums">
                {moeda(l.valor)}
                <span className="ml-2 inline-block w-10 text-right text-xs text-muted-foreground">
                  {total > 0 ? `${Math.round(fracao * 100)}%` : "—"}
                </span>
              </dd>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
              <div
                className="h-full rounded-full bg-gold"
                style={{ width: `${Math.max(0, fracao * 100)}%` }}
              />
            </div>
          </div>
        );
      })}
      <div className="flex items-baseline justify-between gap-3 bg-gold-soft/30 px-4 py-3 text-sm font-medium sm:px-6">
        <dt>Faturamento</dt>
        <dd className="tabular-nums text-gold">{moeda(total)}</dd>
      </div>
    </dl>
  );
}

function ListaSimples({
  itens,
  vazio,
}: {
  itens: { chave: string; rotulo: string; detalhe: string; valor: number }[];
  vazio: string;
}) {
  if (itens.length === 0) {
    return <p className="p-6 text-sm text-muted-foreground">{vazio}</p>;
  }

  return (
    <ul className="divide-y divide-border">
      {itens.map((i) => (
        <li
          key={i.chave}
          className="flex items-center justify-between gap-3 px-4 py-3 text-sm sm:px-6"
        >
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {i.rotulo} <span className="text-xs text-muted-foreground">{i.detalhe}</span>
          </span>
          <span className="shrink-0 tabular-nums">{moeda(i.valor)}</span>
        </li>
      ))}
    </ul>
  );
}

function CarregandoVisao() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Carregando visão geral">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="rounded-2xl border border-border bg-surface p-5">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="mt-4 h-8 w-32" />
            <Skeleton className="mt-3 h-3 w-40" />
          </div>
        ))}
      </div>
      <div className="rounded-2xl border border-border bg-surface p-5">
        <Skeleton className="h-3 w-40" />
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-24 w-full rounded-xl" />
          ))}
        </div>
      </div>
      <div className="grid gap-6 xl:grid-cols-5">
        <Skeleton className="h-80 w-full rounded-2xl xl:col-span-3" />
        <Skeleton className="h-80 w-full rounded-2xl xl:col-span-2" />
      </div>
      <p className="text-sm text-muted-foreground">Carregando resultados do período...</p>
    </div>
  );
}
