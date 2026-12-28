import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";

import {
  FiltroPeriodo,
  periodoRapido,
  type PeriodoSelecionado,
} from "@/components/financeiro/FiltroPeriodo";
import { Aviso, classeCampo, classeRotulo } from "@/components/financeiro/ui";
import { Skeleton } from "@/components/ui/skeleton";
import {
  adminMetricasServicosExtras,
  adminOpcoesServicosExtras,
} from "@/lib/api/servicos-extras.functions";
import { RAPIDOS_GERENCIAIS } from "@/lib/financeiro-periodo";

import { ConteudoExtras, type DadosExtras } from "./ConteudoExtras";
import { ListaExtrasRealizados } from "./TabelasExtras";

type Opcoes = Awaited<ReturnType<typeof adminOpcoesServicosExtras>>;

export function PainelServicosExtras() {
  const carregarMetricas = useServerFn(adminMetricasServicosExtras);
  const carregarOpcoes = useServerFn(adminOpcoesServicosExtras);
  const [periodo, setPeriodo] = useState<PeriodoSelecionado>(() => periodoRapido("mesAtual"));
  const [profissionalId, setProfissionalId] = useState("");
  const [servicoId, setServicoId] = useState("");
  const [opcoes, setOpcoes] = useState<Opcoes | null>(null);
  const [erroOpcoes, setErroOpcoes] = useState(false);
  const [dados, setDados] = useState<DadosExtras | null>(null);
  const [erro, setErro] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  const requisicao = useRef(0);
  const { dataInicial, dataFinal } = periodo;

  useEffect(() => {
    setErroOpcoes(false);
    carregarOpcoes()
      .then(setOpcoes)
      .catch((error: unknown) => {
        console.error(error);
        setErroOpcoes(true);
      });
  }, [carregarOpcoes, tentativa]);

  useEffect(() => {
    const id = ++requisicao.current;
    // Nunca exibir números de outro filtro durante a troca.
    setDados(null);
    setErro(false);

    carregarMetricas({
      data: {
        dataInicial,
        dataFinal,
        profissionalId: profissionalId || null,
        servicoId: servicoId || null,
      },
    })
      .then((r) => {
        if (id === requisicao.current) setDados(r);
      })
      .catch((error: unknown) => {
        console.error(error);
        if (id === requisicao.current) setErro(true);
      });
  }, [carregarMetricas, dataInicial, dataFinal, profissionalId, servicoId, tentativa]);

  return (
    <>
      <FiltroPeriodo
        periodo={periodo}
        onAlterar={setPeriodo}
        carregando={!dados && !erro}
        opcoes={RAPIDOS_GERENCIAIS}
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:max-w-3xl">
          <SeletorFiltro
            rotulo="Profissional"
            todos="Todos os profissionais"
            valor={profissionalId}
            onAlterar={setProfissionalId}
            opcoes={opcoes?.profissionais}
          />
          <SeletorFiltro
            rotulo="Tipo de serviço extra"
            todos="Todos os serviços extras"
            valor={servicoId}
            onAlterar={setServicoId}
            opcoes={opcoes?.servicos}
          />
        </div>
        {erroOpcoes && (
          <p role="alert" className="mt-2 text-xs text-destructive">
            Não foi possível carregar as opções de profissional e serviço.
          </p>
        )}
      </FiltroPeriodo>

      {erro ? (
        <Aviso tipo="erro">
          <span className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            Não foi possível carregar as métricas deste período.
            <button
              type="button"
              onClick={() => setTentativa((t) => t + 1)}
              className="inline-flex h-9 items-center justify-center rounded-full border border-destructive/40 px-4 text-xs transition hover:bg-destructive/10"
            >
              Tentar novamente
            </button>
          </span>
        </Aviso>
      ) : dados ? (
        <div className="space-y-6">
          <ConteudoExtras dados={dados} />
          {dados.resumo.quantidade > 0 && (
            <ListaExtrasRealizados
              key={`${dataInicial}|${dataFinal}|${profissionalId}|${servicoId}`}
              filtros={{
                dataInicial,
                dataFinal,
                profissionalId: profissionalId || null,
                servicoId: servicoId || null,
              }}
            />
          )}
        </div>
      ) : (
        <CarregandoExtras />
      )}
    </>
  );
}

function SeletorFiltro({
  rotulo,
  todos,
  valor,
  onAlterar,
  opcoes,
}: {
  rotulo: string;
  todos: string;
  valor: string;
  onAlterar: (valor: string) => void;
  opcoes: { id: string; nome: string; ativo: boolean }[] | undefined;
}) {
  return (
    <label className="min-w-0 space-y-1.5">
      <span className={classeRotulo}>{rotulo}</span>
      <select
        value={valor}
        onChange={(e) => onAlterar(e.target.value)}
        disabled={!opcoes}
        className={classeCampo}
      >
        <option value="">{todos}</option>
        {opcoes?.map((o) => (
          <option key={o.id} value={o.id}>
            {o.nome}
            {o.ativo ? "" : " (inativo)"}
          </option>
        ))}
      </select>
    </label>
  );
}

function CarregandoExtras() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Carregando métricas">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="rounded-2xl border border-border bg-surface p-5">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="mt-4 h-8 w-32" />
            <Skeleton className="mt-3 h-3 w-40" />
          </div>
        ))}
      </div>
      <Skeleton className="h-80 w-full rounded-2xl" />
    </div>
  );
}
