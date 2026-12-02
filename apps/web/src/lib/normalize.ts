import type { ActionItem, FollowUpDraft, NoteSection, Session, SessionNotes } from "./types";

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function normalizeActions(value: unknown): ActionItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item, index) => {
    if (!item || typeof item !== "object") return [];
    const action = item as Partial<ActionItem>;
    const owner = typeof action.owner === "string" && action.owner.trim() ? action.owner : "Unassigned";
    const due = typeof action.due === "string" && action.due ? action.due : undefined;
    return [
      {
        id: typeof action.id === "string" && action.id ? action.id : `action-${index + 1}`,
        text: typeof action.text === "string" ? action.text : "",
        owner,
        due,
        done: action.done === true,
      },
    ];
  });
}

function normalizeFollowUps(value: unknown): FollowUpDraft[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const draft = item as Partial<FollowUpDraft>;
    const to = typeof draft.to === "string" ? draft.to : "";
    const subject = typeof draft.subject === "string" ? draft.subject : "";
    const body = typeof draft.body === "string" ? draft.body : "";
    if (!subject && !body) return [];
    return [{ to, subject, body }];
  });
}

function normalizeSections(value: unknown): NoteSection[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const section = item as Partial<NoteSection>;
    return [
      {
        heading: typeof section.heading === "string" ? section.heading : "",
        bullets: strings(section.bullets),
      },
    ];
  });
}

// AI jobs and older saved notes do not always carry the client fields. Filling
// them here keeps a save valid and keeps action rows stable across devices.
export function normalizeNotes(
  input: unknown,
  fallbackSource: SessionNotes["source"] = "browser",
): SessionNotes | null {
  if (!input || typeof input !== "object") return null;
  const notes = input as Partial<SessionNotes>;
  return {
    summary: typeof notes.summary === "string" ? notes.summary : "",
    highlights: strings(notes.highlights),
    decisions: Array.isArray(notes.decisions) ? strings(notes.decisions) : undefined,
    blockers: Array.isArray(notes.blockers) ? strings(notes.blockers) : undefined,
    followUps: normalizeFollowUps(notes.followUps),
    actions: normalizeActions(notes.actions),
    sections: normalizeSections(notes.sections),
    source: notes.source === "studio" ? "studio" : notes.source === "browser" ? "browser" : fallbackSource,
  };
}

export function normalizeSession(session: Session): Session {
  if (session.notes === null) return session;
  return { ...session, notes: normalizeNotes(session.notes) };
}
