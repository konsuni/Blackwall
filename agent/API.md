# AI Triage агентын API — багийнханд зориулсан заавар

**Хариуцагч:** Гишүүн 3 · **Хавтас:** `agent/` · **Хувилбар:** 0.2.0

Энэ сервис Wazuh-ийн alert-ийг хүлээн авч, AI-аар шинжилж, дүгнэлт (`Verdict`) буцаана.

```
Гишүүн 2 (Wazuh) ──alert──▶  POST /triage  ──verdict──▶  Гишүүн 4, 5
```

---

## 1. Ажиллуулах

```bash
cd agent
python -m venv venv
venv\Scripts\activate              # Linux/macOS: source venv/bin/activate
pip install -r requirements.txt
copy .env.example .env             # Linux/macOS: cp .env.example .env
uvicorn main:app --host 0.0.0.0 --port 8000
```

- **AI-гүй туршилт:** `.env` дотор `AGENT_MODE=stub` гэж тохируулна. Хариу шууд ирнэ, гэхдээ дүгнэлт нь хуурамч. Өөрийн хэсгээ холбож байх үед тохиромжтой.
- **Жинхэнэ AI:** `AGENT_PROVIDER=gemini` + `GEMINI_API_KEY`, эсвэл `AGENT_PROVIDER=groq` + `GROQ_API_KEY` (хоёулаа үнэгүй хязгаартай, temperature=0). Мөн `ollama` (локал, удаан), `claude` (төлбөртэй) сонголт байна.
- **Тусдаа сервисгүй:** backend-ийн `.env`-д `AGENT_URL=local` гэвэл backend агентыг шууд import хийж дуудна (`from agent import triage`).
- Туршилтын хуудас: http://localhost:8000/docs

---

## 2. Endpoint-ууд

### `GET /health`

```json
{"status": "ok", "mode": "llm", "provider": "ollama", "model": "qwen2.5:7b"}
```

`mode` нь `"llm"` (AI ажиллаж байна) эсвэл `"stub"` (хуурамч горим) байна.

### `POST /triage`

- **Оролт:** `Alert` JSON (`Content-Type: application/json`)
- **Гаралт:** `Verdict` JSON
- **Хугацаа:** нэг alert-д **дээд тал нь 6 tool дуудлага, ~60 секундийн төсөв**. Хязгаарт хүрвэл агент шууд эцсийн дүгнэлтээ гаргана. Локал Ollama дээр заримдаа 60 секундээс давдаг. stub горимд шууд.
- **Алдаа:** схемд таараагүй alert ирвэл `422` буцаана. AI алдаа гаргасан эсвэл ажиллахгүй байсан ч `200` буцаана, тэр үед дүгнэлт нь `needs_human` байна (доорх 5-р хэсгийг үз).

---

## 3. Оролт — `Alert` (Гишүүн 2)

| Талбар | Төрөл | Заавал | Тайлбар |
|---|---|---|---|
| `alert_id` | string | ✅ | Давтагдашгүй ID (UUID) |
| `timestamp` | ISO 8601 datetime | ✅ | `"2026-12-10T08:15:00Z"` |
| `source` | string | | Анхдагч утга `"wazuh"` |
| `rule_id` | string | ✅ | Wazuh rule ID |
| `rule_name` | string | ✅ | Дүрмийн нэр |
| `severity` | `low` \| `medium` \| `high` \| `critical` | ✅ | |
| `mitre_technique` | string \| null | | `"T1059.001"` |
| `host` | `{name, ip}` | ✅ | `name` заавал |
| `user` | string \| null | | |
| `process` | `{name, cmdline, parent}` | | **`cmdline` маш чухал**: AI хамгийн их ашигладаг мэдээлэл |
| `network` | `{src_ip, dst_ip}` | | Гадаад IP-г threat intel-ээр шалгана |
| `file_hash` | string \| null | | MD5 / SHA1 / SHA256 |
| `count` | int | | Хэдэн удаа давтагдсан (анхдагч 1) |
| `raw` | object | | Wazuh-ийн бусад өгөгдөл |

Жишээг [sample_alert.json](sample_alert.json) файлаас харна уу.

**Гишүүн 2-т:** `process.cmdline`, `network.*`, `file_hash` талбаруудыг аль болох бөглөж өгөөрэй. Эдгээр байхгүй бол AI нотолгоо олж чадахгүй тул ихэнх alert `needs_human` болно.

---

## 4. Гаралт — `Verdict` (Гишүүн 4, 5)

```json
{
  "alert_id": "11111111-2222-3333-4444-555555555555",
  "verdict": "true_positive",
  "confidence": 0.9,
  "mitre_technique": "T1059.001",
  "summary": "Encoded PowerShell downloaded and executed code from a malicious IP.",
  "reasoning": [
    "Decoded payload uses IEX with DownloadString.",
    "Destination IP 203.0.113.66 is flagged as malicious C2."
  ],
  "proposed_actions": [
    {"type": "block_ip", "target": "203.0.113.66"},
    {"type": "isolate_host", "target": "win-victim-01"}
  ],
  "tool_calls": 3,
  "duration_ms": 61234
}
```

| Талбар | Утга |
|---|---|
| `verdict` | `true_positive` — жинхэнэ халдлага · `false_positive` — хуурамч түгшүүр · `needs_human` — аналист шалгах |
| `confidence` | 0.0–1.0. Энэ нь AI-ын итгэлийн түвшин |
| `summary` | 1–2 өгүүлбэр. Dashboard-д харуулахад тохиромжтой |
| `reasoning` | Шалтгаануудын жагсаалт |
| `proposed_actions` | Санал болгож буй үйлдлүүд (доор). `false_positive` үед үргэлж хоосон |
| `tool_calls`, `duration_ms` | Статистик |
| `model`, `input_tokens`, `output_tokens` | **Шинэ (нэмэлт).** Аль загвар ажилласан, хэдэн токен зарцуулсан. Supabase-д бүртгэхэд хэрэгтэй. Анхдагч утгатай тул хуучин код эвдрэхгүй |

### Хариу арга хэмжээ (`proposed_actions[].type`)

Зөвхөн эдгээр 3 төрөл гарна: `isolate_host`, `block_ip`, `kill_process`. Өөр төрөл ирвэл Pydantic schema validation кодын түвшинд хориглоно.

> ⚠️ **Эдгээр нь зөвхөн САНАЛ.** Хүн зөвшөөрөхөөс өмнө автоматаар бүү гүйцэтгээрэй. Агент өөрөө ямар ч үйлдэл хийдэггүй.

`target` нь үргэлж тухайн alert-д байгаа объект байна (alert-ийн IP, host, process эсвэл user). Үүнийг код шалгадаг.

---

## 5. `reasoning` доторх тусгай тэмдэглэгээ

| Угтвар | Утга |
|---|---|
| `[guardrail] ...` | Хамгаалалтын код AI-ын шийдвэрийг өөрчилсөн эсвэл үйлдэл хассан. Жишээ: AI "аюулгүй" гэсэн ч malicious hash олдсон тул хүн рүү шилжүүлсэн |
| `[fallback] ...` | AI ажиллаж чадаагүй (timeout, холболтын алдаа г.м.). `confidence: 0.0`, `needs_human` |

**Гишүүн 4, 5-д:** эдгээрийг dashboard-д тодруулж харуулбал аналистад хэрэгтэй.

---

## 6. Нэгтгэхэд анхаарах зүйлс

- **Timeout:** `/triage` руу хүсэлт явуулахдаа client талын timeout-ийг **≥ 5 минут** болгоорой.
- **Олон alert:** Ollama нэг удаад нэг alert боловсруулна. Олон alert ирэх бол дараалал (queue) ашиглах эсвэл `severity`-ээр шүүх нь зүйтэй.
- **Схем өөрчлөх:** `schemas.py` бол багийн гэрээ. Өөрчлөх бол бүх гишүүнд урьдчилан мэдэгдэнэ.
- **Threat intel:** `ip_reputation` → AbuseIPDB, `hash_lookup` → VirusTotal, `host_timeline` → Wazuh Indexer. Key/хаяг `.env`-д байхгүй бол mock өгөгдөл ашиглана. Шалгасан IP/hash 24 цаг cache-д хадгалагдах тул давхардсан хүсэлт явахгүй ([intel.py](intel.py)).
- **Гишүүн 4 (Supabase cache):** одоо cache локал SQLite файлд байна. `intel_cache` хүснэгт бэлэн болоход `get(kind, key)` / `set(kind, key, value)` хоёр функцтэй класс бичээд `intel.set_cache(...)`-аар солино. Өөр код өөрчлөгдөхгүй.
- **Гишүүн 2 (baseline):** «rule level ≥ 10» baseline-д Wazuh-ийн rule level хэрэгтэй. Normalizer-тээ `raw.rule.level`-ийг үлдээгээрэй.

---

## 7. Чанар

`python eval/run_eval.py --runs 3` нь confusion matrix, true_positive-ийн Precision/Recall, needs_human хувь, тогтвортой байдал, хугацаа, токен болон baseline-тэй харьцуулалтыг гаргаж `eval/results.md` тайлан бичнэ.

Зохиомол 12 alert дээрх сүүлийн үр дүн (Ollama `qwen2.5:7b`):

- Яг зөв: **10/12 (83%)**
- Жинхэнэ халдлагыг "аюулгүй" гэж хаасан: **0**
- Үлдсэн 2 нь `needs_human` болж хүн рүү шилжсэн.

Эдгээр 12 жишээ зохиомол тул лабын жинхэнэ alert-ууд дээр дахин шалгах шаардлагатай.

Асуулт байвал Гишүүн 3-тай холбогдоорой.
