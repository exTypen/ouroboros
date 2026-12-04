import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// /api istekleri yerelde server/index.ts'e (npm run dev:api, port 8787) gider; üretimde Caddy yönlendirir.
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": `http://127.0.0.1:${process.env.API_PORT ?? 8787}` } },
});
