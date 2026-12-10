/**
 * Figma REST reads for the dispute-resolution preview cards: file name,
 * last modified, version id, and a render thumbnail via the Images API.
 *
 * Auth: the server-held FIGMA_ACCESS_TOKEN (figma.com → Settings → Personal
 * access tokens); the file must be reachable by that account. Nothing here
 * runs in the browser.
 */

const FIGMA_API = "https://api.figma.com/v1";

export interface FigmaFileSummary {
  name: string;
  lastModified: string | null;
  version: string | null;
  thumbnailUrl: string | null;
  editorType: string | null;
}

export class FigmaApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "FigmaApiError";
    this.status = status;
  }
}

export function isFigmaConfigured() {
  return Boolean(process.env.FIGMA_ACCESS_TOKEN);
}

/**
 * File metadata + a 1024px-wide PNG render of the first page/canvas.
 * Throws FigmaApiError with an operator-friendly message on failure — the
 * dispute page catches it and shows an inline notice instead of crashing.
 */
export async function fetchFigmaFileSummary(
  fileKey: string
): Promise<FigmaFileSummary> {
  const token = process.env.FIGMA_ACCESS_TOKEN;
  if (!token) {
    throw new FigmaApiError(
      "Figma verification is not configured. Set FIGMA_ACCESS_TOKEN in .env.local (see .env.example).",
      503
    );
  }

  const fileRes = await fetch(
    `${FIGMA_API}/files/${encodeURIComponent(fileKey)}?depth=1`,
    { headers: { "X-Figma-Token": token }, cache: "no-store" }
  ).catch(() => {
    throw new FigmaApiError("Could not reach the Figma API.", 502);
  });

  if (fileRes.status === 404 || fileRes.status === 403) {
    throw new FigmaApiError(
      "Figma could not find that file with this token — check the file key and that the file is shared with the token's account.",
      404
    );
  }
  if (!fileRes.ok) {
    throw new FigmaApiError(`Figma API error (HTTP ${fileRes.status}).`, 502);
  }

  const file = await fileRes.json();
  const documentId: string | undefined = file?.document?.children?.[0]?.id;

  // Best-effort thumbnail; the card degrades to a letter tile without it.
  let thumbnailUrl: string | null = null;
  if (documentId) {
    const imageRes = await fetch(
      `${FIGMA_API}/images/${encodeURIComponent(fileKey)}?ids=${encodeURIComponent(
        documentId
      )}&format=png&scale=2`,
      { headers: { "X-Figma-Token": token }, cache: "no-store" }
    ).catch(() => null);
    if (imageRes?.ok) {
      const images = await imageRes.json();
      thumbnailUrl = images?.images?.[documentId] ?? null;
    }
  }

  return {
    name: file?.name ?? "Untitled Figma file",
    lastModified: file?.lastModified ?? null,
    version: file?.version ?? null,
    thumbnailUrl,
    editorType: file?.editorType ?? null,
  };
}
