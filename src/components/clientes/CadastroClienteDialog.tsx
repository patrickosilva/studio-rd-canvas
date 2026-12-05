import { useEffect, useState, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, UserPlus } from "lucide-react";

import { CampoCpf } from "@/components/clientes/CampoCpf";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  listarOrigensAquisicaoAtivas,
  operacionalCadastrarCliente,
} from "@/lib/api/clientes.functions";
import { validarCpf } from "@/lib/cpf";

export type ClienteCadastrado = {
  id: string;
  nome: string;
  email: string | null;
  telefone: string | null;
  cpfMascarado: string | null;
  cadastroIncompleto: boolean;
};

const campoClasse =
  "mt-1 h-11 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none transition focus:border-gold";
const rotuloClasse = "text-xs uppercase tracking-widest text-muted-foreground";

/**
 * Cadastro de cliente pela equipe (administrador ou barbeiro).
 * Mesmo cadastro de clientes do sistema; a conta nasce sem senha e o cliente
 * ativa o acesso sozinho, comprovando a posse do e-mail.
 */
export function CadastroClienteDialog({
  aberto,
  onAbertoChange,
  onCadastrado,
  onSelecionarExistente,
}: {
  aberto: boolean;
  onAbertoChange: (aberto: boolean) => void;
  onCadastrado: (cliente: ClienteCadastrado) => void;
  onSelecionarExistente?: (cliente: { id: string; nome: string }) => void;
}) {
  const cadastrar = useServerFn(operacionalCadastrarCliente);
  const listarOrigens = useServerFn(listarOrigensAquisicaoAtivas);

  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [telefone, setTelefone] = useState("");
  const [cpf, setCpf] = useState("");
  const [origemId, setOrigemId] = useState("");
  const [origens, setOrigens] = useState<{ id: string; nome: string }[]>([]);
  const [confirmarTelefone, setConfirmarTelefone] = useState(false);
  const [exigeConfirmacaoTelefone, setExigeConfirmacaoTelefone] = useState(false);
  const [existente, setExistente] = useState<{ id: string; nome: string } | null>(null);
  const [erro, setErro] = useState("");
  const [erroCpf, setErroCpf] = useState("");
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (!aberto) {
      return;
    }

    listarOrigens()
      .then(setOrigens)
      .catch(() => setOrigens([]));
  }, [aberto, listarOrigens]);

  function limpar() {
    setNome("");
    setEmail("");
    setTelefone("");
    setCpf("");
    setOrigemId("");
    setConfirmarTelefone(false);
    setExigeConfirmacaoTelefone(false);
    setExistente(null);
    setErro("");
    setErroCpf("");
  }

  async function enviar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErro("");
    setExistente(null);

    const validacao = validarCpf(cpf);

    if (!validacao.valido) {
      setErroCpf(validacao.mensagem);
      return;
    }

    setSalvando(true);

    try {
      const resultado = await cadastrar({
        data: {
          nome,
          email,
          telefone,
          cpf,
          origemAquisicaoId: origemId,
          confirmarTelefoneRepetido: confirmarTelefone,
        },
      });

      if (!resultado.sucesso) {
        if (resultado.campo === "cpf") {
          setErroCpf(resultado.mensagem);
        } else {
          setErro(resultado.mensagem);
        }

        if ("exigeConfirmacaoTelefone" in resultado && resultado.exigeConfirmacaoTelefone) {
          setExigeConfirmacaoTelefone(true);
        }

        if ("clienteExistente" in resultado && resultado.clienteExistente) {
          setExistente(resultado.clienteExistente);
        }

        return;
      }

      onCadastrado(resultado.cliente);
      limpar();
      onAbertoChange(false);
    } catch (error) {
      console.error(error);
      setErro("Não foi possível cadastrar o cliente. Tente novamente.");
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Dialog
      open={aberto}
      onOpenChange={(valor) => {
        if (!valor) {
          limpar();
        }

        onAbertoChange(valor);
      }}
    >
      <DialogContent className="max-h-[92dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-2xl border-border bg-surface sm:max-w-lg">
        <DialogHeader className="text-left">
          <DialogTitle className="flex items-center gap-2 font-display">
            <UserPlus className="h-5 w-5 shrink-0 text-gold" />
            Cadastrar cliente
          </DialogTitle>
          <DialogDescription>
            O cliente recebe acesso próprio depois, usando “Esqueci minha senha” com o e-mail
            informado. A equipe não define nem vê a senha.
          </DialogDescription>
        </DialogHeader>

        <form className="space-y-4" onSubmit={(event) => void enviar(event)} noValidate>
          <div>
            <label htmlFor="cadastro-cliente-nome" className={rotuloClasse}>
              Nome completo
            </label>
            <input
              id="cadastro-cliente-nome"
              value={nome}
              onChange={(event) => setNome(event.target.value)}
              required
              minLength={3}
              maxLength={100}
              autoComplete="off"
              className={campoClasse}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <label htmlFor="cadastro-cliente-email" className={rotuloClasse}>
                E-mail
              </label>
              <input
                id="cadastro-cliente-email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
                autoComplete="off"
                className={campoClasse}
              />
            </div>

            <div className="min-w-0">
              <label htmlFor="cadastro-cliente-telefone" className={rotuloClasse}>
                Telefone (opcional)
              </label>
              <input
                id="cadastro-cliente-telefone"
                type="tel"
                inputMode="tel"
                value={telefone}
                onChange={(event) => {
                  setTelefone(event.target.value);
                  setConfirmarTelefone(false);
                  setExigeConfirmacaoTelefone(false);
                }}
                maxLength={20}
                autoComplete="off"
                className={campoClasse}
              />
            </div>
          </div>

          <CampoCpf
            value={cpf}
            onChange={(valor) => {
              setCpf(valor);
              setErroCpf("");
            }}
            erroExterno={erroCpf}
            className={campoClasse}
            rotuloClassName={rotuloClasse}
          />

          <div>
            <label htmlFor="cadastro-cliente-origem" className={rotuloClasse}>
              Como conheceu a barbearia (opcional)
            </label>
            <select
              id="cadastro-cliente-origem"
              value={origemId}
              onChange={(event) => setOrigemId(event.target.value)}
              className={campoClasse}
            >
              <option value="">Origem desconhecida</option>
              {origens.map((origem) => (
                <option key={origem.id} value={origem.id}>
                  {origem.nome}
                </option>
              ))}
            </select>
          </div>

          {exigeConfirmacaoTelefone && (
            <label className="flex items-start gap-3 rounded-xl border border-gold/30 bg-gold-soft/40 p-3 text-sm">
              <input
                type="checkbox"
                checked={confirmarTelefone}
                onChange={(event) => setConfirmarTelefone(event.target.checked)}
                className="mt-1 h-4 w-4 shrink-0 accent-[var(--gold)]"
              />
              <span>Confirmo que é outra pessoa usando o mesmo telefone.</span>
            </label>
          )}

          {erro && (
            <p role="alert" className="text-sm text-destructive [overflow-wrap:anywhere]">
              {erro}
            </p>
          )}

          {existente && onSelecionarExistente && (
            <Button
              type="button"
              variant="outline"
              className="h-11 w-full rounded-xl"
              onClick={() => {
                onSelecionarExistente(existente);
                limpar();
                onAbertoChange(false);
              }}
            >
              <span className="min-w-0 truncate">Usar o cadastro de {existente.nome}</span>
            </Button>
          )}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              className="h-11 rounded-xl"
              onClick={() => onAbertoChange(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={salvando}
              className="h-11 rounded-xl bg-gold text-gold-foreground hover:bg-gold/90"
            >
              {salvando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Cadastrar cliente
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
