/**
 * Export format registry for the web ExportDialog.
 *
 * The exporters package exposes one function per format; this module describes
 * each format's human-facing metadata (label, file extension, MIME type) and
 * which formats serialize to a binary blob versus a plain text string.
 */

/** The export formats the UI can choose from. */
export type ExportFormat = "markdown" | "html" | "epub" | "docx" | "odt" | "pdf";

export interface FormatInfo {
  id: ExportFormat;
  label: string;
  extension: string;
  mime: string;
  /**
   * True for the zip-based book formats (epub/docx/odt/pdf) whose exporters
   * return a binary `Uint8Array`; false for the text formats (markdown/html)
   * whose exporters return a string.
   */
  binary: boolean;
}

export const EXPORT_FORMATS: FormatInfo[] = [
  {
    id: "markdown",
    label: "Markdown",
    extension: "md",
    mime: "text/markdown",
    binary: false,
  },
  {
    id: "html",
    label: "HTML",
    extension: "html",
    mime: "text/html",
    binary: false,
  },
  {
    id: "epub",
    label: "EPUB",
    extension: "epub",
    mime: "application/epub+zip",
    binary: true,
  },
  {
    id: "docx",
    label: "Word (DOCX)",
    extension: "docx",
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    binary: true,
  },
  {
    id: "odt",
    label: "OpenDocument (ODT)",
    extension: "odt",
    mime: "application/vnd.oasis.opendocument.text",
    binary: true,
  },
  {
    id: "pdf",
    label: "PDF",
    extension: "pdf",
    mime: "application/pdf",
    binary: true,
  },
];

/** Lookup table keyed by format id. */
export const FORMAT_BY_ID: Record<ExportFormat, FormatInfo> = Object.fromEntries(
  EXPORT_FORMATS.map((f) => [f.id, f]),
) as Record<ExportFormat, FormatInfo>;

/** First (default) format shown in the dialog. */
export const DEFAULT_FORMAT: ExportFormat = EXPORT_FORMATS[0]!.id;
