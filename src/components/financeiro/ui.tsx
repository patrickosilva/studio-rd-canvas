import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/*
 * Blocos visuais das telas financeiras novas, com as mesmas classes já
 * usadas no Financeiro (cards rounded-2xl, bordas, dourado de destaque).
 * Todos os textos dinâmicos usam quebra segura (overflow-wrap:anywhere) e
 * contêineres com min-w-0 para não transbordar em telas estreitas.
 */

export const classeCampo =
  "h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-sm outline-none transition focus:border-gold disabled:opacity-60";

export const classeRotulo = "text-xs uppercase tracking-widest text-muted-foreground";

export const classeBotaoPrimario =
  "inline-flex h-11 items-center justify-center rounded-full border border-gold bg-gold-soft px-5 text-sm text-gold transition hover:bg-gold-soft/80 disabled:cursor-not-allowed disabled:opacity-50";

export const classeBotaoSecundario =
  "inline-flex h-11 items-center justify-center rounded-full border border-border px-5 text-sm transition hover:bg-surface-elevated disabled:cursor-not-allowed disabled:opacity-50";

export const classePagina = "max-w-7xl px-4 py-6 sm:p-8 lg:p-12";

export function Painel({
  titulo,
  descricao,
  icone: Icone,
  acoes,
  children,
  className = "",
  semPadding = false,
}: {
  titulo: string;
  descricao?: ReactNode;
  icone?: LucideIcon;
  acoes?: ReactNode;
  children: ReactNode;
  className?: string;
  semPadding?: boolean;
}) {
  return (
    <section className={`min-w-0 overflow-hidden rounded-2xl border border-border bg-surface ${className}`}>
      <div className="flex flex-col gap-3 border-b border-border px-4 py-4 sm:flex-row sm:items-start sm:justify-between sm:px-6">
        <div className="flex min-w-0 items-start gap-3">
          {Icone && <Icone className="mt-0.5 h-4 w-4 shrink-0 text-gold" />}
          <div className="min-w-0">
            <h2 className="text-sm font-medium [overflow-wrap:anywhere]">{titulo}</h2>
            {descricao && <div className="mt-1 text-xs leading-5 text-muted-foreground">{descricao}</div>}
          </div>
        </div>
        {acoes && <div className="flex shrink-0 flex-wrap gap-2">{acoes}</div>}
      </div>
      <div className={semPadding ? "" : "p-4 sm:p-6"}>{children}</div>
    </section>
  );
}

export function Aviso({
  tipo,
  children,
}: {
  tipo: "erro" | "sucesso" | "atencao" | "info";
  children: ReactNode;
}) {
  const estilos = {
    erro: "border-destructive/30 bg-destructive/10 text-destructive",
    sucesso: "border-emerald-500/30 bg-emerald-500/10 text-emerald-500",
    atencao: "border-gold/40 bg-gold-soft text-gold",
    info: "border-border bg-background/40 text-muted-foreground",
  }[tipo];

  return (
    <div
      role={tipo === "erro" ? "alert" : "status"}
      className={`rounded-xl border px-4 py-3 text-sm [overflow-wrap:anywhere] ${estilos}`}
    >
      {children}
    </div>
  );
}

export function EstadoVazio({
  icone: Icone,
  titulo,
  children,
}: {
  icone: LucideIcon;
  titulo: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-h-40 flex-col items-center justify-center px-4 py-8 text-center">
      <Icone className="h-8 w-8 text-muted-foreground" />
      <h3 className="mt-3 font-display text-base">{titulo}</h3>
      {children && <div className="mt-2 max-w-md text-sm text-muted-foreground">{children}</div>}
    </div>
  );
}

export function Indicador({
  rotulo,
  valor,
  descricao,
  icone: Icone,
  destaque = false,
}: {
  rotulo: string;
  valor: ReactNode;
  descricao?: ReactNode;
  icone?: LucideIcon;
  destaque?: boolean;
}) {
  return (
    <section
      className={`min-w-0 rounded-2xl border bg-surface p-4 sm:p-5 ${destaque ? "border-gold/50" : "border-border"}`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="min-w-0 text-xs uppercase tracking-widest text-muted-foreground">{rotulo}</span>
        {Icone && <Icone className="h-4 w-4 shrink-0 text-gold" />}
      </div>
      <div className="mt-3 font-display text-2xl [overflow-wrap:anywhere]">{valor}</div>
      {descricao && <div className="mt-1 text-xs leading-5 text-muted-foreground">{descricao}</div>}
    </section>
  );
}

export function Etiqueta({
  children,
  tom = "neutro",
}: {
  children: ReactNode;
  tom?: "neutro" | "ouro" | "verde" | "vermelho";
}) {
  const estilos = {
    neutro: "border-border bg-background text-muted-foreground",
    ouro: "border-gold/40 bg-gold-soft text-gold",
    verde: "border-emerald-500/30 bg-emerald-500/10 text-emerald-500",
    vermelho: "border-destructive/30 bg-destructive/10 text-destructive",
  }[tom];

  return (
    <span className={`inline-flex max-w-full items-center rounded-full border px-2.5 py-0.5 text-xs ${estilos}`}>
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </span>
  );
}

/** Gera uma chave de idempotência por tentativa de envio. */
export function novaChaveIdempotencia(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }

  return `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}
