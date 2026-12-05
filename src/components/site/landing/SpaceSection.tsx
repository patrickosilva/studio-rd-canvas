import { landingImages } from "./media";
import { Eyebrow } from "./primitives";
import { Reveal } from "./Reveal";

export function SpaceSection() {
  const espelho = landingImages.ambienteEspelho;
  const detalhe = landingImages.ambienteDetalhe;

  return (
    <section id="ambiente" aria-labelledby="ambiente-titulo" className="border-t border-border">
      <div className="mx-auto grid max-w-7xl gap-12 px-5 py-24 sm:px-6 lg:grid-cols-12 lg:gap-10 lg:px-10 lg:py-32">
        <Reveal className="lg:col-span-7">
          <figure className="overflow-hidden">
            <img
              src={espelho.src}
              alt={espelho.alt}
              width={espelho.width}
              height={espelho.height}
              loading="lazy"
              decoding="async"
              className="aspect-[4/5] w-full object-cover transition-transform duration-[1.2s] ease-out motion-safe:hover:scale-[1.03]"
            />
          </figure>
        </Reveal>

        <div className="flex flex-col justify-between gap-12 lg:col-span-4 lg:col-start-9">
          <Reveal delay={1} className="lg:pt-10">
            <Eyebrow>Ambiente</Eyebrow>
            <h2
              id="ambiente-titulo"
              className="font-display-landing mt-7 text-[2.2rem] leading-[1.08] font-normal tracking-[-0.015em] text-foreground sm:text-5xl lg:text-[3rem]"
            >
              Sinta o lugar <em className="text-gold italic">antes de chegar.</em>
            </h2>
            <p className="mt-7 text-[15px] leading-relaxed text-muted-foreground md:text-base">
              Preto, grafite e luz quente compõem o espaço do Studio RD — uma atmosfera intimista
              pensada para o atendimento.
            </p>
          </Reveal>

          <Reveal delay={2}>
            <figure className="overflow-hidden">
              <img
                src={detalhe.src}
                alt={detalhe.alt}
                width={detalhe.width}
                height={detalhe.height}
                loading="lazy"
                decoding="async"
                className="aspect-[4/3] w-full object-cover transition-transform duration-[1.2s] ease-out motion-safe:hover:scale-[1.03]"
                style={{ objectPosition: "50% 35%" }}
              />
            </figure>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
