import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { renderToBuffer } from "@react-pdf/renderer";
import { extractText, getDocumentProxy } from "unpdf";
import { describe, expect, it } from "vitest";
import { SessionDocument } from "@/pdf/SessionDocument";
import type { Session } from "@/lib/types";

const createdAt = new Date(2026, 10, 13, 9, 12).getTime();

const fullSession: Session = {
  id: "pdf-session",
  title: "Friday payout review and the same-day promise",
  kind: "meeting",
  createdAt,
  durationSec: 754,
  status: "ready",
  scratch: "Pause same-day promise\nAda: merchant note before four",
  transcript: Array.from({ length: 18 }, (_, index) => ({
    id: `pdf-line-${index}`,
    text:
      index % 3 === 0
        ? "Ah, wetin happen to the Friday payout?"
        : index % 3 === 1
          ? "The bank acknowledged the file late, so the same-day promise should wait."
          : "We will send the merchant note before four and re-pull the failed batches.",
    at: index * 9,
    speaker: index % 2 === 0 ? "Ada" : "Chinedu",
  })),
  notes: {
    summary:
      "The room agreed that Friday's payout is still partly unsettled because the bank acknowledged the file late. They will pause the same-day promise until the cutoff is reliable, and tell merchants plainly what is happening today.",
    highlights: [
      "Part of Friday's card volume is still unsettled and shows as pending.",
      "The file left on time, but the bank acknowledged it late.",
      'The team agreed: "make we pause the same-day promise" until the cutoff holds.',
    ],
    actions: [
      { id: "a1", text: "Send the merchant note before 4pm in plain language", owner: "Ada", done: false },
      { id: "a2", text: "Re-pull the two failed batches and confirm there are no duplicates", owner: "Chinedu", done: true },
      { id: "a3", text: "Pause same-day payout promises until the cutoff holds", owner: "Team", done: false },
    ],
    sections: [
      {
        heading: "What is happening",
        bullets: ["Merchants see pending and read it as a failure.", "The bank window is landing nearer 4pm."],
      },
      { heading: "What was decided", bullets: ["Same-day language comes out until the window is trustworthy."] },
    ],
    source: "studio",
  },
  hasAudio: false,
};

function previewPath(name: string) {
  const dir = fileURLToPath(new URL("../../../../.shots/", import.meta.url));
  mkdirSync(dir, { recursive: true });
  return `${dir}${name}`;
}

describe("SessionDocument", () => {
  it("renders a branded, multi-page PDF", async () => {
    const buffer = await renderToBuffer(<SessionDocument session={fullSession} />);
    expect(buffer.subarray(0, 5).toString()).toBe("%PDF-");
    expect(buffer.length).toBeGreaterThan(8_000);
    writeFileSync(previewPath("branded-pdf-preview.pdf"), buffer);
  });

  it("renders a plain official page with a company header", async () => {
    const buffer = await renderToBuffer(
      <SessionDocument
        session={fullSession}
        options={{ branded: false, headerTitle: "Payout review minutes", companyName: "Kudi Limited" }}
      />,
    );
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { text } = await extractText(pdf, { mergePages: true });
    expect(text).toContain("Payout review minutes");
    expect(text.toLowerCase()).toContain("kudi limited");
    expect(text).not.toContain("MADE WITH JOTBOX");
    writeFileSync(previewPath("plain-pdf-preview.pdf"), buffer);
  });

  it("adds an optional company name to the branded page", async () => {
    const buffer = await renderToBuffer(
      <SessionDocument
        session={fullSession}
        options={{ headerTitle: "Friday payout review", companyName: "Kudi Limited" }}
      />,
    );
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { text } = await extractText(pdf, { mergePages: true });
    expect(text).toContain("Friday payout review");
    expect(text.toLowerCase()).toContain("kudi limited");
    expect(text).toContain("MADE WITH JOTBOX");
  });

  it("renders a session without written notes", async () => {
    const buffer = await renderToBuffer(
      <SessionDocument
        session={{
          ...fullSession,
          notes: null,
          transcript: [{ id: "only-line", text: "Wetin dey happen?", at: 0 }],
        }}
      />,
    );
    expect(buffer.subarray(0, 5).toString()).toBe("%PDF-");
    expect(buffer.length).toBeGreaterThan(2_000);
  });

  it("keeps long jottings, sections and transcripts whole across pages", async () => {
    const longScratch = Array.from(
      { length: 220 },
      (_, index) => `Jot ${index + 1}: the bank file and the merchant note still need one clear owner.`,
    ).join("\n");
    const session: Session = {
      ...fullSession,
      scratch: longScratch,
      notes: {
        ...fullSession.notes!,
        summary: "The room went back over the payout window and the promise made to merchants. ".repeat(34),
        highlights: Array.from(
          { length: 16 },
          (_, index) => `Highlight ${index + 1}: the cutoff slipped again and merchants were told to wait.`,
        ),
        actions: Array.from({ length: 14 }, (_, index) => ({
          id: `long-action-${index}`,
          text: `Action ${index + 1}: call the bank, confirm the batch, and write the merchant note in plain words.`,
          owner: "Ada",
          done: false,
        })),
        sections: Array.from({ length: 10 }, (_, section) => ({
          heading: `Section ${section + 1}`,
          bullets: Array.from(
            { length: 8 },
            (_, bullet) =>
              `Bullet ${section + 1}.${bullet + 1}: the team re-pulled the failed batches and checked for duplicates.`,
          ),
        })),
      },
      transcript: Array.from({ length: 120 }, (_, index) => ({
        id: `long-line-${index}`,
        text:
          index === 119
            ? "Last spoken line marker zebra."
            : `Spoken line ${index + 1}: we will send the note before four and check the cutoff.`,
        at: index * 6,
        speaker: index % 2 === 0 ? "Ada" : "Chinedu",
      })),
    };
    const buffer = await renderToBuffer(<SessionDocument session={session} />);
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { text } = await extractText(pdf, { mergePages: true });
    expect(text).toContain("Jot 220:");
    expect(text).toContain("Section 10");
    expect(text).toContain("Bullet 10.8");
    expect(text).toContain("Last spoken line marker zebra");
    expect(text).toContain("MADE WITH JOTBOX");
    expect(pdf.numPages).toBeGreaterThan(3);
    // Nothing from the body may run into the fixed footer band, and no line may
    // run past the page edge. The only text allowed near the bottom edge is the
    // footer itself.
    for (let number = 1; number <= pdf.numPages; number += 1) {
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      for (const item of content.items) {
        if (!("str" in item) || !item.str.trim()) continue;
        const line = item.str.trim();
        const left = item.transform[4];
        expect(
          left >= 40 && left + item.width <= 557,
          `body text "${line}" runs past the page edge on page ${number}`,
        ).toBe(true);
        if (item.transform[5] >= 45) continue;
        expect(
          line === `${number} of ${pdf.numPages}` || line.includes("JotBox"),
          `body text "${line}" sits in the footer band on page ${number}`,
        ).toBe(true);
      }
    }
    writeFileSync(previewPath("long-pdf-preview.pdf"), buffer);
  }, 30_000);

  it("keeps hallucinated spoken words out of the PDF", async () => {
    const junk = [
      "[2 >$>0 ,>$ @$ @ 5>[]",
      "[ 8M*7M ]",
      "@d [* M7?/K @ 5>[]",
      "Bunu zaten dedin.",
      "आप कैसे हैं",
    ];
    const buffer = await renderToBuffer(
      <SessionDocument
        session={{
          ...fullSession,
          transcript: [
            { id: "spoken-1", text: "Ah, wetin happen to the Friday payout?", at: 0, speaker: "Ada" },
            ...junk.map((text, index) => ({ id: `junk-${index}`, text, at: index + 1 })),
            { id: "spoken-2", text: "E be like the bank dey slow us down.", at: 10, speaker: "Chinedu" },
          ],
        }}
      />,
    );
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { text } = await extractText(pdf, { mergePages: true });
    expect(text).toContain("wetin happen to the Friday payout");
    expect(text).toContain("bank dey slow us down");
    for (const line of junk) expect(text).not.toContain(line);
    expect(text).not.toContain("M7?/K");
    expect(text).not.toContain(">$>");
  });
});
