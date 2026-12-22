import type { ActionT, Detail, Label } from "./types";

export type V = Label | "none";
// What the console shows: a verdict the agent could not really make is "failed".
export type DV = V | "failed";

export const VER_LABEL: Record<DV, string> = {
  true_positive: "Жинхэнэ халдлага",
  false_positive: "Хуурамч дохио",
  needs_human: "Хүн шалгах",
  failed: "AI ажиллаагүй",
  none: "Шинжлээгүй",
};
export const VER_SHORT: Record<DV, string> = {
  true_positive: "Халдлага",
  false_positive: "Хуурамч",
  needs_human: "Хүн шалгах",
  failed: "AI ажиллаагүй",
  none: "Шинжлээгүй",
};
export const ACT_LABEL: Record<string, string> = {
  pending: "Шийдвэр хүлээж байна",
  approved: "Зөвшөөрсөн",
  rejected: "Татгалзсан",
  executed: "Хэрэгжсэн",
  failed: "Амжилтгүй",
};
export const ACT_TYPE: Record<string, string> = {
  block_ip: "IP хаах",
  isolate_host: "Host-ийг сүлжээнээс тусгаарлах",
  kill_process: "Процесс зогсоох",
};
export const SEV_RANK: Record<string, number> = { low: 1, medium: 2, high: 3, critical: 4 };
export const SEV_LABEL: Record<string, string> = { low: "Бага", medium: "Дунд", high: "Өндөр", critical: "Ноцтой" };

type Rec = Record<string, unknown> | null | undefined;

export const verdictOf = (d?: Detail): Label | null => {
  const v = d?.verdict as Rec;
  const x = v?.verdict ?? v?.label;
  return x === "true_positive" || x === "false_positive" || x === "needs_human" ? x : null;
};
export const vOf = (d?: Detail): V => verdictOf(d) ?? "none";
export const num = (d: Detail | undefined, k: string): number | null => {
  const x = (d?.verdict as Rec)?.[k];
  return typeof x === "number" ? x : null;
};
export const str = (d: Detail | undefined, k: string): string => {
  const x = (d?.verdict as Rec)?.[k];
  return typeof x === "string" ? x : "";
};
export const reasons = (d?: Detail): string[] => {
  const r = (d?.verdict as Rec)?.reasoning;
  if (Array.isArray(r)) return r.map(String);
  return typeof r === "string" && r ? [r] : [];
};
export const isSample = (d?: Detail) => (d?.verdict as Rec)?.sample === true;

export type Failure = { kind: "error" | "stub"; provider: string; code: string | null; raw: string };

// Two kinds of verdict are not AI judgements: a "[fallback]" verdict stored when the LLM call
// failed, and a "[STUB]" verdict from an agent running without an LLM (severity rule only).
export const aiFailure = (d?: Detail): Failure | null => {
  const r = reasons(d);
  const f = r.find((s) => s.startsWith("[fallback]"));
  if (f) {
    const raw = f.replace("[fallback]", "").trim();
    return { kind: "error", provider: raw.match(/^(\S+) API/)?.[1] ?? "LLM", code: raw.match(/\((\d{3})\)/)?.[1] ?? null, raw };
  }
  if (str(d, "summary").startsWith("[STUB]") || r.some((s) => s.startsWith("Stub горим")))
    return { kind: "stub", provider: "LLM", code: null, raw: [str(d, "summary"), ...r].join("\n") };
  return null;
};
export const dvOf = (d?: Detail): DV => (aiFailure(d) ? "failed" : vOf(d));

export const failureWhy = (f: Failure) => {
  if (f.kind === "stub") return "Агент LLM-гүй stub горимд ажиллаж, зөвхөн severity-ээр таамагласан";
  if (f.code === "401" || f.code === "403") return `${f.provider} API түлхүүр хүчингүй байна`;
  if (f.code === "429") return `${f.provider} API-ийн хүсэлтийн хязгаар хэтэрсэн`;
  if (f.code === "400" || f.code === "404") return `${f.provider} загварын нэр эсвэл хүсэлт буруу байна`;
  if (f.code && f.code.startsWith("5")) return `${f.provider} сервер түр ачаалалтай байсан`;
  return "AI хариу өгөхгүй удсан эсвэл холболт тасарсан";
};

export const failureFix = (f: Failure) => {
  if (f.kind === "stub")
    return "Render дээр blackwall-agent үйлчилгээний Environment хэсэгт GEMINI_API_KEY-г зөв тохируулаад alert-уудаа дахин шинжлүүлнэ үү.";
  if (f.code === "401" || f.code === "403")
    return `Render дээр blackwall-agent үйлчилгээний Environment хэсэгт ${f.provider.toUpperCase()}_API_KEY-г шинэчлээд alert-уудаа дахин шинжлүүлнэ үү.`;
  if (f.code === "429") return "Хэдэн минут хүлээгээд дахин шинжлүүлнэ үү.";
  if (f.code === "400" || f.code === "404") return "Агентын тохиргоонд загварын нэрийг шалгана уу.";
  return "Alert-ыг нээгээд дахин шинжлүүлнэ үү.";
};

// Re-triage leaves the old verdict's pending actions behind. Show only the latest verdict's
// actions plus anything already decided.
export const currentActions = (d?: Detail): ActionT[] => {
  const vid = num(d, "id");
  return (d?.actions ?? []).filter(
    (a) => vid === null || a.verdict_id == null || a.verdict_id === vid || a.status !== "pending");
};

export const fmtTime = (ts: string) => {
  const d = new Date(ts);
  if (isNaN(d.getTime())) return { t: (ts || "").slice(11, 16), day: "" };
  return {
    t: d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }),
    day: d.toLocaleDateString([], { month: "2-digit", day: "2-digit" }),
  };
};

export const ago = (ts: string, now = Date.now()) => {
  const s = Math.round((now - new Date(ts).getTime()) / 1000);
  if (isNaN(s) || s < 0) return "";
  if (s < 60) return "дөнгөж сая";
  if (s < 3600) return `${Math.floor(s / 60)} мин өмнө`;
  if (s < 86400) return `${Math.floor(s / 3600)} цаг өмнө`;
  return `${Math.floor(s / 86400)} өдрийн өмнө`;
};

export const initials = (name: string) =>
  (name.trim().split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("") || "?").toUpperCase();

export const fmtNum = (n: number) => n.toLocaleString("en-US").replace(/,/g, " ");
