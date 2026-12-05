import { landingImages, landingVideos } from "./media";
import { MediaVideo } from "./MediaVideo";
import { Eyebrow } from "./primitives";
import { Reveal } from "./Reveal";

export function RitualSection() {
  const vapor = landingImages.ritualVapor;

  return (
    <section
      id="ritual"
      aria-labelledby="ritual-titulo"
      className="border-y border-border bg-gradient-dark"
    >
      <div className="mx-auto max-w-7xl px-5 py-24 sm:px-6 lg:px-10 lg:py-32">
        <div className="grid gap-14 lg:grid-cols-12 lg:gap-10">
          <Reveal className="lg:col-span-5 lg:self-center">
            <Eyebrow>O ritual</Eyebrow>
            <h2
              id="ritual-titulo"
              className="font-display-landing mt-7 text-[2.2rem] leading-[1.08] font-normal tracking-[-0.015em] text-foreground sm:text-5xl lg:text-[3.3rem]"
            >
              Cada etapa conduzida <em className="text-gold italic">com cuidado.</em>
            </h2>
            <p className="mt-7 max-w-md text-[15px] leading-relaxed text-muted-foreground md:text-base">
              Do corte ao acabamento, o processo no Studio RD é feito com precisão e sem pressa —
              encerrando com um ritual de vapor que marca a experiência.
            </p>

            <ol className="mt-10 max-w-md border-t border-border">
              {[...landingVideos.ritual.map((clip) => clip.caption), "Ritual com vapor"].map(
                (etapa, index) => (
                  <li
                    key={etapa}
                    className="flex items-baseline gap-5 border-b border-border py-4 text-foreground/90"
                  >
                    <span className="font-display-landing w-6 text-sm text-gold/70">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="font-display-landing text-lg">{etapa}</span>
                  </li>
                ),
              )}
            </ol>
          </Reveal>

          <Reveal delay={1} className="lg:col-span-6 lg:col-start-7">
            <figure className="relative overflow-hidden">
              <img
                src={vapor.src}
                alt={vapor.alt}
                width={vapor.width}
                height={vapor.height}
                loading="lazy"
                decoding="async"
                className="aspect-[4/5] w-full object-cover"
                style={{ objectPosition: "40% 45%" }}
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-background/90 to-transparent"
              />
              <figcaption className="absolute bottom-5 left-5 text-[11px] uppercase tracking-[0.3em] text-gold sm:left-6">
                Ritual com vapor
              </figcaption>
            </figure>
          </Reveal>
        </div>

        <Reveal delay={1} className="mt-16 lg:mt-24">
          <ul
            aria-label="Momentos do atendimento no Studio RD"
            className="landing-scrollbar-hidden -mx-5 flex snap-x snap-mandatory gap-4 overflow-x-auto px-5 pb-2 sm:-mx-6 sm:px-6 lg:mx-0 lg:grid lg:grid-cols-3 lg:gap-8 lg:overflow-visible lg:px-0"
          >
            {landingVideos.ritual.map((clip, index) => (
              <li key={clip.src} className="w-[72%] shrink-0 snap-start sm:w-[44%] lg:w-auto">
                <MediaVideo
                  src={clip.src}
                  width={clip.width}
                  height={clip.height}
                  fallback={clip.fallback}
                  className="aspect-[4/5]! w-full"
                />
                <p className="mt-4 flex items-baseline gap-3 text-[11px] uppercase tracking-[0.3em] text-muted-foreground">
                  <span className="font-display-landing text-sm tracking-normal text-gold/70">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  {clip.caption}
                </p>
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
    </section>
  );
}
