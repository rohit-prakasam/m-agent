/** "Open cag.gov.in and find the audit report": the address to open, and what to do there. */
export interface OpenRequest { readonly address: string | null; readonly rest: string }

const FILE = /\.(pdf|docx?|xlsx?|pptx?|txt|csv|jpe?g|png|zip|apk)$/i;
const ADDRESS = /^(?:https?:\/\/)?(?:[\p{L}\p{N}-]+\.)+(?:\p{L}{2,}|\d{1,3})(?::\d+)?(?:[/?#]\S*)?$/iu;

/** Null if the text is not about opening a website. `address` is null when only a name such as "Amazon" was given. */
export function openRequest(text: string): OpenRequest | null {
  const t = text.trim();
  const m = /^(?:please\s+)?(open|go to|visit|launch|browse(?: to)?)\s+(?:the\s+)?(?:(?:web)?site\s+)?(\S+)(?:\s+(?:web)?site)?(.*)$/isu.exec(t);
  const word = (m?.[2] ?? t).replace(/[,;.!?]+$/, "");
  const isAddress = ADDRESS.test(word) && !FILE.test(word) && !word.includes("@");
  if (!m) return isAddress && !/\s/.test(t) ? { address: word, rest: "" } : null;
  const rest = (m[3] ?? "").replace(/^[\s,;.]*(?:and\s+then|and|then)?\s+/i, "").trim();
  if (isAddress) return { address: word, rest };
  return rest === "" && /^\p{L}[\p{L}\p{N}-]*$/u.test(word) ? { address: null, rest: "" } : null;
}
