import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Mail } from "lucide-react";

import { Button } from "@/components/ui/button";
import { operacionalAtualizarCadastroCliente } from "@/lib/api/clientes.functions";

/**
 * Cliente criado pelo agendamento online sem conta (sem e-mail e sem senha).
 * A equipe pode cadastrar o e-mail DEPOIS de conferir a identidade
 * pessoalmente. O acesso só é ativado quando o cliente usa "Esqueci minha
 * senha" com esse e-mail (comprovando a posse). E-mail existente nunca é
 * trocado por aqui.
 */
export function InformarEmailCliente({
  clienteId,
  onConcluido,
}: {
  clienteId: string;
  onConcluido: () => void;
}) {
  const atualizar = useServerFn(operacionalAtualizarCadastroCliente);
  const [aberto, setAberto] = useState(false);
  const [email, setEmail] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);

  async function salvar() {
    setErro("");
    setMensagem("");

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setErro("Informe um e-mail válido.");
      return;
    }

    setSalvando(true);

    try {
      const resultado = await atualizar({ data: { clienteId, email: email.trim() } });

      if (!resultado.sucesso) {
        setErro(resultado.mensagem);
        return;
      }

      setMensagem(resultado.mensagem);
      setEmail("");
      setAberto(false);
      onConcluido();
    } catch (error) {
      console.error(error);
      setErro("Não foi possível salvar o e-mail.");
    } finally {
      setSalvando(false);
    }
  }

  if (!aberto) {
    return (
      <div className="space-y-1">
        <button
          type="button"
          onClick={() => setAberto(true)}
          className="inline-flex items-center gap-1 text-xs text-gold underline underline-offset-4"
        >
          <Mail className="h-3.5 w-3.5" aria-hidden="true" />
          Cadastrar e-mail para ativar acesso
        </button>
        {mensagem && <p className="text-xs text-gold">{mensagem}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-xl border border-gold/30 bg-gold-soft/30 p-3 text-sm">
      <p className="text-xs leading-5 text-muted-foreground">
        Confira a identidade do cliente antes. Depois de salvar, ele ativa o acesso
        em “Esqueci minha senha” com este e-mail.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          type="email"
          inputMode="email"
          autoComplete="off"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            setErro("");
          }}
          placeholder="email@exemplo.com"
          aria-label="E-mail do cliente"
          className="h-10 min-w-0 flex-1 rounded-xl border border-input bg-background px-3 text-sm outline-none focus:border-gold"
        />
        <Button
          type="button"
          onClick={() => void salvar()}
          disabled={salvando}
          className="h-10 shrink-0 rounded-xl bg-gold text-gold-foreground hover:bg-gold/90"
        >
          {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Salvar e-mail
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => setAberto(false)}
          className="h-10 shrink-0 rounded-xl"
        >
          Cancelar
        </Button>
      </div>
      {erro && <p className="text-xs text-destructive">{erro}</p>}
    </div>
  );
}
