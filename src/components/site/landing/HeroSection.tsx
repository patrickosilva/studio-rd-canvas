import { ArrowDown } from "lucide-react";

import { landingImages, landingVideos } from "./media";
import { MediaVideo } from "./MediaVideo";
import { CtaLink, Eyebrow } from "./primitives";

const destaques = ["Agendamento online", "Assinatura RD Black", "Produtos premium"];

export function HeroSection() {
  return (
    <section
      id="hero"
      aria-labelledby="hero-titulo"
      className="relative isolate flex min-h-[100svh] flex-col overflow-hidden"
    >
      {/* Fotografia/vídeo real do atendimento. No mobile ocupa o topo da tela
          (o rosto fica livre do texto); a partir do lg sangra pela direita e se
          funde ao preto da marca. */}
      <div className="absolute inset-x-0 top-0 -z-10 h-[66svh] lg:inset-y-0 lg:left-[34%] lg:h-auto">
        <div className="landing-hero-media h-full w-full">
          <MediaVideo
            src={landingVideos.hero.src}
            width={landingVideos.hero.width}
            height={landingVideos.hero.height}
            fallback={landingImages.ritualVapor}
            priority
            objectPosition="38% 40%"
            className="absolute inset-0 h-full w-full"
          />
        </div>
      </div>

      {/* Véus para leitura: base escura no mobile, fusão lateral no desktop. */}
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 -z-10 h-[66svh] bg-gradient-to-t from-background via-background/30 to-transparent lg:hidden"
      />
      <div
        aria-hidden="true"
        className="absolute inset-y-0 left-[34%] -z-10 hidden w-[38%] bg-gradient-to-r from-background via-background/60 to-transparent lg:block"
      />
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 -z-10 h-40 bg-gradient-to-b from-background/80 to-transparent"
      />
      <div
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 -z-10 hidden h-48 bg-gradient-to-t from-background to-transparent lg:block"
      />

      <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col px-5 pt-[50svh] pb-14 sm:px-6 lg:justify-center lg:px-10 lg:pt-32 lg:pb-16">
        <div className="max-w-2xl">
          <Eyebrow className="landing-rise">Studio RD · Barbearia</Eyebrow>

          <h1
            id="hero-titulo"
            className="font-display-landing landing-rise landing-rise-1 mt-7 text-[2.7rem] leading-[1.02] font-normal tracking-[-0.01em] text-foreground sm:text-6xl lg:text-[4.6rem] xl:text-[5.2rem]"
          >
            Mais que um corte,
            <br />
            uma <em className="text-gold italic">experiência</em>
            <br />
            de cuidado masculino.
          </h1>

          <p className="landing-rise landing-rise-2 mt-7 max-w-md text-base leading-relaxed text-foreground/75 md:text-lg">
            Atendimento conduzido com calma, do corte ao acabamento, em um espaço pensado em preto e
            luz quente.
          </p>

          <div className="landing-rise landing-rise-3 mt-9 flex flex-col gap-3 sm:flex-row">
            <CtaLink href="/agendar">Agendar horário</CtaLink>
            <CtaLink href="#servicos" variant="outline">
              Conhecer serviços
            </CtaLink>
          </div>

          <p className="landing-rise landing-rise-3 mt-6 max-w-sm text-xs leading-relaxed text-muted-foreground">
            Agende sem criar conta. Para assinar o RD Black ou acompanhar seu histórico,{" "}
            <a
              href="/login"
              className="text-foreground/85 underline decoration-gold/60 underline-offset-4 transition-colors hover:text-gold"
            >
              entre na sua conta
            </a>
            .
          </p>
        </div>
      </div>

      <div className="mx-auto hidden w-full max-w-7xl px-10 pb-8 lg:block">
        <div className="flex items-center justify-between border-t border-foreground/10 pt-6">
          <a
            href="#essencia"
            className="group inline-flex items-center gap-3 text-[11px] uppercase tracking-[0.3em] text-muted-foreground transition-colors hover:text-gold"
          >
            <ArrowDown
              className="h-4 w-4 transition-transform duration-300 motion-safe:group-hover:translate-y-0.5"
              aria-hidden="true"
            />
            Conheça o Studio
          </a>

          {/* Só a partir do xl: entre 1024 e 1279px a lista encostaria no
              botão flutuante do WhatsApp. */}
          <ul className="hidden gap-8 text-[11px] uppercase tracking-[0.24em] text-muted-foreground xl:flex">
            {destaques.map((item) => (
              <li key={item} className="flex items-center gap-3">
                <span aria-hidden="true" className="h-1 w-1 rounded-full bg-gold" />
                {item}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
