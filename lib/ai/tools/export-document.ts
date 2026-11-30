import { put } from "@vercel/blob";
import { tool } from "ai";
import { z } from "zod";
import { blobPathToUrl } from "@/lib/blob-path";
import { renderExport } from "@/lib/export";
import { EXPORT_LIMITS } from "@/lib/export/types";

/**
 * Turns a finished piece of work into a real Word, PDF or Excel file.
 *
 * The renderer already exists in `lib/export`; this tool only decides what goes
 * into it, stores the bytes in the workspace's private blob prefix and hands back
 * the authenticated `/api/files/...` URL, so a file is never readable by another
 * tenant. It never reports success without bytes on disk.
 */

const cellSchema = z.string().max(EXPORT_LIMITS.maxTextLength);

const blockSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("heading"),
    text: z.string().min(1).max(EXPORT_LIMITS.maxTextLength),
    level: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  }),
  z.object({
    type: z.literal("paragraph"),
    text: z.string().min(1).max(EXPORT_LIMITS.maxTextLength),
  }),
  z.object({
    type: z.literal("bullets"),
    items: z
      .array(z.string().min(1).max(EXPORT_LIMITS.maxTextLength))
      .min(1)
      .max(200),
  }),
  z.object({
    type: z.literal("table"),
    headers: z.array(cellSchema).min(1).max(EXPORT_LIMITS.maxTableColumns),
    rows: z
      .array(z.array(cellSchema))
      .min(1)
      .max(EXPORT_LIMITS.maxTableRows),
  }),
]);

export const exportDocumentInput = z.object({
  title: z.string().min(1).max(200),
  format: z.enum(["docx", "pdf", "xlsx"]),
  direction: z.enum(["rtl", "ltr"]).optional(),
  blocks: z.array(blockSchema).min(1).max(EXPORT_LIMITS.maxBlocks),
});

export type ExportDocumentInput = z.infer<typeof exportDocumentInput>;

export const createExportDocument = ({
  organizationId,
}: {
  organizationId: string;
}) =>
  tool({
    description:
      "Create a real downloadable file (Word .docx, PDF or Excel .xlsx) from finished work and give the user a link to it. Use when the user asks for a document, report, contract, plan, invoice or spreadsheet as a file, or asks to export something already written. Provide the full content yourself in blocks: heading, paragraph, bullets, table. Write the text in the user's language (Arabic is fully supported, right-to-left by default) and never describe a file as created unless this tool returns a url.",
    inputSchema: exportDocumentInput,
    execute: async ({ title, format, direction, blocks }) => {
      const rendered = await renderExport(format, {
        title,
        direction: direction ?? "rtl",
        blocks,
      });

      try {
        const stored = await put(
          `${organizationId}/exports/${Date.now()}-${rendered.filename}`,
          rendered.buffer,
          {
            access: "private",
            contentType: rendered.contentType,
            addRandomSuffix: true,
          }
        );

        return {
          url: blobPathToUrl(stored.pathname),
          filename: rendered.filename,
          format,
          bytes: rendered.buffer.byteLength,
          note: `The file is ready. Give the user this link and one short sentence; do not paste the file contents again.`,
        };
      } catch {
        return {
          error: "storage",
          message:
            "The file could not be stored on this deployment, so no download link exists. Tell the user honestly and do not claim a file was created.",
        };
      }
    },
  });
