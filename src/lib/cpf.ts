/*
 * CPF: normalização, máscara e validação matemática.
 *
 * Arquivo puro (sem dependências de servidor ou React), usado no formulário
 * (validação imediata) e no backend (validação obrigatória).
 *
 * Importante: a validação matemática confirma apenas que os dígitos
 * verificadores estão corretos. Ela NÃO confirma que o CPF existe na Receita
 * Federal nem que pertence à pessoa que o informou.
 */

export const FINALIDADE_COLETA_CPF =
  "Usamos o CPF para identificar você com segurança e para procedimentos fiscais, como a emissão de nota fiscal dos serviços e produtos. Ele não é usado como senha e é exibido mascarado.";

/** Mantém somente os dígitos (aceita colagem com pontos, traço ou espaços). */
export function normalizarCpf(valor: string): string {
  return valor.replace(/\D/g, "");
}

function calcularDigito(digitos: string, pesoInicial: number): number {
  let soma = 0;

  for (let indice = 0; indice < digitos.length; indice++) {
    soma += Number(digitos[indice]) * (pesoInicial - indice);
  }

  const resto = (soma * 10) % 11;

  return resto === 10 ? 0 : resto;
}

export type ResultadoValidacaoCpf =
  | { valido: true; cpf: string }
  | { valido: false; mensagem: string };

export function validarCpf(valor: string): ResultadoValidacaoCpf {
  const cpf = normalizarCpf(valor ?? "");

  if (!cpf) {
    return { valido: false, mensagem: "Informe o CPF." };
  }

  if (cpf.length !== 11) {
    return {
      valido: false,
      mensagem: "O CPF precisa ter 11 dígitos.",
    };
  }

  // 000.000.000-00, 111.111.111-11 etc. passam no cálculo, mas são inválidos.
  if (/^(\d)\1{10}$/.test(cpf)) {
    return { valido: false, mensagem: "CPF inválido." };
  }

  const primeiro = calcularDigito(cpf.slice(0, 9), 10);
  const segundo = calcularDigito(cpf.slice(0, 10), 11);

  if (primeiro !== Number(cpf[9]) || segundo !== Number(cpf[10])) {
    return {
      valido: false,
      mensagem: "CPF inválido. Confira os números digitados.",
    };
  }

  return { valido: true, cpf };
}

export function cpfValido(valor: string): boolean {
  return validarCpf(valor).valido;
}

/**
 * Máscara progressiva para digitação: 000.000.000-00.
 * Ignora qualquer caractere que não seja dígito e limita a 11 dígitos.
 */
export function formatarCpf(valor: string): string {
  const digitos = normalizarCpf(valor).slice(0, 11);

  if (digitos.length <= 3) {
    return digitos;
  }

  if (digitos.length <= 6) {
    return `${digitos.slice(0, 3)}.${digitos.slice(3)}`;
  }

  if (digitos.length <= 9) {
    return `${digitos.slice(0, 3)}.${digitos.slice(3, 6)}.${digitos.slice(6)}`;
  }

  return `${digitos.slice(0, 3)}.${digitos.slice(3, 6)}.${digitos.slice(6, 9)}-${digitos.slice(9)}`;
}

/** Os 4 últimos dígitos, únicos que ficam disponíveis sem descriptografia. */
export function finalDoCpf(cpfNormalizado: string): string {
  return cpfNormalizado.slice(-4);
}

/** Exibição mascarada a partir dos 4 últimos dígitos: ***.***.*89-01 */
export function mascararCpf(final: string | null | undefined): string | null {
  if (!final || !/^\d{4}$/.test(final)) {
    return null;
  }

  return `***.***.*${final.slice(0, 2)}-${final.slice(2)}`;
}
