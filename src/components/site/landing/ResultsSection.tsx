import { landingImages } from "./media";
import { Eyebrow } from "./primitives";
import { Reveal } from "./Reveal";

const resultados = [
  { foto: landingImages.resultadoDegrade, legenda: "Degradê" },
  { foto: landingImages.resultadoPenteado, legenda: "Penteado para trás" },
];

export function ResultsSection() {
  return (
    <section id="resultados" aria-labelledby="resultados-titulo">
      <div className="mx-auto max-w-7xl px-5 py-24 sm:px-6 lg:px-10 lg:py-32">
        <Reveal className="mx-auto max-w-2xl text-center">
          <Eyebrow centered>Resultados</Eyebrow>
          <h2
            id="resultados-titulo"
            className="font-display-landing mt-7 text-[2.4rem] leading-[1.05] font-normal tracking-[-0.015em] text-foreground sm:text-5xl lg:text-[3.6rem]"
          >
            O acabamento <em className="text-gold italic">fala por si.</em>
          </h2>
          <p className="mx-auto mt-6 max-w-sm text-[15px] text-muted-foreground">
            Fotos reais de atendimentos realizados no Studio RD.
          </p>
        </Reveal>

        <Reveal delay={1}>
          <div className="mx-auto mt-14 grid max-w-5xl grid-cols-2 gap-3 sm:gap-8 lg:mt-20">
            {resultados.map(({ foto, legenda }, index) => (
              <figure key={foto.src} className={index === 1 ? "mt-10 sm:mt-20" : undefined}>
                <div className="group overflow-hidden">
                  <img
                    src={foto.src}
                    alt={foto.alt}
                    width={foto.width}
                    height={foto.height}
                    loading="lazy"
                    decoding="async"
                    className="aspect-[4/5] w-full object-cover transition-transform duration-[1.2s] ease-out motion-safe:group-hover:scale-[1.03]"
                  />
                </div>
                <figcaption className="mt-4 flex items-baseline gap-3 text-[10px] uppercase tracking-[0.3em] text-muted-foreground sm:text-[11px]">
                  <span className="font-display-landing text-sm tracking-normal text-gold/70">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  {legenda}
                </figcaption>
              </figure>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}
