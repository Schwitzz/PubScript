/**
 * Client-side image attachment helpers for multimodal AI (mmproj / vision).
 *
 * Resizes & compresses attached images to JPEG (max 1024px edge by default,
 * matching llama.cpp `image-min-tokens = 1024`) so payloads stay compact and
 * fast over both local LAN and host proxies.
 */
import type { AIImageAttachment } from "@pubscript/core";
import type { MessageContent, MessageContentPart } from "@pubscript/ai";

export const MAX_AI_IMAGE_ATTACHMENTS = 4;
const DEFAULT_MAX_EDGE = 1024;
const DEFAULT_JPEG_QUALITY = 0.85;

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Failed to read image file"));
    };
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read image file"));
    reader.readAsDataURL(file);
  });
}

function loadHtmlImage(src: string, timeoutMs = 4000): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const timer = setTimeout(() => {
      reject(new Error("Image decode timed out"));
    }, timeoutMs);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      reject(new Error("Failed to decode image"));
    };
    img.src = src;
  });
}

/**
 * Convert a browser `File` into a resized, compressed `AIImageAttachment`.
 * Gracefully falls back to the raw data URL in headless/test environments
 * where `HTMLCanvasElement` 2D contexts or `Image` decoding aren't available.
 */
export async function prepareImageAttachment(
  file: File,
  maxEdge = DEFAULT_MAX_EDGE,
  quality = DEFAULT_JPEG_QUALITY,
): Promise<AIImageAttachment> {
  const rawDataUrl = await readFileAsDataUrl(file);
  const id =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  let dataUrl = rawDataUrl;
  let mimeType = file.type || "image/jpeg";
  let width: number | undefined;
  let height: number | undefined;

  if (typeof document !== "undefined" && typeof Image !== "undefined") {
    try {
      const probeCanvas = document.createElement("canvas");
      const probeCtx = probeCanvas.getContext("2d");
      if (probeCtx) {
        const img = await loadHtmlImage(rawDataUrl);
        const naturalW = img.naturalWidth || img.width;
        const naturalH = img.naturalHeight || img.height;
        if (naturalW > 0 && naturalH > 0) {
          const scale = Math.min(1, maxEdge / Math.max(naturalW, naturalH));
          const targetW = Math.max(1, Math.round(naturalW * scale));
          const targetH = Math.max(1, Math.round(naturalH * scale));
          width = targetW;
          height = targetH;

          probeCanvas.width = targetW;
          probeCanvas.height = targetH;
          probeCtx.drawImage(img, 0, 0, targetW, targetH);
          const encoded = probeCanvas.toDataURL("image/jpeg", quality);
          if (encoded.startsWith("data:image/")) {
            dataUrl = encoded;
            mimeType = "image/jpeg";
          }
        }
      }
    } catch {
      // Keep rawDataUrl fallback (e.g. jsdom or unsupported canvas)
    }
  }

  return {
    id,
    name: file.name || "image.jpg",
    mimeType,
    dataUrl,
    ...(width !== undefined ? { width } : {}),
    ...(height !== undefined ? { height } : {}),
  };
}

/**
 * Build OpenAI-compatible multimodal `MessageContent`.
 * Returns a plain `string` when no images are attached (preserving 100%
 * backwards compatibility with text-only providers and tests).
 */
export function buildMultimodalContent(
  text: string,
  images?: AIImageAttachment[] | undefined,
): MessageContent {
  if (!images || images.length === 0) {
    return text;
  }
  const parts: MessageContentPart[] = [{ type: "text", text }];
  for (const img of images) {
    parts.push({
      type: "image_url",
      image_url: { url: img.dataUrl },
    });
  }
  return parts;
}
