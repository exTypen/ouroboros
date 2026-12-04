import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// /api istekleri yerelde scripts/dev-api.ts'e (port 8787) gider; Vercel'de api/ fonksiyonları karşılar.
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": `http://127.0.0.1:${process.env.API_PORT ?? 8787}` } },
});
