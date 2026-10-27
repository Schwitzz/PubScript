/**
 * Trigger a browser download for an in-memory file.
 *
 * Works for both the text exporters (markdown/html → string) and the binary
 * book exporters (epub/docx/odt/pdf → Uint8Array). Uses a detached anchor so it
 * works in the web app without any backend round-trip.
 */

export function downloadFile(
  filename: string,
  data: string | Uint8Array,
  mime = "application/octet-stream",
): void {
  let blob: Blob;
  if (typeof data === "string") {
    blob = new Blob([data], { type: `${mime}; charset=utf-8` });
  } else {
    blob = new Blob([data as BlobPart], { type: mime });
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Turn a title into a filesystem-safe slug for the default export filename. */
export function slugify(title: string): string {
  const slug = title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "project";
}
