import { useEffect, useState } from "react";
import { FileDown, Loader2 } from "lucide-react";
import { toast } from "react-hot-toast";
import { Modal } from "./Modal";
import type { DocumentOptions } from "@/lib/exportDocument";
import type { Session } from "@/lib/types";
import { ensurePro, usePlan } from "@/lib/usageStore";

type Format = "pdf" | "docx";
type Look = "branded" | "plain";

const COMPANY_KEY = "jotbox.export.company";

function savedCompany() {
  try {
    return localStorage.getItem(COMPANY_KEY) ?? "";
  } catch {
    return "";
  }
}

function rememberCompany(value: string) {
  try {
    if (value) localStorage.setItem(COMPANY_KEY, value);
    else localStorage.removeItem(COMPANY_KEY);
  } catch {
    // Private mode can block storage; the export still works.
  }
}

export function ExportDialog({
  open,
  session,
  onClose,
  onNeedPro,
}: {
  open: boolean;
  session: Session;
  onClose: () => void;
  onNeedPro: () => void;
}) {
  const { pro, loaded } = usePlan();
  const [format, setFormat] = useState<Format>("pdf");
  const [look, setLook] = useState<Look>("branded");
  const [headerTitle, setHeaderTitle] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFormat("pdf");
    setLook("branded");
    setHeaderTitle("");
    setCompanyName(savedCompany());
    setBusy(false);
  }, [open, session.id]);

  const close = () => {
    if (!busy) onClose();
  };

  const download = async () => {
    setBusy(true);
    try {
      const isPro = await ensurePro();
      if (isPro === false) {
        onNeedPro();
        return;
      }
      const company = companyName.trim();
      const options: DocumentOptions = {
        branded: look === "branded",
        headerTitle: headerTitle.trim() || session.title,
        companyName: company,
      };
      if (format === "pdf") {
        const { downloadSessionPdf } = await import("@/lib/pdf");
        await downloadSessionPdf(session, options);
      } else {
        const { downloadSessionDocx } = await import("@/lib/docxExport");
        await downloadSessionDocx(session, options);
      }
      rememberCompany(company);
      toast.success(format === "pdf" ? "PDF downloaded" : "Word document downloaded");
      onClose();
    } catch {
      toast.error(
        format === "pdf"
          ? "The PDF could not be made. Try printing instead."
          : "The Word document could not be made. Try the PDF instead.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title="Download these notes"
      description="Pick a format, then choose how the page should look."
      wide
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-raised-2 px-3.5 py-3">
          <div>
            <p className="text-[14px] font-medium text-ink">Format</p>
            <p className="mt-0.5 text-[12.5px] text-muted">PDF keeps the layout; Word lets you edit.</p>
          </div>
          <div className="seg" role="group" aria-label="Format">
            <button type="button" className="seg-item" data-active={format === "pdf"} onClick={() => setFormat("pdf")}>
              PDF
            </button>
            <button
              type="button"
              className="seg-item"
              data-active={format === "docx"}
              onClick={() => setFormat("docx")}
            >
              Word
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-raised-2 px-3.5 py-3">
          <div>
            <p className="text-[14px] font-medium text-ink">Look</p>
            <p className="mt-0.5 text-[12.5px] text-muted">
              {look === "branded" ? "JotBox colours and mark, ready to send." : "A plain page for official filing."}
            </p>
          </div>
          <div className="seg" role="group" aria-label="Look">
            <button
              type="button"
              className="seg-item"
              data-active={look === "branded"}
              onClick={() => setLook("branded")}
            >
              JotBox branded
            </button>
            <button type="button" className="seg-item" data-active={look === "plain"} onClick={() => setLook("plain")}>
              Plain document
            </button>
          </div>
        </div>

        <div>
          <label htmlFor="export-title" className="text-[13px] font-medium text-ink">
            Header title
          </label>
          <p className="mt-0.5 text-[12.5px] leading-4 text-muted">
            The main heading on the page. Leave it blank to use the session title.
          </p>
          <input
            id="export-title"
            className="field mt-2 h-10 w-full"
            value={headerTitle}
            maxLength={90}
            placeholder={session.title}
            onChange={(event) => setHeaderTitle(event.target.value)}
          />
        </div>

        <div>
          <label htmlFor="export-company" className="text-[13px] font-medium text-ink">
            Company name <span className="font-normal text-faint">(optional)</span>
          </label>
          <p className="mt-0.5 text-[12.5px] leading-4 text-muted">
            Shown above the title and in the page footer.
          </p>
          <input
            id="export-company"
            className="field mt-2 h-10 w-full"
            value={companyName}
            maxLength={80}
            placeholder="e.g. Kudi Limited"
            onChange={(event) => setCompanyName(event.target.value)}
          />
        </div>

        {loaded && !pro && (
          <p className="text-[12.5px] leading-4 text-faint">
            PDF and Word downloads are part of Starter Pro. Copy, Markdown and print stay free.
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button type="button" className="btn btn-line" onClick={close} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void download()} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
            {format === "pdf" ? "Download PDF" : "Download Word"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
