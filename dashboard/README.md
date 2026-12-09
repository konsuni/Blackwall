# Dashboard (Гишүүн 5)

```
cd dashboard
npm install
npm run dev     # http://localhost:3000
```

Backend: `NEXT_PUBLIC_API_URL` (анхдагч нь https://blackwall-backend.onrender.com).
Өөр backend ашиглах бол `.env.local.example`-ийг `.env.local` болгож хуулаад `NEXT_PUBLIC_API_URL=...`-г өөрчилнө.
Render дээр `render.yaml`-ийн `blackwall-dashboard` static site болж байршина: `npm run build` нь `out/` хавтас үүсгэнэ.

Ашигладаг endpoint: GET /alerts, GET /alerts/{id}, POST /alerts/{id}/triage, POST /alerts/{id}/feedback,
POST /actions/{id}/approve, POST /actions/{id}/reject.
Backend-тэй холбогдож чадахгүй бол `data/alerts.json` (mock) харуулна.
Backend-ийн `CORS_ORIGINS`-д dashboard-ын хаяг орсон байх ёстой.
`data/alerts.json` болон `../eval/test_alerts.csv` нь dashboard-ыг турших **зохиомол (mock) өгөгдөл**: cmdline нь загвар мөр, `agent_verdict` нь агентын бодит гаралт биш. Үнэлгээний үр дүнд ашиглахгүй.

## Харагдах зүйлс
- Alert жагсаалт (severity / дүгнэлтээр шүүх), 20 сек тутам автоматаар шинэчилнэ.
- Alert-ийн дэлгэрэнгүй: AI дүгнэлт, итгэл, алхам алхмаар шалтгаан, **загвар, tool дуудлага, токен, хугацаа**. «↻ Дахин шинжлүүлэх» товч агентыг дахин дуудна.
- Санал болгосон арга хэмжээ: **Зөвшөөрөх / Татгалзах** (dry-run). Зөвхөн хамгийн сүүлийн дүгнэлтийн хүлээгдэж буй үйлдлүүд харагдана.
- Шинжээчийн feedback (👍/👎).
- Үзүүлэлтүүд: accuracy, precision, recall (шошготой alert дээр), автоматаар хаагдсан хувь, дундаж хугацаа, дундаж токен.

## Deploy (Render static site)
`render.yaml`-ийн `blackwall-dashboard`: Root Directory `dashboard`, Build `npm ci && npm run build`, Publish `out`, `NEXT_PUBLIC_API_URL=https://blackwall-backend.onrender.com`.
Static site унтдаггүй. Хаяг нь backend-ийн `CORS_ORIGINS`-д орсон байх ёстой (render.yaml-д нэмсэн).
