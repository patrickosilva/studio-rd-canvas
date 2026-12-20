import { useState, type FormEvent } from "react";
import { CalendarRange } from "lucide-react";

import {
  type IntervaloDatasFinanceiro,
  type TipoPeriodoFinanceiro,
  LIMITE_DIAS_PERIODO_FINANCEIRO,
  calcularPeriodoRapido,
  formatarIntervaloDatas,
  hojeSaoPaulo,
  validarPeriodoFinanceiro,
} from "@/lib/financeiro-periodo";

export type PeriodoSelecionado = IntervaloDatasFinanceiro & { tipo: TipoPeriodoFinanceiro };

export type TipoPeriodoRapido = Exclude<TipoPeriodoFinanceiro, "personalizado">;

const ROTULOS_PERIODO: Record<TipoPeriodoFinanceiro, string> = {
  hoje: "Hoje",
  ontem: "Ontem",
  semanaAtual: "Semana atual",
  ultimos7: "Últimos 7 dias",
  ultimos30: "Últimos 30 dias",
  mesAtual: "Mês atual",
  mesAnterior: "Mês anterior",
  personalizado: "Personalizado",
};

/** Atalhos padrão (telas existentes: Despesas, Vendas, LTV/CAC...). */
const RAPIDOS_PADRAO: TipoPeriodoRapido[] = [
  "hoje",
  "semanaAtual",
  "ultimos7",
  "mesAtual",
  "mesAnterior",
];

export function periodoRapido(tipo: TipoPeriodoRapido): PeriodoSelecionado {
  return { tipo, ...calcularPeriodoRapido(tipo, hojeSaoPaulo()) };
}

/**
 * Filtro de período das telas financeiras (mesmas regras do Financeiro:
 * datas em America/Sao_Paulo e limite de dias por consulta).
 */
export function FiltroPeriodo({
  periodo,
  onAlterar,
  carregando = false,
  opcoes = RAPIDOS_PADRAO,
  children,
}: {
  periodo: PeriodoSelecionado;
  onAlterar: (periodo: PeriodoSelecionado) => void;
  carregando?: boolean;
  /** Atalhos exibidos (o personalizado está sempre disponível). */
  opcoes?: TipoPeriodoRapido[];
  children?: React.ReactNode;
}) {
  const [aberto, setAberto] = useState(periodo.tipo === "personalizado");
  const [rascunho, setRascunho] = useState<IntervaloDatasFinanceiro>({
    dataInicial: periodo.dataInicial,
    dataFinal: periodo.dataFinal,
  });
  const [erro, setErro] = useState("");

  function aplicar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validacao = validarPeriodoFinanceiro(rascunho.dataInicial, rascunho.dataFinal);

    if (!validacao.valido) {
      setErro(validacao.mensagem);
      return;
    }

    setErro("");
    onAlterar({ tipo: "personalizado", ...rascunho });
  }

  const ativo = aberto ? "personalizado" : periodo.tipo;

  return (
    <section className="mb-6 rounded-2xl border border-border bg-surface p-4 sm:p-5">
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
        {opcoes.map((tipo) => (
          <button
            key={tipo}
            type="button"
            aria-pressed={ativo === tipo}
            onClick={() => {
              setAberto(false);
              setErro("");
              onAlterar(periodoRapido(tipo));
            }}
            className={`shrink-0 whitespace-nowrap rounded-full border px-4 py-2 text-sm transition ${
              ativo === tipo
                ? "border-gold bg-gold-soft text-gold"
                : "border-border bg-background text-muted-foreground hover:bg-surface-elevated"
            }`}
          >
            {ROTULOS_PERIODO[tipo]}
          </button>
        ))}

        <button
          type="button"
          aria-pressed={ativo === "personalizado"}
          aria-expanded={aberto}
          onClick={() => {
            setAberto(true);
            setRascunho({ dataInicial: periodo.dataInicial, dataFinal: periodo.dataFinal });
          }}
          className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-4 py-2 text-sm transition ${
            ativo === "personalizado"
              ? "border-gold bg-gold-soft text-gold"
              : "border-border bg-background text-muted-foreground hover:bg-surface-elevated"
          }`}
        >
          <CalendarRange className="mr-2 h-4 w-4" />
          Personalizado
        </button>
      </div>

      {aberto && (
        <form onSubmit={aplicar} noValidate className="mt-4 border-t border-border pt-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <label className="min-w-0 space-y-1.5 text-xs uppercase tracking-widest text-muted-foreground">
              Data inicial
              <input
                type="date"
                value={rascunho.dataInicial}
                max={rascunho.dataFinal || undefined}
                onChange={(e) => setRascunho((r) => ({ ...r, dataInicial: e.target.value }))}
                className="block h-11 w-full rounded-xl border border-input bg-background px-3 text-sm normal-case tracking-normal text-foreground outline-none focus:border-gold"
              />
            </label>
            <label className="min-w-0 space-y-1.5 text-xs uppercase tracking-widest text-muted-foreground">
              Data final
              <input
                type="date"
                value={rascunho.dataFinal}
                min={rascunho.dataInicial || undefined}
                onChange={(e) => setRascunho((r) => ({ ...r, dataFinal: e.target.value }))}
                className="block h-11 w-full rounded-xl border border-input bg-background px-3 text-sm normal-case tracking-normal text-foreground outline-none focus:border-gold"
              />
            </label>
            <button
              type="submit"
              className="inline-flex h-11 items-center justify-center rounded-full border border-gold bg-gold-soft px-6 text-sm text-gold transition hover:bg-gold-soft/80"
            >
              Aplicar período
            </button>
          </div>
          <p className={`mt-2 text-xs ${erro ? "text-destructive" : "text-muted-foreground"}`} role={erro ? "alert" : undefined}>
            {erro || `Até ${LIMITE_DIAS_PERIODO_FINANCEIRO} dias por consulta.`}
          </p>
        </form>
      )}

      {children && <div className="mt-4 border-t border-border pt-4">{children}</div>}

      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border pt-3 text-sm">
        <span className="text-xs uppercase tracking-widest text-muted-foreground">Período</span>
        <span className="font-medium text-gold">{ROTULOS_PERIODO[periodo.tipo]}</span>
        <span className="text-muted-foreground">{formatarIntervaloDatas(periodo)}</span>
        {carregando && <span className="text-xs text-muted-foreground">Carregando...</span>}
      </div>
    </section>
  );
}
