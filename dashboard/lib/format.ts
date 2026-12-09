import type { ActionT, Detail, Label } from "./types";

export type V = Label | "none";

export const VER_LABEL: Record<V, string> = {
  true_positive: "Жинхэнэ халдлага",
  false_positive: "Хуурамч дохио",
  needs_human: "Хүн шалгах",
  none: "Шинжлээгүй",
};
export const VER_SHORT: Record<V, string> = {
  true_positive: "Халдлага",
  false_positive: "Хуурамч",
  needs_human: "Хүн шалгах",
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
// Дахин шинжлүүлэхэд хуучин дүгнэлтийн хүлээгдэж буй үйлдлүүд үлддэг. Хамгийн сүүлийн дүгнэлтийнх
// болон шийдвэрлэгдсэн үйлдлүүдийг л харуулна.
export const currentActions = (d?: Detail): ActionT[] => {
  const vid = num(d, "id");
  return (d?.actions ?? []).filter(
    (a) => vid === null || a.verdict_id == null || a.verdict_id === vid || a.status !== "pending");
};
export const pct =(x: number | null) => (x === null ? "—" : (x * 100).toFixed(0) + "%");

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
  if (isNaN(s)) return "";
  if (s < 0) return "";
  if (s < 60) return "дөнгөж сая";
  if (s < 3600) return `${Math.floor(s / 60)} мин өмнө`;
  if (s < 86400) return `${Math.floor(s / 3600)} цаг өмнө`;
  return `${Math.floor(s / 86400)} өдрийн өмнө`;
};

export const initials = (name: string) =>
  (name.trim().split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("") || "?").toUpperCase();
