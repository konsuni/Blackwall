# Dashboard (Гишүүн 5)

```
cd dashboard
npm install
npm run dev     # http://localhost:3000
```

## Хуудсууд
- `/` — танилцуулга: alert-уудын хана, «Нэг alert-ын зам» (4 алхам), prompt injection хамгаалалт.
- `/console/` — шинжээчийн консол, backend-тэй шууд холбогдоно.
- `/console/?demo=1` — жишээ өгөгдөлтэй консол, сервер шаардахгүй. `&alert=<id>` нэмбэл тухайн alert нээгдэнэ, `&tab=actions` эсвэл `&tab=metrics` табаар нээнэ.

## Консол
- **Alert-ууд:** хана (тоосго бүр нэг alert, өнгө нь AI дүгнэлт), шүүлтүүр, хайлт, `J`/`K`/`Enter`/`/` товчлол, дэлгэрэнгүй цонх.
- **Арга хэмжээ:** бүх alert-ын зөвшөөрөл хүлээж буй арга хэмжээ нэг дор. Дарж байгаад зөвшөөрнө, бүгд dry-run.
- **Үнэлгээ:** recall, precision, нарийвчлал, confusion matrix, дундаж хугацаа, токен.
- **AI ажиллаагүй төлөв:** агент `[fallback]` (LLM API алдаа) эсвэл `[STUB]` (LLM-гүй горим) дүгнэлт буцаасан alert-ыг AI-ийн дүгнэлт гэж харуулахгүй. Шалтгаан, засах арга, «дахин шинжлүүлэх» товч гарна.
- Жагсаалт эхэлж гарч, дүгнэлтүүд 8-аар зэрэг ачаалагдана. Сүүлийн өгөгдөл `localStorage`-д хадгалагдаж, дахин нээхэд шууд харагдана. Сервер унтаж байвал «Сервер сэрж байна» төлөв гарна.

## Өгөгдөл
- Backend: `NEXT_PUBLIC_API_URL` (анхдагч нь https://blackwall-backend.onrender.com). Өөр backend ашиглах бол `.env.local.example`-ийг `.env.local` болгож хуулна.
- Ашигладаг endpoint: GET /alerts, GET /alerts/{id}, POST /alerts/{id}/triage, POST /alerts/{id}/feedback, POST /actions/{id}/approve, POST /actions/{id}/reject.
- Backend-ийн `CORS_ORIGINS`-д dashboard-ын хаяг орсон байх ёстой.
- `data/demo.json` — жишээ өгөгдөл: `agent/eval/cases.json`-ийн 13 зохиомол alert, дүгнэлт нь UI харуулах зорилготой (`sample: true`, агентын бодит гаралт биш). `11111111-…` alert-ын дүгнэлт (id 42) нь 2026-12-09-ний Gemini-ийн бодит гаралт. Танилцуулга хуудасны «Нэг alert-ын зам» хэсэг энэ бодит дүгнэлтийг ашиглана.
- Танилцуулга дээрх үнэлгээний тоо нь үндсэн README-ийн «Урьдчилсан үр дүн» хүснэгтээс авсан.

## Загвар
Хар суурь, тоосгоны хана. Улаан өнгө зөвхөн жинхэнэ халдлагад, шар нь хүн шалгах, саарал нь хуурамч дохио. Фонт: Fira Sans Extra Condensed (гарчиг), Fira Sans (текст), Fira Code (команд, IP, host).

## Deploy (Render static site)
`render.yaml`-ийн `blackwall-dashboard`: Root Directory `dashboard`, Build `npm ci && npm run build`, Publish `out`. `trailingSlash: true` тул консол `out/console/index.html` болж гарна.
