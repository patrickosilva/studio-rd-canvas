import { Instagram } from "lucide-react";

import { BrandMark } from "./BrandMark";
import { resumoDiasAbertos } from "./landing/horarios";
import { WhatsAppIcon } from "./WhatsAppIcon";
import { WHATSAPP_DISPLAY, WHATSAPP_LINK } from "./WhatsAppButton";

export const INSTAGRAM_HANDLE = "@studiord__00";
export const INSTAGRAM_LINK = "https://instagram.com/studiord__00";

const navegacao = [
  { href: "/#essencia", label: "Essência" },
  { href: "/#servicos", label: "Serviços" },
  { href: "/#ritual", label: "Ritual" },
  { href: "/#ambiente", label: "Ambiente" },
  { href: "/#assinatura", label: "RD Black" },
  { href: "/#contato", label: "Contato" },
];

const acesso = [
  { href: "/agendar", label: "Agendar horário" },
  { href: "/login", label: "Entrar" },
  { href: "/cadastro", label: "Criar cadastro" },
];

const legais = [
  { href: "/termos", label: "Termos de uso" },
  { href: "/privacidade", label: "Privacidade" },
  { href: "/cookies", label: "Cookies" },
];

const tituloColuna = "text-[11px] font-medium uppercase tracking-[0.3em] text-foreground";
const linkColuna = "landing-underline text-foreground/70 transition-colors hover:text-gold";

export function Footer() {
  const dias = resumoDiasAbertos();

  return (
    <footer className="border-t border-border bg-surface">
      <div className="mx-auto grid max-w-7xl grid-cols-2 gap-x-8 gap-y-12 px-5 pt-20 pb-14 sm:px-6 lg:grid-cols-12 lg:gap-10 lg:px-10">
        <div className="col-span-2 lg:col-span-4">
          <a href="/" aria-label="Studio RD — início" className="inline-block rounded-sm">
            <BrandMark />
          </a>

          <p className="mt-6 max-w-xs text-sm leading-relaxed text-muted-foreground">
            Barbearia premium. Imagem, experiência e exclusividade.
          </p>

          <div className="mt-6 flex gap-3">
            <a
              href={INSTAGRAM_LINK}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Instagram ${INSTAGRAM_HANDLE} (abre em nova aba)`}
              className="grid h-10 w-10 place-items-center rounded-full border border-border text-foreground/75 transition-colors hover:border-gold hover:text-gold"
            >
              <Instagram className="h-4 w-4" aria-hidden="true" />
            </a>
            <a
              href={WHATSAPP_LINK}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="WhatsApp do Studio RD (abre em nova aba)"
              className="grid h-10 w-10 place-items-center rounded-full border border-border text-foreground/75 transition-colors hover:border-gold hover:text-gold"
            >
              <WhatsAppIcon className="h-4 w-4" />
            </a>
          </div>
        </div>

        <nav aria-label="Rodapé — navegação" className="lg:col-span-2 lg:col-start-6">
          <h2 className={tituloColuna}>Explore</h2>
          <ul className="mt-6 space-y-3 text-sm">
            {navegacao.map((item) => (
              <li key={item.href}>
                <a href={item.href} className={linkColuna}>
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="lg:col-span-2">
          <h2 className={tituloColuna}>Acesso</h2>
          <ul className="mt-6 space-y-3 text-sm">
            {acesso.map((item) => (
              <li key={item.href}>
                <a href={item.href} className={linkColuna}>
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </div>

        <div className="col-span-2 lg:col-span-3">
          <h2 className={tituloColuna}>Atendimento</h2>
          <ul className="mt-6 space-y-3 text-sm">
            {dias && (
              <li className="text-foreground/70">
                {dias}
                <a href="/#contato" className={`${linkColuna} ml-2 text-gold/90`}>
                  ver horários
                </a>
              </li>
            )}
            <li>
              <a
                href={WHATSAPP_LINK}
                target="_blank"
                rel="noopener noreferrer"
                className={`${linkColuna} whitespace-nowrap`}
              >
                {WHATSAPP_DISPLAY}
              </a>
            </li>
            <li>
              <a
                href={INSTAGRAM_LINK}
                target="_blank"
                rel="noopener noreferrer"
                className={linkColuna}
              >
                {INSTAGRAM_HANDLE}
              </a>
            </li>
          </ul>
        </div>
      </div>

      <div className="mx-auto max-w-7xl px-5 sm:px-6 lg:px-10">
        <div className="flex flex-col gap-4 border-t border-border py-7 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <span>© {new Date().getFullYear()} Studio RD. Todos os direitos reservados.</span>
          <ul className="flex flex-wrap gap-x-6 gap-y-2">
            {legais.map((item) => (
              <li key={item.href}>
                <a href={item.href} className="transition-colors hover:text-gold">
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </footer>
  );
}
