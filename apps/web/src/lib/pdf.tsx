import type { DocumentOptions } from "./exportDocument";
import { documentFileName } from "./exportDocument";
import type { Session } from "./types";

export async function downloadSessionPdf(session: Session, options: DocumentOptions = {}) {
  const [{ pdf }, { SessionDocument }] = await Promise.all([
    import("@react-pdf/renderer"),
    import("@/pdf/SessionDocument"),
  ]);
  const blob = await pdf(<SessionDocument session={session} options={options} />).toBlob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = documentFileName(session, options, "pdf");
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
