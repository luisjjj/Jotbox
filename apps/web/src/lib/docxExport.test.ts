import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Packer } from "docx";
import { describe, expect, it } from "vitest";
import { buildSessionDocument } from "@/lib/docxExport";
import type { Session } from "@/lib/types";

const session: Session = {
  id: "docx-session",
  title: "Friday payout review and the same-day promise",
  kind: "meeting",
  createdAt: new Date(2026, 10, 13, 9, 12).getTime(),
  durationSec: 754,
  status: "ready",
  scratch: "Pause same-day promise\nAda: merchant note before four",
  transcript: [
    { id: "line-1", text: "Ah, wetin happen to the Friday payout?", at: 4, speaker: "Ada" },
    { id: "line-2", text: "The bank acknowledged the file late, so we will tell merchants today.", at: 12, speaker: "Chinedu" },
  ],
  notes: {
    summary: "Friday's payout is partly unsettled because the bank acknowledged the file late.",
    highlights: ["Same-day promise is paused until the cutoff holds."],
    actions: [{ id: "a1", text: "Send the merchant note before 4pm", owner: "Ada", done: false }],
    sections: [{ heading: "What is happening", bullets: ["Merchants see pending and read it as a failure."] }],
    source: "studio",
  },
  hasAudio: false,
};

function previewPath(name: string) {
  const dir = fileURLToPath(new URL("../../../../.shots/", import.meta.url));
  mkdirSync(dir, { recursive: true });
  return `${dir}${name}`;
}

describe("docxExport", () => {
  it("packs a branded Word document", async () => {
    const buffer = await Packer.toBuffer(
      buildSessionDocument(session, { headerTitle: "Payout review minutes", companyName: "Kudi Limited" }),
    );
    expect(buffer.subarray(0, 2).toString()).toBe("PK");
    expect(buffer.length).toBeGreaterThan(2_000);
    writeFileSync(previewPath("branded-export-preview.docx"), buffer);
  });

  it("packs a plain Word document", async () => {
    const buffer = await Packer.toBuffer(buildSessionDocument(session, { branded: false, companyName: "Kudi Limited" }));
    expect(buffer.subarray(0, 2).toString()).toBe("PK");
    expect(buffer.length).toBeGreaterThan(2_000);
    writeFileSync(previewPath("plain-export-preview.docx"), buffer);
  });
});
