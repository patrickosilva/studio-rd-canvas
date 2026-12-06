import { useId, useState } from "react";

import { FINALIDADE_COLETA_CPF, formatarCpf, normalizarCpf, validarCpf } from "@/lib/cpf";

/**
 * Campo de CPF com máscara 000.000.000-00.
 * - Aceita digitação, colagem (com ou sem pontuação) e teclado numérico no
 *   celular (inputMode="numeric").
 * - Valida ao sair do campo; o backend valida novamente (obrigatório).
 * - `name` envia o valor mascarado no FormData; o servidor normaliza.
 */
export function CampoCpf({
  name = "cpf",
  value,
  onChange,
  obrigatorio = true,
  mostrarFinalidade = true,
  rotulo = "CPF",
  erroExterno,
  className = "mt-1 w-full rounded-md border bg-background px-3 py-2",
  rotuloClassName = "text-sm font-medium",
}: {
  name?: string;
  value?: string;
  onChange?: (valor: string) => void;
  obrigatorio?: boolean;
  mostrarFinalidade?: boolean;
  rotulo?: string;
  erroExterno?: string;
  className?: string;
  rotuloClassName?: string;
}) {
  const id = useId();
  const [interno, setInterno] = useState("");
  const [tocado, setTocado] = useState(false);

  const valor = value ?? interno;
  const digitos = normalizarCpf(valor);
  const validacao = validarCpf(valor);

  const erroLocal =
    tocado && (digitos.length > 0 || obrigatorio) && !validacao.valido ? validacao.mensagem : "";
  const erro = erroExterno || erroLocal;

  function alterar(novo: string) {
    const formatado = formatarCpf(novo);

    if (value === undefined) {
      setInterno(formatado);
    }

    onChange?.(formatado);
  }

  return (
    <div className="min-w-0">
      <label htmlFor={id} className={rotuloClassName}>
        {rotulo}
        {obrigatorio ? "" : " (opcional)"}
      </label>

      <input
        id={id}
        name={name}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="000.000.000-00"
        aria-label="CPF no formato 000.000.000-00"
        spellCheck={false}
        maxLength={14}
        required={obrigatorio}
        value={valor}
        onChange={(event) => alterar(event.target.value)}
        onBlur={() => setTocado(true)}
        aria-invalid={Boolean(erro)}
        aria-describedby={`${id}-ajuda`}
        className={`${className} ${erro ? "border-destructive" : ""}`}
      />

      <p className="mt-1 text-xs font-mono tracking-wider text-muted-foreground" aria-hidden="true">Formato: 000.000.000-00</p>
      <div id={`${id}-ajuda`} aria-live="polite">
        {erro ? (
          <p className="mt-1 text-xs text-destructive">{erro}</p>
        ) : mostrarFinalidade ? (
          <p className="mt-1 text-xs leading-5 text-muted-foreground">{FINALIDADE_COLETA_CPF}</p>
        ) : null}
      </div>
    </div>
  );
}
