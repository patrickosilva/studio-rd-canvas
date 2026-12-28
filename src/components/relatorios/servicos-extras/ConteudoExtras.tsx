import { useState } from "react";
import {
  BarChart3,
  CalendarClock,
  Gauge,
  HandCoins,
  Info,
  Layers,
  Percent,
  PieChart,
  Receipt,
  Scissors,
  Sparkles,
  Ticket,
  TrendingUp,
  Trophy,
  UserRound,
  Wallet,
} from "lucide-react";

import { Aviso, EstadoVazio, Indicador, Painel } from "@/components/financeiro/ui";
import type { adminMetricasServicosExtras } from "@/lib/api/servicos-extras.functions";
import { formatarIntervaloDatas } from "@/lib/financeiro-periodo";
import { type Comparacao, type CriterioRanking, compararPor } from "@/lib/servicos-extras-metricas";

import { decimal, moeda, percentual, plural } from "./formato";
import { DistribuicaoTipos, GraficosEvolucao } from "./GraficosExtras";
import { ListaCombinacoes, TabelaProfissionais, TabelaServicos } from "./TabelasExtras";

export type DadosExtras = Awaited<ReturnType<typeof adminMetricasServicosExtras>>;

/** Apresentação das métricas já calculadas no servidor (sem cálculo próprio). */
export function ConteudoExtras({ dados }: { dados: DadosExtras }) {
  const { resumo: r, comparacao: c, foraDosResultados: fora } = dados;
  const foraVazio =
    fora.emAberto.quantidade +
      fora.cancelados.quantidade +
      fora.devolvidos.quantidade +
      fora.naoRecebidos.quantidade ===
    0;

  return (
    <div className="space-y-6">
      <p className="text-xs leading-5 text-muted-foreground">
        Comparação com {formatarIntervaloDatas(dados.periodoAnterior)}.
        {dados.emAndamento && " O período ainda está em andamento: os números podem mudar."}
      </p>

      <section
        aria-label="Indicadores de serviços extras"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <Indicador
          rotulo="Extras realizados"
          icone={Sparkles}
          valor={r.quantidade.toLocaleString("pt-BR")}
          descricao={
            <>
              {plural(r.quantidadePaga, "pago", "pagos")} · {r.quantidadeSemCobranca} sem cobrança
              <Variacao c={c.quantidade} />
            </>
          }
        />
        <Indicador
          rotulo="Faturamento bruto"
          icone={Receipt}
          valor={moeda(r.brutoCentavos)}
          descricao={
            <>
              Antes de {moeda(r.descontosCentavos)} em descontos
              <Variacao c={c.brutoCentavos} />
            </>
          }
        />
        <Indicador
          rotulo="Receita líquida"
          icone={Wallet}
          valor={moeda(r.liquidoCentavos)}
          descricao={
            <>
              Valor recebido, após descontos e estornos
              <Variacao c={c.liquidoCentavos} />
            </>
          }
        />
        <Indicador
          rotulo="Participação no faturamento"
          icone={PieChart}
          valor={percentual(r.participacaoFaturamento)}
          descricao={
            <>
              De {moeda(r.faturamentoTotalCentavos)} faturados no total
              <Variacao c={c.participacaoFaturamento} pontos />
            </>
          }
        />
        <Indicador
          rotulo="Atendimentos com extras"
          icone={Scissors}
          valor={r.atendimentosComExtras.toLocaleString("pt-BR")}
          descricao={
            <>
              De {plural(r.atendimentosConcluidos, "concluído", "concluídos")}
              <Variacao c={c.atendimentosComExtras} />
            </>
          }
        />
        <Indicador
          rotulo="Taxa de adesão"
          icone={Percent}
          valor={percentual(r.adesao)}
          descricao={
            <>
              Atendimentos com ao menos um extra
              <Variacao c={c.adesao} pontos />
            </>
          }
        />
        <Indicador
          rotulo="Média por atendimento"
          icone={Layers}
          valor={decimal(r.mediaPorAtendimento)}
          descricao={
            <>
              {decimal(r.mediaPorAtendimentoComExtras)} entre os que tiveram extras
              <Variacao c={c.mediaPorAtendimento} />
            </>
          }
        />
        <Indicador
          rotulo="Ticket médio de extras"
          icone={Ticket}
          valor={moeda(r.ticketMedioCentavos)}
          descricao={
            <>
              Por atendimento com extras
              <Variacao c={c.ticketMedioCentavos} />
            </>
          }
        />
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <Indicador
          rotulo="Comissões dos extras"
          icone={HandCoins}
          valor={moeda(r.comissoesCentavos)}
          descricao={
            <>
              Pagas {moeda(r.comissoesPagasCentavos)} · pendentes{" "}
              {moeda(r.comissoesPendentesCentavos)}
              <Variacao c={c.comissoesCentavos} neutra />
            </>
          }
        />
        <Indicador
          rotulo="Margem de contribuição"
          icone={Gauge}
          valor={
            r.margem.valorCentavos === null ? (
              <span className="text-base text-muted-foreground">Indisponível</span>
            ) : (
              moeda(r.margem.valorCentavos)
            )
          }
          descricao={
            r.margem.motivoIndisponivel ??
            `${percentual(r.margem.fracao)} da receita líquida, após comissões e ${moeda(r.custosCentavos)} de custos diretos. Não é lucro.`
          }
        />
      </div>

      {(r.pendencias.pendentesConfiguracao > 0 || r.pendencias.semApuracao > 0) && (
        <Aviso tipo="atencao">
          As comissões acima não incluem{" "}
          {plural(
            r.pendencias.pendentesConfiguracao + r.pendencias.semApuracao,
            "serviço extra ainda sem comissão definida",
            "serviços extras ainda sem comissão definida",
          )}
          . Regularize em Comissões e repasses.
        </Aviso>
      )}
      {r.pendencias.semValorRegistrado > 0 && (
        <Aviso tipo="atencao">
          {plural(
            r.pendencias.semValorRegistrado,
            "serviço extra realizado não tem valor recebido registrado e entra como zero",
            "serviços extras realizados não têm valor recebido registrado e entram como zero",
          )}
          .
        </Aviso>
      )}

      {r.quantidade === 0 ? (
        <Painel titulo="Resultado do período" icone={BarChart3} semPadding>
          <EstadoVazio icone={CalendarClock} titulo="Nenhum serviço extra realizado neste período">
            {r.atendimentosConcluidos === 0
              ? "Também não há atendimentos concluídos com estes filtros."
              : `${plural(r.atendimentosConcluidos, "atendimento concluído", "atendimentos concluídos")} sem serviço extra.`}{" "}
            Experimente outro período ou remova os filtros.
          </EstadoVazio>
        </Painel>
      ) : (
        <>
          <Painel
            titulo="Evolução no período"
            icone={TrendingUp}
            descricao="Pela data do atendimento. Faturamento = receita líquida."
          >
            <GraficosEvolucao evolucao={dados.evolucao} />
          </Painel>

          <div className="grid gap-6 xl:grid-cols-2">
            <Ranking
              titulo="Ranking de serviços extras"
              icone={Trophy}
              linhas={dados.servicos.map((s) => ({ ...s, id: s.tipoId }))}
            />
            <Ranking
              titulo="Ranking de profissionais"
              icone={UserRound}
              linhas={dados.profissionais
                .filter((p) => p.quantidade > 0)
                .map((p) => ({
                  ...p,
                  id: p.profissionalId,
                  detalhe: `Adesão ${percentual(p.adesao)}`,
                }))}
            />
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <Painel
              titulo="Distribuição por tipo"
              icone={PieChart}
              descricao="Percentual da quantidade realizada."
            >
              <DistribuicaoTipos servicos={dados.servicos} />
            </Painel>
            <Painel
              titulo="Combinações mais frequentes"
              icone={Layers}
              semPadding
              descricao="Serviços extras feitos juntos no mesmo atendimento."
            >
              <ListaCombinacoes
                combinacoes={dados.combinacoes}
                total={dados.atendimentosComCombinacao}
              />
            </Painel>
          </div>

          <Painel titulo="Detalhamento por serviço" icone={Scissors} semPadding>
            <TabelaServicos servicos={dados.servicos} />
          </Painel>
        </>
      )}

      {dados.profissionais.length > 0 && (
        <Painel
          titulo="Adesão por profissional"
          icone={UserRound}
          semPadding
          descricao="Atendimentos com ao menos um extra sobre os atendimentos concluídos."
        >
          <TabelaProfissionais linhas={dados.profissionais} />
        </Painel>
      )}

      <Painel
        titulo="Fora dos resultados"
        icone={Info}
        descricao="Extras que não entram em nenhum indicador acima."
      >
        {foraVazio ? (
          <p className="text-sm text-muted-foreground">
            Nenhum extra em aberto, cancelado ou estornado no período.
          </p>
        ) : (
          <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <ItemFora
              rotulo="Em aberto"
              quantidade={fora.emAberto.quantidade}
              detalhe={`Previsão de ${moeda(fora.emAberto.previstoCentavos)}, ainda não recebida`}
            />
            <ItemFora
              rotulo="Cancelados ou faltas"
              quantidade={fora.cancelados.quantidade}
              detalhe={`${moeda(fora.cancelados.previstoCentavos)} previstos, não realizados`}
            />
            <ItemFora
              rotulo="Devolvidos ao cliente"
              quantidade={fora.devolvidos.quantidade}
              detalhe={`${moeda(fora.devolvidos.valorCentavos)} estornados`}
            />
            <ItemFora
              rotulo="Não recebidos"
              quantidade={fora.naoRecebidos.quantidade}
              detalhe={`${moeda(fora.naoRecebidos.valorCentavos)} retirados do total`}
            />
          </dl>
        )}
      </Painel>
    </div>
  );
}

function Variacao({
  c,
  pontos = false,
  neutra = false,
}: {
  c: Comparacao;
  /** Indicadores percentuais variam em pontos percentuais. */
  pontos?: boolean;
  neutra?: boolean;
}) {
  const valor = pontos ? c.diferenca : c.variacao;

  if (valor === null) {
    return <span className="mt-1 block">Sem base no período anterior</span>;
  }

  const absoluto = Math.abs(valor);
  const texto = pontos ? `${decimal(absoluto * 100, 1)} p.p.` : percentual(absoluto);
  const cor = neutra || valor === 0 ? "" : valor > 0 ? "text-emerald-500" : "text-destructive";

  return (
    <span className={`mt-1 block ${cor}`}>
      {valor === 0
        ? "Igual ao período anterior"
        : `${valor > 0 ? "▲" : "▼"} ${texto} em relação ao anterior`}
    </span>
  );
}

type LinhaRanking = {
  id: string;
  nome: string;
  ativo: boolean;
  quantidade: number;
  liquidoCentavos: number;
  detalhe?: string;
};

const LIMITE_RANKING = 10;

function Ranking({
  titulo,
  icone,
  linhas,
}: {
  titulo: string;
  icone: typeof Trophy;
  linhas: LinhaRanking[];
}) {
  const [criterio, setCriterio] = useState<CriterioRanking>("quantidade");
  const ordenadas = [...linhas].sort(compararPor(criterio));
  const valor = (l: LinhaRanking) => (criterio === "quantidade" ? l.quantidade : l.liquidoCentavos);
  const maior = Math.max(1, ...ordenadas.map(valor));

  return (
    <Painel
      titulo={titulo}
      icone={icone}
      semPadding
      acoes={(["quantidade", "faturamento"] as const).map((opcao) => (
        <button
          key={opcao}
          type="button"
          aria-pressed={criterio === opcao}
          onClick={() => setCriterio(opcao)}
          className={`rounded-full border px-3 py-1.5 text-xs transition ${
            criterio === opcao
              ? "border-gold bg-gold-soft text-gold"
              : "border-border text-muted-foreground hover:bg-surface-elevated"
          }`}
        >
          {opcao === "quantidade" ? "Quantidade" : "Faturamento"}
        </button>
      ))}
    >
      <ol className="divide-y divide-border">
        {ordenadas.slice(0, LIMITE_RANKING).map((l, i) => (
          <li key={l.id} className="px-4 py-3 text-sm sm:px-6">
            <div className="flex items-start justify-between gap-3">
              <span className="min-w-0 [overflow-wrap:anywhere]">
                <span className="mr-2 tabular-nums text-muted-foreground">{i + 1}º</span>
                {l.nome}
                {!l.ativo && <span className="ml-2 text-xs text-muted-foreground">inativo</span>}
                {l.detalhe && (
                  <span className="block text-xs text-muted-foreground">{l.detalhe}</span>
                )}
              </span>
              <span className="shrink-0 text-right tabular-nums">
                {criterio === "quantidade"
                  ? plural(l.quantidade, "extra", "extras")
                  : moeda(l.liquidoCentavos)}
                <span className="block text-xs text-muted-foreground">
                  {criterio === "quantidade"
                    ? moeda(l.liquidoCentavos)
                    : plural(l.quantidade, "extra", "extras")}
                </span>
              </span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
              <div
                className="h-full rounded-full bg-gold"
                style={{ width: `${(valor(l) / maior) * 100}%` }}
              />
            </div>
          </li>
        ))}
      </ol>
      {ordenadas.length > LIMITE_RANKING && (
        <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground sm:px-6">
          Mostrando os {LIMITE_RANKING} primeiros. A lista completa está nas tabelas abaixo.
        </p>
      )}
    </Painel>
  );
}

function ItemFora({
  rotulo,
  quantidade,
  detalhe,
}: {
  rotulo: string;
  quantidade: number;
  detalhe: string;
}) {
  return (
    <div className="min-w-0 rounded-xl border border-border bg-background/40 p-4">
      <dt className="text-xs uppercase tracking-widest text-muted-foreground">{rotulo}</dt>
      <dd className="mt-2 font-display text-xl tabular-nums">{quantidade}</dd>
      <dd className="mt-1 text-xs leading-5 text-muted-foreground">{detalhe}</dd>
    </div>
  );
}
