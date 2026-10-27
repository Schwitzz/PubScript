import type { Book, StorageAdapter } from "@pubscript/core";
import type { ExportProject } from "@pubscript/exporters";

/**
 * Assemble the export model for a project from the storage adapter.
 *
 * Fetches the project metadata and every book with its chapters, then returns
 * the `ExportProject` shape the export engine consumes. The engine flattens it
 * into blocks and applies the requested scope/theme when the export runs, so
 * this helper only needs to gather the raw source data.
 */
export async function buildExportProject(
  adapter: StorageAdapter,
  projectId: string,
): Promise<ExportProject> {
  const project = await adapter.getProject(projectId);

  const meta: ExportProject["meta"] = {
    title: project.title,
  };
  if (typeof project.settings.author === "string") meta.author = project.settings.author;
  if (project.settings.language !== undefined) meta.language = project.settings.language;

  const books = await adapter.listBooks(projectId);
  const booksWithChapters: Book[] = await Promise.all(
    books.map(async (book) => ({
      ...book,
      chapters: await adapter.listChapters(book.id),
    }))
  );

  return { meta, books: booksWithChapters };
}
