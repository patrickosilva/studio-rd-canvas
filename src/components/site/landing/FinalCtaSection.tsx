import { landingImages } from "./media";
import { CtaLink, Eyebrow } from "./primitives";
import { Reveal } from "./Reveal";

export function FinalCtaSection() {
  return (
    <section
      aria-labelledby="cta-final-titulo"
      className="relative isolate overflow-hidden border-t border-border"
    >
      <img
        src={landingImages.ambienteSalaoAmplo.src}
        alt=""
        aria-hidden="true"
        loading="lazy"
        decoding="async"
        className="absolute inset-0 -z-10 h-full w-full object-cover"
        style={{ objectPosition: "50% 55%" }}
      />

      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-background/80" />
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-gradient-to-b from-background via-transparent to-background"
      />

      <Reveal className="relative mx-auto max-w-3xl px-5 py-28 text-center sm:px-6 lg:py-44">
        <Eyebrow centered>Studio RD Black</Eyebrow>

        <h2
          id="cta-final-titulo"
          className="font-display-landing mt-8 text-[2.4rem] leading-[1.05] font-normal tracking-[-0.015em] text-foreground sm:text-5xl lg:text-[4rem]"
        >
          Pronto para entrar no <em className="text-gold italic">padrão Studio RD?</em>
        </h2>

        <p className="mx-auto mt-7 max-w-md text-[15px] leading-relaxed text-foreground/75 md:text-base">
          Agende em poucos passos, sem criar conta. Para assinar e acompanhar seus benefícios, entre
          na sua conta.
        </p>

        <div className="mt-10 flex flex-col justify-center gap-3 sm:flex-row">
          <CtaLink href="/agendar">Agendar agora</CtaLink>
          <CtaLink href="/login" variant="outline">
            Entrar na minha conta
          </CtaLink>
        </div>
      </Reveal>
    </section>
  );
}
