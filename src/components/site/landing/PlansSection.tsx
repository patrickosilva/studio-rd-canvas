import { BrandMark } from "../BrandMark";
import { formatarDinheiro } from "./format";
import { CtaLink, Eyebrow } from "./primitives";
import { Reveal } from "./Reveal";

export type PlanoPublico = {
  id: string;
  nome: string;
  descricao?: string | null;
  precoCentavos: number;
  cortesPorCiclo: number;
  duracaoDias: number;
};

type PlansSectionProps = {
  planos: PlanoPublico[];
};

const beneficios = [
  "Cortes inclusos no plano",
  "Benefícios exclusivos para assinantes",
  "Condições especiais em serviços selecionados",
  "Condições especiais em produtos selecionados",
];

export function PlansSection({ planos }: PlansSectionProps) {
  // A API já ordena por preço crescente; o primeiro é o "a partir de".
  const menorPreco = planos[0]?.precoCentavos;

  return (
    <section
      id="assinatura"
      aria-labelledby="assinatura-titulo"
      className="relative border-y border-gold/20 bg-surface"
    >
      <div aria-hidden="true" className="hairline absolute inset-x-0 top-0" />

      <div className="mx-auto grid max-w-7xl gap-16 px-5 py-24 sm:px-6 lg:grid-cols-12 lg:gap-10 lg:px-10 lg:py-32">
        <Reveal className="lg:col-span-6">
          <Eyebrow>Assinatura RD Black</Eyebrow>

          <h2
            id="assinatura-titulo"
            className="font-display-landing mt-7 text-[2.2rem] leading-[1.08] font-normal tracking-[-0.015em] text-foreground sm:text-5xl lg:text-[3.3rem]"
          >
            Benefícios para quem cuida do visual <em className="text-gold italic">todo mês.</em>
          </h2>

          <ul className="mt-10 grid max-w-lg gap-x-8 gap-y-4 sm:grid-cols-2">
            {beneficios.map((item) => (
              <li key={item} className="flex gap-3 text-sm text-foreground/85">
                <span aria-hidden="true" className="mt-2.5 h-px w-4 shrink-0 bg-gold" />
                {item}
              </li>
            ))}
          </ul>

          {menorPreco !== undefined && (
            <p className="mt-12">
              <span className="block text-[11px] uppercase tracking-[0.3em] text-muted-foreground">
                Planos a partir de
              </span>
              <span className="font-display-landing mt-2 block text-4xl text-foreground tabular-nums">
                {formatarDinheiro(menorPreco)}
              </span>
            </p>
          )}

          <CtaLink href="/login" className="mt-10">
            Quero assinar
          </CtaLink>
        </Reveal>

        <Reveal delay={1} className="lg:col-span-5 lg:col-start-8 lg:self-center">
          <div className="border border-gold/25 bg-background/60">
            <div className="flex flex-col items-center gap-6 px-8 py-14 text-center">
              <BrandMark size="lg" withWordmark={false} />
              <p className="font-display-landing text-3xl text-foreground">
                RD <em className="text-gold italic">Black</em>
              </p>
              <p className="text-[11px] uppercase tracking-[0.32em] text-muted-foreground">
                Assinatura Studio RD
              </p>
            </div>

            {planos.length > 0 && (
              <ul className="border-t border-gold/20">
                {planos.map((plano) => (
                  <li
                    key={plano.id}
                    className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-b border-border px-6 py-6 last:border-b-0 sm:px-8"
                  >
                    <div className="min-w-0">
                      <h3 className="font-display-landing text-xl font-normal tracking-[-0.01em] text-foreground">
                        {plano.nome}
                      </h3>
                      <p className="mt-1 text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
                        {plano.cortesPorCiclo} cortes a cada {plano.duracaoDias} dias
                      </p>
                      {plano.descricao && (
                        <p className="mt-2 max-w-xs text-sm text-muted-foreground">
                          {plano.descricao}
                        </p>
                      )}
                    </div>
                    <span className="text-lg font-medium tabular-nums text-gold">
                      {formatarDinheiro(plano.precoCentavos)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Reveal>
      </div>
    </section>
  );
}
