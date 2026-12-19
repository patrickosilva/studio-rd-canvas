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
import { formatarMoedaCentavos } from "@/lib/formatacao";

/** Onde cada problema é corrigido em /admin/comissoes. */
const ABA_DESTINO: Record<
  DestinoCorrecao,
  { aba?: "comissoes" | "distribuicao" | "beneficiarios" | "custos"; configurar?: true; rotulo: string }
> = {
  COMISSOES: { aba: "comissoes", rotulo: "Definir comissão" },
  DISTRIBUICAO: { aba: "distribuicao", rotulo: "Abrir Distribuição" },
  BENEFICIARIOS: { aba: "beneficiarios", rotulo: "Abrir Beneficiários" },
  CUSTOS: { aba: "custos", rotulo: "Abrir Custos de serviços" },
  ASSISTENTE: { configurar: true, rotulo: "Configurar agora" },
};

/** Atalho que abre a configuração certa (aba, profissional ou assistente). */
export function AtalhoCorrecao({
  destino,
  profissionalId,
}: {
  destino: DestinoCorrecao;
  profissionalId?: string;
}) {
  const alvo = ABA_DESTINO[destino];
  return (
    <Link
      to="/admin/comissoes"
      search={{
        ...(alvo.aba ? { aba: alvo.aba } : {}),
        ...(alvo.configurar ? { configurar: true } : {}),
        ...(profissionalId && destino === "COMISSOES" ? { profissional: profissionalId } : {}),
      }}
      className="text-xs font-medium text-gold underline underline-offset-2"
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
            <AtalhoCorrecao destino={m.destino} profissionalId={m.profissionalId} />
          </span>
          <span className="mt-1 block text-muted-foreground [overflow-wrap:anywhere]">
            {m.mensagem} {m.impacto}
          </span>
          <span className="mt-0.5 block text-muted-foreground [overflow-wrap:anywhere]">
            Como resolver: {m.orientacao}
          </span>
        </li>
      ))}
    </ul>
  );
}

export type Diagnostico = Awaited<ReturnType<typeof adminDiagnosticoComissoes>>;

/**
 * Diagnóstico da configuração e das pendências (somente leitura).
 * Com `dados`, exibe o diagnóstico recebido (a página controla a recarga);
 * sem, busca sozinho sempre que `atualizarEm` muda.
 */
export function PainelDiagnosticoComissoes({
  atualizarEm,
  dados: dadosExternos,
  recolhido = false,
}: {
  atualizarEm?: unknown;
  dados?: Diagnostico | null;
  recolhido?: boolean;
}) {
  const obter = useServerFn(adminDiagnosticoComissoes);
  const [dadosInternos, setDados] = useState<Diagnostico | null>(null);
  const [erro, setErro] = useState("");
  const controlado = dadosExternos !== undefined;

  useEffect(() => {
    if (controlado) return;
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
  }, [obter, atualizarEm, controlado]);

  const dados = controlado ? dadosExternos : dadosInternos;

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

  const conteudo = (
    <>
      {p.total > 0 && (
        <div className="mb-4 text-sm">
          <p>
            <strong>{p.total}</strong> transação(ões) aguardando divisão
            {dados.pendenciasAvaliadasLimite ? " (diagnóstico das 5000 primeiras)" : ""}, somando{" "}
            <strong>{formatarMoedaCentavos(p.valorTotalCentavos)}</strong>:{" "}
            <strong>{p.regularizaveis}</strong> já podem ser regularizadas
            {p.regularizaveis > 0 ? ` (${formatarMoedaCentavos(p.valorRegularizavelCentavos)})` : ""};{" "}
            <strong>{p.bloqueadas}</strong> ainda dependem de configuração.
          </p>
          <ListaMotivos motivos={p.motivos} />
        </div>
      )}

      {bloqueios.length > 0 && (
        <div className="mb-4">
          <p className="flex items-center gap-2 text-sm font-medium text-destructive">
            <ShieldAlert className="h-4 w-4" /> Falta configurar (transações ficam pendentes)
          </p>
          <ListaAlertas alertas={bloqueios} destaque />
        </div>
      )}

      {alertas.length > 0 && (
        <div>
          <p className="flex items-center gap-2 text-sm font-medium text-gold">
            <AlertTriangle className="h-4 w-4" /> Recomendações
          </p>
          <ListaAlertas alertas={alertas} />
        </div>
      )}

      {dados.atendimentosSemApuracao > 0 && (
        <p className="mt-4 text-xs text-muted-foreground">
          {dados.atendimentosSemApuracao} atendimento(s) concluído(s) antes do módulo de comissões
          continuam sem apuração. Não há cálculo retroativo e a regularização não os inclui.
        </p>
      )}
    </>
  );

  if (recolhido) {
    return (
      <details className="group rounded-2xl border border-border bg-surface">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm sm:px-6">
          <Stethoscope className="h-4 w-4 text-gold" />
          <span className="font-medium">Detalhes do diagnóstico</span>
          <span className="text-xs text-muted-foreground">
            ({bloqueios.length + alertas.length} aviso(s){p.total > 0 ? ` · ${p.total} pendência(s)` : ""})
          </span>
          <span className="ml-auto text-xs text-gold group-open:hidden">Ver</span>
          <span className="ml-auto hidden text-xs text-gold group-open:inline">Ocultar</span>
        </summary>
        <div className="border-t border-border p-4 sm:p-6">{conteudo}</div>
      </details>
    );
  }

  return (
    <Painel
      titulo="Diagnóstico de comissões"
      icone={Stethoscope}
      descricao="Avaliado com as regras de hoje, pelo mesmo critério do cálculo: a regra de um item específico prevalece sobre a padrão."
    >
      {conteudo}
    </Painel>
  );
}

function ListaAlertas({
  alertas,
  destaque = false,
}: {
  alertas: Diagnostico["geral"];
  destaque?: boolean;
}) {
  return (
    <ul className="mt-2 space-y-2">
      {alertas.map((a, i) => (
        <li
          key={`${a.titulo}-${i}`}
          className={`rounded-xl border px-3 py-2 text-xs ${destaque ? "border-destructive/40" : "border-border"}`}
        >
          <span className="flex flex-wrap items-center gap-2">
            <strong>{a.titulo}</strong> <AtalhoCorrecao destino={a.destino} profissionalId={a.profissionalId} />
          </span>
          <span className="mt-1 block text-muted-foreground">{a.detalhe}</span>
          <span className="mt-0.5 block text-muted-foreground">Como resolver: {a.acao}</span>
        </li>
      ))}
    </ul>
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
    texto: "Pronto! Todas as pendências foram regularizadas e já aparecem em Apurações e repasses.",
  },
  SUCESSO_PARCIAL: {
    tipo: "atencao",
    texto: "Regularização parcial: as transações prontas foram regularizadas; as demais continuam aguardando configuração (motivos abaixo).",
  },
  NENHUMA_REGULARIZADA: {
    tipo: "atencao",
    texto:
      "Nenhuma pendência foi regularizada: a configuração ainda não permite dividi-las. Nada foi alterado nelas.",
  },
  ERRO_TECNICO: {
    tipo: "erro",
    texto: "Falha técnica: nenhuma pendência foi regularizada. Tente novamente mais tarde.",
  },
};

type Contagem = Awaited<ReturnType<typeof adminContarPendencias>>;

/**
 * Regularização em lote com confirmação prévia (quantidade, valores,
 * regras usadas e motivos das que continuam bloqueadas) e execução em
 * lotes com cursor e barra de progresso.
 *
 * Sem `filtros`, oferece somente o escopo global (todas as pendências).
 */
export function RegularizacaoGlobal({
  filtros,
  onConcluir,
  rotulo = "Regularizar todas as pendências do sistema",
  className,
}: {
  filtros?: FiltrosRegularizacao;
  onConcluir: () => void;
  rotulo?: string;
  className?: string;
}) {
  const contar = useServerFn(adminContarPendencias);
  const regularizarLote = useServerFn(adminRegularizarPendenciasLote);
  const [aberto, setAberto] = useState(false);
  const [contagem, setContagem] = useState<Contagem | null>(null);
  const [erroContagem, setErroContagem] = useState("");
  const [escopo, setEscopo] = useState<"GLOBAL" | "FILTRADO">("GLOBAL");
  const [progresso, setProgresso] = useState<Progresso | null>(null);
  const executando = useRef(false);
  const [emExecucao, setEmExecucao] = useState(false);
  // A tela é atualizada ao fechar o resultado: atualizar antes faria este
  // botão sumir (não há mais o que regularizar) junto com o resultado.
  const atualizarAoFechar = useRef(false);

  const fechar = useCallback(() => {
    setAberto(false);
    if (atualizarAoFechar.current) {
      atualizarAoFechar.current = false;
      onConcluir();
    }
  }, [onConcluir]);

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

  const previa = contagem ? (escopo === "GLOBAL" ? contagem.previaGlobal : contagem.previaFiltro) : null;

  async function executar() {
    if (executando.current || !contagem || !previa) return;
    executando.current = true;
    setEmExecucao(true);

    let atual = PROGRESSO_INICIAL(previa.total);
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
      atualizarAoFechar.current = true;
    }
  }

  const situacao =
    progresso && (progresso.concluido || progresso.interrompido)
      ? classificarRegularizacao(progresso)
      : null;
  const percentual =
    progresso && progresso.encontradas > 0
      ? Math.min(100, Math.round((progresso.processadas / progresso.encontradas) * 100))
      : situacao
        ? 100
        : 0;

  return (
    <>
      <button
        type="button"
        onClick={() => void abrir()}
        className={className ?? `${classeBotaoPrimario} shrink-0`}
      >
        {rotulo}
      </button>

      <Dialog open={aberto} onOpenChange={(v) => !emExecucao && (v ? setAberto(true) : fechar())}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Regularizar pendências</DialogTitle>
            <DialogDescription>
              Divide as transações pendentes usando as comissões e a distribuição configuradas hoje.
              As que ainda não tiverem configuração ficam como estão.
            </DialogDescription>
          </DialogHeader>

          {erroContagem && <Aviso tipo="erro">{erroContagem}</Aviso>}
          {!contagem && !erroContagem && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Verificando pendências...
            </p>
          )}

          {contagem && previa && !progresso && (
            <div className="space-y-3 text-sm">
              {filtros && (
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
              )}

              <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1.5 rounded-xl border border-border p-3 tabular-nums">
                <dt className="text-muted-foreground">Transações pendentes</dt>
                <dd className="text-right">{previa.total}</dd>
                <dt className="text-muted-foreground">Prontas para regularizar</dt>
                <dd className="text-right font-medium text-foreground">{previa.regularizaveis}</dd>
                <dt className="text-muted-foreground">Valor das prontas</dt>
                <dd className="text-right font-medium text-foreground">
                  {formatarMoedaCentavos(previa.valorRegularizavelCentavos)}
                </dd>
                <dt className="text-muted-foreground">Ainda dependem de configuração</dt>
                <dd className="text-right">{previa.bloqueadas}</dd>
              </dl>

              <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                <li>Serão usadas as regras vigentes hoje; a data da regularização fica no histórico.</li>
                <li>Pagamentos e repasses já registrados não são alterados.</li>
                <li>Repetir a operação não duplica valores: o que já foi regularizado é ignorado.</li>
                {escopo === "GLOBAL" && filtros && <li>Os filtros da tela não restringem a opção global.</li>}
              </ul>

              {previa.bloqueadas > 0 && (
                <div>
                  <p className="font-medium">Por que algumas continuam pendentes</p>
                  <ListaMotivos motivos={previa.motivos} />
                </div>
              )}
            </div>
          )}

          {progresso && (
            <div className="space-y-3 text-sm">
              <div
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percentual}
                aria-label="Progresso da regularização"
                className="h-2 w-full overflow-hidden rounded-full bg-border"
              >
                <div className="h-full bg-gold transition-all" style={{ width: `${percentual}%` }} />
              </div>
              {!situacao && (
                <p className="flex items-center gap-2 text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Processando {progresso.processadas} de{" "}
                  {progresso.encontradas}... não feche esta janela.
                </p>
              )}
              {situacao && (
                <Aviso tipo={TEXTO_SITUACAO[situacao].tipo}>{TEXTO_SITUACAO[situacao].texto}</Aviso>
              )}
              {progresso.interrompido && <Aviso tipo="erro">{progresso.interrompido}</Aviso>}

              <dl className="grid grid-cols-2 gap-x-4 gap-y-1 tabular-nums">
                <dt className="text-muted-foreground">Encontradas</dt>
                <dd>{progresso.encontradas}</dd>
                <dt className="text-muted-foreground">Regularizadas</dt>
                <dd>{progresso.regularizadas}</dd>
                <dt className="text-muted-foreground">Continuam pendentes</dt>
                <dd>{progresso.aindaPendentes}</dd>
                {progresso.jaProcessadas > 0 && (
                  <>
                    <dt className="text-muted-foreground">Já processadas por outra operação</dt>
                    <dd>{progresso.jaProcessadas}</dd>
                  </>
                )}
                {progresso.falhas > 0 && (
                  <>
                    <dt className="text-muted-foreground">Falhas técnicas</dt>
                    <dd>{progresso.falhas}</dd>
                  </>
                )}
                {progresso.restantes > 0 && (
                  <>
                    <dt className="text-muted-foreground">Não processadas</dt>
                    <dd>{progresso.restantes}</dd>
                  </>
                )}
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
              onClick={fechar}
            >
              {progresso ? "Fechar" : "Cancelar"}
            </button>
            {contagem && previa && !progresso && (
              <button
                type="button"
                className={classeBotaoPrimario}
                disabled={emExecucao || previa.total === 0 || previa.regularizaveis === 0}
                onClick={() => void executar()}
              >
                {previa.regularizaveis > 0
                  ? `Regularizar ${previa.regularizaveis} transação(ões)`
                  : "Nada pronto para regularizar"}
              </button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
