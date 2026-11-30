import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Menu, Mic, MonitorDown, X } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { Brand, BrandMark } from "@/components/Brand";
import { Reveal } from "@/components/Reveal";

const WINDOWS_DOWNLOAD = "/api/download/windows";

const FOUNDERS = [
  {
    name: "Henkyaa Japheth Terna",
    role: "Founder and CEO",
    initials: "HJ",
    photo: "/team/henkyaa-japheth.jpg",
    focus: "Product, engineering, applied AI",
    bio: [
      "Henkyaa Japheth Terna is the founder and CEO of JotBox. He is a software developer and entrepreneur with a background in Computer Science and Engineering, and he leads the company's product direction, engineering, and applied AI work.",
      "He started JotBox from a simple observation: the most valuable knowledge in most organisations is spoken in meetings, lectures, and calls, then lost. His focus is turning that speech into structured notes people can search, share, and act on, without asking anyone to change how they meet.",
      "He works directly on the transcription and notes pipeline, from speech recognition for Nigerian accents and Pidgin to the reports that reach the customer, and he measures each release against recordings from real rooms rather than clean test audio.",
    ],
  },
  {
    name: "Osifo Emmanuel",
    role: "Co-founder and Head of Growth",
    initials: "OE",
    photo: null,
    focus: "Growth, testing, brand",
    bio: [
      "Osifo Emmanuel is co-founder and Head of Growth at JotBox. He is an engineer, product tester, and brand builder, and he owns how JotBox reaches teams and how it feels once they are inside it.",
      "He leads the growth side of the company: positioning, messaging, distribution, and the partnerships that bring JotBox into new rooms. He also runs product testing, taking early builds into real meetings and lectures and turning what breaks into clear, prioritised fixes for the engineering team.",
      "His work keeps the brand honest. Every claim JotBox makes is expected to be something he has tested himself, and customer feedback is treated as a direct input to the next release rather than a report that sits in a folder.",
    ],
  },
];

export default function Team() {
  const { user } = useAuth();
  const signedIn = Boolean(user);
  const [menuOpen, setMenuOpen] = useState(false);
  const authHref = "/auth?next=%2Fapp";
  const appHref = signedIn ? "/app" : authHref;
  const startHref = signedIn ? "/listen" : "/auth?next=%2Flisten";

  useEffect(() => {
    document.title = "The team behind JotBox";
  }, []);

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <header className="sticky top-0 z-40 bg-[#12362c]">
        <div className="mx-auto flex h-16 max-w-[1320px] items-center justify-between px-4 sm:px-6 lg:px-8">
          <Brand tone="onDark" />
          <nav className="hidden items-center gap-6 text-[14px] font-medium text-[#c5d0c7] md:flex">
            <a href="/#how" className="nav-link nav-link-hero transition-colors hover:text-[#f5f1e4]">
              How it works
            </a>
            <a href="/#pidgin" className="nav-link nav-link-hero transition-colors hover:text-[#f5f1e4]">
              Pidgin &amp; tone
            </a>
            <a href="/#result" className="nav-link nav-link-hero transition-colors hover:text-[#f5f1e4]">
              The notes
            </a>
            <a href="/#pricing" className="nav-link nav-link-hero transition-colors hover:text-[#f5f1e4]">
              Pricing
            </a>
            <Link to="/team" className="nav-link nav-link-hero text-[#f5f1e4]">
              Team
            </Link>
            <a
              href={WINDOWS_DOWNLOAD}
              className="nav-link nav-link-hero flex items-center gap-1.5 transition-colors hover:text-[#f5f1e4]"
            >
              <MonitorDown className="h-3.5 w-3.5" />
              Download
            </a>
          </nav>
          <div className="flex items-center gap-1.5">
            {!signedIn && (
              <Link to={authHref} className="btn btn-hero-line btn-sm hidden sm:inline-flex">
                Sign in
              </Link>
            )}
            <Link to={appHref} className="btn btn-cream btn-sm hidden sm:inline-flex">
              {signedIn ? "Open JotBox" : "Get started"}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <button
              type="button"
              className="icon-btn icon-btn-hero md:hidden"
              onClick={() => setMenuOpen((value) => !value)}
              aria-expanded={menuOpen}
              aria-controls="team-menu"
              aria-label={menuOpen ? "Close menu" : "Open menu"}
            >
              {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {menuOpen && (
          <div id="team-menu" className="mobile-sheet border-t border-line bg-paper px-4 pb-5 pt-3 md:hidden">
            <nav className="flex flex-col">
              {[
                { href: "/#how", label: "How it works" },
                { href: "/#pidgin", label: "Pidgin & tone" },
                { href: "/#result", label: "The notes" },
                { href: "/#pricing", label: "Pricing" },
                { href: "/team", label: "Team" },
              ].map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center justify-between border-b border-line py-3 text-[15px] font-medium text-soft"
                >
                  {item.label}
                  <ArrowRight className="h-3.5 w-3.5 text-faint" />
                </a>
              ))}
              <a
                href={WINDOWS_DOWNLOAD}
                onClick={() => setMenuOpen(false)}
                className="flex items-center justify-between py-3 text-[15px] font-medium text-soft"
              >
                Download for Windows
                <MonitorDown className="h-3.5 w-3.5 text-faint" />
              </a>
            </nav>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-[13px] font-medium text-muted">
              <Link to="/privacy" onClick={() => setMenuOpen(false)}>
                Privacy policy
              </Link>
              <Link to="/terms" onClick={() => setMenuOpen(false)}>
                Terms
              </Link>
              <Link to="/refunds" onClick={() => setMenuOpen(false)}>
                Refunds
              </Link>
            </div>
            <div className="mt-4 flex flex-col gap-2">
              <Link to={appHref} className="btn btn-primary w-full" onClick={() => setMenuOpen(false)}>
                {signedIn ? "Open JotBox" : "Get started"}
              </Link>
              {!signedIn && (
                <Link to={authHref} className="btn btn-line w-full" onClick={() => setMenuOpen(false)}>
                  Sign in
                </Link>
              )}
            </div>
          </div>
        )}
      </header>

      <main>
        <section className="hero-top-flat relative overflow-hidden">
          <div className="hero-grid pointer-events-none absolute inset-0" />
          <div className="hero-orb absolute -left-24 top-4 h-64 w-64 rounded-full bg-[#2f705b]/35 blur-3xl" />
          <div className="hero-orb-slow absolute -right-16 bottom-0 h-72 w-72 rounded-full bg-[#d6b97d]/20 blur-3xl" />
          <div className="relative mx-auto max-w-[1320px] px-4 pb-10 pt-10 sm:px-6 sm:pb-14 sm:pt-14 lg:px-8 lg:pb-20 lg:pt-20">
            <div className="fade-up max-w-[46rem]">
              <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-[#dcc69b]">The team</p>
              <h1 className="mt-3 text-[2.6rem] font-semibold leading-[1.03] tracking-[-0.05em] text-[#f5f1e4] sm:text-[3.5rem]">
                Two builders,
                <br />
                <em className="font-normal italic text-[#dcc69b]">one clear job.</em>
              </h1>
              <p className="mt-4 max-w-[44ch] text-[15.5px] leading-6 text-[#c5d0c7] sm:text-[16.5px] sm:leading-7">
                JotBox is small on purpose. The people who design the notes are the same people who test them in real
                rooms, with real Pidgin, and fix what breaks.
              </p>
              <div className="mt-7 flex w-full flex-col items-stretch gap-2.5 sm:w-auto sm:flex-row sm:items-center">
                <Link to={startHref} className="btn btn-lg btn-cream w-full sm:w-auto">
                  <Mic className="h-4 w-4" />
                  Start a capture
                </Link>
                <a href="/#how" className="btn btn-lg btn-hero-line w-full sm:w-auto">
                  See how it works
                  <ArrowRight className="h-4 w-4" />
                </a>
              </div>
            </div>
          </div>
          <div className="relative h-14 w-full bg-gradient-to-b from-transparent via-paper/55 to-paper sm:h-20" aria-hidden />
        </section>

        <section className="mx-auto max-w-[1320px] px-4 pt-4 sm:px-6 lg:px-8">
          <Reveal>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="kicker">Who is behind JotBox</p>
                <h2 className="mt-2 text-[26px] font-semibold tracking-[-0.035em] text-ink sm:text-[32px]">
                  The founders
                </h2>
              </div>
              <p className="max-w-[36ch] text-[14px] leading-6 text-muted">
                Questions, feedback, or a room that JotBox should handle better? Write to us. A founder reads it.
              </p>
            </div>
          </Reveal>

          <div className="mt-7 grid gap-4 md:grid-cols-2">
            {FOUNDERS.map((person, index) => (
              <Reveal key={person.name} delay={index * 90} className="h-full">
                <article className="card flex h-full flex-col p-5 sm:p-7">
                  <div className="flex items-start gap-4">
                    {person.photo ? (
                      <img
                        src={person.photo}
                        alt={`Portrait of ${person.name}`}
                        loading="lazy"
                        className="h-20 w-20 flex-none rounded-2xl object-cover shadow-sm ring-1 ring-line sm:h-24 sm:w-24"
                      />
                    ) : (
                      <span
                        className="grid h-20 w-20 flex-none place-items-center rounded-2xl bg-[#12362c] text-[20px] font-semibold tracking-[-0.02em] text-[#f5f1e4] shadow-sm sm:h-24 sm:w-24"
                        aria-hidden="true"
                      >
                        {person.initials}
                      </span>
                    )}
                    <div className="min-w-0">
                      <h3 className="text-[19px] font-semibold tracking-[-0.03em] text-ink">{person.name}</h3>
                      <p className="mt-1 text-[13.5px] font-medium text-accent">{person.role}</p>
                      <p className="mt-1.5 text-[12.5px] text-faint">{person.focus}</p>
                    </div>
                  </div>
                  <div className="mt-5 space-y-3 text-[14.5px] leading-6 text-soft">
                    {person.bio.map((paragraph) => (
                      <p key={paragraph}>{paragraph}</p>
                    ))}
                  </div>
                </article>
              </Reveal>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-[1320px] px-4 pt-12 sm:px-6 lg:px-8">
          <Reveal>
            <div className="card-quiet grid gap-6 p-6 sm:p-8 md:grid-cols-[1.1fr_0.9fr] md:items-center">
              <div>
                <p className="kicker">How we work</p>
                <h2 className="mt-2 text-[24px] font-semibold tracking-[-0.035em] text-ink sm:text-[28px]">
                  Close to the room, close to the words.
                </h2>
                <p className="mt-3 max-w-[52ch] text-[14.5px] leading-6 text-soft">
                  Every change is tested against real meetings and lectures, including Nigerian Pidgin. If the notes
                  stop sounding like the room, that is a bug, not a style choice.
                </p>
              </div>
              <div className="grid gap-2.5 text-[13.5px] text-soft">
                {[
                  "The recording stays on the device unless you choose otherwise.",
                  "Pidgin and local names keep their shape in the transcript.",
                  "The report is judged by whether it is useful tomorrow.",
                ].map((line) => (
                  <div key={line} className="flex items-start gap-2.5 rounded-xl border border-line bg-raised px-3.5 py-3">
                    <span className="mt-1.5 h-1.5 w-1.5 flex-none rounded-full bg-accent" />
                    {line}
                  </div>
                ))}
              </div>
            </div>
          </Reveal>
        </section>

        <section className="mx-auto max-w-[1320px] px-4 pb-4 pt-12 sm:px-6 lg:px-8">
          <Reveal>
            <div className="hero-ink relative overflow-hidden rounded-[1.6rem] p-7 shadow-float sm:p-10">
              <div className="hero-grid pointer-events-none absolute inset-0" />
              <div className="relative flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
                <div className="max-w-[46ch]">
                  <div className="flex items-center gap-2.5">
                    <BrandMark className="h-9 w-9" />
                    <span className="text-[13px] font-semibold uppercase tracking-[0.14em] text-[#dcc69b]">
                      Talk to the founders
                    </span>
                  </div>
                  <h2 className="mt-4 text-[26px] font-semibold leading-[1.1] tracking-[-0.04em] text-[#f5f1e4] sm:text-[32px]">
                    Bring us the meeting that JotBox should have caught.
                  </h2>
                  <p className="mt-3 text-[14.5px] leading-6 text-[#c5d0c7]">
                    We read every message. Tell us what went wrong, what mattered, or what your team needs next.
                  </p>
                </div>
                <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row md:flex-col lg:flex-row">
                  <a href="mailto:hello@jotbox.online?subject=JotBox%20feedback" className="btn btn-lg btn-cream">
                    Email the team
                    <ArrowRight className="h-4 w-4" />
                  </a>
                  <Link to={startHref} className="btn btn-lg btn-hero-line">
                    Try JotBox
                  </Link>
                </div>
              </div>
            </div>
          </Reveal>
        </section>
      </main>

      <footer className="mx-auto mt-12 max-w-[1320px] border-t border-line px-4 py-6 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Brand />
          <p className="text-[12.5px] text-faint">Notes for the room and the call. Built for the way we meet.</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] font-medium text-muted">
            <a href="/#how" className="tap-link transition-colors hover:text-ink">
              How it works
            </a>
            <a href="/#pricing" className="tap-link transition-colors hover:text-ink">
              Pricing
            </a>
            <Link to="/team" className="tap-link transition-colors hover:text-ink">
              Team
            </Link>
            <a href={WINDOWS_DOWNLOAD} className="tap-link transition-colors hover:text-ink">
              Download for Windows
            </a>
            <Link to={signedIn ? "/app" : authHref} className="tap-link transition-colors hover:text-ink">
              {signedIn ? "Open JotBox" : "Sign in"}
            </Link>
            <a href="https://github.com/luisjjj/Jotbox" className="tap-link transition-colors hover:text-ink">
              GitHub
            </a>
            <Link to="/privacy" className="tap-link transition-colors hover:text-ink">
              Privacy policy
            </Link>
            <Link to="/terms" className="tap-link transition-colors hover:text-ink">
              Terms
            </Link>
            <Link to="/refunds" className="tap-link transition-colors hover:text-ink">
              Refunds
            </Link>
          </div>
        </div>
        <p className="mt-5 text-[12px] text-faint">
          © {new Date().getFullYear()} JotBox. Recordings stay on your device. Notes follow you only when you sign in.
        </p>
      </footer>
    </div>
  );
}
