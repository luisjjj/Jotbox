import { sessionSlug } from "./exportNotes";
import type { Session } from "./types";

export interface DocumentOptions {
  branded?: boolean;
  headerTitle?: string;
  companyName?: string;
}

export interface ResolvedDocumentOptions {
  branded: boolean;
  title: string;
  company: string;
}

export function resolveDocumentOptions(
  session: Session,
  options: DocumentOptions = {},
): ResolvedDocumentOptions {
  return {
    branded: options.branded !== false,
    title: options.headerTitle?.trim() || session.title,
    company: options.companyName?.trim() ?? "",
  };
}

export function documentFileName(
  session: Session,
  options: DocumentOptions,
  extension: "pdf" | "docx",
) {
  const { branded, title } = resolveDocumentOptions(session, options);
  return `${sessionSlug({ ...session, title })}-${branded ? "jotbox" : "notes"}.${extension}`;
}
