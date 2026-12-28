import { type ReactNode, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Receipt, Scissors } from "lucide-react";

import {
  Aviso,
  EstadoVazio,
  Etiqueta,
  Painel,
  classeBotaoSecundario,
} from "@/components/financeiro/ui";
import { Skeleton } from "@/components/ui/skeleton";
import { adminListarServicosExtras } from "@/lib/api/servicos-extras.functions";
import { ROTULO_FORMA_PAGAMENTO, formatarDataHora } from "@/lib/formatacao";
import type {
  CombinacaoExtras,
  LinhaProfissionalExtras,
  LinhaServicoExtra,
} from "@/lib/servicos-extras-metricas";

import { moeda, percentual, plural } from "./formato";

type Coluna<T> = {
  titulo: string;
  celula: (linha: T) => ReactNode;
  esquerda?: boolean;
};

/** Tabela com rolagem horizontal própria (a página nunca rola de lado). */
function Tabela<T>({
  rotulo,
  colunas,
  linhas,
  chave,
}: {
  rotulo: string;
  colunas: Coluna<T>[];
  linhas: T[];
  chave: (linha: T) => string;
}) {
  return (
    <div className="overflow-x-auto" role="region" aria-label={rotulo} tabIndex={0}>
      <table className="w-full min-w-[46rem] text-sm">
        <thead className="text-xs text-muted-foreground">
          <tr className="border-b border-border">
            {colunas.map((c, i) => (
              <th
                key={c.titulo}
                scope="col"
                className={`px-3 py-3 font-normal ${i === 0 ? "pl-4 sm:pl-6" : ""} ${c.esquerda ? "text-left" : "text-right"}`}
              >
                {c.titulo}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {linhas.map((linha) => (
            <tr key={chave(linha)}>
              {colunas.map((c, i) => (
                <td
                  key={c.titulo}
                  className={`px-3 py-3 ${i === 0 ? "pl-4 sm:pl-6" : ""} ${c.esquerda ? "min-w-24 text-left" : "whitespace-nowrap text-right tabular-nums"}`}
                >
                  {c.celula(linha)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function NomeComSituacao({ nome, ativo }: { nome: string; ativo: boolean }) {
  return (
    <span className="inline-flex min-w-36 flex-wrap items-center gap-2 break-words">
      {nome}
      {!ativo && <Etiqueta>inativo</Etiqueta>}
    </span>
  );
}

export function TabelaServicos({ servicos }: { servicos: LinhaServicoExtra[] }) {
  return (
    <Tabela
      rotulo="Detalhamento por serviço extra"
      linhas={servicos}
      chave={(s) => s.tipoId}
      colunas={[
        {
          titulo: "Serviço",
          esquerda: true,
          celula: (s) => <NomeComSituacao nome={s.nome} ativo={s.ativo} />,
        },
        { titulo: "Quantidade", celula: (s) => s.quantidade },
        { titulo: "Atendimentos", celula: (s) => s.atendimentos },
        { titulo: "Bruto", celula: (s) => moeda(s.brutoCentavos) },
        { titulo: "Descontos", celula: (s) => moeda(s.descontosCentavos) },
        { titulo: "Líquido", celula: (s) => moeda(s.liquidoCentavos) },
        { titulo: "% do líquido", celula: (s) => percentual(s.fracaoFaturamento) },
        { titulo: "Comissões", celula: (s) => moeda(s.comissoesCentavos) },
        {
          titulo: "Margem",
          celula: (s) => (
            <span title={s.margem.motivoIndisponivel ?? undefined}>
              {moeda(s.margem.valorCentavos)}
            </span>
          ),
        },
      ]}
    />
  );
}

export function TabelaProfissionais({ linhas }: { linhas: LinhaProfissionalExtras[] }) {
  return (
    <Tabela
      rotulo="Detalhamento por profissional"
      linhas={linhas}
      chave={(p) => p.profissionalId}
      colunas={[
        {
          titulo: "Profissional",
          esquerda: true,
          celula: (p) => <NomeComSituacao nome={p.nome} ativo={p.ativo} />,
        },
        { titulo: "Atendimentos", celula: (p) => p.atendimentosConcluidos },
        { titulo: "Com extras", celula: (p) => p.atendimentosComExtras },
        { titulo: "Adesão", celula: (p) => percentual(p.adesao) },
        { titulo: "Extras", celula: (p) => p.quantidade },
        { titulo: "Faturamento", celula: (p) => moeda(p.liquidoCentavos) },
        { titulo: "Ticket médio", celula: (p) => moeda(p.ticketMedioCentavos) },
        { titulo: "Comissões", celula: (p) => moeda(p.comissoesCentavos) },
      ]}
    />
  );
}

const LIMITE_COMBINACOES = 10;

export function ListaCombinacoes({
  combinacoes,
  total,
}: {
  combinacoes: CombinacaoExtras[];
  total: number;
}) {
  if (combinacoes.length === 0) {
    return (
      <p className="p-4 text-sm text-muted-foreground sm:p-6">
        Nenhum atendimento teve dois ou mais tipos de serviço extra.
      </p>
    );
  }

  return (
    <>
      <ol className="divide-y divide-border">
        {combinacoes.slice(0, LIMITE_COMBINACOES).map((c) => (
          <li
            key={c.chave}
            className="flex items-start justify-between gap-3 px-4 py-3 text-sm sm:px-6"
          >
            <span className="min-w-0 [overflow-wrap:anywhere]">{c.servicos.join(" + ")}</span>
            <span className="shrink-0 text-right tabular-nums">
              {plural(c.atendimentos, "atendimento", "atendimentos")}
              <span className="block text-xs text-muted-foreground">
                {percentual(c.fracao)} · {moeda(c.liquidoCentavos)}
              </span>
            </span>
          </li>
        ))}
      </ol>
      <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground sm:px-6">
        Percentual sobre {plural(total, "atendimento", "atendimentos")} com dois ou mais tipos de
        extra.
        {combinacoes.length > LIMITE_COMBINACOES &&
          ` Mostrando as ${LIMITE_COMBINACOES} combinações mais frequentes de ${combinacoes.length}.`}
      </p>
    </>
  );
}

type Listagem = Awaited<ReturnType<typeof adminListarServicosExtras>>;

export type FiltrosExtras = {
  dataInicial: string;
  dataFinal: string;
  profissionalId: string | null;
  servicoId: string | null;
};

/** Montar com `key` dos filtros: trocar o filtro volta à primeira página. */
export function ListaExtrasRealizados({ filtros }: { filtros: FiltrosExtras }) {
  const listar = useServerFn(adminListarServicosExtras);
  const [pagina, setPagina] = useState(1);
  const [tentativa, setTentativa] = useState(0);
  const [dados, setDados] = useState<Listagem | null>(null);
  const [erro, setErro] = useState(false);
  const requisicao = useRef(0);
  const { dataInicial, dataFinal, profissionalId, servicoId } = filtros;

  useEffect(() => {
    const id = ++requisicao.current;
    setDados(null);
    setErro(false);

    listar({ data: { dataInicial, dataFinal, profissionalId, servicoId, pagina } })
      .then((r) => {
        if (id === requisicao.current) setDados(r);
      })
      .catch((error: unknown) => {
        console.error(error);
        if (id === requisicao.current) setErro(true);
      });
  }, [listar, dataInicial, dataFinal, profissionalId, servicoId, pagina, tentativa]);

  return (
    <Painel
      titulo="Serviços extras realizados"
      icone={Receipt}
      semPadding
      descricao="Um registro por serviço, com o preço congelado na inclusão."
    >
      {erro ? (
        <div className="p-4 sm:p-6">
          <Aviso tipo="erro">
            Não foi possível carregar os registros.{" "}
            <button
              type="button"
              onClick={() => setTentativa((t) => t + 1)}
              className="underline underline-offset-2"
            >
              Tentar novamente
            </button>
          </Aviso>
        </div>
      ) : !dados ? (
        <div className="space-y-3 p-4 sm:p-6" aria-busy="true" aria-label="Carregando registros">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-8 w-full" />
          ))}
        </div>
      ) : dados.itens.length === 0 ? (
        <EstadoVazio icone={Scissors} titulo="Nenhum serviço extra realizado" />
      ) : (
        <>
          <Tabela
            rotulo="Serviços extras realizados"
            linhas={dados.itens}
            chave={(i) => i.id}
            colunas={[
              { titulo: "Data", esquerda: true, celula: (i) => formatarDataHora(i.data) },
              { titulo: "Cliente", esquerda: true, celula: (i) => i.cliente },
              { titulo: "Profissional", esquerda: true, celula: (i) => i.profissional },
              {
                titulo: "Serviço",
                esquerda: true,
                celula: (i) => (i.quantidade > 1 ? `${i.servico} × ${i.quantidade}` : i.servico),
              },
              { titulo: "Preço", celula: (i) => moeda(i.precoCentavos) },
              { titulo: "Desconto", celula: (i) => moeda(i.descontoCentavos) },
              {
                titulo: "Recebido",
                celula: (i) => (
                  <>
                    {moeda(i.recebidoCentavos)}
                    <span className="block text-xs text-muted-foreground">
                      {i.recebidoCentavos === null
                        ? "sem registro"
                        : i.recebidoCentavos === 0
                          ? "sem cobrança"
                          : (ROTULO_FORMA_PAGAMENTO[i.formaPagamento ?? ""] ?? "Não informado")}
                    </span>
                  </>
                ),
              },
              {
                titulo: "Comissão",
                celula: (i) =>
                  i.comissaoCentavos === null ? (
                    <span className="text-xs text-muted-foreground">sem definição</span>
                  ) : (
                    moeda(i.comissaoCentavos)
                  ),
              },
            ]}
          />
          <div className="flex flex-col gap-3 border-t border-border px-4 py-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <span>
              {plural(dados.total, "registro", "registros")} · página {dados.pagina} de{" "}
              {dados.paginas}
            </span>
            {dados.paginas > 1 && (
              <span className="flex gap-2">
                <button
                  type="button"
                  disabled={pagina <= 1}
                  onClick={() => setPagina((p) => p - 1)}
                  className={classeBotaoSecundario}
                >
                  Anterior
                </button>
                <button
                  type="button"
                  disabled={pagina >= dados.paginas}
                  onClick={() => setPagina((p) => p + 1)}
                  className={classeBotaoSecundario}
                >
                  Próxima
                </button>
              </span>
            )}
          </div>
        </>
      )}
    </Painel>
  );
}
