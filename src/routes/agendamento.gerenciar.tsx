import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { CalendarDays, Clock, Loader2, Scissors, UserRound } from "lucide-react";

import { Navbar } from "@/components/site/Navbar";
import { WHATSAPP_LINK } from "@/components/site/WhatsAppButton";
import {
  cancelarAgendamentoPeloLink,
  obterAgendamentoPeloLink,
} from "@/lib/api/agendamento-publico.functions";

/*
 * Gestão de um agendamento feito sem conta.
 *
 * O token fica no fragmento da URL (#...), que o navegador não envia ao
 * servidor nem em cabeçalhos Referer. Ele dá acesso apenas a ESTE
 * agendamento (sem dados pessoais) e expira no horário do atendimento.
 */
export const Route = createFileRoute("/agendamento/gerenciar")({
  head: () => ({
    meta: [
      { title: "Meu agendamento — Studio RD" },
      { name: "robots", content: "noindex" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: GerenciarAgendamentoPage,
});

type AgendamentoGestao = {
  servicoNome: string;
  profissionalNome: string;
  inicio: string;
  fim: string;
  status: string;
  valorCentavos: number;
  podeCancelar: boolean;
};

const TIMEZONE = "America/Sao_Paulo";

const ROTULO_STATUS: Record<string, string> = {
  SOLICITADO: "Aguardando confirmação da equipe",
  CONFIRMADO: "Confirmado",
  RECUSADO: "Não confirmado pela barbearia",
  CANCELADO_CLIENTE: "Cancelado por você",
  CANCELADO_FUNCIONARIO: "Cancelado pela barbearia",
  CONCLUIDO: "Concluído",
  FALTOU: "Não compareceu",
};

function formatarData(valor: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    timeZone: TIMEZONE,
  }).format(new Date(valor));
}

function formatarHora(valor: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: TIMEZONE,
  }).format(new Date(valor));
}

function formatarMoeda(centavos: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
    centavos / 100,
  );
}

function GerenciarAgendamentoPage() {
  const obter = useServerFn(obterAgendamentoPeloLink);
  const cancelar = useServerFn(cancelarAgendamentoPeloLink);

  const [token, setToken] = useState("");
  const [agendamento, setAgendamento] = useState<AgendamentoGestao | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [confirmandoCancelamento, setConfirmandoCancelamento] = useState(false);
  const [cancelando, setCancelando] = useState(false);

  async function carregar(tokenAtual: string) {
    setCarregando(true);
    setErro("");

    try {
      const resultado = await obter({ data: { token: tokenAtual } });

      if (!resultado.sucesso) {
        setAgendamento(null);
        setErro(resultado.mensagem);
        return;
      }

      setAgendamento(resultado.agendamento);
    } catch (error) {
      console.error(error);
      setErro("Não foi possível carregar o agendamento agora. Tente novamente.");
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    const tokenUrl = window.location.hash.replace(/^#/, "").trim();

    setToken(tokenUrl);

    if (!tokenUrl) {
      setCarregando(false);
      setErro("Link inválido ou incompleto. Abra o link exatamente como foi salvo.");
      return;
    }

    void carregar(tokenUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleCancelar() {
    setCancelando(true);
    setErro("");
    setMensagem("");

    try {
      const resultado = await cancelar({ data: { token } });

      if (!resultado.sucesso) {
        setErro(resultado.mensagem);
        return;
      }

      setMensagem(resultado.mensagem);
      setConfirmandoCancelamento(false);
      await carregar(token);
    } catch (error) {
      console.error(error);
      setErro("Não foi possível cancelar agora. Tente novamente.");
    } finally {
      setCancelando(false);
    }
  }

  return (
    <div className="landing-page min-h-screen bg-background text-foreground">
      <Navbar />

      <main className="mx-auto w-full max-w-xl px-4 pb-24 pt-24 sm:px-6 lg:pt-28">
        <h1 className="font-display-landing text-3xl leading-tight">Meu agendamento</h1>

        {carregando ? (
          <p role="status" className="mt-6 flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Carregando...
          </p>
        ) : !agendamento ? (
          <div role="alert" className="mt-6 rounded-2xl border border-border bg-surface p-5 text-sm">
            <p>{erro}</p>
            <p className="mt-3 text-muted-foreground">
              Você pode{" "}
              <Link to="/agendar" className="text-gold underline-offset-4 hover:underline">
                fazer um novo agendamento
              </Link>{" "}
              ou falar com a barbearia pelo{" "}
              <a href={WHATSAPP_LINK} target="_blank" rel="noreferrer" className="text-gold">
                WhatsApp
              </a>
              .
            </p>
          </div>
        ) : (
          <section className="mt-6 rounded-2xl border border-border bg-surface p-5 sm:p-6">
            <p className="inline-flex rounded-full bg-gold-soft px-3 py-1 text-xs text-gold">
              {ROTULO_STATUS[agendamento.status] ?? agendamento.status}
            </p>

            <ul className="mt-5 grid gap-3 text-sm">
              <li className="flex min-w-0 items-center gap-3">
                <Scissors className="h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {agendamento.servicoNome} · {formatarMoeda(agendamento.valorCentavos)}
                </span>
              </li>
              <li className="flex min-w-0 items-center gap-3">
                <UserRound className="h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{agendamento.profissionalNome}</span>
              </li>
              <li className="flex items-center gap-3">
                <CalendarDays className="h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
                <span className="capitalize">{formatarData(agendamento.inicio)}</span>
              </li>
              <li className="flex items-center gap-3">
                <Clock className="h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
                <span>
                  {formatarHora(agendamento.inicio)} às {formatarHora(agendamento.fim)}
                </span>
              </li>
            </ul>

            {mensagem && (
              <p role="status" className="mt-5 rounded-xl border border-gold/30 bg-gold-soft px-4 py-3 text-sm text-gold">
                {mensagem}
              </p>
            )}

            {erro && (
              <p role="alert" className="mt-5 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                {erro}
              </p>
            )}

            {agendamento.podeCancelar && (
              <div className="mt-6 border-t border-border pt-5">
                {confirmandoCancelamento ? (
                  <div className="space-y-3">
                    <p className="text-sm">Tem certeza? O horário será liberado para outros clientes.</p>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <button
                        type="button"
                        disabled={cancelando}
                        onClick={() => void handleCancelar()}
                        className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-destructive px-5 text-sm text-destructive-foreground transition hover:bg-destructive/90 disabled:opacity-60"
                      >
                        {cancelando && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                        Sim, cancelar agendamento
                      </button>
                      <button
                        type="button"
                        disabled={cancelando}
                        onClick={() => setConfirmandoCancelamento(false)}
                        className="inline-flex h-11 items-center justify-center rounded-full border border-border px-5 text-sm transition hover:bg-surface-elevated"
                      >
                        Manter agendamento
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmandoCancelamento(true)}
                    className="inline-flex h-11 items-center justify-center rounded-full border border-destructive/40 px-5 text-sm text-destructive transition hover:bg-destructive/10"
                  >
                    Cancelar agendamento
                  </button>
                )}
              </div>
            )}

            <p className="mt-6 text-xs text-muted-foreground">
              Para remarcar, cancele e escolha um novo horário em{" "}
              <Link to="/agendar" className="text-gold underline-offset-4 hover:underline">
                Agendar
              </Link>{" "}
              ou fale com a barbearia pelo{" "}
              <a href={WHATSAPP_LINK} target="_blank" rel="noreferrer" className="text-gold">
                WhatsApp
              </a>
              .
            </p>
          </section>
        )}
      </main>
    </div>
  );
}
