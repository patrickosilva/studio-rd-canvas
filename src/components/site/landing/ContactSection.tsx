import { CalendarDays, Instagram } from "lucide-react";

import { INSTAGRAM_HANDLE, INSTAGRAM_LINK } from "../Footer";
import { WhatsAppIcon } from "../WhatsAppIcon";
import { WHATSAPP_DISPLAY, WHATSAPP_LINK } from "../WhatsAppButton";
import { juntarDias, montarHorarioFuncionamento } from "./horarios";
import { Eyebrow } from "./primitives";
import { Reveal } from "./Reveal";

export function ContactSection() {
  const linhas = montarHorarioFuncionamento();
  const abertos = linhas.filter((linha) => linha.horario);
  const fechados = linhas.filter((linha) => !linha.horario).map((linha) => linha.dias);

  return (
    <section id="contato" aria-labelledby="contato-titulo" className="border-t border-border">
      <div className="mx-auto grid max-w-7xl gap-14 px-5 py-24 sm:px-6 lg:grid-cols-12 lg:gap-10 lg:px-10 lg:py-32">
        <Reveal className="lg:col-span-5">
          <Eyebrow>Visite o Studio RD</Eyebrow>
          <h2
            id="contato-titulo"
            className="font-display-landing mt-7 text-[2.2rem] leading-[1.08] font-normal tracking-[-0.015em] text-foreground sm:text-5xl"
          >
            Horários <em className="text-gold italic">e contato.</em>
          </h2>
          <p className="mt-6 max-w-sm text-[15px] leading-relaxed text-muted-foreground">
            Reserve seu horário pelo agendamento online. Para dúvidas, fale com a equipe pelo
            WhatsApp.
          </p>
        </Reveal>

        <Reveal delay={1} className="grid gap-12 sm:grid-cols-2 lg:col-span-6 lg:col-start-7">
          <div>
            <h3 className="text-[11px] font-medium uppercase tracking-[0.3em] text-foreground">
              Atendimento
            </h3>
            <dl className="mt-6 border-t border-border text-sm">
              {abertos.map((linha) => (
                <div
                  key={linha.dias}
                  className="flex items-baseline justify-between gap-4 border-b border-border py-3.5"
                >
                  <dt className="text-foreground/85">{linha.dias}</dt>
                  <dd className="tabular-nums text-muted-foreground">{linha.horario}</dd>
                </div>
              ))}
              {fechados.length > 0 && (
                <div className="flex items-baseline justify-between gap-4 border-b border-border py-3.5">
                  <dt className="text-foreground/85">{juntarDias(fechados)}</dt>
                  <dd className="text-muted-foreground">Fechado</dd>
                </div>
              )}
            </dl>
          </div>

          <div>
            <h3 className="text-[11px] font-medium uppercase tracking-[0.3em] text-foreground">
              Contato
            </h3>
            <ul className="mt-6 border-t border-border text-sm">
              <li className="border-b border-border">
                <a
                  href="/agendar"
                  className="flex items-center gap-3 py-3.5 text-foreground/85 transition-colors hover:text-gold"
                >
                  <CalendarDays className="h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
                  Agendamento online
                </a>
              </li>
              <li className="border-b border-border">
                <a
                  href={WHATSAPP_LINK}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-3 py-3.5 whitespace-nowrap text-foreground/85 transition-colors hover:text-gold"
                >
                  <WhatsAppIcon className="h-4 w-4 shrink-0 text-gold" />
                  {WHATSAPP_DISPLAY}
                  <span className="sr-only">(abre o WhatsApp em nova aba)</span>
                </a>
              </li>
              <li className="border-b border-border">
                <a
                  href={INSTAGRAM_LINK}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-3 py-3.5 text-foreground/85 transition-colors hover:text-gold"
                >
                  <Instagram className="h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
                  {INSTAGRAM_HANDLE}
                  <span className="sr-only">(abre o Instagram em nova aba)</span>
                </a>
              </li>
            </ul>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
