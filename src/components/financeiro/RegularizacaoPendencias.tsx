import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, CheckCircle2, Loader2, ShieldAlert, Stethoscope } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Aviso,
  Etiqueta,
  Painel,
  classeBotaoPrimario,
  classeBotaoSecundario,
} from "@/components/financeiro/ui";
import {
  adminContarPendencias,
  adminDiagnosticoComissoes,
  adminRegularizarPendenciasLote,
} from "@/lib/api/comissoes.functions";
import {
  classificarRegularizacao,
  type DestinoCorrecao,
  type GrupoMotivo,
  type SituacaoRegularizacao,
  type TotaisLote,
} from "@/lib/diagnostico-comissoes";

/** Aba de /admin/comissoes onde cada problema é corrigido. */
const ABA_DESTINO: Record<
  DestinoCorrecao,
  { aba: "comissoes" | "distribuicao" | "beneficiarios" | "custos"; rotulo: string }
> = {
  COMISSOES: { aba: "comissoes", rotulo: "Abrir Comissões" },
  DISTRIBUICAO: { aba: "distribuicao", rotulo: "Abrir Distribuição" },
  BENEFICIARIOS: { aba: "beneficiarios", rotulo: "Abrir Beneficiários" },
  CUSTOS: { aba: "custos", rotulo: "Abrir Custos de serviços" },
};

export function AtalhoCorrecao({ destino }: { destino: DestinoCorrecao }) {
  const alvo = ABA_DESTINO[destino];
  return (
    <Link
      to="/admin/comissoes"
      search={{ aba: alvo.aba }}
      className="text-xs text-gold underline underline-offset-2"
    >
      {alvo.rotulo}
    </Link>
  );
}

export function ListaMotivos({ motivos }: { motivos: GrupoMotivo[] }) {
  if (motivos.length === 0) return null;

  return (
    <ul className="mt-2 space-y-2">
      {motivos.map((m) => (
        <li
          key={`${m.codigo}|${m.mensagem}`}
          className="rounded-xl border border-border px-3 py-2 text-xs"
        >
          <span className="flex flex-wrap items-center gap-2">
            <strong className="text-foreground">{m.titulo}</strong>
            <Etiqueta tom="ouro">{m.quantidade} transação(ões)</Etiqueta>
            <AtalhoCorrecao destino={m.destino} />
          </span>
          <span className="mt-1 block text-muted-foreground [overflow-wrap:anywhere]">
            {m.mensagem}
          </span>
          <span className="mt-0.5 block text-muted-foreground [overflow-wrap:anywhere]">
            {m.orientacao}
          </span>
        </li>
      ))}
    </ul>
  );
}

type Diagnostico = Awaited<ReturnType<typeof adminDiagnosticoComissoes>>;

/** Diagnóstico da configuração e das pendências (somente leitura). */
export function PainelDiagnosticoComissoes({ atualizarEm }: { atualizarEm?: unknown }) {
  const obter = useServerFn(adminDiagnosticoComissoes);
  const [dados, setDados] = useState<Diagnostico | null>(null);
  const [erro, setErro] = useState("");

  useEffect(() => {
    let ativo = true;
    setErro("");
    obter()
      .then((d) => ativo && setDados(d))
      .catch((e) => {
        console.error(e);
        if (ativo) setErro("Não foi possível carregar o diagnóstico de comissões.");
      });
    return () => {
      ativo = false;
    };
  }, [obter, atualizarEm]);

  if (erro) return <Aviso tipo="erro">{erro}</Aviso>;
  if (!dados) return null;

  const bloqueios = dados.geral.filter((a) => a.nivel === "BLOQUEIO");
  const alertas = dados.geral.filter((a) => a.nivel === "ALERTA");
  const p = dados.pendencias;

  if (bloqueios.length === 0 && alertas.length === 0 && p.total === 0) {
    return (
      <Aviso tipo="sucesso">
        <span className="inline-flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4" /> Configuração completa e nenhuma pendência de
          apuração.
        </span>
      </Aviso>
    );
  }

  return (
    <Painel
      titulo="Diagnóstico de comissões"
      icone={Stethoscope}
      descricao="Avaliado com as regras vigentes agora, pelo mesmo critério do cálculo: a regra específica do item prevalece sobre a padrão."
    >
      {p.total > 0 && (
        <div className="mb-4 text-sm">
          <p>
            <strong>{p.total}</strong> pendência(s) de apuração no sistema
            {dados.pendenciasAvaliadasLimite ? " (diagnóstico das 5000 primeiras)" : ""}:{" "}
            <strong>{p.regularizaveis}</strong> já podem ser regularizadas;{" "}
            <strong>{p.total - p.regularizaveis}</strong> continuam bloqueadas pelos motivos abaixo.
          </p>
          <ListaMotivos motivos={p.motivos} />
        </div>
      )}

      {bloqueios.length > 0 && (
        <div className="mb-4">
          <p className="flex items-center gap-2 text-sm font-medium text-destructive">
            <ShieldAlert className="h-4 w-4" /> Configuração que impede apurações
          </p>
          <ul className="mt-2 space-y-2">
            {bloqueios.map((a, i) => (
              <li key={i} className="rounded-xl border border-destructive/40 px-3 py-2 text-xs">
                <span className="flex flex-wrap items-center gap-2">
                  <strong>{a.titulo}</strong> <AtalhoCorrecao destino={a.destino} />
                </span>
                <span className="mt-1 block text-muted-foreground">{a.detalhe}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {alertas.length > 0 && (
        <div>
          <p className="flex items-center gap-2 text-sm font-medium text-gold">
            <AlertTriangle className="h-4 w-4" /> Configuração geral incompleta (não bloqueia regras
            específicas)
          </p>
          <ul className="mt-2 space-y-2">
            {alertas.map((a, i) => (
              <li key={i} className="rounded-xl border border-border px-3 py-2 text-xs">
                <span className="flex flex-wrap items-center gap-2">
                  <strong>{a.titulo}</strong> <AtalhoCorrecao destino={a.destino} />
                </span>
                <span className="mt-1 block text-muted-foreground">{a.detalhe}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {dados.atendimentosSemApuracao > 0 && (
        <p className="mt-4 text-xs text-muted-foreground">
          {dados.atendimentosSemApuracao} atendimento(s) concluído(s) antes do módulo de comissões
          continuam sem apuração. Não há cálculo retroativo e a regularização não os inclui.
        </p>
      )}
    </Painel>
  );
}

export type FiltrosRegularizacao = {
  dataInicial: string;
  dataFinal: string;
  profissionalId?: string;
  tipoItem?: "" | "SERVICO" | "PRODUTO";
  servicoId?: string;
  produtoId?: string;
};

type Progresso = TotaisLote & {
  encontradas: number;
  restantes: number;
  motivos: GrupoMotivo[];
  falhasDetalhe: { apuracaoId: string; mensagem: string }[];
  concluido: boolean;
  interrompido: string | null;
};

const PROGRESSO_INICIAL = (encontradas: number): Progresso => ({
  encontradas,
  processadas: 0,
  regularizadas: 0,
  aindaPendentes: 0,
  jaProcessadas: 0,
  falhas: 0,
  restantes: encontradas,
  motivos: [],
  falhasDetalhe: [],
  concluido: false,
  interrompido: null,
});

function mesclarMotivos(a: GrupoMotivo[], b: GrupoMotivo[]): GrupoMotivo[] {
  const mapa = new Map(a.map((m) => [`${m.codigo}|${m.mensagem}`, { ...m }]));
  for (const m of b) {
    const chave = `${m.codigo}|${m.mensagem}`;
    const atual = mapa.get(chave);
    if (atual) atual.quantidade += m.quantidade;
    else mapa.set(chave, { ...m });
  }
  return [...mapa.values()].sort((x, y) => y.quantidade - x.quantidade);
}

const TEXTO_SITUACAO: Record<
  SituacaoRegularizacao,
  { tipo: "sucesso" | "atencao" | "erro" | "info"; texto: string }
> = {
  SEM_PENDENCIAS: { tipo: "info", texto: "Não havia pendências para regularizar." },
  SUCESSO_COMPLETO: {
    tipo: "sucesso",
    texto: "Todas as pendências encontradas foram regularizadas.",
  },
  SUCESSO_PARCIAL: {
    tipo: "atencao",
    texto: "Regularização parcial: parte das pendências continua aguardando configuração.",
  },
  NENHUMA_REGULARIZADA: {
    tipo: "atencao",
    texto:
      "Nenhuma pendência foi regularizada: a configuração ainda não permite apurá-las. Nada foi alterado nelas.",
  },
  ERRO_TECNICO: {
    tipo: "erro",
    texto: "Falha técnica: nenhuma pendência foi regularizada. Tente novamente mais tarde.",
  },
};

/**
 * Botão "Regularizar todas as pendências do sistema" com confirmação prévia
 * (escopo, quantidade, regras usadas) e execução em lotes com cursor.
 */
export function RegularizacaoGlobal({
  filtros,
  onConcluir,
}: {
  filtros: FiltrosRegularizacao;
  onConcluir: () => void;
}) {
  const contar = useServerFn(adminContarPendencias);
  const regularizarLote = useServerFn(adminRegularizarPendenciasLote);
  const [aberto, setAberto] = useState(false);
  const [contagem, setContagem] = useState<{ global: number; filtradas: number | null } | null>(
    null,
  );
  const [erroContagem, setErroContagem] = useState("");
  const [escopo, setEscopo] = useState<"GLOBAL" | "FILTRADO">("GLOBAL");
  const [progresso, setProgresso] = useState<Progresso | null>(null);
  const executando = useRef(false);
  const [emExecucao, setEmExecucao] = useState(false);

  const abrir = useCallback(async () => {
    setAberto(true);
    setContagem(null);
    setErroContagem("");
    setProgresso(null);
    setEscopo("GLOBAL");
    try {
      setContagem(await contar({ data: { filtros } }));
    } catch (error) {
      console.error(error);
      setErroContagem("Não foi possível contar as pendências. Nada foi executado.");
    }
  }, [contar, filtros]);

  async function executar() {
    if (executando.current || !contagem) return;
    executando.current = true;
    setEmExecucao(true);

    const encontradas = escopo === "GLOBAL" ? contagem.global : (contagem.filtradas ?? 0);
    let atual = PROGRESSO_INICIAL(encontradas);
    setProgresso(atual);
    let cursor: string | null = null;

    try {
      // Cada chamada processa um lote limitado por tempo; repete até concluir.
      for (let rodada = 0; rodada < 1000; rodada += 1) {
        const r = await regularizarLote({
          data: {
            escopo,
            filtros: escopo === "FILTRADO" ? filtros : undefined,
            cursor,
            confirmado: true,
          },
        });

        atual = {
          ...atual,
          processadas: atual.processadas + r.processadas,
          regularizadas: atual.regularizadas + r.regularizadas,
          aindaPendentes: atual.aindaPendentes + r.aindaPendentes,
          jaProcessadas: atual.jaProcessadas + r.jaProcessadas,
          falhas: atual.falhas + r.falhas,
          restantes: r.restantes,
          motivos: mesclarMotivos(atual.motivos, r.motivos),
          falhasDetalhe: [...atual.falhasDetalhe, ...r.falhasDetalhe].slice(0, 20),
          concluido: r.concluido,
        };
        setProgresso(atual);

        if (r.concluido || !r.proximoCursor) break;
        cursor = r.proximoCursor;
      }
    } catch (error) {
      console.error(error);
      atual = {
        ...atual,
        interrompido:
          "A execução foi interrompida por falha de comunicação. O que já foi processado está salvo; execute novamente para continuar (itens já regularizados não são repetidos).",
      };
      setProgresso(atual);
    } finally {
      executando.current = false;
      setEmExecucao(false);
      onConcluir();
    }
  }

  const situacao =
    progresso && (progresso.concluido || progresso.interrompido)
      ? classificarRegularizacao(progresso)
      : null;

  return (
    <>
      <button
        type="button"
        onClick={() => void abrir()}
        className={`${classeBotaoPrimario} shrink-0`}
      >
        Regularizar todas as pendências do sistema
      </button>

      <Dialog open={aberto} onOpenChange={(v) => !emExecucao && setAberto(v)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Regularizar todas as pendências do sistema</DialogTitle>
            <DialogDescription>
              Recalcula as transações pendentes de configuração usando as regras de comissão e
              distribuição vigentes hoje. Pendências que continuarem sem regra não são alteradas.
            </DialogDescription>
          </DialogHeader>

          {erroContagem && <Aviso tipo="erro">{erroContagem}</Aviso>}
          {!contagem && !erroContagem && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Contando pendências...
            </p>
          )}

          {contagem && !progresso && (
            <div className="space-y-3 text-sm">
              <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                <li>
                  Escopo global: <strong className="text-foreground">{contagem.global}</strong>{" "}
                  pendência(s) em todo o sistema, de qualquer período e profissional.
                </li>
                <li>Os filtros da tela não restringem a opção global.</li>
                <li>
                  São usadas as regras vigentes agora; a data da regularização fica registrada no
                  histórico.
                </li>
                <li>Pagamentos e repasses já realizados não são alterados.</li>
              </ul>

              <fieldset className="space-y-2">
                <label className="flex items-start gap-2">
                  <input
                    type="radio"
                    name="escopo"
                    checked={escopo === "GLOBAL"}
                    onChange={() => setEscopo("GLOBAL")}
                    className="mt-1 accent-[var(--gold)]"
                  />
                  <span>Todas as pendências do sistema ({contagem.global})</span>
                </label>
                <label className="flex items-start gap-2">
                  <input
                    type="radio"
                    name="escopo"
                    disabled={contagem.filtradas === null}
                    checked={escopo === "FILTRADO"}
                    onChange={() => setEscopo("FILTRADO")}
                    className="mt-1 accent-[var(--gold)]"
                  />
                  <span>
                    Somente as do período e filtros atuais (
                    {contagem.filtradas ?? "período inválido"})
                  </span>
                </label>
              </fieldset>
            </div>
          )}

          {progresso && (
            <div className="space-y-3 text-sm">
              {!situacao && (
                <p className="flex items-center gap-2 text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Processando em lotes... não feche
                  esta janela.
                </p>
              )}
              {situacao && (
                <Aviso tipo={TEXTO_SITUACAO[situacao].tipo}>{TEXTO_SITUACAO[situacao].texto}</Aviso>
              )}
              {progresso.interrompido && <Aviso tipo="erro">{progresso.interrompido}</Aviso>}

              <dl className="grid grid-cols-2 gap-x-4 gap-y-1 tabular-nums">
                <dt className="text-muted-foreground">Encontradas</dt>
                <dd>{progresso.encontradas}</dd>
                <dt className="text-muted-foreground">Processadas</dt>
                <dd>{progresso.processadas}</dd>
                <dt className="text-muted-foreground">Regularizadas</dt>
                <dd>{progresso.regularizadas}</dd>
                <dt className="text-muted-foreground">Continuam pendentes</dt>
                <dd>{progresso.aindaPendentes}</dd>
                <dt className="text-muted-foreground">Já processadas por outra operação</dt>
                <dd>{progresso.jaProcessadas}</dd>
                <dt className="text-muted-foreground">Falhas técnicas</dt>
                <dd>{progresso.falhas}</dd>
                <dt className="text-muted-foreground">Não processadas</dt>
                <dd>{progresso.restantes}</dd>
              </dl>

              {progresso.motivos.length > 0 && (
                <div>
                  <p className="font-medium">Por que continuam pendentes</p>
                  <ListaMotivos motivos={progresso.motivos} />
                </div>
              )}

              {progresso.falhasDetalhe.length > 0 && (
                <div>
                  <p className="font-medium text-destructive">Falhas técnicas</p>
                  <ul className="mt-1 space-y-1 text-xs text-muted-foreground">
                    {progresso.falhasDetalhe.map((f) => (
                      <li key={f.apuracaoId} className="[overflow-wrap:anywhere]">
                        {f.apuracaoId}: {f.mensagem}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          <DialogFooter className="gap-2">
            <button
              type="button"
              className={classeBotaoSecundario}
              disabled={emExecucao}
              onClick={() => setAberto(false)}
            >
              {progresso ? "Fechar" : "Cancelar"}
            </button>
            {contagem && !progresso && (
              <button
                type="button"
                className={classeBotaoPrimario}
                disabled={
                  emExecucao || (escopo === "GLOBAL" ? contagem.global === 0 : !contagem.filtradas)
                }
                onClick={() => void executar()}
              >
                Confirmar regularização
              </button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
