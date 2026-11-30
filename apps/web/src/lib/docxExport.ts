import { format } from "date-fns";
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  PageNumber,
  Packer,
  Paragraph,
  TextRun,
} from "docx";
import {
  documentFileName,
  resolveDocumentOptions,
  type DocumentOptions,
} from "./exportDocument";
import { formatClock } from "./format";
import { OUTPUT_PRESETS } from "./presets";
import { spokenLines } from "./transcript";
import type { Session, SessionKind, TranscriptLine } from "./types";

const KIND_LABEL: Record<SessionKind, string> = {
  meeting: "Meeting",
  seminar: "Seminar",
  lecture: "Lecture",
  voice: "Voice note",
};

const COLOR = {
  ink: "1B1D1A",
  soft: "343934",
  faint: "91978F",
  line: "E6E4DC",
  brass: "8B6B38",
  cream: "FAF8F2",
  accent: "16483A",
  accentInk: "F5F1E4",
  accentSoft: "CFE0D5",
};

function label(text: string, first = false) {
  return new Paragraph({
    spacing: { before: first ? 0 : 240, after: 90 },
    children: [
      new TextRun({
        text: text.toUpperCase(),
        bold: true,
        size: 15,
        color: COLOR.brass,
        characterSpacing: 30,
      }),
    ],
  });
}

function body(text: string, after = 100) {
  return new Paragraph({
    spacing: { after, line: 300 },
    children: [new TextRun({ text, size: 21, color: COLOR.soft })],
  });
}

function bullet(text: string) {
  return new Paragraph({
    bullet: { level: 0 },
    spacing: { after: 80, line: 280 },
    children: [new TextRun({ text, size: 21, color: COLOR.soft })],
  });
}

function jottings(text: string) {
  const border = { style: BorderStyle.SINGLE, size: 4, color: COLOR.line, space: 6 };
  return new Paragraph({
    spacing: { before: 60, after: 140, line: 300 },
    shading: { fill: COLOR.cream },
    border: { top: border, bottom: border, left: border, right: border },
    children: [new TextRun({ text, size: 21, color: COLOR.soft })],
  });
}

function transcriptLine(line: TranscriptLine) {
  return new Paragraph({
    spacing: { after: 90, line: 280 },
    children: [
      new TextRun({ text: `${formatClock(line.at)}  `, size: 16, color: COLOR.faint }),
      ...(line.speaker ? [new TextRun({ text: `${line.speaker}  `, bold: true, size: 18, color: COLOR.ink })] : []),
      new TextRun({ text: line.text, size: 18, color: COLOR.soft }),
    ],
  });
}

function buildTitle(
  session: Session,
  displayTitle: string,
  company: string,
  branded: boolean,
  date: string,
  kind: string,
) {
  const paragraphs: Paragraph[] = [];

  if (!branded && company) {
    paragraphs.push(
      new Paragraph({
        spacing: { after: 80 },
        children: [
          new TextRun({
            text: company,
            bold: true,
            allCaps: true,
            size: 16,
            color: COLOR.brass,
            characterSpacing: 40,
          }),
        ],
      }),
    );
  }

  paragraphs.push(
    new Paragraph({
      spacing: { after: 60 },
      children: [new TextRun({ text: displayTitle, font: "Georgia", size: 44, color: COLOR.ink })],
    }),
  );

  const meta = [
    date,
    session.durationSec > 0 ? formatClock(session.durationSec) : "",
    `${kind} notes`,
    session.notes ? (session.notes.source === "studio" ? "Written from the room" : "Quick notes") : "",
  ]
    .filter(Boolean)
    .join("  ·  ");

  paragraphs.push(
    new Paragraph({
      spacing: { after: 120 },
      border: {
        bottom: branded
          ? { style: BorderStyle.SINGLE, size: 6, color: COLOR.line, space: 8 }
          : { style: BorderStyle.DOUBLE, size: 6, color: COLOR.ink, space: 8 },
      },
      children: [new TextRun({ text: meta, size: 17, color: COLOR.faint })],
    }),
  );

  return paragraphs;
}

function buildBody(session: Session): Paragraph[] {
  const notes = session.notes;
  const preset = OUTPUT_PRESETS[session.kind];
  const children: Paragraph[] = [];
  const hasNotes = Boolean(
    notes &&
      (notes.summary.trim() ||
        notes.highlights.length ||
        notes.decisions?.length ||
        notes.blockers?.length ||
        notes.actions.length ||
        notes.followUps?.length ||
        notes.sections.length),
  );

  if (hasNotes && notes) {
    children.push(label(preset.summaryLabel, true));
    children.push(body(notes.summary));

    if (notes.highlights.length) {
      children.push(label(preset.highlightsLabel));
      notes.highlights.forEach((item) => children.push(bullet(item)));
    }

    if (notes.decisions?.length) {
      children.push(label(preset.decisionsLabel));
      notes.decisions.forEach((item) => children.push(bullet(item)));
    }

    if (notes.blockers?.length) {
      children.push(label(preset.blockersLabel));
      notes.blockers.forEach((item) => children.push(bullet(item)));
    }

    if (notes.followUps?.length) {
      children.push(label(preset.followUpsLabel));
      notes.followUps.forEach((draft) => {
        children.push(
          new Paragraph({
            spacing: { before: 100, after: 20 },
            children: [new TextRun({ text: draft.subject, bold: true, size: 20, color: COLOR.ink })],
          }),
          new Paragraph({
            spacing: { after: 40 },
            children: [
              new TextRun({
                text: draft.to ? `To ${draft.to}` : "No one named yet",
                allCaps: true,
                size: 15,
                color: COLOR.faint,
                characterSpacing: 20,
              }),
            ],
          }),
          body(draft.body, 120),
        );
      });
    }

    if (notes.actions.length) {
      children.push(label(preset.actionsLabel));
      notes.actions.forEach((action) => {
        children.push(
          new Paragraph({
            spacing: { before: 80, after: 20, line: 280 },
            children: [
              new TextRun({
                text: action.done ? "[x]  " : "[ ]  ",
                bold: true,
                size: 20,
                color: action.done ? COLOR.faint : COLOR.ink,
              }),
              new TextRun({
                text: action.text,
                size: 20,
                color: action.done ? COLOR.faint : COLOR.soft,
                strike: action.done,
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 120 },
            children: [
              new TextRun({
                text: `${action.owner || "Unassigned"}${action.due ? `  ·  due ${action.due}` : ""}`,
                allCaps: true,
                size: 14,
                color: COLOR.brass,
                characterSpacing: 20,
              }),
            ],
          }),
        );
      });
    }

    notes.sections.forEach((section) => {
      children.push(label(section.heading));
      section.bullets.forEach((item) => children.push(bullet(item)));
    });
  } else {
    children.push(label("Notes", true));
    children.push(
      new Paragraph({
        spacing: { after: 100, line: 300 },
        children: [
          new TextRun({
            text: "No written summary for this session yet. What was said and what you jotted are below.",
            size: 21,
            color: COLOR.faint,
          }),
        ],
      }),
    );
  }

  const transcript = spokenLines(session.transcript);
  if (transcript.length) {
    children.push(
      new Paragraph({
        pageBreakBefore: true,
        spacing: { after: 90 },
        children: [
          new TextRun({
            text: "THE SOURCE",
            bold: true,
            size: 15,
            color: COLOR.brass,
            characterSpacing: 30,
          }),
        ],
      }),
    );
    if (session.scratch.trim()) {
      children.push(label("What you jotted"), jottings(session.scratch.trim()));
    }
    children.push(label("Spoken words"));
    children.push(...transcript.map(transcriptLine));
  } else if (session.scratch.trim()) {
    children.push(label("What you jotted", !hasNotes), jottings(session.scratch.trim()));
  }

  return children;
}

function buildFooter(branded: boolean, company: string, kind: string) {
  const note = branded
    ? company
      ? `${company} · Made with JotBox`
      : "JotBox · the notes are written while you listen"
    : company || `${kind} notes`;

  return new Footer({
    children: [
      new Paragraph({
        spacing: { after: 20 },
        border: { top: { style: BorderStyle.SINGLE, size: 4, color: COLOR.line, space: 6 } },
        children: [new TextRun({ text: note, size: 14, color: COLOR.faint })],
      }),
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        children: [
          new TextRun({
            children: ["Page ", PageNumber.CURRENT, " of ", PageNumber.TOTAL_PAGES],
            size: 14,
            color: COLOR.faint,
          }),
        ],
      }),
    ],
  });
}

function buildHeader(branded: boolean, company: string, kind: string) {
  if (!branded && !company) return undefined;

  if (!branded) {
    return new Header({
      children: [
        new Paragraph({
          spacing: { after: 80 },
          children: [
            new TextRun({
              text: company,
              bold: true,
              allCaps: true,
              size: 15,
              color: COLOR.brass,
              characterSpacing: 40,
            }),
          ],
        }),
      ],
    });
  }

  const children: Paragraph[] = [
    new Paragraph({
      shading: { fill: COLOR.accent },
      spacing: { after: company ? 60 : 80 },
      children: [
        new TextRun({
          text: "JOTBOX",
          bold: true,
          size: 18,
          color: COLOR.accentInk,
          characterSpacing: 40,
        }),
        new TextRun({
          text: `    ${kind.toUpperCase()} NOTES`,
          size: 15,
          color: COLOR.accentSoft,
          characterSpacing: 20,
        }),
      ],
    }),
  ];

  if (company) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        spacing: { after: 80 },
        children: [
          new TextRun({
            text: company,
            bold: true,
            allCaps: true,
            size: 15,
            color: COLOR.brass,
            characterSpacing: 30,
          }),
        ],
      }),
    );
  }

  return new Header({ children });
}

export function buildSessionDocument(session: Session, options: DocumentOptions = {}) {
  const { branded, title, company } = resolveDocumentOptions(session, options);
  const kind = KIND_LABEL[session.kind] ?? "Meeting";
  const date = format(session.createdAt, "EEEE, d MMMM yyyy · HH:mm");
  const header = buildHeader(branded, company, kind);
  const children = [
    ...buildTitle(session, title, company, branded, date, kind),
    ...buildBody(session),
    new Paragraph({
      spacing: { before: 240 },
      border: { top: { style: BorderStyle.SINGLE, size: 4, color: COLOR.line, space: 8 } },
      children: [
        new TextRun({
          text: branded
            ? "MADE WITH JOTBOX · Notes are a summary of what was said, not a word-for-word record. Check names, numbers and owners before sharing."
            : "Notes are a summary of what was said, not a word-for-word record. Check names, numbers and owners before sharing.",
          size: 14,
          color: COLOR.faint,
          characterSpacing: 10,
        }),
      ],
    }),
  ];

  return new Document({
    creator: company || "JotBox",
    title: `${title} · ${branded ? "JotBox" : company || "Notes"}`,
    description: `${kind} notes`,
    sections: [
      {
        properties: {
          page: { margin: { top: 1000, bottom: 1000, left: 1100, right: 1100 } },
        },
        headers: header ? { default: header } : undefined,
        footers: { default: buildFooter(branded, company, kind) },
        children,
      },
    ],
  });
}

export async function downloadSessionDocx(session: Session, options: DocumentOptions = {}) {
  const blob = await Packer.toBlob(buildSessionDocument(session, options));
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = documentFileName(session, options, "docx");
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
