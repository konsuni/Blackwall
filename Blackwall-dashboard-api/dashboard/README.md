# Dashboard (Гишүүн 5)

```
cd dashboard
npm install
npm run dev     # http://localhost:3000
```

Backend: `NEXT_PUBLIC_API_URL` (анхдагч нь https://blackwall-backend.onrender.com).
Өөр backend ашиглах бол `.env.local` файлд `NEXT_PUBLIC_API_URL=...` гэж бичнэ.
Render дээр `render.yaml`-ийн `blackwall-dashboard` static site болж байршина: `npm run build` нь `out/` хавтас үүсгэнэ.

Ашигладаг endpoint: GET /alerts, GET /alerts/{id}, POST /alerts/{id}/triage, POST /alerts/{id}/feedback,
POST /actions/{id}/approve, POST /actions/{id}/reject.
Backend-тэй холбогдож чадахгүй бол `data/alerts.json` (mock) харуулна.
Backend-ийн `CORS_ORIGINS`-д dashboard-ын хаяг орсон байх ёстой.
Үнэлгээний тест жагсаалт: `../eval/test_alerts.csv`
