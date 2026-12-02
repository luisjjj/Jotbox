import { describe, expect, it } from "vitest";
import { normalizeNotes } from "./normalize";

describe("normalizeNotes", () => {
  it("fills the source and action fields a raw AI job leaves out", () => {
    const notes = normalizeNotes(
      {
        summary: "The bank acknowledged late.",
        highlights: ["Only one batch moved."],
        actions: [{ text: "Send the merchant note", owner: "Ada", due: "2026-12-02" }],
        sections: [{ heading: "What happened", bullets: ["The file left late."] }],
      },
      "studio",
    );

    expect(notes?.source).toBe("studio");
    expect(notes?.actions).toEqual([
      { id: "action-1", text: "Send the merchant note", owner: "Ada", due: "2026-12-02", done: false },
    ]);
  });

  it("rejects an unknown source and keeps a valid one", () => {
    const base = { summary: "", highlights: [], actions: [], sections: [] };
    expect(normalizeNotes({ ...base, source: "web" })?.source).toBe("browser");
    expect(normalizeNotes({ ...base, source: "studio" })?.source).toBe("studio");
  });

  it("keeps ids, owners and done state that already exist", () => {
    const notes = normalizeNotes({
      summary: "",
      highlights: [],
      actions: [{ id: "keep-me", text: "Call Ada", owner: "", done: true }],
      sections: [],
      source: "browser",
    });

    expect(notes?.actions).toEqual([{ id: "keep-me", text: "Call Ada", owner: "Unassigned", done: true }]);
  });

  it("returns null when there are no notes", () => {
    expect(normalizeNotes(null)).toBeNull();
  });
});
