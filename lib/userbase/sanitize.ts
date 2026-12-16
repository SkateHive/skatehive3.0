/**
 * Keep a post-login redirect on this site: a single-slash path only. Control
 * characters are refused because browsers strip tab/CR/LF from URLs, which
 * turns "/\t/evil.example" into "//evil.example".
 */
export function sanitizeRedirect(value: string | null): string {
  if (!value) return "/";
  if (!value.startsWith("/") || value.startsWith("//")) return "/";
  if (value.includes("\\") || value.includes("://")) return "/";
  if (/[\u0000-\u001f\u007f]/.test(value)) return "/";
  return value;
}

/** Escape LIKE/ILIKE wildcards so user input matches literally. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}
