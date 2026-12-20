import { Bar, BarChart, CartesianGrid, ComposedChart, Line, XAxis, YAxis } from "recharts";

import { type ChartConfig, ChartContainer, ChartTooltip } from "@/components/ui/chart";
import type {
  DistribuicaoValores,
  EvolucaoPeriodo,
  PontoEvolucao,
} from "@/lib/financeiro-visao-geral";
import { descreverGranularidade } from "@/lib/financeiro-periodo";
import type { IndicadoresProfissional } from "@/lib/financeiro-profissional";
import { formatarMoedaCentavos } from "@/lib/formatacao";

/*
 * Paleta validada (scripts/validate_palette.js do guia de visualização) no
 * fundo escuro #1A1A1A, todos os pares: dourado da marca (faturamento /
 * barbearia), azul (comissões) e magenta (demais beneficiários). "Sem
 * definição" é contexto: cinza hachurado, fora da paleta categórica.
 */
export const CORES = {
  faturamento: "#B58B2A",
  comissoes: "#338ced",
  barbearia: "#B58B2A",
  demais: "#e24d8b",
} as const;

const HACHURA_SEM_DEFINICAO =
  "repeating-linear-gradient(45deg, rgba(255,255,255,0.28) 0 3px, rgba(255,255,255,0.08) 3px 7px)";

const moeda = formatarMoedaCentavos;

function moedaCompacta(centavos: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(centavos / 100);
}

function Legenda({
  itens,
}: {
  itens: { cor: string; rotulo: string; tipo?: "barra" | "linha" }[];
}) {
  return (
    <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {itens.map((i) => (
        <li key={i.rotulo} className="flex items-center gap-1.5">
          {i.tipo === "linha" ? (
            <span className="h-0.5 w-4 rounded-full" style={{ background: i.cor }} aria-hidden />
          ) : (
            <span className="h-2.5 w-2.5 rounded-[2px]" style={{ background: i.cor }} aria-hidden />
          )}
          {i.rotulo}
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Evolução do faturamento e das comissões
// ---------------------------------------------------------------------------

const configEvolucao = {
  faturamentoCentavos: { label: "Faturamento", color: CORES.faturamento },
  comissoesCentavos: { label: "Comissões geradas", color: CORES.comissoes },
} satisfies ChartConfig;

export function GraficoEvolucao({ evolucao }: { evolucao: EvolucaoPeriodo }) {
  const { pontos, granularidade } = evolucao;
  const muitos = pontos.length > 31;

  return (
    <div>
      <Legenda
        itens={[
          { cor: CORES.faturamento, rotulo: "Faturamento" },
          { cor: CORES.comissoes, rotulo: "Comissões geradas", tipo: "linha" },
        ]}
      />
      <ChartContainer config={configEvolucao} className="aspect-auto h-64 w-full sm:h-72">
        <ComposedChart
          data={pontos}
          margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
          barCategoryGap={muitos ? 1 : "20%"}
        >
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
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
            width={64}
            tickFormatter={(v: number) => moedaCompacta(v)}
          />
          <ChartTooltip
            cursor={{ fill: "var(--surface-elevated)" }}
            content={<TooltipEvolucao />}
          />
          <Bar
            dataKey="faturamentoCentavos"
            fill={CORES.faturamento}
            radius={[4, 4, 0, 0]}
            maxBarSize={40}
          />
          <Line
            dataKey="comissoesCentavos"
            type="monotone"
            stroke={CORES.comissoes}
            strokeWidth={2}
            dot={pontos.length <= 14 ? { r: 4, strokeWidth: 2, stroke: "var(--surface)" } : false}
            activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--surface)" }}
          />
        </ComposedChart>
      </ChartContainer>

      <details className="mt-3 text-xs">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
          Ver valores {descreverGranularidade(granularidade)} em tabela
        </summary>
        <div className="mt-2 max-h-64 overflow-auto rounded-xl border border-border">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-surface text-muted-foreground">
              <tr className="border-b border-border">
                <th className="px-3 py-2 text-left font-normal">Período</th>
                <th className="px-3 py-2 text-right font-normal">Faturamento</th>
                <th className="px-3 py-2 text-right font-normal">Comissões</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {pontos.map((p) => (
                <tr key={p.chave}>
                  <td className="px-3 py-1.5">{p.rotulo}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">
                    {moeda(p.faturamentoCentavos)}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums">
                    {moeda(p.comissoesCentavos)}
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

function TooltipEvolucao({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: PontoEvolucao }>;
}) {
  const p = payload?.[0]?.payload;
  if (!active || !p) return null;

  return (
    <div className="grid min-w-[11rem] gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs shadow-xl">
      <p className="font-medium">{p.rotulo}</p>
      <LinhaTooltip cor={CORES.faturamento} rotulo="Faturamento" valor={p.faturamentoCentavos} />
      <LinhaTooltip cor={CORES.comissoes} rotulo="Comissões" valor={p.comissoesCentavos} />
    </div>
  );
}

function LinhaTooltip({ cor, rotulo, valor }: { cor: string; rotulo: string; valor: number }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="flex items-center gap-2 text-muted-foreground">
        <span className="h-2.5 w-2.5 rounded-[2px]" style={{ background: cor }} aria-hidden />
        {rotulo}
      </span>
      <span className="font-mono font-medium tabular-nums text-foreground">{moeda(valor)}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Comparação entre profissionais
// ---------------------------------------------------------------------------

const LIMITE_COMPARACAO = 8;

const configComparacao = {
  faturamento: { label: "Faturamento", color: CORES.faturamento },
  comissoes: { label: "Comissões", color: CORES.comissoes },
} satisfies ChartConfig;

type LinhaComparacao = {
  id: string;
  nome: string;
  faturamento: number;
  comissoes: number;
  ativo: boolean;
};

export function GraficoComparacao({ profissionais }: { profissionais: IndicadoresProfissional[] }) {
  const todos: LinhaComparacao[] = profissionais
    .filter((p) => p.receita.liquidoCentavos > 0 || p.comissoes.geradasCentavos > 0)
    .map((p) => ({
      id: p.profissional.id,
      nome: p.profissional.ativo ? p.profissional.nome : `${p.profissional.nome} (inativo)`,
      faturamento: p.receita.liquidoCentavos,
      comissoes: p.comissoes.geradasCentavos,
      ativo: p.profissional.ativo,
    }))
    .sort((a, b) => b.faturamento - a.faturamento || a.nome.localeCompare(b.nome, "pt-BR"));
  const linhas = todos.slice(0, LIMITE_COMPARACAO);

  if (linhas.length === 0) {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">
        Nenhum profissional com faturamento no período.
      </p>
    );
  }

  return (
    <div>
      <Legenda
        itens={[
          { cor: CORES.faturamento, rotulo: "Faturamento" },
          { cor: CORES.comissoes, rotulo: "Comissões geradas" },
        ]}
      />
      <ChartContainer
        config={configComparacao}
        className="aspect-auto w-full"
        style={{ height: 40 + linhas.length * 56 }}
      >
        <BarChart
          data={linhas}
          layout="vertical"
          margin={{ top: 0, right: 12, bottom: 0, left: 0 }}
          barGap={2}
          barCategoryGap="24%"
        >
          <CartesianGrid horizontal={false} strokeDasharray="3 3" />
          <XAxis
            type="number"
            tickLine={false}
            axisLine={false}
            tickFormatter={(v: number) => moedaCompacta(v)}
          />
          <YAxis
            type="category"
            dataKey="nome"
            tickLine={false}
            axisLine={false}
            width={104}
            tickFormatter={(v: string) => (v.length > 14 ? `${v.slice(0, 13)}…` : v)}
          />
          <ChartTooltip
            cursor={{ fill: "var(--surface-elevated)" }}
            content={<TooltipComparacao />}
          />
          <Bar
            dataKey="faturamento"
            fill={CORES.faturamento}
            radius={[0, 4, 4, 0]}
            maxBarSize={18}
          />
          <Bar dataKey="comissoes" fill={CORES.comissoes} radius={[0, 4, 4, 0]} maxBarSize={18} />
        </BarChart>
      </ChartContainer>
      {todos.length > linhas.length && (
        <p className="mt-2 text-xs text-muted-foreground">
          Mostrando os {linhas.length} maiores faturamentos. Os demais estão na tabela acima.
        </p>
      )}
    </div>
  );
}

function TooltipComparacao({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: LinhaComparacao }>;
}) {
  const p = payload?.[0]?.payload;
  if (!active || !p) return null;

  return (
    <div className="grid min-w-[11rem] gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs shadow-xl">
      <p className="font-medium">{p.nome}</p>
      <LinhaTooltip cor={CORES.faturamento} rotulo="Faturamento" valor={p.faturamento} />
      <LinhaTooltip cor={CORES.comissoes} rotulo="Comissões" valor={p.comissoes} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Distribuição dos valores
// ---------------------------------------------------------------------------

const COR_FATIA: Record<DistribuicaoValores["fatias"][number]["chave"], string> = {
  COMISSOES: CORES.comissoes,
  BARBEARIA: CORES.barbearia,
  DEMAIS: CORES.demais,
  SEM_DEFINICAO: HACHURA_SEM_DEFINICAO,
};

function porcentagem(fracao: number): string {
  if (fracao === 0) return "0%";
  if (fracao < 0.01) return "<1%";
  return `${Math.round(fracao * 100)}%`;
}

/** Barra 100% empilhada (uma linha) com legenda em valores e percentuais. */
export function BarraDistribuicao({ distribuicao }: { distribuicao: DistribuicaoValores }) {
  const { fatias, totalApuradoCentavos, foraDaApuracaoCentavos } = distribuicao;

  if (totalApuradoCentavos === 0) {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">
        Nenhuma transação apurada no período.
        {foraDaApuracaoCentavos
          ? ` O faturamento de ${moeda(foraDaApuracaoCentavos)} não passa pela divisão de comissões (assinaturas ou atendimentos anteriores ao sistema).`
          : ""}
      </p>
    );
  }

  const visiveis = fatias.filter((f) => f.valorCentavos > 0);

  return (
    <div>
      <div
        className="flex h-10 w-full gap-0.5 overflow-hidden rounded-lg"
        role="img"
        aria-label={visiveis
          .map((f) => `${f.rotulo}: ${moeda(f.valorCentavos)} (${porcentagem(f.fracao)})`)
          .join("; ")}
      >
        {visiveis.map((f, i) => (
          <div
            key={f.chave}
            title={`${f.rotulo}: ${moeda(f.valorCentavos)} (${porcentagem(f.fracao)})`}
            className={`h-full min-w-[3px] ${i === 0 ? "rounded-l-lg" : ""} ${i === visiveis.length - 1 ? "rounded-r-lg" : ""}`}
            style={{ width: `${f.fracao * 100}%`, background: COR_FATIA[f.chave] }}
          />
        ))}
      </div>

      <ul className="mt-4 divide-y divide-border text-sm">
        {fatias.map((f) => (
          <li
            key={f.chave}
            className={`flex items-center justify-between gap-3 py-2.5 ${f.valorCentavos === 0 ? "opacity-60" : ""}`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <span
                className="h-3 w-3 shrink-0 rounded-[3px]"
                style={{ background: COR_FATIA[f.chave] }}
                aria-hidden
              />
              <span className="min-w-0 [overflow-wrap:anywhere]">{f.rotulo}</span>
            </span>
            <span className="shrink-0 tabular-nums">
              {moeda(f.valorCentavos)}
              <span className="ml-2 inline-block w-10 text-right text-xs text-muted-foreground">
                {porcentagem(f.fracao)}
              </span>
            </span>
          </li>
        ))}
        <li className="flex items-center justify-between gap-3 pt-2.5 font-medium">
          <span>Total apurado</span>
          <span className="tabular-nums">{moeda(totalApuradoCentavos)}</span>
        </li>
      </ul>

      {foraDaApuracaoCentavos !== null && (
        <p className="mt-3 rounded-xl border border-border bg-background/40 px-3 py-2 text-xs leading-5 text-muted-foreground">
          Além disso, {moeda(foraDaApuracaoCentavos)} do faturamento não passa pela divisão de
          comissões: pagamentos de assinaturas e atendimentos anteriores ao sistema de comissões.
        </p>
      )}
    </div>
  );
}
