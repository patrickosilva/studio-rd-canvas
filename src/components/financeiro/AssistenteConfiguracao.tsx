import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Check, CheckCircle2, Loader2 } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Aviso, Etiqueta, classeBotaoPrimario, classeBotaoSecundario, classeCampo, classeRotulo } from "@/components/financeiro/ui";
import { RegularizacaoGlobal, type Diagnostico } from "@/components/financeiro/RegularizacaoPendencias";
import { adminConfigurarAssistente, adminObterConfiguracaoFinanceira } from "@/lib/api/comissoes.functions";
import type { SituacaoConfiguracao } from "@/lib/diagnostico-comissoes";
import { formatarBps, percentualTextoParaBps } from "@/lib/financeiro-calculo";
import { formatarMoedaCentavos } from "@/lib/formatacao";

/*
 * Assistente "Configurar comissões e distribuição".
 *
 * Três passos simples (quem fica com o restante, comissões, revisão) e uma
 * única gravação no servidor (tudo ou nada). Não inventa valores: os
 * percentuais e o destino do restante são sempre escolhidos pelo
 * administrador. Só o nome da barbearia vem preenchido, por ser um dado já
 * conhecido do sistema.
 */

type Config = Awaited<ReturnType<typeof adminObterConfiguracaoFinanceira>>;
type TipoItem = "SERVICO" | "PRODUTO";

export const NOME_BARBEARIA = "Studio RD Barber";

const ROTULO_TIPO_BENEFICIARIO: Record<string, string> = {
  BARBEARIA: "Barbearia",
  PROPRIETARIO: "Proprietário",
  ADMINISTRADOR: "Administrador",
  SOCIO: "Sócio",
  OUTRO: "Outro",
};

const PASSOS = ["Quem fica com o restante", "Comissões", "Revisar e salvar"] as const;

function bpsParaTexto(bps: number | null | undefined) {
  return bps === null || bps === undefined ? "" : formatarBps(bps).replace("%", "");
}

export function AssistenteConfiguracao({
  aberto,
  onAbertoChange,
  config,
  situacao,
  diagnostico,
  onSalvo,
  onIrParaDistribuicao,
}: {
  aberto: boolean;
  onAbertoChange: (aberto: boolean) => void;
  config: Config;
  situacao: SituacaoConfiguracao;
  diagnostico: Diagnostico | null;
  onSalvo: () => Promise<void>;
  onIrParaDistribuicao: () => void;
}) {
  const salvar = useServerFn(adminConfigurarAssistente);
  const ativos = config.beneficiarios.filter((b) => b.ativo);
  const existeBarbearia = ativos.some((b) => b.tipo === "BARBEARIA");
  const tiposEditaveis: TipoItem[] = situacao.usaProdutos ? ["SERVICO", "PRODUTO"] : ["SERVICO"];
  const vigente = (tipo: TipoItem) => config.regrasDistribuicao.find((r) => r.tipoItem === tipo) ?? null;

  const [passo, setPasso] = useState(0);
  const [novoNome, setNovoNome] = useState(NOME_BARBEARIA);
  const [novoTipo, setNovoTipo] = useState("BARBEARIA");
  const [restante, setRestante] = useState<Record<TipoItem, string>>({ SERVICO: "", PRODUTO: "" });
  const [textos, setTextos] = useState<Record<string, string>>({});
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const [concluido, setConcluido] = useState<string | null>(null);

  // Ao abrir, recomeça com os valores salvos (nada pré-escolhido além deles).
  useEffect(() => {
    if (!aberto) return;
    setPasso(0);
    setErro("");
    setConcluido(null);
    setNovoNome(existeBarbearia ? "" : NOME_BARBEARIA);
    setNovoTipo(existeBarbearia ? "OUTRO" : "BARBEARIA");
    setRestante({ SERVICO: "", PRODUTO: "" });
    setTextos(
      Object.fromEntries(
        situacao.profissionais.flatMap((p) => [
          [`${p.id}:SERVICO`, bpsParaTexto(p.servicoBps)],
          [`${p.id}:PRODUTO`, bpsParaTexto(p.produtoBps)],
        ]),
      ),
    );
    // Só no momento da abertura: recarregas posteriores não apagam o que foi digitado.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto]);

  const precisaEscolher = (tipo: TipoItem) => !vigente(tipo);
  const usaNovo = tiposEditaveis.some((t) => precisaEscolher(t) && restante[t] === "NOVO");

  // Comissões alteradas em relação ao salvo (inválidas ficam de fora e são apontadas).
  const analiseComissoes = useMemo(() => {
    const alteradas: { profissionalId: string; nome: string; tipoItem: TipoItem; percentualBps: number }[] = [];
    const invalidas: string[] = [];
    const semDefinicao: string[] = [];

    for (const p of situacao.profissionais) {
      for (const tipo of tiposEditaveis) {
        const texto = (textos[`${p.id}:${tipo}`] ?? "").trim();
        const salvo = tipo === "SERVICO" ? p.servicoBps : p.produtoBps;

        if (texto === "") {
          if (salvo === null && (tipo === "SERVICO" ? p.faltaServico : p.faltaProduto)) {
            semDefinicao.push(`${p.nome} (${tipo === "SERVICO" ? "serviços" : "produtos"})`);
          }
          continue;
        }

        const bps = percentualTextoParaBps(texto);

        if (bps === null) {
          invalidas.push(`${p.nome} (${tipo === "SERVICO" ? "serviços" : "produtos"})`);
        } else if (bps !== salvo) {
          alteradas.push({ profissionalId: p.id, nome: p.nome, tipoItem: tipo, percentualBps: bps });
        }
      }
    }

    return { alteradas, invalidas, semDefinicao };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [textos, situacao.profissionais, situacao.usaProdutos]);

  const nomeBeneficiario = (id: string) =>
    id === "NOVO" ? novoNome.trim() || "novo beneficiário" : (ativos.find((b) => b.id === id)?.nome ?? "—");

  const erroPasso0 =
    precisaEscolher("SERVICO") && !restante.SERVICO
      ? "Escolha quem fica com o restante dos serviços."
      : usaNovo && novoNome.trim().length < 2
        ? "Informe o nome do beneficiário a cadastrar."
        : "";

  async function confirmar() {
    setErro("");
    setSalvando(true);
    try {
      const r = await salvar({
        data: {
          novoBeneficiario: usaNovo ? { nome: novoNome.trim(), tipo: novoTipo as "BARBEARIA" } : null,
          restante: Object.fromEntries(
            tiposEditaveis.filter((t) => precisaEscolher(t) && restante[t]).map((t) => [t, restante[t]]),
          ),
          comissoes: analiseComissoes.alteradas.map(({ profissionalId, tipoItem, percentualBps }) => ({
            profissionalId,
            tipoItem,
            percentualBps,
          })),
        },
      });

      if (!r.sucesso) {
        setErro(r.mensagem);
        return;
      }

      await onSalvo();
      setConcluido(r.mensagem);
    } catch (error) {
      console.error(error);
      setErro("Não foi possível salvar agora (falha de comunicação). Nada foi alterado; tente novamente.");
    } finally {
      setSalvando(false);
    }
  }

  const temAlteracao =
    usaNovo || analiseComissoes.alteradas.length > 0 || tiposEditaveis.some((t) => precisaEscolher(t) && restante[t]);
  const p = diagnostico?.pendencias;

  return (
    <Dialog open={aberto} onOpenChange={(v) => !salvando && onAbertoChange(v)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Configurar comissões e distribuição</DialogTitle>
          <DialogDescription>
            Em poucos passos: quem fica com o valor que sobra de cada atendimento e quanto cada
            profissional recebe. Você pode mudar tudo depois.
          </DialogDescription>
        </DialogHeader>

        {!concluido && (
          <ol className="flex flex-wrap gap-2 text-xs" aria-label="Passos">
            {PASSOS.map((nome, i) => (
              <li
                key={nome}
                aria-current={i === passo ? "step" : undefined}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 ${
                  i === passo ? "border-gold bg-gold-soft text-gold" : i < passo ? "border-border text-foreground" : "border-border text-muted-foreground"
                }`}
              >
                {i < passo ? <Check className="h-3 w-3" /> : <span>{i + 1}.</span>} {nome}
              </li>
            ))}
          </ol>
        )}

        {erro && <Aviso tipo="erro">{erro}</Aviso>}

        {concluido ? (
          <div className="space-y-3 text-sm">
            <Aviso tipo="sucesso">
              <span className="inline-flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> {concluido} As próximas
                transações já serão divididas com essas regras.
              </span>
            </Aviso>

            {situacao.completa ? (
              <p className="text-muted-foreground">Não falta nenhuma configuração obrigatória.</p>
            ) : (
              <Aviso tipo="atencao">
                Ainda falta:
                <ul className="mt-1 list-disc pl-5">
                  {situacao.faltando.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </Aviso>
            )}

            {p && p.total > 0 && (
              <div className="rounded-xl border border-border p-3">
                <p>
                  <strong>{p.regularizaveis}</strong> de <strong>{p.total}</strong> transação(ões)
                  pendente(s) já podem ser regularizadas
                  {p.regularizaveis > 0 ? ` (${formatarMoedaCentavos(p.valorRegularizavelCentavos)})` : ""}.
                </p>
                {p.regularizaveis > 0 && (
                  <div className="mt-3">
                    <RegularizacaoGlobal rotulo="Regularizar agora" onConcluir={() => void onSalvo()} />
                  </div>
                )}
              </div>
            )}
          </div>
        ) : passo === 0 ? (
          <div className="space-y-5 text-sm">
            <p className="text-muted-foreground">
              Depois da comissão do profissional, o valor que sobra de cada transação vai para quem
              você escolher aqui. Normalmente é a própria barbearia (fica no caixa, não entra em
              repasses).
            </p>

            {tiposEditaveis.map((tipo) => {
              const regra = vigente(tipo);
              const rotulo = tipo === "SERVICO" ? "serviços" : "produtos";

              if (regra) {
                return (
                  <div key={tipo} className="rounded-xl border border-border p-3">
                    <p className={classeRotulo}>Restante dos {rotulo}</p>
                    <p className="mt-1">
                      Já configurado: vai para <strong>{regra.beneficiarioRestante.nome}</strong>
                      {regra.parcelas.length > 0 ? `, com ${regra.parcelas.length} parcela(s) fixa(s)` : ""}.
                    </p>
                    <button type="button" onClick={onIrParaDistribuicao} className="mt-1 text-xs text-gold underline underline-offset-2">
                      Alterar na aba Distribuição
                    </button>
                  </div>
                );
              }

              const opcional = tipo === "PRODUTO" && situacao.distribuicao.PRODUTO !== "FALTA";

              return (
                <fieldset key={tipo} className="rounded-xl border border-border p-3">
                  <legend className={`${classeRotulo} px-1`}>
                    Restante dos {rotulo}
                    {opcional ? " (opcional: só se vender produtos)" : ""}
                  </legend>
                  <div className="mt-1 space-y-2">
                    {ativos.map((b) => (
                      <label key={b.id} className="flex min-h-11 items-center gap-2 rounded-lg px-2 hover:bg-surface-elevated">
                        <input
                          type="radio"
                          name={`restante-${tipo}`}
                          checked={restante[tipo] === b.id}
                          onChange={() => setRestante((r) => ({ ...r, [tipo]: b.id }))}
                          className="accent-[var(--gold)]"
                        />
                        <span>
                          {b.nome} <span className="text-xs text-muted-foreground">({ROTULO_TIPO_BENEFICIARIO[b.tipo]})</span>
                        </span>
                      </label>
                    ))}
                    <label className="flex min-h-11 items-center gap-2 rounded-lg px-2 hover:bg-surface-elevated">
                      <input
                        type="radio"
                        name={`restante-${tipo}`}
                        checked={restante[tipo] === "NOVO"}
                        onChange={() => setRestante((r) => ({ ...r, [tipo]: "NOVO" }))}
                        className="accent-[var(--gold)]"
                      />
                      <span>
                        {existeBarbearia ? "Cadastrar outro beneficiário" : "Cadastrar a barbearia como beneficiária"}
                      </span>
                    </label>
                    {opcional && (
                      <label className="flex min-h-11 items-center gap-2 rounded-lg px-2 hover:bg-surface-elevated">
                        <input
                          type="radio"
                          name={`restante-${tipo}`}
                          checked={restante[tipo] === ""}
                          onChange={() => setRestante((r) => ({ ...r, [tipo]: "" }))}
                          className="accent-[var(--gold)]"
                        />
                        <span className="text-muted-foreground">Deixar para depois</span>
                      </label>
                    )}
                  </div>
                </fieldset>
              );
            })}

            {usaNovo && (
              <div className="grid gap-3 rounded-xl border border-gold/40 bg-gold-soft/20 p-3 sm:grid-cols-[minmax(0,1fr)_11rem]">
                <label className="min-w-0 space-y-1.5">
                  <span className={classeRotulo}>Nome do beneficiário</span>
                  <input value={novoNome} onChange={(e) => setNovoNome(e.target.value)} maxLength={100} className={classeCampo} />
                </label>
                <label className="min-w-0 space-y-1.5">
                  <span className={classeRotulo}>Tipo</span>
                  <select value={novoTipo} onChange={(e) => setNovoTipo(e.target.value)} className={classeCampo}>
                    {Object.entries(ROTULO_TIPO_BENEFICIARIO).map(([valor, rotulo]) => (
                      <option key={valor} value={valor}>{rotulo}</option>
                    ))}
                  </select>
                </label>
                <p className="text-xs text-muted-foreground sm:col-span-2">
                  Para dividir o valor entre sócios (parcelas fixas), conclua aqui e depois ajuste na
                  aba Distribuição.
                </p>
              </div>
            )}
          </div>
        ) : passo === 1 ? (
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">
              Informe a comissão padrão de cada profissional, em %, sobre o valor cobrado. <strong>0</strong>{" "}
              significa sem comissão. Deixe em branco o que ainda não sabe: essas transações continuam
              aguardando, sem perder nada.
            </p>
            {situacao.profissionais.length === 0 ? (
              <Aviso tipo="info">Nenhum profissional cadastrado. Cadastre a equipe em Equipe.</Aviso>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full min-w-[460px] text-sm">
                  <thead className="text-xs text-muted-foreground">
                    <tr className="border-b border-border">
                      <th className="px-3 py-2 text-left font-normal">Profissional</th>
                      <th className="px-3 py-2 text-left font-normal">Serviços</th>
                      {situacao.usaProdutos && <th className="px-3 py-2 text-left font-normal">Produtos</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {situacao.profissionais.map((prof) => (
                      <tr key={prof.id}>
                        <td className="px-3 py-2 align-top">
                          <span className="font-medium [overflow-wrap:anywhere]">{prof.nome}</span>
                          <span className="mt-1 flex flex-wrap gap-1">
                            {!prof.ativo && <Etiqueta tom="vermelho">Inativo</Etiqueta>}
                            {prof.pendencias.SERVICO + prof.pendencias.PRODUTO > 0 && (
                              <Etiqueta tom="ouro">{prof.pendencias.SERVICO + prof.pendencias.PRODUTO} pendência(s)</Etiqueta>
                            )}
                            {prof.especificas > 0 && <Etiqueta>{prof.especificas} regra(s) por item mantida(s)</Etiqueta>}
                          </span>
                        </td>
                        {tiposEditaveis.map((tipo) => {
                          const chave = `${prof.id}:${tipo}`;
                          const texto = textos[chave] ?? "";
                          const invalido = texto.trim() !== "" && percentualTextoParaBps(texto) === null;
                          const salvo = tipo === "SERVICO" ? prof.servicoBps : prof.produtoBps;
                          return (
                            <td key={tipo} className="px-3 py-2 align-top">
                              <div className="relative w-28">
                                <input
                                  aria-label={`Comissão de ${tipo === "SERVICO" ? "serviços" : "produtos"} de ${prof.nome}`}
                                  inputMode="decimal"
                                  value={texto}
                                  onChange={(e) => setTextos((t) => ({ ...t, [chave]: e.target.value }))}
                                  placeholder="—"
                                  aria-invalid={invalido}
                                  className={`${classeCampo} pr-7 ${invalido ? "border-destructive" : ""}`}
                                />
                                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground">%</span>
                              </div>
                              {invalido && <p className="mt-1 text-xs text-destructive">Use 0 a 100</p>}
                              {!invalido && texto.trim() === "" && salvo !== null && (
                                <p className="mt-1 text-xs text-muted-foreground">Mantém {formatarBps(salvo)}</p>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">Confira o que será salvo:</p>
            <ul className="space-y-2">
              {usaNovo && (
                <li className="rounded-xl border border-border px-3 py-2">
                  Cadastrar o beneficiário <strong>{novoNome.trim()}</strong> ({ROTULO_TIPO_BENEFICIARIO[novoTipo]}).
                </li>
              )}
              {tiposEditaveis
                .filter((t) => precisaEscolher(t) && restante[t])
                .map((t) => (
                  <li key={t} className="rounded-xl border border-border px-3 py-2">
                    O valor que sobra dos {t === "SERVICO" ? "serviços" : "produtos"}, depois da comissão, fica
                    com <strong>{nomeBeneficiario(restante[t])}</strong>.
                  </li>
                ))}
              {analiseComissoes.alteradas.map((c) => (
                <li key={`${c.profissionalId}:${c.tipoItem}`} className="rounded-xl border border-border px-3 py-2">
                  Comissão de {c.tipoItem === "SERVICO" ? "serviços" : "produtos"} de <strong>{c.nome}</strong>:{" "}
                  <strong>{formatarBps(c.percentualBps)}</strong>
                  {c.percentualBps === 0 ? " (sem comissão)" : ""}.
                </li>
              ))}
              {!temAlteracao && <li className="text-muted-foreground">Nenhuma alteração.</li>}
            </ul>
            {analiseComissoes.semDefinicao.length > 0 && (
              <Aviso tipo="atencao">
                Sem comissão definida (as transações deles continuarão aguardando):{" "}
                {analiseComissoes.semDefinicao.join(", ")}.
              </Aviso>
            )}
            <p className="text-xs text-muted-foreground">
              As regras valem a partir de agora. Transações pendentes poderão ser regularizadas logo
              em seguida, com estas regras.
            </p>
          </div>
        )}

        <DialogFooter className="gap-2">
          {concluido ? (
            <button type="button" className={classeBotaoPrimario} onClick={() => onAbertoChange(false)}>
              Concluir
            </button>
          ) : (
            <>
              <button
                type="button"
                className={classeBotaoSecundario}
                disabled={salvando}
                onClick={() => (passo === 0 ? onAbertoChange(false) : setPasso((v) => v - 1))}
              >
                {passo === 0 ? "Cancelar" : "Voltar"}
              </button>
              {passo < 2 ? (
                <button
                  type="button"
                  className={classeBotaoPrimario}
                  disabled={(passo === 0 && Boolean(erroPasso0)) || (passo === 1 && analiseComissoes.invalidas.length > 0)}
                  title={passo === 0 ? erroPasso0 : undefined}
                  onClick={() => setPasso((v) => v + 1)}
                >
                  Continuar
                </button>
              ) : (
                <button
                  type="button"
                  className={classeBotaoPrimario}
                  disabled={salvando}
                  onClick={() => (temAlteracao ? void confirmar() : onAbertoChange(false))}
                >
                  {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {temAlteracao ? "Salvar configuração" : "Fechar sem alterações"}
                </button>
              )}
            </>
          )}
        </DialogFooter>
        {!concluido && passo === 0 && erroPasso0 && (
          <p className="text-right text-xs text-muted-foreground">{erroPasso0}</p>
        )}
      </DialogContent>
    </Dialog>
  );
}
