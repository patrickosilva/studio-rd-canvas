/* Formatação compartilhada pelas telas financeiras novas (pt-BR). */

const formatadorMoeda = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

export function formatarMoedaCentavos(centavos: number | null | undefined): string {
  if (centavos === null || centavos === undefined) {
    return "—";
  }

  return formatadorMoeda.format(centavos / 100);
}

/** "12,50" | "12.50" | "R$ 12,50" | "1.234,56" -> centavos. null se inválido. */
export function textoParaCentavos(texto: string): number | null {
  const limpo = texto.replace(/[R$\s]/g, "").trim();

  if (!limpo) {
    return null;
  }

  // Formato brasileiro: ponto como milhar e vírgula como decimal.
  const normalizado = limpo.includes(",") ? limpo.replace(/\./g, "").replace(",", ".") : limpo;

  if (!/^\d+(\.\d{1,2})?$/.test(normalizado)) {
    return null;
  }

  const [inteiro, decimal = ""] = normalizado.split(".");

  return Number(inteiro) * 100 + Number(decimal.padEnd(2, "0"));
}

export function centavosParaTexto(centavos: number | null | undefined): string {
  if (centavos === null || centavos === undefined) {
    return "";
  }

  return (centavos / 100).toFixed(2).replace(".", ",");
}

const formatadorData = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

const formatadorDataHora = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
  year: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

export function formatarData(valor: string | Date | null | undefined): string {
  return valor ? formatadorData.format(new Date(valor)) : "—";
}

export function formatarDataHora(valor: string | Date | null | undefined): string {
  return valor ? formatadorDataHora.format(new Date(valor)) : "—";
}

export const ROTULO_FORMA_PAGAMENTO: Record<string, string> = {
  PIX: "Pix",
  DINHEIRO: "Dinheiro",
  CARTAO_DEBITO: "Cartão de débito",
  CARTAO_CREDITO: "Cartão de crédito",
  ASSINATURA: "Assinatura",
  CORTESIA: "Cortesia",
  OUTRO: "Outro",
};
