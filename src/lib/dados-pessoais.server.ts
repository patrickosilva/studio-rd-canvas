import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
} from "node:crypto";

import { finalDoCpf } from "./cpf";

/*
 * Proteção do CPF armazenado (LGPD: necessidade, finalidade e segurança).
 *
 * - O CPF nunca é gravado em texto puro.
 * - cpfHash (HMAC-SHA256) permite unicidade e busca exata sem revelar o valor.
 * - cpfCriptografado (AES-256-GCM) só é lido quando o valor completo é
 *   necessário (ex.: administrador consultando dados fiscais).
 * - As duas chaves são derivadas (HKDF) de DADOS_PESSOAIS_ENCRYPTION_KEY.
 *
 * ATENÇÃO: a perda ou troca da chave torna os CPFs gravados ilegíveis e
 * quebra a detecção de duplicidade. Guarde a chave com o mesmo cuidado do
 * banco de dados.
 */

const ALGORITMO = "aes-256-gcm";
const VERSAO = "v1";
const CHAVE_DEV = "studio-rd-dados-pessoais-somente-desenvolvimento";

let avisoDevEmitido = false;

function obterChaveMestra(): Buffer {
  const valor = process.env.DADOS_PESSOAIS_ENCRYPTION_KEY?.trim();

  if (valor) {
    const chave = Buffer.from(valor, "base64");

    if (chave.length !== 32) {
      throw new Error(
        "DADOS_PESSOAIS_ENCRYPTION_KEY precisa representar 32 bytes em Base64.",
      );
    }

    return chave;
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("DADOS_PESSOAIS_ENCRYPTION_KEY é obrigatória em produção.");
  }

  if (!avisoDevEmitido) {
    avisoDevEmitido = true;
    console.warn(
      "[DadosPessoais] DADOS_PESSOAIS_ENCRYPTION_KEY ausente. Usando chave exclusiva de desenvolvimento.",
    );
  }

  return Buffer.from(CHAVE_DEV.padEnd(32, "0").slice(0, 32), "utf8");
}

function derivarChave(finalidade: string): Buffer {
  return Buffer.from(
    hkdfSync("sha256", obterChaveMestra(), "studio-rd", `cpf:${finalidade}`, 32),
  );
}

/** Hash determinístico do CPF normalizado (11 dígitos). */
export function hashCpf(cpfNormalizado: string): string {
  return createHmac("sha256", derivarChave("hmac"))
    .update(cpfNormalizado)
    .digest("hex");
}

export function criptografarCpf(cpfNormalizado: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITMO, derivarChave("aes"), iv);
  const conteudo = Buffer.concat([cipher.update(cpfNormalizado, "utf8"), cipher.final()]);

  return [
    VERSAO,
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    conteudo.toString("base64url"),
  ].join(".");
}

export function descriptografarCpf(valor: string): string {
  const [versao, ivRaw, tagRaw, conteudoRaw] = valor.split(".");

  if (versao !== VERSAO || !ivRaw || !tagRaw || !conteudoRaw) {
    throw new Error("CPF criptografado inválido.");
  }

  const decipher = createDecipheriv(
    ALGORITMO,
    derivarChave("aes"),
    Buffer.from(ivRaw, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tagRaw, "base64url"));

  return Buffer.concat([
    decipher.update(Buffer.from(conteudoRaw, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

/** Campos do Usuario para gravar um CPF já validado e normalizado. */
export function camposCpfParaArmazenar(cpfNormalizado: string) {
  return {
    cpfHash: hashCpf(cpfNormalizado),
    cpfCriptografado: criptografarCpf(cpfNormalizado),
    cpfFinal: finalDoCpf(cpfNormalizado),
    cpfAtualizadoEm: new Date(),
  };
}
