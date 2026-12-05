/*
 * Nome completo informado no agendamento: normalização e validação.
 * Arquivo puro (formulário e backend).
 *
 * Aceita acentos, nomes compostos, partículas ("da", "dos"), apóstrofos e
 * hífens. Apenas remove espaços desnecessários; não altera maiúsculas nem
 * abrevia nada.
 */

export const NOME_TAMANHO_MAXIMO = 120;

export function normalizarNomePessoa(valor: string): string {
  return (valor ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
}

export type ResultadoValidacaoNome =
  | { valido: true; nome: string }
  | { valido: false; mensagem: string };

// Letras (qualquer alfabeto, com acentos), espaço, apóstrofo, hífen e ponto.
const CARACTERES_PERMITIDOS = /^[\p{L}\p{M}' .\-’]+$/u;

export function validarNomeCompleto(valor: string): ResultadoValidacaoNome {
  const nome = normalizarNomePessoa(valor);

  if (!nome) {
    return { valido: false, mensagem: "Informe seu nome completo." };
  }

  if (nome.length > NOME_TAMANHO_MAXIMO) {
    return { valido: false, mensagem: "O nome está muito grande." };
  }

  if (!CARACTERES_PERMITIDOS.test(nome)) {
    return {
      valido: false,
      mensagem: "Use apenas letras no nome. Números e símbolos não são aceitos.",
    };
  }

  const partes = nome.split(" ").filter((parte) => /\p{L}/u.test(parte));

  if (partes.length < 2 || partes[0].replace(/[^\p{L}]/gu, "").length < 2) {
    return {
      valido: false,
      mensagem: "Informe nome e sobrenome.",
    };
  }

  return { valido: true, nome };
}
