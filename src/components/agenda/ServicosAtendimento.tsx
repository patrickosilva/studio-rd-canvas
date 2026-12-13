import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Plus, Scissors, Trash2 } from "lucide-react";

import {
  Aviso,
  Etiqueta,
  classeBotaoPrimario,
  classeBotaoSecundario,
  classeCampo,
  classeRotulo,
  novaChaveIdempotencia,
} from "@/components/financeiro/ui";
import {
  operacionalAdicionarServicoExtra,
  operacionalListarItensAtendimento,
  operacionalRemoverServicoExtra,
} from "@/lib/api/agendamento.functions";
import { ROTULO_FORMA_PAGAMENTO, formatarMoedaCentavos } from "@/lib/formatacao";

/*
 * Serviços de um atendimento (principal + extras), reutilizado na agenda do
 * barbeiro, no painel do funcionário, na agenda administrativa e em Ajustes.
 * Todas as regras (permissão, status, janela, preço, conflitos) são do
 * servidor; a tela apenas exibe o que ele permite.
 */

type Dados = Extract<
  Awaited<ReturnType<typeof operacionalListarItensAtendimento>>,
  { sucesso: true }
>;
type Item = Dados["itens"][number];

const FORMAS_EXTRA = [
  "PIX",
  "DINHEIRO",
  "CARTAO_DEBITO",
  "CARTAO_CREDITO",
  "CORTESIA",
  "OUTRO",
] as const;

const ROTULO_TRATAMENTO: Record<string, string> = {
  SEM_VALOR: "sem valor recebido",
  DEVOLVIDO_AO_CLIENTE: "valor devolvido ao cliente",
  NAO_RECEBIDO: "valor não recebido",
};

export function ServicosAtendimento({
  agendamentoId,
  onAlterado,
  compacto = false,
}: {
  agendamentoId: string;
  /** Chamado após incluir/remover (para recarregar a lista da tela). */
  onAlterado?: () => void;
  compacto?: boolean;
}) {
  const listar = useServerFn(operacionalListarItensAtendimento);
  const [dados, setDados] = useState<Dados | null>(null);
  const [erro, setErro] = useState("");
  const [feedback, setFeedback] = useState<{ sucesso: boolean; mensagem: string } | null>(null);
  const [incluindo, setIncluindo] = useState(false);
  const [removendo, setRemovendo] = useState<Item | null>(null);

  const carregar = useCallback(async () => {
    setErro("");
    try {
      const r = await listar({ data: { agendamentoId } });
      if (!r.sucesso) {
        setErro(r.mensagem);
        setDados(null);
        return;
      }
      setDados(r);
    } catch (error) {
      console.error(error);
      setErro("Não foi possível carregar os serviços do atendimento.");
    }
  }, [listar, agendamentoId]);

  useEffect(() => {
    setDados(null);
    setFeedback(null);
    setIncluindo(false);
    setRemovendo(null);
    void carregar();
  }, [carregar]);

  async function aposAlterar(resultado: { sucesso: boolean; mensagem: string }) {
    setFeedback(resultado);
    if (resultado.sucesso) {
      setIncluindo(false);
      setRemovendo(null);
      await carregar();
      onAlterado?.();
    }
  }

  if (erro) return <Aviso tipo="erro">{erro}</Aviso>;

  if (!dados) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Carregando serviços...
      </p>
    );
  }

  const concluido = dados.status === "CONCLUIDO";

  return (
    <section
      className="space-y-3 rounded-xl border border-border p-3 sm:p-4"
      aria-label="Serviços do atendimento"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="flex items-center gap-2 text-sm font-medium">
          <Scissors className="h-4 w-4 text-gold" /> Serviços do atendimento
          <span className="text-xs font-normal text-muted-foreground">
            ({dados.totais.quantidadeServicos} serviço
            {dados.totais.quantidadeServicos === 1 ? "" : "s"} · 1 visita)
          </span>
        </h4>
        {dados.inclusao.permitido && !incluindo && (
          <button
            type="button"
            className={classeBotaoSecundario}
            onClick={() => {
              setIncluindo(true);
              setRemovendo(null);
              setFeedback(null);
            }}
          >
            <Plus className="mr-1 h-4 w-4" /> Adicionar serviço
          </button>
        )}
      </div>

      {feedback && <Aviso tipo={feedback.sucesso ? "sucesso" : "erro"}>{feedback.mensagem}</Aviso>}

      <ul className="divide-y divide-border rounded-lg border border-border text-sm">
        {dados.itens.map((item, indice) => (
          <li
            key={item.id ?? `principal-${indice}`}
            className="flex flex-col gap-1 px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
          >
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {item.nomeServico}{" "}
              <span className="inline-flex flex-wrap gap-1 align-middle">
                <Etiqueta>{item.origem === "AGENDADO" ? "Agendado" : "Extra"}</Etiqueta>
                {item.cobertoAssinatura && <Etiqueta tom="verde">Coberto pela assinatura</Etiqueta>}
                {item.incluidoAposConclusao && (
                  <Etiqueta tom="ouro">Incluído após a conclusão</Etiqueta>
                )}
              </span>
              {!compacto && (
                <span className="block text-xs text-muted-foreground">
                  {item.duracaoMinutos} min
                  {item.minutosAgendaAdicionados > 0
                    ? ` · reserva estendida em ${item.minutosAgendaAdicionados} min`
                    : ""}
                  {item.formaPagamento
                    ? ` · ${ROTULO_FORMA_PAGAMENTO[item.formaPagamento] ?? item.formaPagamento}`
                    : ""}
                  {item.motivoInclusao ? ` · ${item.motivoInclusao}` : ""}
                </span>
              )}
            </span>
            <span className="flex shrink-0 items-center gap-2 tabular-nums">
              {item.descontoCentavos > 0 && (
                <span className="text-xs text-muted-foreground line-through">
                  {formatarMoedaCentavos(item.precoUnitarioCentavos * item.quantidade)}
                </span>
              )}
              <strong>
                {item.cobertoAssinatura
                  ? formatarMoedaCentavos(0)
                  : formatarMoedaCentavos(item.valorFinalCentavos)}
              </strong>
              {item.origem === "EXTRA" && item.id && dados.remocao.permitido && (
                <button
                  type="button"
                  aria-label={`Remover ${item.nomeServico}`}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-border text-muted-foreground hover:text-destructive"
                  onClick={() => {
                    setRemovendo(item);
                    setIncluindo(false);
                    setFeedback(null);
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
        <div>
          <dt className="text-muted-foreground">Total previsto</dt>
          <dd className="tabular-nums">{formatarMoedaCentavos(dados.totais.previstoCentavos)}</dd>
        </div>
        {dados.totais.extrasCentavos > 0 && (
          <div>
            <dt className="text-muted-foreground">Extras</dt>
            <dd className="tabular-nums">{formatarMoedaCentavos(dados.totais.extrasCentavos)}</dd>
          </div>
        )}
        {dados.totais.recebidoCentavos !== null && (
          <div>
            <dt className="text-muted-foreground">Recebido</dt>
            <dd className="tabular-nums">{formatarMoedaCentavos(dados.totais.recebidoCentavos)}</dd>
          </div>
        )}
        <div>
          <dt className="text-muted-foreground">Duração dos serviços</dt>
          <dd className="tabular-nums">{dados.totais.duracaoMinutos} min</dd>
        </div>
      </dl>

      {!dados.inclusao.permitido && !concluido && (
        <p className="text-xs text-muted-foreground">{dados.inclusao.motivo}</p>
      )}

      {incluindo && (
        <FormularioInclusao
          agendamentoId={agendamentoId}
          servicos={dados.servicos}
          posConclusao={concluido}
          assinatura={dados.assinatura}
          onCancelar={() => setIncluindo(false)}
          onConcluir={aposAlterar}
        />
      )}

      {removendo && removendo.id && (
        <FormularioRemocao
          agendamentoId={agendamentoId}
          item={removendo as Item & { id: string }}
          posConclusao={concluido}
          onCancelar={() => setRemovendo(null)}
          onConcluir={aposAlterar}
        />
      )}

      {dados.removidos.length > 0 && (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer">
            Serviços removidos ({dados.removidos.length})
          </summary>
          <ul className="mt-2 space-y-1">
            {dados.removidos.map((r) => (
              <li key={r.id} className="[overflow-wrap:anywhere]">
                {r.nomeServico} · {formatarMoedaCentavos(r.valorFinalCentavos)} ·{" "}
                {ROTULO_TRATAMENTO[r.tratamentoRemocao ?? "SEM_VALOR"]}
                {r.motivoRemocao ? ` · ${r.motivoRemocao}` : ""}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function FormularioInclusao({
  agendamentoId,
  servicos,
  posConclusao,
  assinatura,
  onCancelar,
  onConcluir,
}: {
  agendamentoId: string;
  servicos: Dados["servicos"];
  posConclusao: boolean;
  assinatura: boolean;
  onCancelar: () => void;
  onConcluir: (r: { sucesso: boolean; mensagem: string }) => Promise<void>;
}) {
  const adicionar = useServerFn(operacionalAdicionarServicoExtra);
  const [servicoId, setServicoId] = useState("");
  const [estender, setEstender] = useState(true);
  const [motivo, setMotivo] = useState("");
  const [forma, setForma] = useState<(typeof FORMAS_EXTRA)[number] | "">("");
  const [conflito, setConflito] = useState<string | null>(null);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  // Mesma chave em repetições do mesmo envio (clique duplo / nova tentativa).
  const chave = useRef(novaChaveIdempotencia());
  const servico = servicos.find((s) => s.id === servicoId);

  async function enviar(estenderAgenda: boolean) {
    if (enviando) return;
    setErro("");
    if (!servicoId) {
      setErro("Escolha o serviço.");
      return;
    }
    if (posConclusao && (motivo.trim().length < 3 || !forma)) {
      setErro("Informe o motivo e a forma de pagamento do serviço.");
      return;
    }

    setEnviando(true);
    try {
      const r = await adicionar({
        data: {
          agendamentoId,
          servicoId,
          chaveIdempotencia: chave.current,
          estenderAgenda: posConclusao ? false : estenderAgenda,
          motivo,
          formaPagamento: posConclusao && forma ? forma : undefined,
        },
      });
      if (!r.sucesso && r.conflito) {
        setConflito(r.conflito);
        return;
      }
      if (!r.sucesso) {
        setErro(r.mensagem);
        return;
      }
      await onConcluir(r);
    } catch (error) {
      console.error(error);
      setErro("Não foi possível incluir o serviço. Tente novamente.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="space-y-3 rounded-lg border border-gold/30 bg-gold-soft/20 p-3 text-sm">
      <label className="block space-y-1.5">
        <span className={classeRotulo}>Serviço</span>
        <select
          value={servicoId}
          onChange={(e) => {
            setServicoId(e.target.value);
            setConflito(null);
            chave.current = novaChaveIdempotencia();
          }}
          className={classeCampo}
        >
          <option value="">Escolha o serviço</option>
          {servicos.map((s) => (
            <option key={s.id} value={s.id}>
              {s.nome} · {formatarMoedaCentavos(s.precoCentavos)} · {s.duracaoMinutos} min
            </option>
          ))}
        </select>
      </label>

      <p className="text-xs text-muted-foreground">
        Preço do catálogo, executado pelo mesmo profissional.
        {assinatura
          ? " A assinatura cobre apenas o serviço agendado; o extra é cobrado à parte."
          : ""}
      </p>

      {posConclusao ? (
        <>
          <Aviso tipo="atencao">
            Atendimento já concluído: o serviço entra como ajuste, com pagamento complementar. O
            pagamento original é preservado e só o novo serviço gera comissão.
          </Aviso>
          <label className="block space-y-1.5">
            <span className={classeRotulo}>Forma de pagamento do serviço</span>
            <select
              value={forma}
              onChange={(e) => setForma(e.target.value as typeof forma)}
              className={classeCampo}
            >
              <option value="">Escolha</option>
              {FORMAS_EXTRA.map((f) => (
                <option key={f} value={f}>
                  {ROTULO_FORMA_PAGAMENTO[f] ?? f}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1.5">
            <span className={classeRotulo}>Motivo da inclusão</span>
            <textarea
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              maxLength={500}
              rows={2}
              className={classeCampo}
            />
          </label>
        </>
      ) : (
        <>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={estender}
              onChange={(e) => {
                setEstender(e.target.checked);
                setConflito(null);
              }}
              className="mt-1 accent-[var(--gold)]"
            />
            <span>
              Estender a reserva{servico ? ` em ${servico.duracaoMinutos} min` : ""} (verifica
              conflitos, bloqueios e expediente)
            </span>
          </label>
          <label className="block space-y-1.5">
            <span className={classeRotulo}>Observação (opcional)</span>
            <input
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              maxLength={500}
              className={classeCampo}
            />
          </label>
        </>
      )}

      {conflito && (
        <Aviso tipo="atencao">
          <span className="block">{conflito} Nada foi gravado.</span>
          <span className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              className={classeBotaoPrimario}
              disabled={enviando}
              onClick={() => void enviar(false)}
            >
              Registrar sem estender a reserva
            </button>
            <button
              type="button"
              className={classeBotaoSecundario}
              onClick={() => setConflito(null)}
            >
              Voltar
            </button>
          </span>
        </Aviso>
      )}

      {erro && <Aviso tipo="erro">{erro}</Aviso>}

      {!conflito && (
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            className={classeBotaoSecundario}
            onClick={onCancelar}
            disabled={enviando}
          >
            Cancelar
          </button>
          <button
            type="button"
            className={classeBotaoPrimario}
            disabled={enviando}
            onClick={() => void enviar(estender)}
          >
            {enviando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Incluir serviço
          </button>
        </div>
      )}
    </div>
  );
}

function FormularioRemocao({
  agendamentoId,
  item,
  posConclusao,
  onCancelar,
  onConcluir,
}: {
  agendamentoId: string;
  item: Item & { id: string };
  posConclusao: boolean;
  onCancelar: () => void;
  onConcluir: (r: { sucesso: boolean; mensagem: string }) => Promise<void>;
}) {
  const remover = useServerFn(operacionalRemoverServicoExtra);
  const [motivo, setMotivo] = useState("");
  const [tratamento, setTratamento] = useState<"" | "DEVOLVIDO_AO_CLIENTE" | "NAO_RECEBIDO">("");
  const [reduzirAgenda, setReduzirAgenda] = useState(true);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const recebido = posConclusao ? (item.valorRecebidoCentavos ?? 0) : 0;

  async function enviar() {
    if (enviando) return;
    setErro("");
    if (posConclusao && motivo.trim().length < 3) {
      setErro("Informe o motivo da remoção.");
      return;
    }
    if (recebido > 0 && !tratamento) {
      setErro("Informe o que aconteceu com o valor recebido.");
      return;
    }
    if (
      tratamento === "DEVOLVIDO_AO_CLIENTE" &&
      !window.confirm(
        `Confirma que ${formatarMoedaCentavos(recebido)} foram devolvidos ao cliente?`,
      )
    ) {
      return;
    }

    setEnviando(true);
    try {
      const r = await remover({
        data: {
          agendamentoId,
          itemId: item.id,
          motivo,
          tratamento: tratamento || undefined,
          reduzirAgenda,
        },
      });
      if (!r.sucesso) {
        setErro(r.mensagem);
        return;
      }
      await onConcluir(r);
    } catch (error) {
      console.error(error);
      setErro("Não foi possível remover o serviço. Tente novamente.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="space-y-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm">
      <p>
        Remover <strong>{item.nomeServico}</strong> deste atendimento?
        {posConclusao &&
          " O atendimento já foi concluído: a comissão deste serviço será estornada (valores já pagos ficam a compensar)."}
      </p>

      {!posConclusao && item.minutosAgendaAdicionados > 0 && (
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            checked={reduzirAgenda}
            onChange={(e) => setReduzirAgenda(e.target.checked)}
            className="mt-1 accent-[var(--gold)]"
          />
          <span>
            Devolver à agenda os {item.minutosAgendaAdicionados} min acrescentados por este serviço
          </span>
        </label>
      )}

      {recebido > 0 && (
        <fieldset className="space-y-2">
          <legend className={classeRotulo}>
            Valor registrado: {formatarMoedaCentavos(recebido)}
          </legend>
          <label className="flex items-start gap-2">
            <input
              type="radio"
              name={`tratamento-${item.id}`}
              checked={tratamento === "NAO_RECEBIDO"}
              onChange={() => setTratamento("NAO_RECEBIDO")}
              className="mt-1 accent-[var(--gold)]"
            />
            <span>Não chegou a ser recebido (correção do registro)</span>
          </label>
          <label className="flex items-start gap-2">
            <input
              type="radio"
              name={`tratamento-${item.id}`}
              checked={tratamento === "DEVOLVIDO_AO_CLIENTE"}
              onChange={() => setTratamento("DEVOLVIDO_AO_CLIENTE")}
              className="mt-1 accent-[var(--gold)]"
            />
            <span>Foi devolvido ao cliente (reembolso já realizado)</span>
          </label>
        </fieldset>
      )}

      <label className="block space-y-1.5">
        <span className={classeRotulo}>Motivo{posConclusao ? "" : " (opcional)"}</span>
        <input
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          maxLength={500}
          className={classeCampo}
        />
      </label>

      {erro && <Aviso tipo="erro">{erro}</Aviso>}

      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          className={classeBotaoSecundario}
          onClick={onCancelar}
          disabled={enviando}
        >
          Cancelar
        </button>
        <button
          type="button"
          className={classeBotaoPrimario}
          disabled={enviando}
          onClick={() => void enviar()}
        >
          {enviando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Remover serviço
        </button>
      </div>
    </div>
  );
}
