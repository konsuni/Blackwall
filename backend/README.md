# Blackwall backend (Гишүүн 4)

FastAPI + Supabase. Alert хүлээн авч хадгална, Гишүүн 3-ын агентыг (`agent/`, `POST /triage`) дуудаж дүгнэлтийг хадгална, санал болгосон хариу арга хэмжээг **хүн зөвшөөрөх хүртэл** хүлээлгэнэ. Багшийн санал ёсоор n8n, Redis ашиглахгүй.

```
Wazuh / OTRF ──▶ POST /alerts ──▶ POST /alerts/{id}/triage ──▶ agent :8000 /triage
                     │                    │
                     ▼                    ▼
                 Supabase: alerts, verdicts, agent_traces, actions (pending)
                                          │
              Dashboard (Гишүүн 5) ──▶ POST /actions/{id}/approve ──▶ DRY RUN (who/when logged)
```

## 1. Ажиллуулах

```bash
cd backend
python -m venv venv
venv\Scripts\activate                 # Linux/macOS: source venv/bin/activate
pip install -r requirements.txt
copy .env.example .env                # утгуудыг бөглөнө
uvicorn app.main:app --reload --port 8001
```

- Swagger: http://127.0.0.1:8001/docs
- Агентыг тусад нь `:8000` дээр ажиллуулна (`agent/API.md`). Хурдан туршихад `AGENT_MODE=stub`.
- Эсвэл `.env`-д `AGENT_URL=local` гэвэл агентыг тусдаа сервисгүйгээр шууд import хийж дуудна (`app/agent_client.py`). Тэгэхдээ `pip install -r ../agent/requirements.txt` ажиллуулж, `agent/.env`-д LLM-ийн key-ээ бөглөнө.
- Supabase-гүй туршилт: `.env`-д `BACKEND_STORE=memory` (restart хийхэд өгөгдөл устна).

### Supabase тохируулах (нэг удаа)
1. supabase.com дээр project үүсгэнэ.
2. **SQL Editor** → [schema.sql](schema.sql)-ийг бүтнээр нь хуулж **Run**.
3. **Project Settings → API**: `URL`-ийг `SUPABASE_URL`, `service_role` key-г `SUPABASE_SERVICE_KEY`-д хийнэ.
   ⚠️ service_role key-г зөвхөн backend-д. Dashboard `anon` key ашиглана.

## 2. Endpoint-ууд

| Method | Path | Юу хийх |
|---|---|---|
| GET | `/health` | store, agent URL, dry_run |
| POST | `/alerts` | Нэг alert эсвэл жагсаалт хадгална (ижил `alert_id` бол шинэчилнэ). Үнэлгээнд `label` нэмж болно |
| GET | `/alerts?limit=&status=` | Alert-ын жагсаалт (шинэ нь эхэндээ) |
| GET | `/alerts/{id}` | Alert + сүүлийн дүгнэлт + үйлдлүүд |
| POST | `/alerts/{id}/triage` | Агентыг дуудна, verdict + trace хадгална, үйлдлүүдийг `pending` болгоно. Агент унасан бол `502` |
| POST | `/alerts/{id}/feedback` | `{"correct": true, "analyst": "...", "note": "..."}` |
| GET | `/actions?status=pending` | Зөвшөөрөл хүлээж буй үйлдлүүд |
| POST | `/actions/{id}/approve` | `{"analyst": "..."}` → гүйцэтгэнэ (DRY RUN), хэн/хэзээ бүртгэнэ |
| POST | `/actions/{id}/reject` | `{"analyst": "..."}` |
| GET | `/intel/ip/{ip}` | AbuseIPDB, Supabase cache-тэй |
| GET | `/intel/hash/{hash}` | VirusTotal (4/мин хязгаартай), cache-тэй |

**Гишүүн 5-д:** жагсаалт, realtime-ийг Supabase-аас шууд уншиж болно (`alerts`, `verdicts`, `actions` realtime идэвхтэй). Харин **Approve/Reject/Feedback-ийг заавал энэ API-аар** дуудна.

**Гишүүн 3-т:** агентын `tools.py` дахь mock IP/hash intel-ийг `GET /intel/ip/{ip}`, `GET /intel/hash/{hash}` руу солиход бэлэн. Хариуны хэлбэр ижил (`reputation`, `verdict`, `detections` ...).

## 3. Аюулгүй байдал
- Үйлдэл зөвхөн `isolate_host`, `block_ip`, `kill_process`. Pydantic болон SQL `check` хоёулаа өөр төрлийг хориглоно.
- Агент юу ч гүйцэтгэдэггүй. Үйлдэл бүр `pending` → хүн `approve` дарсны дараа л ажиллана, нэг үйлдлийг хоёр удаа ажиллуулах боломжгүй (`409`).
- `DRY_RUN=true` (анхдагч): "DRY RUN: would isolate host ..." гэж бичээд лабд хүрэхгүй.
- Үнэлгээний `label` агент руу хэзээ ч явахгүй.
- Түлхүүрүүд зөвхөн `.env`-д.

## 4. Үнэлгээ (багшийн шаардлага)

```bash
# Суурь үзүүлэлт: Wazuh rule level >= 10 → халдлага
python scripts/baseline.py data/cases.json --out results/baseline.json

# Агент: alert бүрийг 3 удаа (temperature=0 агент талд), latency, token, тогтвортой байдал
python scripts/batch_eval.py data/cases.json --runs 3 --out results/agent.json
```
Хоёулаа 3 ангийн confusion matrix, true_positive-ийн precision/recall, `needs_human` хувь, алдсан халдлагын тоог гаргана. `recall incl. escalated` = халдлагыг илрүүлсэн ЭСВЭЛ хүнд шилжүүлсэн хувь.
Cases файлын формат нь `agent/eval/cases.json`-тэй ижил: `[{"expected": "...", "alert": {...}}]`.

### Plan B: OTRF Security-Datasets
```bash
python scripts/load_otrf.py dataset.zip --mitre T1003.001 --label true_positive --match lsass --max 20 --out data/otrf_t1003.json
python scripts/load_otrf.py --merge "data/otrf_*.json" --out data/cases.json
python scripts/load_otrf.py data/cases.json --post          # backend руу ачаална
```
`--match` нь тухайн тестийн процесс/командын мөрөөр шүүнэ (зөвхөн цагийн цонхоор биш).

## 5. Тест
```bash
python -m pytest -q
```
`tests/test_schemas_match.py` нь `app/schemas.py` болон `agent/schemas.py` (багийн гэрээ) зөрвөл унана.

## 6. Deploy (Render)
- Root: `backend`, Build: `pip install -r requirements.txt`, Start: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
- Environment-д `.env`-ийн утгуудыг оруулна, `CORS_ORIGINS`-д Vercel dashboard-ийн URL.

## AI хэрэгсэл
Энэ хавтасны кодыг Claude Code-ийн тусламжтай бичсэн; бүх хэсгийг Гишүүн 4 шалгаж, тайлбарлаж чадна.
