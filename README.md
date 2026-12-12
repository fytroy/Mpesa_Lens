# M-Pesa Lens

A private, on-device M-Pesa statement analyzer, built as an installable iPhone PWA (React, TypeScript, Vite).
Statements (PDF or CSV) are parsed in the browser and stored in IndexedDB. Nothing is uploaded; a CSP blocks
requests to other origins.

- Overview, spend by category and weekday, fees, Fuliza cost, recurring payments, 30-day estimate, anomalies
- Password-protected Safaricom PDFs via pdf.js (password stays on the device)
- Demo data button for trying it without a real statement

```bash
npm install
npm run dev      # dev server
npm test         # parser / analytics tests
npm run build    # typecheck + production build + service worker
```

Install on iPhone: open the deployed HTTPS URL in Safari, Share, Add to Home Screen.

Figures are descriptive estimates from your statement, not financial advice. The PDF parser was written
against the documented statement layout; please report rows it cannot read.
