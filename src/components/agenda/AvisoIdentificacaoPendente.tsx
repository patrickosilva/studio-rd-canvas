import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Globe, ShieldAlert } from "lucide-react";

import { operacionalConfirmarIdentificacaoAgendamento } from "@/lib/api/agendamento.functions";
import { formatarTelefone } from "@/lib/telefone";

const DESCRICAO_MOTIVO: Record<string, string> = {
  TELEFONE_DIVERGENTE:
    "O CPF informado já existe no cadastro, mas com outro telefone. O cadastro não foi alterado.",
  POSSIVEL_DUPLICIDADE:
    "O telefone informado é igual ao de um cliente antigo sem CPF. Pode ser a mesma pessoa (cadastro duplicado) ou um familiar.",
};

/**
 * Aviso para a equipe sobre agendamentos feitos pelo site sem login.
 * - Sempre informa a origem (sem login = dados não verificados).
 * - Com pendência: mostra os dados informados e permite confirmar a
 *   identidade após conferência presencial. Até lá, o backend impede o uso
 *   da assinatura neste atendimento.
 */
export function AvisoIdentificacaoPendente({
  agendamentoId,
  origem,
  identificacaoPendente,
  motivo,
  nomeInformado,
  telefoneInformado,
}: {
  agendamentoId: string;
  origem: string | null;
  identificacaoPendente: boolean;
  motivo: string | null;
  nomeInformado: string | null;
  telefoneInformado: string | null;
}) {
  const confirmar = useServerFn(operacionalConfirmarIdentificacaoAgendamento);
  const [confirmado, setConfirmado] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [mensagem, setMensagem] = useState("");

  if (origem !== "VISITANTE") {
    return null;
  }

  if (!identificacaoPendente || confirmado) {
    return (
      <p className="flex items-start gap-2 rounded-xl border border-border bg-background/40 p-3 text-xs text-muted-foreground">
        <Globe className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gold" />
        <span className="min-w-0">
          Agendado pelo site, sem login. Nome, CPF e telefone foram informados pelo
          cliente e não comprovam identidade: confira antes de usar assinatura ou
          benefícios.
          {mensagem && <span className="mt-1 block text-gold">{mensagem}</span>}
        </span>
      </p>
    );
  }

  async function handleConfirmar() {
    setSalvando(true);
    setMensagem("");

    try {
      const resultado = await confirmar({ data: { agendamentoId } });

      setMensagem(resultado.mensagem);

      if (resultado.sucesso) {
        setConfirmado(true);
      }
    } catch (error) {
      console.error(error);
      setMensagem("Não foi possível confirmar agora.");
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div
      role="status"
      className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm"
    >
      <p className="flex items-center gap-2 font-semibold text-amber-300">
        <ShieldAlert className="h-4 w-4 shrink-0" />
        Identificação pendente (agendamento online)
      </p>

      <p className="text-xs leading-5">
        {(motivo && DESCRICAO_MOTIVO[motivo]) ??
          "Os dados informados não conferem com o cadastro."}
      </p>

      {(nomeInformado || telefoneInformado) && (
        <p className="text-xs leading-5 text-muted-foreground [overflow-wrap:anywhere]">
          Informado no site: {nomeInformado}
          {telefoneInformado ? ` · ${formatarTelefone(telefoneInformado)}` : ""}
        </p>
      )}

      <p className="text-xs leading-5 text-muted-foreground">
        Confira um documento no atendimento. Assinatura e benefícios só podem ser
        usados depois da confirmação.
      </p>

      <button
        type="button"
        onClick={() => void handleConfirmar()}
        disabled={salvando}
        className="inline-flex h-9 items-center justify-center rounded-full border border-amber-500/50 px-4 text-xs font-medium transition hover:bg-amber-500/10 disabled:opacity-60"
      >
        {salvando ? "Confirmando..." : "Confirmei a identidade"}
      </button>

      {mensagem && <p className="text-xs">{mensagem}</p>}
    </div>
  );
}
