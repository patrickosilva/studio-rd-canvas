import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import { CORES } from "@/components/financeiro/visao-geral/GraficosVisaoGeral";
import { type ChartConfig, ChartContainer, ChartTooltip } from "@/components/ui/chart";
import { descreverGranularidade } from "@/lib/financeiro-periodo";
import type {
  LinhaServicoExtra,
  MetricasExtras,
  PontoEvolucaoExtras,
} from "@/lib/servicos-extras-metricas";

import { moeda, percentual, plural } from "./formato";

/*
 * Quantidade e faturamento têm escalas diferentes: dois gráficos alinhados,
 * nunca um eixo duplo. Cores já validadas da visão gerencial.
 */

const COR = { quantidade: CORES.comissoes, liquidoCentavos: CORES.faturamento } as const;

const config = {
  quantidade: { label: "Quantidade", color: COR.quantidade },
  liquidoCentavos: { label: "Faturamento", color: COR.liquidoCentavos },
} satisfies ChartConfig;

function moedaCompacta(centavos: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(centavos / 100);
}

export function GraficosEvolucao({ evolucao }: { evolucao: MetricasExtras["evolucao"] }) {
  const { pontos, granularidade } = evolucao;

  return (
    <div>
      <div className="grid gap-6 lg:grid-cols-2">
        <GraficoSerie titulo="Quantidade realizada" pontos={pontos} campo="quantidade" />
        <GraficoSerie titulo="Faturamento" pontos={pontos} campo="liquidoCentavos" />
      </div>

      <details className="mt-3 text-xs">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
          Ver valores {descreverGranularidade(granularidade)} em tabela
        </summary>
        <div className="mt-2 max-h-64 overflow-auto rounded-xl border border-border">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-surface text-muted-foreground">
              <tr className="border-b border-border">
                <th className="px-3 py-2 text-left font-normal">Período</th>
                <th className="px-3 py-2 text-right font-normal">Quantidade</th>
                <th className="px-3 py-2 text-right font-normal">Faturamento</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {pontos.map((p) => (
                <tr key={p.chave}>
                  <td className="px-3 py-1.5">{p.rotulo}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{p.quantidade}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">
                    {moeda(p.liquidoCentavos)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

function GraficoSerie({
  titulo,
  pontos,
  campo,
}: {
  titulo: string;
  pontos: PontoEvolucaoExtras[];
  campo: "quantidade" | "liquidoCentavos";
}) {
  return (
    <figure className="min-w-0">
      <figcaption className="mb-3 text-xs text-muted-foreground">{titulo}</figcaption>
      <ChartContainer config={config} className="aspect-auto h-56 w-full sm:h-64">
        <BarChart
          data={pontos}
          margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
          barCategoryGap={pontos.length > 31 ? 1 : "20%"}
        >
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="rotuloCurto"
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            minTickGap={16}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            allowDecimals={false}
            width={campo === "quantidade" ? 32 : 64}
            tickFormatter={(v: number) => (campo === "quantidade" ? String(v) : moedaCompacta(v))}
          />
          <ChartTooltip
            cursor={{ fill: "var(--surface-elevated)" }}
            content={<TooltipEvolucao />}
          />
          <Bar dataKey={campo} fill={COR[campo]} radius={[4, 4, 0, 0]} maxBarSize={40} />
        </BarChart>
      </ChartContainer>
    </figure>
  );
}

function TooltipEvolucao({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: PontoEvolucaoExtras }>;
}) {
  const p = payload?.[0]?.payload;
  if (!active || !p) return null;

  return (
    <div className="grid min-w-[11rem] gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs shadow-xl">
      <p className="font-medium">{p.rotulo}</p>
      <p className="flex justify-between gap-4 text-muted-foreground">
        Quantidade
        <span className="tabular-nums text-foreground">{p.quantidade}</span>
      </p>
      <p className="flex justify-between gap-4 text-muted-foreground">
        Faturamento
        <span className="tabular-nums text-foreground">{moeda(p.liquidoCentavos)}</span>
      </p>
    </div>
  );
}

const LIMITE_DISTRIBUICAO = 7;

/** Participação de cada tipo na quantidade; do oitavo em diante, "Outros". */
export function DistribuicaoTipos({ servicos }: { servicos: LinhaServicoExtra[] }) {
  const principais = servicos.slice(0, LIMITE_DISTRIBUICAO);
  const demais = servicos.slice(LIMITE_DISTRIBUICAO);
  const linhas = principais.map((s) => ({
    chave: s.tipoId,
    nome: s.nome,
    quantidade: s.quantidade,
    fracao: s.fracaoQuantidade ?? 0,
  }));

  if (demais.length > 0) {
    linhas.push({
      chave: "outros",
      nome: `Outros (${demais.length})`,
      quantidade: demais.reduce((t, s) => t + s.quantidade, 0),
      fracao: demais.reduce((t, s) => t + (s.fracaoQuantidade ?? 0), 0),
    });
  }

  return (
    <ul className="space-y-4">
      {linhas.map((l) => (
        <li key={l.chave}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 [overflow-wrap:anywhere]">{l.nome}</span>
            <span className="shrink-0 tabular-nums">
              {percentual(l.fracao)}
              <span className="ml-2 text-xs text-muted-foreground">
                {plural(l.quantidade, "realizado", "realizados")}
              </span>
            </span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div
              className="h-full rounded-full"
              style={{ width: `${l.fracao * 100}%`, background: COR.quantidade }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
