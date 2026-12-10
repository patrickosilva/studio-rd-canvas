/**
 * Apresenta a observação em linguagem legível para o barbeiro.
 * O servidor preserva o registro original com autoria/data para auditoria;
 * aqui removemos apenas o prefixo técnico de conclusão na interface.
 * Nunca reescreve registros de banco nem remove os dados auditáveis.
 */
export function formatarObservacaoBarbeiro(valor: string | null | undefined): string {
  if (!valor) return "";

  return valor
    .replace(/\[Conclusão por [^\]\r\n]+ em \d{4}-\d{2}-\d{2}T[^\]\r\n]+\]\s*/g, "")
    .trim();
}
