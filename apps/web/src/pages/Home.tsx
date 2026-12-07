import { useEffect, useMemo, type ReactNode } from "react";
import clsx from "clsx";
import { format, isSameDay, startOfDay, subDays } from "date-fns";
import { ArrowRight, ClipboardList, Copy, Download, GraduationCap, Layers, Mic, Printer } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "react-hot-toast";
import { useAuth } from "@/auth/AuthProvider";
import { useEngine } from "@/engine/SessionEngine";
import { EmptyState } from "@/components/EmptyState";
import { SessionStatusChip } from "@/components/SessionRow";
import { UpcomingMeetings } from "@/components/UpcomingMeetings";
import { copyNotes, downloadMarkdown, printSession } from "@/lib/exportNotes";
import { KIND_META } from "@/lib/format";
import { isLeanRole, type DashboardRole } from "@/lib/roles";
import { useSessions } from "@/lib/store";
import { loadSampleSessions } from "@/lib/seed";
import type { Session, SessionKind } from "@/lib/types";

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function shortMinutes(seconds: number) {
  if (!seconds) return "No time kept";
  return `${Math.max(1, Math.round(seconds / 60))} min`;
}

function uniqueSpeakers(session: Session) {
  return new Set(session.transcript.map((line) => line.speaker?.trim()).filter(Boolean)).size;
}

function relativeDay(timestamp: number) {
  const date = new Date(timestamp);
  if (isSameDay(date, new Date())) return "Today";
  if (isSameDay(date, subDays(new Date(), 1))) return "Yesterday";
  return format(date, "d MMM");
}

type HomeCopy = {
  lede: string;
  eyebrow: string;
  heroTitle: string;
  heroBody: string;
  recentTitle: string;
  toolsTitle: string;
};

const HOME_COPY: Record<DashboardRole, HomeCopy> = {
  student: {
    lede: "Your lecture notes, with the words kept beside them.",
    eyebrow: "A clear space to listen",
    heroTitle: "What should JotBox remember?",
    heroBody: "Record the room or bring the audio later. The finished note and the spoken words stay together.",
    recentTitle: "Recent lecture notes",
    toolsTitle: "Study tools",
  },
  seminar: {
    lede: "Keep the talk in view, not your keyboard.",
    eyebrow: "Ready for the next session",
    heroTitle: "What deserves a proper record?",
    heroBody: "Capture a talk, panel, or workshop without chasing every sentence on the screen.",
    recentTitle: "Recent talks",
    toolsTitle: "Talk tools",
  },
  hobbyist: {
    lede: "A quiet place for the next idea.",
    eyebrow: "Capture it while it is here",
    heroTitle: "What should JotBox remember?",
    heroBody: "Speak freely. JotBox keeps the words and turns them into something worth reading back.",
    recentTitle: "Recent notes",
    toolsTitle: "Note tools",
  },
  team: {
    lede: "Your notes, without the noise.",
    eyebrow: "A clear space to listen",
    heroTitle: "What should JotBox remember?",
    heroBody: "Record the room or bring an audio file. The words, decisions, and actions stay together.",
    recentTitle: "Recent notes",
    toolsTitle: "Note tools",
  },
};

const COVER_CLASS: Record<SessionKind, string> = {
  meeting: "dashboard-note-cover--meeting",
  seminar: "dashboard-note-cover--seminar",
  lecture: "dashboard-note-cover--lecture",
  voice: "dashboard-note-cover--voice",
};

type Stats = {
  count: number;
  minutes: number;
  actions: number;
  actionSessions: number;
};

function QuietStats({ stats }: { stats: Stats }) {
  const items = [
    { label: "Notes", value: stats.count },
    { label: "Minutes", value: stats.minutes },
    { label: "Actions", value: stats.actions },
  ];

  return (
    <div className="hidden shrink-0 items-end gap-7 pb-1 lg:flex" aria-label="Workspace summary">
      {items.map((item) => (
        <div key={item.label} className="dashboard-quiet-stat">
          <p className="text-[22px] font-semibold leading-none tracking-[-0.045em] text-ink tabular-nums">{item.value}</p>
          <p className="mt-1.5 text-[11.5px] font-medium uppercase leading-4 tracking-[0.08em] text-faint">{item.label}</p>
        </div>
      ))}
    </div>
  );
}

function CoverArt({ kind }: { kind: SessionKind }) {
  const art: Record<SessionKind, ReactNode> = {
    meeting: (
      <svg viewBox="0 0 240 104" preserveAspectRatio="xMidYMid slice" className="h-full w-full" aria-hidden="true">
        <circle cx="175" cy="15" r="34" fill="var(--dashboard-sage-strong)" />
        <circle cx="92" cy="43" r="22" fill="var(--raised)" />
        <circle cx="150" cy="43" r="22" fill="var(--raised)" fillOpacity="0.84" />
        <path d="M55 89a37 37 0 0 1 74 0m24 0a37 37 0 0 1 74 0" fill="var(--raised)" fillOpacity="0.9" />
        <path
          d="M84 45c5-6 11-6 16 0m42 0c5-6 11-6 16 0"
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeOpacity="0.75"
        />
      </svg>
    ),
    seminar: (
      <svg viewBox="0 0 240 104" preserveAspectRatio="xMidYMid slice" className="h-full w-full" aria-hidden="true">
        <rect x="55" y="20" width="122" height="54" rx="8" fill="var(--raised)" stroke="var(--accent)" strokeWidth="2" />
        <path
          d="m85 57 17-20 17 26 13-16 11 10h20"
          fill="none"
          stroke="var(--accent)"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M116 74v16m-22 0h44" fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="197" cy="28" r="18" fill="var(--dashboard-sage-strong)" />
      </svg>
    ),
    lecture: (
      <svg viewBox="0 0 240 104" preserveAspectRatio="xMidYMid slice" className="h-full w-full" aria-hidden="true">
        <circle cx="188" cy="15" r="39" fill="var(--dashboard-sage-strong)" />
        <path
          d="M54 78V39a66 66 0 0 1 66 12v45a66 66 0 0 0-66-12Zm132 0V39a66 66 0 0 0-66 12v45a66 66 0 0 1 66-12Z"
          fill="var(--raised)"
          stroke="var(--accent)"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M70 52a51 51 0 0 1 37 9m-37 6a51 51 0 0 1 37 9m63-24a51 51 0 0 0-37 9m37-6a51 51 0 0 0-37 9"
          fill="none"
          stroke="var(--line-strong)"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>
    ),
    voice: (
      <svg viewBox="0 0 240 104" preserveAspectRatio="xMidYMid slice" className="h-full w-full" aria-hidden="true">
        <rect x="63" y="25" width="114" height="61" rx="13" fill="var(--raised)" />
        <path
          d="M84 57h12l7-17 12 34 10-25 8 17 9-9h15"
          fill="none"
          stroke="var(--accent)"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="184" cy="28" r="17" fill="var(--dashboard-gold)" />
      </svg>
    ),
  };

  return art[kind];
}

function FeatureArt({ kind }: { kind: SessionKind }) {
  const art: Record<SessionKind, ReactNode> = {
    meeting: (
      <svg viewBox="0 0 250 274" preserveAspectRatio="xMidYMid slice" className="h-full w-full" aria-hidden="true">
        <circle cx="175" cy="73" r="61" fill="var(--dashboard-sage-strong)" />
        <circle cx="91" cy="104" r="34" fill="var(--raised)" />
        <path d="M42 196a49 49 0 0 1 98 0" fill="var(--raised)" fillOpacity="0.92" />
        <circle cx="172" cy="125" r="28" fill="var(--raised)" fillOpacity="0.82" />
        <path d="M132 204a40 40 0 0 1 80 0" fill="var(--raised)" fillOpacity="0.82" />
        <rect x="138" y="44" width="74" height="47" rx="18" fill="var(--raised)" />
        <path
          d="m159 70 10 10 20-21"
          fill="none"
          stroke="var(--accent)"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M42 231h166m-131 19h98" fill="none" stroke="var(--line)" strokeWidth="8" strokeLinecap="round" />
      </svg>
    ),
    seminar: (
      <svg viewBox="0 0 250 274" preserveAspectRatio="xMidYMid slice" className="h-full w-full" aria-hidden="true">
        <circle cx="187" cy="61" r="48" fill="var(--dashboard-peach)" />
        <rect x="46" y="55" width="139" height="95" rx="13" fill="var(--raised)" stroke="var(--line)" />
        <path
          d="m79 118 25-30 22 35 16-21 16 16h22"
          fill="none"
          stroke="var(--accent)"
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M116 150v34m-35 0h70" fill="none" stroke="var(--accent)" strokeWidth="4" strokeLinecap="round" />
        <circle cx="72" cy="213" r="18" fill="var(--dashboard-sage-strong)" />
        <circle cx="125" cy="220" r="21" fill="var(--dashboard-sage-strong)" />
        <circle cx="178" cy="213" r="18" fill="var(--dashboard-sage-strong)" />
      </svg>
    ),
    lecture: (
      <svg viewBox="0 0 250 274" preserveAspectRatio="xMidYMid slice" className="h-full w-full" aria-hidden="true">
        <circle cx="182" cy="64" r="55" fill="var(--dashboard-peach)" />
        <rect x="44" y="54" width="131" height="166" rx="17" fill="var(--raised)" transform="rotate(-8 44 54)" />
        <rect x="81" y="43" width="130" height="175" rx="17" fill="var(--raised)" stroke="var(--line)" />
        <path
          d="M103 80h75m-75 21h75m-75 21h52m-52 54h75m-75 21h48"
          fill="none"
          stroke="var(--line-strong)"
          strokeWidth="6"
          strokeLinecap="round"
        />
        <rect x="99" y="139" width="91" height="25" rx="4" fill="var(--dashboard-sage)" />
        <path d="m153 174 27-69 15 6-27 69-18 8Z" fill="var(--accent)" />
        <path d="m180 105 8-17 15 6-8 17" fill="var(--dashboard-peach)" />
      </svg>
    ),
    voice: (
      <svg viewBox="0 0 250 274" preserveAspectRatio="xMidYMid slice" className="h-full w-full" aria-hidden="true">
        <circle cx="172" cy="76" r="58" fill="var(--dashboard-sage-strong)" />
        <rect x="58" y="65" width="128" height="145" rx="25" fill="var(--raised)" />
        <rect x="106" y="92" width="32" height="63" rx="16" fill="var(--accent)" />
        <path d="M88 135a34 34 0 0 0 68 0m-34 34v20m-18 0h36" fill="none" stroke="var(--accent)" strokeWidth="5" strokeLinecap="round" />
        <path
          d="M58 232h28l12-24 16 43 15-58 17 68 15-49 13 28 11-15h27"
          fill="none"
          stroke="var(--accent)"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeOpacity="0.42"
        />
      </svg>
    ),
  };

  return art[kind];
}

function NoteCard({ session, wide = false }: { session: Session; wide?: boolean }) {
  const actions = session.notes?.actions.filter((action) => !action.done).length ?? 0;

  return (
    <Link
      to={`/session/${session.id}`}
      className={clsx(
        "dashboard-note-card grid grid-cols-[76px_minmax(0,1fr)]",
        wide ? "sm:col-span-2 sm:grid-cols-[230px_minmax(0,1fr)]" : "sm:block",
      )}
    >
      <div
        className={clsx("dashboard-note-cover", COVER_CLASS[session.kind], "relative h-full min-h-[92px] sm:h-[116px]")}
      >
        <CoverArt kind={session.kind} />
        {session.status !== "ready" && (
          <div className="absolute right-2 top-2 origin-top-right scale-90">
            <SessionStatusChip session={session} />
          </div>
        )}
      </div>
      <div className="flex min-w-0 flex-col justify-center px-3.5 py-3.5 sm:px-5 sm:py-4">
        <h3
          className={clsx(
            "line-clamp-2 text-[15.5px] font-medium leading-snug tracking-[-0.025em] text-ink",
            wide && "sm:text-[18px]",
          )}
        >
          {session.title}
        </h3>
        <p className="mt-1.5 truncate text-[12.5px] text-faint">
          {KIND_META[session.kind].label} · {shortMinutes(session.durationSec)}
          {actions > 0 ? ` · ${actions} open` : ""}
        </p>
      </div>
    </Link>
  );
}

function FeatureNoteCard({ session }: { session: Session }) {
  const notes = session.notes;
  const actions = notes?.actions.filter((action) => !action.done).length ?? 0;
  const speakers = uniqueSpeakers(session);
  const chips = [
    notes?.summary ? "Summary ready" : session.status === "processing" ? "Writing now" : "Spoken words",
    notes?.highlights.length ? `${notes.highlights.length} key points` : null,
    actions > 0 ? `${actions} open actions` : null,
    speakers > 1 ? `${speakers} speakers` : null,
  ].filter(Boolean) as string[];

  return (
    <article className="dashboard-feature-card grid overflow-hidden sm:col-span-2 md:grid-cols-[minmax(0,1fr)_clamp(230px,37%,310px)]">
      <div className="flex min-w-0 flex-col p-6 sm:p-7">
        <div className="flex items-start justify-between gap-3">
          <p className="kicker">{relativeDay(session.createdAt)}</p>
          {session.status !== "ready" && <SessionStatusChip session={session} />}
        </div>
        <h3 className="mt-4 line-clamp-2 max-w-[24ch] text-[24px] font-semibold leading-[1.12] tracking-[-0.045em] text-ink sm:text-[27px]">
          {session.title}
        </h3>
        <p className="mt-2.5 text-[13.5px] text-muted">
          {KIND_META[session.kind].label} · {shortMinutes(session.durationSec)}
        </p>
        {notes?.summary && (
          <p className="mt-4 line-clamp-2 max-w-[54ch] text-[14.5px] leading-[1.6] text-muted">{notes.summary}</p>
        )}
        <div className="mt-5 flex flex-wrap gap-2">
          {chips.map((chip) => (
            <span key={chip} className="chip border-transparent bg-[var(--dashboard-sage)] text-[color:var(--accent)]">
              {chip}
            </span>
          ))}
        </div>
        <Link
          to={`/session/${session.id}`}
          className="tap-link gap-1.5 pt-7 text-[14px] font-medium text-muted transition-colors hover:text-ink"
        >
          Open note
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
      <div className={clsx("dashboard-note-cover", COVER_CLASS[session.kind], "min-h-[180px]")}>
        <FeatureArt kind={session.kind} />
      </div>
    </article>
  );
}

function ActionTile({ stats, wide = false }: { stats: Stats; wide?: boolean }) {
  return (
    <div className={clsx("dashboard-capture-tile flex min-h-[186px] flex-col p-5 sm:p-6", wide && "sm:col-span-2")}>
      <p className="text-[11.5px] font-medium uppercase tracking-[0.11em] opacity-70">Open actions</p>
      <div className="mt-6 flex flex-1 items-center justify-between gap-4">
        <p className="text-[42px] font-semibold leading-none tracking-[-0.055em] text-[color:var(--dashboard-deep-ink)] tabular-nums">
          {stats.actions}
        </p>
        <ClipboardList className="h-11 w-11 flex-none opacity-70" strokeWidth={1.4} aria-hidden="true" />
      </div>
      <p className="text-[13px] leading-5 opacity-75">
        {stats.actionSessions > 0
          ? `Waiting across ${stats.actionSessions} ${stats.actionSessions === 1 ? "note" : "notes"}.`
          : "Nothing waiting on you."}
      </p>
    </div>
  );
}

function ActivityCard({ sessions }: { sessions: Session[] }) {
  const days = useMemo(() => {
    const today = startOfDay(new Date());
    return Array.from({ length: 7 }, (_, index) => {
      const date = subDays(today, 6 - index);
      const daySessions = sessions.filter((session) => isSameDay(new Date(session.createdAt), date));
      return {
        date,
        label: format(date, "EEEEE"),
        minutes: Math.round(daySessions.reduce((total, session) => total + session.durationSec, 0) / 60),
        count: daySessions.length,
        isToday: index === 6,
      };
    });
  }, [sessions]);

  const max = Math.max(1, ...days.map((day) => day.minutes));
  const weekMinutes = days.reduce((total, day) => total + day.minutes, 0);
  const weekSessions = days.reduce((total, day) => total + day.count, 0);

  return (
    <section className="card p-5">
      <div className="flex items-end justify-between gap-3">
        <h2 className="text-[14.5px] font-medium tracking-[-0.02em] text-ink">This week</h2>
        <p className="text-[11.5px] text-faint tabular-nums">
          {weekSessions} {weekSessions === 1 ? "session" : "sessions"}
        </p>
      </div>
      <div className="mt-5 flex h-[76px] items-end justify-between gap-2.5" aria-label={`${weekMinutes} minutes captured this week`}>
        {days.map((day) => (
          <div key={day.date.toISOString()} className="grid flex-1 justify-items-center gap-2">
            <div className="dashboard-bar-track">
              <div
                className={clsx("dashboard-bar-fill", day.isToday && "dashboard-bar-fill--today")}
                style={{ height: `${Math.max(day.minutes ? 10 : 4, Math.round((day.minutes / max) * 100))}%` }}
              />
            </div>
            <span className="text-[10.5px] text-faint">{day.label}</span>
          </div>
        ))}
      </div>
      <p className="mt-4 text-[13px] text-muted">
        <span className="text-[20px] font-semibold tracking-[-0.04em] text-ink tabular-nums">{weekMinutes}</span> minutes kept
      </p>
    </section>
  );
}

function FloatCard() {
  return (
    <Link to="/float" className="dashboard-note-card flex items-center gap-3.5 p-5">
      <span className="grid h-11 w-11 flex-none place-items-center rounded-[1rem] bg-[var(--dashboard-sage)] text-accent">
        <Layers className="h-5 w-5" strokeWidth={1.75} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-medium tracking-[-0.02em] text-ink">Keep JotBox on top</span>
        <span className="mt-0.5 block truncate text-[13px] text-muted">Float over Meet, Zoom, and slides.</span>
      </span>
      <ArrowRight className="h-4 w-4 flex-none text-faint" />
    </Link>
  );
}

function StudyTools({ session, title }: { session: Session; title: string }) {
  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="kicker">{title}</p>
          <h2 className="mt-1.5 truncate text-[16.5px] font-medium tracking-[-0.025em] text-ink">{session.title}</h2>
        </div>
        <Link to={`/session/${session.id}`} className="btn btn-line btn-sm flex-none">
          Open note
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          className="btn btn-line btn-sm"
          onClick={() => {
            void copyNotes(session).then(
              () => toast.success("Notes copied"),
              () => toast.error("Could not copy the notes"),
            );
          }}
        >
          <Copy className="h-3.5 w-3.5" />
          Copy notes
        </button>
        <button type="button" className="btn btn-line btn-sm" onClick={() => downloadMarkdown(session)}>
          <Download className="h-3.5 w-3.5" />
          Download
        </button>
        <button
          type="button"
          className="btn btn-line btn-sm"
          onClick={() => {
            if (!printSession(session)) toast.error("Allow pop-ups to print this note");
          }}
        >
          <Printer className="h-3.5 w-3.5" />
          Print
        </button>
      </div>
    </section>
  );
}

export default function Home() {
  const sessions = useSessions((state) => state.sessions);
  const navigate = useNavigate();
  const { user } = useAuth();
  const { status } = useEngine();
  const lean = isLeanRole(user?.role);
  const copy = HOME_COPY[user?.role ?? "team"];
  const capturing = status === "recording" || status === "paused";

  useEffect(() => {
    document.title = "JotBox: your notes";
  }, []);

  const stats = useMemo<Stats>(() => {
    const minutes = Math.round(sessions.reduce((total, session) => total + session.durationSec, 0) / 60);
    let actions = 0;
    let actionSessions = 0;
    for (const session of sessions) {
      const open = session.notes?.actions.filter((action) => !action.done).length ?? 0;
      actions += open;
      if (open > 0) actionSessions += 1;
    }
    return { count: sessions.length, minutes, actions, actionSessions };
  }, [sessions]);

  const recent = useMemo(
    () => [...sessions].sort((a, b) => b.createdAt - a.createdAt).slice(0, 4),
    [sessions],
  );
  const tail = recent.slice(1);
  const showActions = !lean && tail.length > 0;
  const fillLast = (tail.length + (showActions ? 1 : 0)) % 2 === 1;

  const openExample = () => {
    loadSampleSessions();
    toast.success("Example notes added");
    navigate("/session/sample-meeting");
  };

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-end justify-between gap-x-12 gap-y-4">
        <div className="min-w-0">
          <p className="kicker">{format(new Date(), "EEEE, d MMMM")}</p>
          <h1 className="mt-2 text-[30px] font-semibold leading-[1.05] tracking-[-0.05em] text-ink sm:text-[34px]">
            {greeting()}.
          </h1>
          <p className="mt-2 max-w-[48ch] text-[15.5px] leading-6 text-muted">{copy.lede}</p>
        </div>
        <QuietStats stats={stats} />
      </div>

      <section className="dashboard-hero mt-7 grid min-h-[232px] items-center md:grid-cols-[minmax(0,1.15fr)_minmax(210px,0.85fr)]">
        <div className="px-6 py-8 sm:px-8 sm:py-10 md:py-8">
          <p className="text-[11.5px] font-medium uppercase tracking-[0.11em] text-[color:var(--accent)] opacity-80">
            {capturing ? "Capture in progress" : copy.eyebrow}
          </p>
          <h2 className="mt-3 max-w-[14ch] text-[28px] font-semibold leading-[1.08] tracking-[-0.05em] text-ink sm:max-w-[18ch] sm:text-[32px]">
            {capturing ? "Keep talking." : copy.heroTitle}
          </h2>
          <p className="mt-3 max-w-[46ch] text-[14.5px] leading-[1.65] text-muted">
            {capturing ? "JotBox is holding the room while you work. Come back whenever you are ready." : copy.heroBody}
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link to="/listen" className="btn btn-primary">
              {capturing ? <span className="live-dot" /> : <Mic className="h-4 w-4" />}
              {capturing ? "Back to recording" : "Start a capture"}
            </Link>
            <Link to="/library" className="btn btn-line">
              Open library
            </Link>
          </div>
        </div>
        <div className="dashboard-hero-art max-h-[196px] min-h-[150px] px-6 pb-6 md:max-h-none md:px-8 md:pb-0">
          <svg viewBox="0 0 320 240" className="h-full w-full" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
            <circle cx="214" cy="102" r="78" fill="var(--dashboard-sage-strong)" />
            <circle cx="261" cy="51" r="27" fill="var(--dashboard-gold)" />
            <path
              d="M72 190c47-16 74-12 108 3s72 12 112-8"
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2"
              strokeLinecap="round"
              strokeOpacity="0.16"
            />
            <rect x="106" y="43" width="95" height="131" rx="19" fill="var(--raised)" transform="rotate(-9 106 43)" />
            <path
              d="m124 75 51-8m-48 28 51-8m-48 28 38-6"
              fill="none"
              stroke="var(--line-strong)"
              strokeWidth="5"
              strokeLinecap="round"
            />
            <rect x="157" y="32" width="96" height="142" rx="22" fill="var(--raised)" transform="rotate(7 157 32)" />
            <rect x="181" y="51" width="47" height="77" rx="23.5" fill="var(--accent)" />
            <rect x="197" y="65" width="15" height="40" rx="7.5" fill="var(--accent-ink)" />
            <path
              d="M188 105v5a17 17 0 0 0 34 0v-5M205 128v15m-13 0h26"
              fill="none"
              stroke="var(--accent-ink)"
              strokeWidth="3"
              strokeLinecap="round"
            />
            <path
              d="M255 92c15 11 15 36 0 47m14-58c25 19 25 55 0 75"
              fill="none"
              stroke="var(--accent)"
              strokeWidth="3"
              strokeLinecap="round"
              strokeOpacity="0.5"
            />
            <circle cx="85" cy="58" r="9" fill="var(--dashboard-peach)" />
          </svg>
        </div>
      </section>

      <div className="mt-7 grid gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(245px,0.7fr)] xl:items-start 2xl:gap-7">
        <div className="min-w-0">
          <section aria-labelledby="home-recent-notes">
            <div className="mb-4 flex items-end justify-between gap-4">
              <h2 id="home-recent-notes" className="min-w-0 text-[18px] font-semibold tracking-[-0.035em] text-ink">
                {copy.recentTitle}
              </h2>
              <Link
                to="/library"
                className="tap-link shrink-0 gap-1.5 text-[13.5px] font-medium text-muted transition-colors hover:text-ink"
              >
                View library
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {recent.length === 0 ? (
              <EmptyState
                icon={<Mic className="h-5 w-5" />}
                title="Your first note starts here"
                body="Record a meeting, lecture, or voice note. Or open an example to see how a finished set of JotBox notes reads."
              >
                <button type="button" className="btn btn-line" onClick={openExample}>
                  See an example
                </button>
                <Link to="/listen" className="btn btn-primary">
                  Start a capture
                </Link>
              </EmptyState>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <FeatureNoteCard session={recent[0]} />
                {tail.map((session, index) => (
                  <NoteCard key={session.id} session={session} wide={fillLast && !showActions && index === tail.length - 1} />
                ))}
                {showActions && <ActionTile stats={stats} wide={fillLast} />}
              </div>
            )}
          </section>

          <div className="mt-5">
            <UpcomingMeetings />
          </div>

          {user?.role === "student" && (
            <Link to="/study" className="dashboard-note-card mt-4 flex items-center gap-4 p-5">
              <span className="grid h-12 w-12 flex-none place-items-center rounded-[1.15rem] bg-[var(--dashboard-sage)] text-accent">
                <GraduationCap className="h-6 w-6" strokeWidth={1.75} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[16px] font-medium tracking-[-0.025em] text-ink">Study groups</span>
                <span className="mt-1 block text-[14px] leading-5 text-muted">
                  Swap notes, quizzes, and flashcards with your classmates.
                </span>
              </span>
              <ArrowRight className="h-4 w-4 flex-none text-faint" />
            </Link>
          )}

          {lean && recent[0] && (
            <div className="mt-4">
              <StudyTools session={recent[0]} title={copy.toolsTitle} />
            </div>
          )}
        </div>

        <aside className="grid gap-4 xl:content-start">
          <ActivityCard sessions={sessions} />
          {!lean && <FloatCard />}
        </aside>
      </div>
    </div>
  );
}
