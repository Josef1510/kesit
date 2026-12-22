import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Üretim derlemesine içerik güvenliği politikası ekler.
 * Geliştirme sunucusunda Vite'ın satır içi betikleri gerektiği için
 * politika yalnızca `build` sırasında enjekte edilir.
 */
function contentSecurityPolicy() {
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: kesit: https:",
    "media-src 'self' blob: kesit: https:",
    "font-src 'self' data:",
    "connect-src 'self' https: http://127.0.0.1:*",
  ].join("; ");

  return {
    name: "kesit-csp",
    apply: "build",
    transformIndexHtml(html) {
      return html.replace(
        '<meta name="viewport"',
        `<meta http-equiv="Content-Security-Policy" content="${policy}" />\n    <meta name="viewport"`
      );
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [react(), contentSecurityPolicy()],
  server: { port: 5173, strictPort: true },
  build: { outDir: "dist", emptyOutDir: true },
});
