import type { Alert } from "./types";

// What happened, in words anyone understands. Keyed by ATT&CK technique, with the rule name for variants.
export function plainTitle(a: Alert): string {
  const r = (a.rule_name || "").toLowerCase();
  const t = a.mitre_technique || "";
  if (/malware/.test(r)) return "Хортой файл илэрсэн";
  if (t.startsWith("T1003") || /lsass|credential/.test(r)) return "Нууц үг хулгайлах оролдлого";
  if (t.startsWith("T1490") || /shadow/.test(r)) return "Нөөц хуулбарыг устгасан";
  if (t.startsWith("T1110") || /brute|failed login/.test(r)) {
    if (/success/.test(r)) return "Нууц үгийг таагаад нэвтэрсэн";
    return (a.count ?? 1) > 5 ? "Нууц үгийг олон удаа таах оролдлого" : "Нууц үг буруу оруулсан";
  }
  if (t.startsWith("T1105") || /certutil|lolbin/.test(r)) return "Интернэтээс сэжигтэй файл татсан";
  if (t.startsWith("T1059")) return /download|cradle/.test(r) ? "Интернэтээс код татаж ажиллуулсан" : "Нуусан команд ажилласан";
  if (t.startsWith("T1078") || /unusual|location/.test(r)) return "Ер бусын газраас нэвтэрсэн";
  if (t.startsWith("T1053") || /scheduled/.test(r)) return "Автоматаар ажиллах програм тохируулсан";
  if (t.startsWith("T1071") || /dns/.test(r)) return "Гадаад сервер рүү хандсан";
  return a.rule_name || "Сэжигтэй үйлдэл";
}

export const plainWhere = (a: Alert) =>
  `${a.host?.name ?? "Тодорхойгүй"} компьютер${a.user ? `, ${a.user} хэрэглэгч` : ""}`;

export type ActPlain = { verb: string; done: string; ask: (t: string) => string; explain: (t: string) => string };

const ACT: Record<string, ActPlain> = {
  isolate_host: {
    verb: "Сүлжээнээс салгах",
    done: "Сүлжээнээс салгасан",
    ask: (t) => `${t} компьютерийг сүлжээнээс салгах уу?`,
    explain: (t) => `${t} интернэт болон дотоод сүлжээнээс түр тасарна. Ингэснээр халдлага бусад компьютерт тархахгүй.`,
  },
  block_ip: {
    verb: "Хаягийг хаах",
    done: "Хаягийг хаасан",
    ask: (t) => `${t} хаягийг хаах уу?`,
    explain: (t) => `${t} хаягаас ирэх бүх холболт хаагдана. Халдагч дахин холбогдож чадахгүй.`,
  },
  kill_process: {
    verb: "Програмыг зогсоох",
    done: "Програмыг зогсоосон",
    ask: (t) => `${t} програмыг зогсоох уу?`,
    explain: (t) => `Ажиллаж байгаа ${t} програм шууд зогсоно.`,
  },
};

export const actPlain = (type: string): ActPlain =>
  ACT[type] ?? { verb: type, done: type, ask: (t) => `${t}: ${type}?`, explain: () => "" };

// What happened to an action once someone decided. Never says "done" unless it ran.
export function actResult(a: { type: string; status: string }): string {
  const p = actPlain(a.type);
  const verb = p.verb.toLowerCase();
  if (a.status === "executed") return p.done;
  if (a.status === "approved") return `Зөвшөөрсөн: ${verb}`;
  if (a.status === "rejected") return `Татгалзсан: ${verb}`;
  if (a.status === "failed") return `Чадсангүй: ${verb}`;
  return p.verb;
}
