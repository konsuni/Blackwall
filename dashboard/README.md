# Dashboard (Гишүүн 5)

```
cd dashboard
npm install
npm run dev     # http://localhost:3000
```

Backend: `NEXT_PUBLIC_API_URL` (анхдагч нь https://blackwall-backend.onrender.com).
`.env.local.example`-ийг `.env.local` болгож хуулж өөрчилж болно.

Ашигладаг endpoint: GET /alerts, GET /alerts/{id}, POST /alerts/{id}/triage, POST /alerts/{id}/feedback,
POST /actions/{id}/approve, POST /actions/{id}/reject.
Backend-тэй холбогдож чадахгүй бол `data/alerts.json` (mock) харуулна.
Backend-ийн `CORS_ORIGINS`-д dashboard-ын хаяг орсон байх ёстой.
`data/alerts.json` болон `../eval/test_alerts.csv` нь dashboard-ыг турших **зохиомол (mock) өгөгдөл**: cmdline нь загвар мөр, `agent_verdict` нь агентын бодит гаралт биш. Үнэлгээний үр дүнд ашиглахгүй.

## Харагдах зүйлс
- **Хана**: alert бүр нэг тоосго. Өндөр нь ноцтой байдал, өнгө нь AI дүгнэлт (улаан = халдлага, шар хүрээ = хүн шалгах, саарал = хуурамч, хоосон = шинжлээгүй). Тоосго дээр очиход товч мэдээлэл, дарахад дэлгэрэнгүй нээгдэнэ.
- **Alert жагсаалт**: дүгнэлтээр шүүх (тоотой), severity, хайлт (`/`), `J` / `K` + `Enter` товчлуураар шилжих. 20 сек тутам шинэчилж, шинэ alert ирэхэд мэдэгдэнэ.
- **Alert-ийн дэлгэрэнгүй** (баруун талаас гарч ирнэ, `Esc` хаана): AI дүгнэлт, итгэлийн цагираг, алхам алхмаар шалтгаан, **загвар, tool дуудлага, токен, хугацаа**, MITRE холбоос. «Дахин шинжлүүлэх» агентыг дахин дуудна.
- **Хариу арга хэмжээ**: товчийг **дарж байгаад** зөвшөөрөх / татгалзах (dry-run). Зөвхөн хамгийн сүүлийн дүгнэлтийн хүлээгдэж буй үйлдлүүд харагдана.
- Шинжээчийн feedback (Зөв / Буруу).
- **Агентын үнэлгээ**: дүгнэлтийн тархалт, recall, precision, accuracy (шошготой alert дээр), автоматаар хаагдсан хувь, дундаж хугацаа, дундаж токен, бодит шошго ба дүгнэлтийн матриц.

## Render дээр deploy
[`render.yaml`](../render.yaml)-д `blackwall-dashboard` static site тодорхойлогдсон: `next.config.js`-ийн `output: "export"` тул `npm run build` нь `out/` хавтсанд энгийн HTML/JS файл гаргана. Static site унтдаггүй тул шууд нээгдэнэ.
Гараар үүсгэх бол: Render → New → Static Site → энэ repo → **Root Directory: `dashboard`**, Build: `npm ci && npm run build`, Publish: `out`, Environment: `NEXT_PUBLIC_API_URL=https://blackwall-backend.onrender.com`.
Дараа нь dashboard-ын хаягийг backend-ийн `CORS_ORIGINS`-д нэмнэ (Render → blackwall-backend → Environment). Үгүй бол хөтөч хүсэлтийг хааж, mock өгөгдөл харагдана.
