import { UserRound } from "lucide-react";
import type { ReactNode } from "react";

/**
 * Grade dos cards de profissionais.
 *
 * Abaixo do breakpoint `sm`, a grade mantém 2 colunas enquanto cada coluna
 * tiver pelo menos 7rem (112px): o mínimo para o avatar de 80px + padding
 * horizontal do card + espaço útil para o nome. Quando a área disponível
 * não comporta duas colunas desse tamanho (ex.: 320px de viewport, onde a
 * área útil do formulário fica em ~206px), a grade passa a usar 1 coluna.
 * A decisão é tomada pelo espaço real do contêiner, não pela largura da tela.
 *
 * `auto-fill` (em vez de `auto-fit`) preserva a largura de meia coluna
 * quando há um único profissional, como antes.
 */
const COLUNAS_MOBILE =
  "grid-cols-[repeat(auto-fill,minmax(min(100%,max(7rem,calc((100%_-_0.75rem)/2))),1fr))]";

/**
 * `colunasMaximas` limita as colunas a partir do `sm`. Telas públicas passam
 * a quantidade de profissionais exibidos (via `colunasParaQuantidade`), para
 * a grade se reorganizar sem colunas vazias quando há poucos profissionais.
 */
export function GradeProfissionais({
  colunasMaximas,
  children,
}: {
  colunasMaximas: 2 | 3 | 4;
  children: ReactNode;
}) {
  const colunasSm = colunasMaximas === 2 ? "sm:grid-cols-2" : "sm:grid-cols-3";
  const colunasLg = colunasMaximas === 4 ? "lg:grid-cols-4" : "";

  return (
    <div className={`grid gap-3 ${COLUNAS_MOBILE} ${colunasSm} ${colunasLg}`}>
      {children}
    </div>
  );
}

export function colunasParaQuantidade(quantidade: number): 2 | 3 | 4 {
  if (quantidade <= 2) {
    return 2;
  }

  return quantidade === 3 ? 3 : 4;
}

export type CardProfissionalDados = {
  id: string;
  nome: string;
  fotoUrl?: string | null;
  descricao?: string | null;
};

/**
 * Card de seleção de profissional usado nos fluxos de agendamento
 * (cliente e funcionário).
 *
 * Layout: o botão é uma coluna flex centralizada. Com `items-center`, um
 * filho flex NÃO é esticado na largura do card: ele assume a largura do
 * próprio conteúdo. Por isso o nome e a descrição recebem `w-full` (ficam
 * limitados à largura do card, que por sua vez é limitada pela coluna
 * `minmax(0, 1fr)` da grade) e quebram linha normalmente.
 *
 * Antes, o nome usava `truncate` (`white-space: nowrap`): sem largura
 * limitada, o texto ficava em uma linha só, com a largura do nome inteiro,
 * e transbordava o card, sobrepondo os cards vizinhos.
 */
export function CardProfissional({
  profissional,
  ativo,
  onSelecionar,
}: {
  profissional: CardProfissionalDados;
  ativo: boolean;
  onSelecionar: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelecionar}
      aria-pressed={ativo}
      className={`group flex w-full min-w-0 flex-col items-center border px-3 py-4 text-center transition ${
        ativo
          ? "border-gold bg-gold-soft/40"
          : "border-border bg-background/30 hover:border-gold/50"
      }`}
    >
      <div
        className={`grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-full border-2 ${
          ativo ? "border-gold" : "border-border"
        }`}
      >
        {profissional.fotoUrl ? (
          <img
            src={profissional.fotoUrl}
            alt={`Foto de ${profissional.nome}`}
            className="h-full w-full object-cover"
          />
        ) : (
          <UserRound className="h-8 w-8 text-muted-foreground" />
        )}
      </div>

      <span
        className={`mt-3 block w-full min-w-0 whitespace-normal text-sm font-medium leading-snug text-balance [overflow-wrap:anywhere] ${
          ativo ? "text-gold" : "text-foreground"
        }`}
      >
        {profissional.nome}
      </span>

      {profissional.descricao && (
        <span
          title={profissional.descricao}
          className="mt-1 line-clamp-2 w-full min-w-0 text-xs leading-5 text-muted-foreground [overflow-wrap:anywhere]"
        >
          {profissional.descricao}
        </span>
      )}
    </button>
  );
}
