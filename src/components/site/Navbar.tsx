import { useEffect, useState } from "react";
import { getRouteApi, Link } from "@tanstack/react-router";
import { LogIn, LogOut, Menu, UserRound, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { BrandMark } from "./BrandMark";

const rootRoute = getRouteApi("__root__");

const navLinks = [
  { href: "/#essencia", label: "Essência" },
  { href: "/#servicos", label: "Serviços" },
  { href: "/#ritual", label: "Ritual" },
  { href: "/#assinatura", label: "RD Black" },
  { href: "/#contato", label: "Contato" },
];

const ctaSolid =
  "inline-flex h-11 items-center justify-center rounded-sm bg-gold px-6 text-[12px] font-medium uppercase tracking-[0.2em] text-gold-foreground transition-colors duration-300 hover:bg-accent-foreground";

const ctaOutline =
  "inline-flex h-11 items-center gap-2 rounded-sm border border-foreground/20 px-5 text-[12px] uppercase tracking-[0.16em] text-foreground/85 transition-colors duration-300 hover:border-gold hover:text-gold";

export function Navbar() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  const { usuario } = rootRoute.useRouteContext();

  const primeiroNome = usuario?.nome.trim().split(/\s+/)[0] ?? "";

  useEffect(() => {
    function onScroll() {
      setScrolled(window.scrollY > 24);
    }

    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });

    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Menu mobile aberto: trava a rolagem do fundo e fecha com Esc.
  useEffect(() => {
    if (!open) {
      return;
    }

    const overflowAnterior = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = overflowAnterior;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  // Volta ao layout desktop com o menu aberto: fecha para não deixar a página travada.
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 1024px)");

    function onChange() {
      if (desktop.matches) {
        setOpen(false);
      }
    }

    desktop.addEventListener("change", onChange);

    return () => desktop.removeEventListener("change", onChange);
  }, []);

  function fecharMenu() {
    setOpen(false);
  }

  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-50 transition-[background-color,backdrop-filter,border-color] duration-500",
        // Com o menu aberto o fundo é sólido e SEM backdrop-filter: o filtro
        // criaria um containing block e o painel `fixed` ficaria preso ao header.
        open
          ? "border-b border-border bg-background"
          : scrolled
            ? "border-b border-border bg-background/90 backdrop-blur-xl"
            : "border-b border-transparent bg-transparent",
      )}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5 sm:px-6 lg:h-20 lg:px-10">
        <Link to="/" className="rounded-sm" onClick={fecharMenu} aria-label="Studio RD — início">
          <BrandMark />
        </Link>

        <nav
          aria-label="Seções da página"
          className="hidden items-center gap-8 text-[12px] uppercase tracking-[0.2em] text-foreground/70 lg:flex xl:gap-10"
        >
          {navLinks.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="landing-underline py-1 transition-colors hover:text-foreground"
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-3">
          {!usuario ? (
            <>
              <Link
                to="/login"
                search={{ redirect: undefined }}
                className="hidden items-center gap-2 px-2 text-[12px] uppercase tracking-[0.16em] text-foreground/70 transition-colors hover:text-foreground lg:inline-flex"
              >
                <LogIn className="h-4 w-4" aria-hidden="true" />
                Entrar
              </Link>

              <Link to="/agendar" className={cn(ctaSolid, "hidden lg:inline-flex")}>
                Agendar
              </Link>
            </>
          ) : usuario.papel === "DONO" ? (
            <Link to="/admin" className={cn(ctaOutline, "hidden lg:inline-flex")}>
              <UserRound className="h-4 w-4 text-gold" aria-hidden="true" />
              {primeiroNome}
            </Link>
          ) : usuario.papel === "CLIENTE" ? (
            <>
              <Link
                to="/cliente"
                className="hidden items-center gap-2 px-2 text-[12px] uppercase tracking-[0.16em] text-foreground/70 transition-colors hover:text-foreground lg:inline-flex"
              >
                <UserRound className="h-4 w-4 text-gold" aria-hidden="true" />
                {primeiroNome}
              </Link>

              <Link to="/cliente/agendamentos" className={cn(ctaSolid, "hidden lg:inline-flex")}>
                Agendar
              </Link>
            </>
          ) : (
            <Link to="/funcionario" className={cn(ctaOutline, "hidden lg:inline-flex")}>
              <UserRound className="h-4 w-4 text-gold" aria-hidden="true" />
              {primeiroNome}
            </Link>
          )}

          {usuario && (
            <Link to="/logout" className={cn(ctaOutline, "hidden lg:inline-flex")}>
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Sair
            </Link>
          )}

          <button
            type="button"
            onClick={() => setOpen((estadoAtual) => !estadoAtual)}
            className="-mr-2 grid h-11 w-11 place-items-center rounded-sm text-foreground lg:hidden"
            aria-label={open ? "Fechar menu" : "Abrir menu"}
            aria-expanded={open}
            aria-controls="landing-mobile-menu"
          >
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {open && (
        <div
          id="landing-mobile-menu"
          className="landing-menu-panel fixed inset-x-0 top-16 bottom-0 overflow-y-auto bg-background lg:hidden"
        >
          <div className="flex min-h-full flex-col px-6 pt-8 pb-10">
            <nav aria-label="Seções da página">
              <ul className="border-t border-border">
                {navLinks.map((link, index) => (
                  <li key={link.href} className="border-b border-border">
                    <a
                      href={link.href}
                      onClick={fecharMenu}
                      className="flex items-baseline gap-5 py-4 text-foreground transition-colors hover:text-gold"
                    >
                      <span className="font-display-landing w-6 text-sm text-gold/70">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <span className="font-display-landing text-[1.75rem] leading-none">
                        {link.label}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </nav>

            <div className="mt-auto flex flex-col gap-3 pt-10">
              {!usuario ? (
                <>
                  <Link to="/agendar" onClick={fecharMenu} className={cn(ctaSolid, "h-12")}>
                    Agendar horário
                  </Link>

                  <Link
                    to="/login"
                    search={{ redirect: undefined }}
                    onClick={fecharMenu}
                    className={cn(ctaOutline, "h-12 justify-center")}
                  >
                    <LogIn className="h-4 w-4 text-gold" aria-hidden="true" />
                    Entrar
                  </Link>
                </>
              ) : usuario.papel === "DONO" ? (
                <Link
                  to="/admin"
                  onClick={fecharMenu}
                  className={cn(ctaOutline, "h-12 justify-center")}
                >
                  <UserRound className="h-4 w-4 text-gold" aria-hidden="true" />
                  Minha área — {primeiroNome}
                </Link>
              ) : usuario.papel === "CLIENTE" ? (
                <>
                  <Link
                    to="/cliente/agendamentos"
                    onClick={fecharMenu}
                    className={cn(ctaSolid, "h-12")}
                  >
                    Agendar
                  </Link>

                  <Link
                    to="/cliente"
                    onClick={fecharMenu}
                    className={cn(ctaOutline, "h-12 justify-center")}
                  >
                    <UserRound className="h-4 w-4 text-gold" aria-hidden="true" />
                    Minha área — {primeiroNome}
                  </Link>
                </>
              ) : (
                <Link
                  to="/funcionario"
                  onClick={fecharMenu}
                  className={cn(ctaOutline, "h-12 justify-center")}
                >
                  <UserRound className="h-4 w-4 text-gold" aria-hidden="true" />
                  Minha área — {primeiroNome}
                </Link>
              )}

              {usuario && (
                <Link
                  to="/logout"
                  onClick={fecharMenu}
                  className={cn(ctaOutline, "h-12 justify-center text-muted-foreground")}
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  Sair
                </Link>
              )}
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
