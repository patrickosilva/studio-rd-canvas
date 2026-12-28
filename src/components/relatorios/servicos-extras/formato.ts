import { formatarMoedaCentavos } from "@/lib/formatacao";

/** Formatação das métricas de Serviços Extras. "—" = sem base para calcular. */

export const moeda = formatarMoedaCentavos;

export function percentual(valor: number | null, casas = 1): string {
  if (valor === null) return "—";
  return new Intl.NumberFormat("pt-BR", {
    style: "percent",
    maximumFractionDigits: casas,
  }).format(valor);
}

export function decimal(valor: number | null, casas = 2): string {
  if (valor === null) return "—";
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: casas }).format(valor);
}

export function plural(quantidade: number, singular: string, varios: string): string {
  return `${quantidade.toLocaleString("pt-BR")} ${quantidade === 1 ? singular : varios}`;
}
