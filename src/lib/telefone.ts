/*
 * Telefone brasileiro: normalização, máscara e validação de FORMATO.
 *
 * Arquivo puro, usado no formulário e no backend.
 *
 * Importante: um telefone com formato válido NÃO é um telefone verificado.
 * A posse do número só seria comprovada por um código enviado a ele (OTP),
 * recurso que ainda não existe no sistema.
 *
 * Armazenamento: somente dígitos nacionais (DDD + número), o mesmo padrão já
 * usado pelo cadastro existente (ex.: "11987654321"). A forma E.164
 * (+5511987654321) é derivada quando necessária.
 */

// DDDs válidos no Brasil (Anatel).
const DDDS_VALIDOS = new Set([
  11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 24, 27, 28, 31, 32, 33, 34, 35,
  37, 38, 41, 42, 43, 44, 45, 46, 47, 48, 49, 51, 53, 54, 55, 61, 62, 63, 64,
  65, 66, 67, 68, 69, 71, 73, 74, 75, 77, 79, 81, 82, 83, 84, 85, 86, 87, 88,
  89, 91, 92, 93, 94, 95, 96, 97, 98, 99,
]);

/**
 * Mantém só os dígitos nacionais. Aceita colagem de outros aplicativos:
 * "+55 (11) 98765-4321", "55 11 98765 4321", "011 98765-4321".
 */
export function normalizarTelefone(valor: string): string {
  let digitos = (valor ?? "").replace(/\D/g, "");

  // Prefixo de discagem nacional (0) antes do DDD.
  if (digitos.length === 11 || digitos.length === 12) {
    if (digitos.startsWith("0")) {
      digitos = digitos.slice(1);
    }
  }

  // Código do país informado.
  if (
    (digitos.length === 12 || digitos.length === 13) &&
    digitos.startsWith("55")
  ) {
    digitos = digitos.slice(2);
  }

  return digitos;
}

export type ResultadoValidacaoTelefone =
  | { valido: true; telefone: string }
  | { valido: false; mensagem: string };

export function validarTelefone(valor: string): ResultadoValidacaoTelefone {
  const telefone = normalizarTelefone(valor);

  if (!telefone) {
    return { valido: false, mensagem: "Informe seu telefone ou WhatsApp." };
  }

  if (telefone.length !== 10 && telefone.length !== 11) {
    return {
      valido: false,
      mensagem: "Informe o telefone com DDD. Ex.: (11) 98765-4321.",
    };
  }

  if (!DDDS_VALIDOS.has(Number(telefone.slice(0, 2)))) {
    return { valido: false, mensagem: "DDD inválido. Confira o número." };
  }

  const numero = telefone.slice(2);

  // Celular: 9 dígitos começando com 9. Fixo: 8 dígitos começando de 2 a 5.
  if (numero.length === 9 && !numero.startsWith("9")) {
    return { valido: false, mensagem: "Telefone inválido. Confira o número." };
  }

  if (numero.length === 8 && !/^[2-5]/.test(numero)) {
    return { valido: false, mensagem: "Telefone inválido. Confira o número." };
  }

  if (/^(\d)\1+$/.test(numero)) {
    return { valido: false, mensagem: "Telefone inválido. Confira o número." };
  }

  return { valido: true, telefone };
}

/** Máscara progressiva: (11) 98765-4321 ou (11) 3456-7890. */
export function formatarTelefone(valor: string): string {
  const digitos = normalizarTelefoneParaMascara(valor);

  if (digitos.length === 0) {
    return "";
  }

  if (digitos.length <= 2) {
    return `(${digitos}`;
  }

  const ddd = digitos.slice(0, 2);
  const numero = digitos.slice(2);

  if (numero.length <= 4) {
    return `(${ddd}) ${numero}`;
  }

  if (digitos.length <= 10) {
    return `(${ddd}) ${numero.slice(0, 4)}-${numero.slice(4)}`;
  }

  return `(${ddd}) ${numero.slice(0, 5)}-${numero.slice(5, 9)}`;
}

function normalizarTelefoneParaMascara(valor: string): string {
  const digitos = (valor ?? "").replace(/\D/g, "");

  // Ao colar com +55, remove o código do país para a máscara nacional.
  if (digitos.length > 11 && digitos.startsWith("55")) {
    return digitos.slice(2, 13);
  }

  return digitos.slice(0, 11);
}

/** E.164 a partir dos dígitos nacionais já validados. */
export function telefoneParaE164(telefoneNacional: string): string {
  return `+55${normalizarTelefone(telefoneNacional)}`;
}

/** Exibição mascarada para a equipe ou confirmações: (11) *****-4321 */
export function mascararTelefone(telefone: string | null | undefined): string {
  const digitos = normalizarTelefone(telefone ?? "");

  if (digitos.length < 10) {
    return "";
  }

  return `(${digitos.slice(0, 2)}) *****-${digitos.slice(-4)}`;
}
