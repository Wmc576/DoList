import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * 生产构建使用严格 CSP：
 * - 移除 unsafe-eval（React 生产构建不需要）
 * - connect-src 只留 'self'（渲染进程本身不发起任何网络请求，AI/OCR 全部走主进程）
 * 开发模式必须放宽，因为 Vite HMR 会注入内联脚本并连接 ws://localhost:5173。
 */
const DEV_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' http://localhost:5173",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: file:",
  "font-src 'self' data:",
  "connect-src 'self' ws://localhost:5173 http://localhost:5173",
].join('; ');

const PROD_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: file:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  // frame-ancestors 经 <meta> 传递会被浏览器忽略并报控制台警告，
  // 嵌入防护改由 hardenWindow() 的 webviewTag:false + 导航守卫承担。
].join('; ');

function cspPlugin(): Plugin {
  return {
    name: 'dsh-csp',
    transformIndexHtml(html, ctx) {
      const csp = ctx.server ? DEV_CSP : PROD_CSP;
      return html.replace('<!--CSP-->', `<meta http-equiv="Content-Security-Policy" content="${csp}" />`);
    },
  };
}

export default defineConfig({
  plugins: [react(), cspPlugin()],
  root: 'src/renderer',
  base: './',
  build: {
    outDir: '../../dist/renderer',
    emptyOutDir: true,
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react') || id.includes('node_modules/scheduler')) return 'react';
          if (id.includes('node_modules/lunar-javascript')) return 'lunar';
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
  },
});
