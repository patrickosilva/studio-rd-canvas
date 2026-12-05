import { landingImages } from "./media";
import { Eyebrow } from "./primitives";
import { Reveal } from "./Reveal";

export function ManifestoSection() {
  const salao = landingImages.ambienteSalao;
  const estacao = landingImages.ambienteEstacao;

  return (
    <section id="essencia" aria-labelledby="essencia-titulo" className="relative">
      <div className="mx-auto grid max-w-7xl gap-14 px-5 py-24 sm:px-6 lg:grid-cols-12 lg:gap-10 lg:px-10 lg:py-32">
        <Reveal className="lg:col-span-5 lg:pt-6">
          <Eyebrow>A nossa essência</Eyebrow>

          <h2
            id="essencia-titulo"
            className="font-display-landing mt-8 text-[2.4rem] leading-[1.05] font-normal tracking-[-0.015em] text-foreground sm:text-5xl lg:text-[3.6rem]"
          >
            Para ser sentido,
            <br />
            <em className="text-gold italic">não só visto.</em>
          </h2>

          <div className="mt-10 max-w-md space-y-5 text-[15px] leading-relaxed text-muted-foreground md:text-base">
            <p className="text-lg leading-relaxed text-foreground/85">
              Um espaço pensado em preto e luz quente, onde o atendimento é conduzido com calma.
            </p>
            <p>
              No Studio RD, o ambiente, o ritual e o resultado fazem parte do mesmo serviço. Cada
              visita é conduzida com atenção, do início ao acabamento final.
            </p>
          </div>

          <p className="mt-10 border-t border-border pt-6 text-[11px] font-medium uppercase tracking-[0.32em] text-foreground">
            Imagem, experiência e exclusividade.
          </p>
        </Reveal>

        <Reveal delay={1} className="lg:col-span-6 lg:col-start-7">
          <div className="grid grid-cols-12 gap-4 sm:gap-6">
            <figure className="col-span-7">
              <div className="overflow-hidden">
                <img
                  src={salao.src}
                  alt={salao.alt}
                  width={salao.width}
                  height={salao.height}
                  loading="lazy"
                  decoding="async"
                  className="aspect-[3/4] w-full object-cover transition-transform duration-[1.2s] ease-out motion-safe:hover:scale-[1.03]"
                />
              </div>
              <figcaption className="mt-3 text-[10px] uppercase tracking-[0.3em] text-muted-foreground">
                O salão
              </figcaption>
            </figure>

            <figure className="col-span-5 mt-16 sm:mt-28">
              <div className="overflow-hidden">
                <img
                  src={estacao.src}
                  alt={estacao.alt}
                  width={estacao.width}
                  height={estacao.height}
                  loading="lazy"
                  decoding="async"
                  className="aspect-[3/4] w-full object-cover transition-transform duration-[1.2s] ease-out motion-safe:hover:scale-[1.03]"
                />
              </div>
              <figcaption className="mt-3 text-[10px] uppercase tracking-[0.3em] text-muted-foreground">
                Estação de atendimento
              </figcaption>
            </figure>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
