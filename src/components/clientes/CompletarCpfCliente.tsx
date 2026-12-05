import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, Loader2 } from "lucide-react";

import { CampoCpf } from "@/components/clientes/CampoCpf";
import { Button } from "@/components/ui/button";
import { operacionalAtualizarCadastroCliente } from "@/lib/api/clientes.functions";
import { mascararCpf, normalizarCpf, validarCpf } from "@/lib/cpf";

/**
 * Aviso de cadastro incompleto (cliente antigo sem CPF) com preenchimento
 * pela equipe, no próprio fluxo de atendimento/agendamento.
 */
export function CompletarCpfCliente({
  clienteId,
  clienteNome,
  onConcluido,
}: {
  clienteId: string;
  clienteNome: string;
  onConcluido: (cpfMascarado: string) => void;
}) {
  const atualizar = useServerFn(operacionalAtualizarCadastroCliente);
  const [cpf, setCpf] = useState("");
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);

  async function salvar() {
    const validacao = validarCpf(cpf);

    if (!validacao.valido) {
      setErro(validacao.mensagem);
      return;
    }

    setSalvando(true);
    setErro("");

    try {
      const resultado = await atualizar({ data: { clienteId, cpf } });

      if (!resultado.sucesso) {
        setErro(resultado.mensagem);
        return;
      }

      onConcluido(mascararCpf(normalizarCpf(cpf).slice(-4)) ?? "");
      setCpf("");
    } catch (error) {
      console.error(error);
      setErro("Não foi possível salvar o CPF.");
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-gold/30 bg-gold-soft/30 p-3">
      <p className="flex items-start gap-2 text-sm">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-gold" />
        <span className="min-w-0 [overflow-wrap:anywhere]">
          Cadastro incompleto: {clienteNome} ainda não tem CPF. Informe para continuar com novos
          agendamentos.
        </span>
      </p>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1">
          <CampoCpf
            value={cpf}
            onChange={(valor) => {
              setCpf(valor);
              setErro("");
            }}
            erroExterno={erro}
            mostrarFinalidade={false}
            rotulo="CPF do cliente"
            rotuloClassName="sr-only"
            className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none transition focus:border-gold"
          />
        </div>

        <Button
          type="button"
          onClick={() => void salvar()}
          disabled={salvando}
          className="h-11 shrink-0 rounded-xl bg-gold text-gold-foreground hover:bg-gold/90"
        >
          {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Salvar CPF
        </Button>
      </div>
    </div>
  );
}
