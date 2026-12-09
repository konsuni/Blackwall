# /agent — AI triage агент (Гишүүн 3)

Wazuh alert авч, LLM агентаар шинжилж, `Verdict` дүгнэлт буцаана.

| `AGENT_PROVIDER` | Загвар (анхдагч) | Key | Тайлбар |
|---|---|---|---|
| `gemini` | `gemini-3.5-flash-lite` | `GEMINI_API_KEY` | Багшийн санал (2.5 Flash шинэ хэрэглэгчдэд хаагдсан тул 3.5 Flash-Lite). temperature=0, үнэгүй хязгаартай, нэг alert ~6 сек |
| `groq` | `openai/gpt-oss-120b` | `GROQ_API_KEY` | temperature=0, маш хурдан, үнэгүй хязгаартай (минутын токены хязгаар бага) |
| `ollama` | `qwen2.5:7b` | — | Локал, үнэгүй. Нэг alert-д ~60–95 сек (60 секундийн хязгаараас давдаг) |
| `claude` | `claude-opus-5-5` | `ANTHROPIC_API_KEY` | Төлбөртэй |

Gemini, Groq хоёулаа OpenAI-compatible `/chat/completions` API-тай тул нэг модуль (`llm_openai.py`) хоёуланд нь ажиллана.
Код дахь анхдагч нь `ollama`; `.env.example` дээр `gemini`.

Provider солиход зөвхөн `.env` өөрчилнө, код өөрчлөхгүй.

## Бүтэц

| Файл | Үүрэг |
|---|---|
| `main.py` | FastAPI: `POST /triage`, `GET /health`. `AGENT_MODE`-оор llm/stub сонгоно |
| `agent.py` | Claude tool-use loop, structured output, алдааны fallback, provider сонголт, `triage()` (backend-ээс шууд дуудах) |
| `llm_ollama.py` | Ollama (локал LLM) дээрх ижил loop |
| `llm_openai.py` | Gemini / Groq (OpenAI-compatible API) дээрх ижил loop, 429 үед дахин оролдоно |
| `tools.py` | Агентын хэрэгслүүд (зөвхөн уншдаг): `ip_reputation`, `hash_lookup`, `host_timeline`, `analyze_command_line`, `get_mitre_technique` |
| `intel.py` | AbuseIPDB, VirusTotal, Wazuh Indexer холболт + cache (давхардсан хүсэлт явуулахгүй) |
| `guardrails.py` | LLM-ийн дүгнэлтийг кодоор шалгах давхарга |
| `schemas.py` | Alert / Verdict схем (багийн гэрээ — өөрчилбөл бүгдэд мэдэгдэнэ) |
| `config.py` | Тохиргоо (env / `.env`) |
| `tests/` | pytest — API дуудахгүй (fake client) |
| `eval/` | Шошготой alert-ууд, `run_eval.py` (метрик + baseline харьцуулалт), `baseline.py`, `metrics.py` |

## Ажиллуулах

```bash
cd agent
python -m venv venv
venv\Scripts\activate             # Linux/macOS: source venv/bin/activate
pip install -r requirements.txt
copy .env.example .env            # .env дотор GEMINI_API_KEY (эсвэл GROQ_API_KEY)-г бөглө
uvicorn main:app --reload
```

- Туршилтын хуудас: http://localhost:8000/docs
- Health: http://localhost:8000/health (`mode` нь `llm` эсвэл `stub`)
- API key байхгүй бол автоматаар `stub` горимд ажиллана (бусад гишүүд туршихад саадгүй).

## Deploy (Render)

Онлайн: https://blackwall-agent.onrender.com. Тохиргоо нь repo-ийн [render.yaml](../render.yaml)-д (`blackwall-agent` сервис).
Render → blackwall-agent → **Environment**:

| Key | Утга |
|---|---|
| `AGENT_PROVIDER` | `gemini` (эсвэл `groq`) |
| `GEMINI_API_KEY` | AI Studio-ийн key (Render-т зориулж тусдаа key үүсгэх нь зүйтэй) |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` |
| `AGENT_MODE` | **тавихгүй** (key байвал автоматаар `llm`). `stub` гэж үлдсэн бол AI ажиллахгүй |

Шалгах: https://blackwall-agent.onrender.com/health → `{"mode":"llm","provider":"gemini",...}`. `"mode":"stub"` бол key эсвэл `AGENT_MODE`-ийг шалгаад **Manual Deploy → Deploy latest commit** дарна.
Gemini 503/429 өгөөд байвал: `AGENT_PROVIDER=groq` + `GROQ_API_KEY`.

## Backend-ээс шууд дуудах (тусдаа сервисгүй)

Backend-ийн `.env`-д `AGENT_URL=local` гэж тавибал backend агентыг өөрийн процесс дотор import хийж дуудна. Энэ үед агентыг тусад нь deploy хийх шаардлагагүй
([backend/app/agent_client.py](../backend/app/agent_client.py)). Backend-ийн venv-д агентын сангуудыг суулгана: `pip install -r ../agent/requirements.txt`.

```python
import sys; sys.path.insert(0, "../agent")   # агент flat import ашигладаг
from agent import triage                       # AGENT_MODE-оор llm/stub (POST /triage-тай ижил)
verdict = triage(alert_dict)                   # dict эсвэл Alert; Verdict буцаана
```

`run_agent(alert)` нь stub горимыг тоохгүй, шууд LLM дууддаг.

## Тест

```bash
python -m pytest -q tests              # үнэгүй, API дуудахгүй
curl -X POST http://localhost:8000/triage -H "Content-Type: application/json" -d @sample_alert.json
python eval/run_eval.py --runs 3       # бүх метрик + baseline, eval/results.md тайлан
python eval/baseline.py                # зөвхөн baseline (rule level >= 10)
```

## Агент хэрхэн ажилладаг

1. Alert-ийг `<alert_log>` дотор **итгэлгүй өгөгдөл** гэж LLM-д өгнө (prompt injection-оос хамгаалах).
2. LLM хэрэгсэл дуудна → `tools.py` ажиллуулна → үр дүнг буцаана → давтана. Нэг alert-д дээд тал нь 6 tool дуудлага, 60 секунд (`AGENT_MAX_TOOL_CALLS`, `AGENT_TIME_BUDGET`). Хязгаарт хүрвэл шууд эцсийн дүгнэлт гаргана.
3. Эцсийн хариу JSON schema-д таарна (structured output).
4. `guardrails.py`:
   - үйлдлийн target нь alert-д байгаа объект байх ёстой (өөр host/user-ийг хасна);
   - confidence < `AGENT_CONFIDENCE_THRESHOLD` → `needs_human`;
   - `false_positive` бол үйлдэл санал болгохгүй;
   - `critical` alert-ийг 0.85-аас бага итгэлээр хаахгүй.
5. API алдаа, timeout, refusal, буруу JSON → `needs_human` fallback. Сервис унахгүй.

Агент **зөвхөн санал болгоно**: `isolate_host`, `block_ip`, `kill_process`. Гүйцэтгэх нь хүний зөвшөөрөлтэй (Гишүүн 4/5).

## API

| Endpoint | Оролт | Гаралт |
|---|---|---|
| `POST /triage` | Alert схем (`schemas.Alert`) | Дүгнэлтийн схем (`schemas.Verdict`) |
| `GET /health` | — | `{"status": "ok", "mode": "llm"\|"stub", "model": ...}` |

## Дараагийн алхам (бусад гишүүдтэй)

- VirusTotal/AbuseIPDB key-г `.env`-д нэмэх → `ip_reputation`, `hash_lookup` жинхэнэ API ашиглана.
- `WAZUH_INDEXER_URL`-ийг лабын Wazuh-аар тохируулах → `host_timeline` (Гишүүн 1, 2).
- Cache-ийг Supabase `intel_cache` хүснэгт рүү шилжүүлэх (Гишүүн 4): `intel.set_cache(...)`.
- `eval/cases.json`-д лабын 60–100 жинхэнэ alert, `raw.rule.level`-тэй (Гишүүн 1, 2).
