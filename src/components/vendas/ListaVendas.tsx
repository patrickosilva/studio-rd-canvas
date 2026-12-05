import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Receipt } from "lucide-react";

import { FiltroPeriodo, periodoRapido, type PeriodoSelecionado } from "@/components/financeiro/FiltroPeriodo";
import { Aviso, EstadoVazio, Etiqueta, Painel, classeBotaoSecundario, classeCampo } from "@/components/financeiro/ui";
import { adminCancelarVenda, operacionalListarVendas } from "@/lib/api/produtos.functions";
import { ROTULO_FORMA_PAGAMENTO, formatarDataHora, formatarMoedaCentavos } from "@/lib/formatacao";

type Vendas = Awaited<ReturnType<typeof operacionalListarVendas>>;

const ROTULO_STATUS: Record<string, string> = { CONCLUIDA: "Concluída", CANCELADA: "Cancelada", ESTORNADA: "Estornada" };

/** Lista de vendas do período. O servidor decide o que cada perfil vê. */
export function ListaVendas({ atualizacao }: { atualizacao: number }) {
  const listar = useServerFn(operacionalListarVendas);
  const cancelar = useServerFn(adminCancelarVenda);
  const [periodo, setPeriodo] = useState<PeriodoSelecionado>(() => periodoRapido("mesAtual"));
  const [vendas, setVendas] = useState<Vendas | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [feedback, setFeedback] = useState<{ sucesso: boolean; mensagem: string } | null>(null);
  const [cancelando, setCancelando] = useState<string | null>(null);
  const [motivo, setMotivo] = useState("");
  const [tipo, setTipo] = useState<"CANCELADA" | "ESTORNADA">("CANCELADA");
  const req = useRef(0);

  const carregar = useCallback(async () => {
    const id = ++req.current;
    setCarregando(true);
    setErro("");
    try {
      const r = await listar({ data: { dataInicial: periodo.dataInicial, dataFinal: periodo.dataFinal } });
      if (id === req.current) setVendas(r);
    } catch (error) {
      console.error(error);
      if (id === req.current) setErro("Não foi possível carregar as vendas.");
    } finally {
      if (id === req.current) setCarregando(false);
    }
  }, [listar, periodo]);

  useEffect(() => {
    void carregar();
  }, [carregar, atualizacao]);

  const total = vendas?.filter((v) => v.status === "CONCLUIDA").reduce((s, v) => s + v.totalCentavos, 0) ?? 0;

  return (
    <div>
      <FiltroPeriodo periodo={periodo} onAlterar={setPeriodo} carregando={carregando} />
      {erro && <div className="mb-4"><Aviso tipo="erro">{erro}</Aviso></div>}
      {feedback && <div className="mb-4"><Aviso tipo={feedback.sucesso ? "sucesso" : "erro"}>{feedback.mensagem}</Aviso></div>}

      <Painel titulo="Vendas do período" icone={Receipt} semPadding descricao={vendas ? `${vendas.length} venda(s) · total concluído ${formatarMoedaCentavos(total)}` : undefined}>
        {!vendas ? (
          <p className="p-6 text-sm text-muted-foreground">Carregando...</p>
        ) : vendas.length === 0 ? (
          <EstadoVazio icone={Receipt} titulo="Nenhuma venda no período" />
        ) : (
          <ul className="divide-y divide-border">
            {vendas.map((v) => (
              <li key={v.id} className="px-4 py-4 sm:px-6">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium">{formatarDataHora(v.vendidoEm)}</span>
                      <Etiqueta tom={v.status === "CONCLUIDA" ? "verde" : "vermelho"}>{ROTULO_STATUS[v.status]}</Etiqueta>
                      <Etiqueta>{ROTULO_FORMA_PAGAMENTO[v.formaPagamento]}</Etiqueta>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">Cliente: {v.cliente?.nome ?? "não identificado"}</p>
                    <ul className="mt-2 space-y-0.5 text-sm">
                      {v.itens.map((i) => (
                        <li key={i.id} className="[overflow-wrap:anywhere]">
                          {i.quantidade}× {i.nomeProduto}{" "}
                          <span className="text-xs text-muted-foreground">
                            · {i.profissional.nome} · {formatarMoedaCentavos(i.totalCentavos)}
                            {i.custoUnitarioCentavos !== null ? ` · custo ${formatarMoedaCentavos(i.custoUnitarioCentavos * i.quantidade)}` : ""}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {v.motivoCancelamento && <p className="mt-1 text-xs text-destructive [overflow-wrap:anywhere]">Motivo: {v.motivoCancelamento}</p>}
                  </div>
                  <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
                    <span className="font-display tabular-nums">{formatarMoedaCentavos(v.totalCentavos)}</span>
                    {v.descontoCentavos > 0 && <span className="text-xs text-muted-foreground">desconto {formatarMoedaCentavos(v.descontoCentavos)}</span>}
                    {v.podeCancelar && cancelando !== v.id && (
                      <button type="button" className={classeBotaoSecundario} onClick={() => { setCancelando(v.id); setMotivo(""); }}>
                        Cancelar / estornar
                      </button>
                    )}
                  </div>
                </div>

                {cancelando === v.id && (
                  <div className="mt-3 grid gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 sm:grid-cols-[10rem_minmax(0,1fr)_auto_auto]">
                    <select aria-label="Tipo" value={tipo} onChange={(e) => setTipo(e.target.value as "CANCELADA")} className={classeCampo}>
                      <option value="CANCELADA">Cancelar (não houve venda)</option>
                      <option value="ESTORNADA">Estornar (valor devolvido)</option>
                    </select>
                    <input aria-label="Motivo" placeholder="Motivo (obrigatório)" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} className={classeCampo} />
                    <button type="button" className={classeBotaoSecundario} onClick={() => setCancelando(null)}>Voltar</button>
                    <button
                      type="button"
                      disabled={motivo.trim().length < 5}
                      className="inline-flex h-11 items-center justify-center rounded-full border border-destructive/50 px-5 text-sm text-destructive disabled:opacity-50"
                      onClick={async () => {
                        if (!window.confirm("Confirmar? As comissões desta venda serão estornadas.")) return;
                        try {
                          const r = await cancelar({ data: { vendaId: v.id, tipo, motivo } });
                          setFeedback(r);
                          if (r.sucesso) {
                            setCancelando(null);
                            await carregar();
                          }
                        } catch (error) {
                          console.error(error);
                          setFeedback({ sucesso: false, mensagem: "Não foi possível cancelar a venda." });
                        }
                      }}
                    >
                      Confirmar
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Painel>
    </div>
  );
}
