// A small syntax colouring for the scratchpad: comments, strings, numbers and keywords per language. Pure, one regex pass, no parser.

export const LANGUAGES = ["javascript", "typescript", "rust", "python", "java", "cpp", "plain"] as const;
export type Language = (typeof LANGUAGES)[number];
export type TokenKind = "plain" | "comment" | "string" | "number" | "keyword";
export interface Token { kind: TokenKind; text: string }

const JS = "await break case catch class const continue default delete do else export extends false finally for from function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while yield async";
const KEYWORDS: Record<Exclude<Language, "plain">, string> = {
  javascript: JS,
  typescript: `${JS} abstract any as boolean declare enum implements interface keyof never number private protected public readonly string type unknown satisfies`,
  rust: "as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while Some None Ok Err",
  java: "abstract assert boolean break byte case catch char class const continue default do double else enum extends false final finally float for goto if implements import instanceof int interface long native new null package permits private protected public record return sealed short static strictfp super switch synchronized this throw throws transient true try var void volatile while yield",
  cpp: "alignas alignof and and_eq asm auto bitand bitor bool break case catch char char8_t char16_t char32_t class compl concept const consteval constexpr constinit const_cast continue co_await co_return co_yield decltype default delete do double dynamic_cast else enum explicit export extern false final float for friend goto if inline int long module mutable namespace new noexcept not not_eq nullptr operator or or_eq override private protected public register reinterpret_cast requires return short signed sizeof static static_assert static_cast struct switch template this thread_local throw true try typedef typeid typename union unsigned using virtual void volatile wchar_t while xor xor_eq",
  python: "and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield self",
};

const COMMENTS: Record<Exclude<Language, "plain">, string> = {
  javascript: String.raw`\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)`,
  typescript: String.raw`\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)`,
  rust: String.raw`\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)`,
  java: String.raw`\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)`,
  cpp: String.raw`\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)`,
  python: String.raw`#[^\n]*`,
};
const STRINGS: Record<Exclude<Language, "plain">, string> = {
  javascript: String.raw`"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|\x60(?:\\.|[^\x60\\])*\x60?`,
  typescript: String.raw`"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|\x60(?:\\.|[^\x60\\])*\x60?`,
  // Lifetimes ('a) look like chars, so only a closed one-character literal counts.
  rust: String.raw`"(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\\n])'`,
  java: String.raw`"""[\s\S]*?(?:"""|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?`,
  cpp: String.raw`R"\([\s\S]*?(?:\)"|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?`,
  python: String.raw`"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?`,
};
const NUMBER = String.raw`\b(?:0[xXoObB][\da-fA-F_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?)\b`;

const cache = new Map<Language, RegExp>();
function pattern(lang: Exclude<Language, "plain">): RegExp {
  let re = cache.get(lang);
  if (!re) {
    const words = KEYWORDS[lang].split(" ").join("|");
    const prefix = lang === "java" ? String.raw`@[\w.]+|` : lang === "cpp" ? String.raw`#[ \t]*[a-zA-Z_]+|` : "";
    const number = lang === "cpp" ? String.raw`\b(?:0[xXbB][\da-fA-F']+|\d[\d']*(?:\.\d+)?(?:[eE][+-]?\d+)?)[uUlLfF]*\b` :
      lang === "java" ? String.raw`\b(?:0[xXbB][\da-fA-F_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?)[lLfFdD]?\b` : NUMBER;
    re = new RegExp(`(${COMMENTS[lang]})|(${STRINGS[lang]})|(${number})|(${prefix}\\b(?:${words})\\b)`, "g");
    cache.set(lang, re);
  }
  return re;
}

/** Splits `text` into coloured runs; joined back they give `text` exactly. */
export function tokenize(text: string, lang: Language): Token[] {
  if (lang === "plain" || !text) return text ? [{ kind: "plain", text }] : [];
  const re = pattern(lang);
  const out: Token[] = [];
  let last = 0;
  re.lastIndex = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m[0] === "") { re.lastIndex++; continue; }
    if (m.index > last) out.push({ kind: "plain", text: text.slice(last, m.index) });
    out.push({ kind: m[1] ? "comment" : m[2] ? "string" : m[3] ? "number" : "keyword", text: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ kind: "plain", text: text.slice(last) });
  return out;
}

/** Spaces a Tab key inserts. */
export const indentOf = (lang: Language) => (lang === "python" || lang === "rust" || lang === "java" || lang === "cpp" ? "    " : "  ");
