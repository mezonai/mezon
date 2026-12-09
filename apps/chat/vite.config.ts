import { nxViteTsPaths } from '@nx/vite/plugins/nx-tsconfig-paths.plugin';
import react from '@vitejs/plugin-react';
import * as fs from 'fs';
import * as path from 'path';
import { visualizer } from 'rollup-plugin-visualizer';
import { defineConfig, loadEnv, type PluginOption } from 'vite';
import { nodePolyfills } from 'vite-plugin-node-polyfills';
import { viteStaticCopy } from 'vite-plugin-static-copy';

const packageJson = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf-8'));
const APP_VERSION = packageJson.version;

function chatAssetPathsPlugin(path: string): PluginOption {
	return {
		name: 'chat-asset-paths',
		transform(code) {
			if (!code.includes('/chat/assets/')) {
				return;
			}

			const rewritten = code.replace(/(?<!\/chat)\/assets\//g, `${path}assets/`);
			if (rewritten === code) {
				return;
			}

			return { code: rewritten, map: null };
		}
	};
}

export default defineConfig(({ mode }) => {
	const workspaceRoot = path.resolve(__dirname, '../..');
	const env = loadEnv(mode, workspaceRoot, 'NX_');
	const streamingUrl = env.NX_CHAT_APP_STREAMING_URL?.trim() ?? '';
	const appRoot = path.join(workspaceRoot, 'apps/chat');
	return {
		root: path.join(appRoot, 'src'),
		publicDir: mode === 'production' ? false : path.join(appRoot, 'src/assets'),
		cacheDir: path.join(workspaceRoot, 'node_modules/.vite/apps/chat'),
		base: mode === 'production' ? '/chat/' : './chat',

		server: {
			port: 4200,
			host: '127.0.0.1',
			open: '/chat/',
			proxy: {
				...JSON.parse(fs.readFileSync(path.resolve(__dirname, 'proxy.conf.json'), 'utf-8')),
				'/profile-cover-upload/production': {
					target: 'https://cdn-api.mezon.ai',
					changeOrigin: true,
					rewrite: (p: string) => p.replace(/^\/profile-cover-upload\/production/, '')
				},
				'/profile-cover-upload/development': {
					target: 'https://cdn-api-dev.nccsoft.vn',
					changeOrigin: true,
					rewrite: (p: string) => p.replace(/^\/profile-cover-upload\/development/, '')
				},
				// LOCAL DEV ONLY. imgproxy answers with a hard-coded
				// `Access-Control-Allow-Origin: https://mezon.ai` — it does not echo the
				// caller's origin — so from 127.0.0.1 an avatar can never be read into a
				// canvas, which the call recorder needs. Proxying through the dev server
				// makes the request same-origin and takes CORS out of the picture. On
				// mezon.ai the direct fetch already passes, so this is not needed in prod.
				'/imgproxy-cors': {
					target: env.NX_IMGPROXY_BASE_URL || 'https://imgproxy.mezon.ai',
					changeOrigin: true,
					rewrite: (p: string) => p.replace(/^\/imgproxy-cors/, '')
				},
				// LOCAL DEV ONLY. cdn.komu.vn does not allow 127.0.0.1 in CORS, so the dev server proxies the Mezon-NS model and wasm.
				'/mezon-ns-cdn': {
					target: 'https://cdn.komu.vn',
					changeOrigin: true,
					rewrite: (p: string) => p.replace(/^\/mezon-ns-cdn/, '/ns')
				},
				// LOCAL DEV ONLY. cdn.komu.vn does not allow 127.0.0.1 in CORS, so the dev server proxies virtual backgrounds to keep canvas origin-clean.
				'/vtbg-cdn': {
					target: 'https://cdn.komu.vn',
					changeOrigin: true,
					rewrite: (p: string) => p.replace(/^\/vtbg-cdn/, '')
				}
			},
			fs: {
				allow: [workspaceRoot, path.join(workspaceRoot, 'libs/assets/src/assets')]
			},
			headers: {
				'Content-Security-Policy': [
					"default-src 'self'",
					"script-src 'self' 'wasm-unsafe-eval' 'sha256-Z2/iFzh9VMlVkEOar1f/oSHWwQk3ve1qk/C2WdsC4Xk=' blob: *.mezon.ai *.googletagmanager.com *.google-analytics.com *.googlesyndication.com *.gstatic.com *.googleapis.com https://cdn.jsdelivr.net https://cdn.komu.vn *.komu.vn",
					"style-src 'self' 'unsafe-inline' *.mezon.ai *.googleapis.com *.gstatic.com",
					"font-src 'self' data: *.mezon.ai *.gstatic.com *.googleapis.com",
					"object-src 'none'",
					"worker-src 'self' 'wasm-unsafe-eval' blob:",
					"manifest-src 'self'",
					"img-src 'self' data: blob: https: *.mezon.ai media.tenor.com *.googleusercontent.com",
					`connect-src 'self' ws: wss: https: blob: *.mezon.ai media.tenor.com *.googletagmanager.com *.google-analytics.com *.googleapis.com *.gstatic.com ${streamingUrl}`,
					`media-src 'self' blob: https: *.mezon.ai media.tenor.com ${streamingUrl}`,
					"child-src 'self' https://www.youtube.com https://www.tiktok.com https://www.facebook.com https://player.vimeo.com",
					"frame-src 'self' https://www.youtube.com https://www.tiktok.com https://www.facebook.com https://player.vimeo.com",
					"base-uri 'self'",
					"form-action 'self' *.mezon.ai",
					"frame-ancestors 'self'"
				].join('; ')
			}
		},

		preview: {
			port: 4300,
			host: '127.0.0.1',
			open: '/chat/'
		},

		plugins: [
			chatAssetPathsPlugin(mode === 'production' ? '/chat' : './chat'),
			react({
				babel: {
					plugins: [
						['@babel/plugin-proposal-decorators', { legacy: true }],
						['@babel/plugin-proposal-class-properties', { loose: true }],
						...(process.env.BABEL_ENV === 'remove-e2e' ? [['react-remove-properties', { properties: ['data-e2e'] }]] : [])
					]
				}
			}),
			nxViteTsPaths(),
			nodePolyfills({
				include: ['buffer', 'process', 'stream', 'util'],
				exclude: ['crypto'],
				globals: {
					Buffer: true,
					global: true,
					process: true
				}
			}),
			viteStaticCopy({
				targets: [
					{
						src: path.join(appRoot, 'src/notification-sw.js').replace(/\\/g, '/'),
						dest: mode === 'production' ? '.' : 'chat'
					},
					{
						src: path.join(workspaceRoot, 'libs/assets/src/assets/*').replace(/\\/g, '/'),
						dest: 'assets'
					},
					{
						src: path.join(appRoot, 'src/assets/*').replace(/\\/g, '/'),
						dest: 'assets'
					},
					{
						src: path.join(appRoot, 'src/robots.txt').replace(/\\/g, '/'),
						dest: '.'
					},
					{
						src: path.join(appRoot, 'src/sitemap.xml').replace(/\\/g, '/'),
						dest: '.'
					}
				],
				watch: {
					reloadPageOnChange: true
				}
			}),
			{
				name: 'copy-to-correct-dist',
				closeBundle: async () => {
					const fs = await import('fs-extra');
					const wrongPath = path.join(workspaceRoot, 'apps/dist/apps/chat');
					const correctPath = path.join(workspaceRoot, 'dist/apps/chat');

					if (await fs.pathExists(wrongPath)) {
						await fs.ensureDir(path.dirname(correctPath));
						await fs.copy(wrongPath, correctPath, { overwrite: true });
						await fs.remove(path.join(workspaceRoot, 'apps/dist'));
					}
				}
			},
			...(process.env.ANALYZE === 'true'
				? [
						visualizer({
							open: true,
							filename: path.join(workspaceRoot, 'dist/stats.html'),
							gzipSize: true,
							brotliSize: true,
							template: 'treemap'
						})
					]
				: [])
		] as PluginOption[],

		define: {
			global: 'globalThis',
			'process.env.NODE_ENV': JSON.stringify(mode),
			'process.env.BABEL_ENV': JSON.stringify(process.env.BABEL_ENV ?? ''),
			'process.env.APP_VERSION': JSON.stringify(APP_VERSION),
			'process.env.NX_PRO_PLAN_RECIPIENT_ID': JSON.stringify(env.NX_PRO_PLAN_RECIPIENT_ID ?? ''),
			'process.env.NX_PRO_PLAN_USER_PRICE': JSON.stringify(env.NX_PRO_PLAN_USER_PRICE ?? ''),
			'process.env.NX_PRO_PLAN_CLAN_PRICE': JSON.stringify(env.NX_PRO_PLAN_CLAN_PRICE ?? ''),
			'process.env.NX_CHAT_APP_TRANSLATE_API_URL': JSON.stringify(env.NX_CHAT_APP_TRANSLATE_API_URL ?? ''),
			...Object.keys(env).reduce(
				(acc, key) => {
					acc[`process.env.${key}`] = JSON.stringify(env[key]);
					return acc;
				},
				{} as Record<string, string>
			)
		},

		optimizeDeps: {
			include: [
				'protobufjs/minimal',
				'long',
				'mezon-js-protobuf',
				'react',
				'react-dom',
				'react-router-dom',
				'@reduxjs/toolkit',
				'react-redux',
				'mezon-js',
				'onnxruntime-web'
			],
			esbuildOptions: {
				target: 'esnext'
			}
		},

		resolve: {
			alias: {
				'@mezon/store': path.resolve(__dirname, '../../libs/store/src/index.ts'),
				'@mezon/core': path.resolve(__dirname, '../../libs/core/src/index.ts'),
				'@mezon/components': path.resolve(__dirname, '../../libs/components/src/index.ts'),
				'@mezon/transport': path.resolve(__dirname, '../../libs/transport/src/index.ts'),
				'@mezon/utils': path.resolve(__dirname, '../../libs/utils/src/index.ts'),
				'@mezon/ui': path.resolve(__dirname, '../../libs/ui/src/index.ts'),
				'@mezon/themes': path.resolve(__dirname, '../../libs/themes/src/index.ts'),
				'@mezon/translations': path.resolve(__dirname, '../../libs/translations/src/index.ts'),
				'@mezon/logger': path.resolve(__dirname, '../../libs/logger/src/index.ts'),
				'mezon-js-protobuf': path.resolve(__dirname, '../../node_modules/mezon-js-protobuf/dist/mezon-js-protobuf.esm.mjs')
			},
			extensions: ['.mjs', '.js', '.ts', '.jsx', '.tsx', '.json'],
			conditions: ['import', 'module', 'browser', 'default']
		},

		css: {
			preprocessorOptions: {
				scss: { api: 'modern-compiler' } as Record<string, unknown>
			}
		},

		build: {
			outDir: path.resolve(__dirname, '../../dist/apps/chat'),
			emptyOutDir: true,
			reportCompressedSize: true,
			commonjsOptions: {
				transformMixedEsModules: true
			},
			rollupOptions: {
				output: {
					entryFileNames: '[name].[hash].js',
					chunkFileNames: '[name].[hash].chunk.js',
					assetFileNames: (assetInfo) => {
						if (assetInfo.name?.endsWith('.css')) {
							return '[name].[hash].css';
						}
						return 'assets/[name].[hash][ext]';
					},
					manualChunks: (id) => {
						const normalizedId = id.replace(/\\/g, '/');

						if (normalizedId.includes('node_modules')) {
							if (normalizedId.includes('@tiptap')) {
								return 'vendor-tiptap';
							}
							if (normalizedId.includes('react-datepicker')) {
								return 'vendor-datepicker';
							}
							if (normalizedId.includes('react-pdf') || normalizedId.includes('pdfjs-dist')) {
								return 'vendor-pdf';
							}
							if (normalizedId.includes('react') || normalizedId.includes('react-dom') || normalizedId.includes('scheduler')) {
								return 'vendor-react';
							}
							if (normalizedId.includes('react-router')) {
								return 'vendor-router';
							}
							if (normalizedId.includes('@reduxjs') || normalizedId.includes('redux') || normalizedId.includes('react-redux')) {
								return 'vendor-redux';
							}
							if (normalizedId.includes('mezon-js')) {
								return 'vendor-mezon';
							}
							if (normalizedId.includes('mezon-protobuf')) {
								return 'vendor-protobuf';
							}
						}

						if (normalizedId.includes('libs/translations/src/languages/en')) {
							return 'i18n-en';
						}
						if (normalizedId.includes('libs/translations/src/languages/vi')) {
							return 'i18n-vi';
						}
						if (normalizedId.includes('libs/translations/src/languages/es')) {
							return 'i18n-es';
						}
						if (normalizedId.includes('libs/translations/src/languages/ru')) {
							return 'i18n-ru';
						}
						if (normalizedId.includes('libs/translations/src/languages/tt')) {
							return 'i18n-tt';
						}
						if (normalizedId.includes('libs/translations/src/languages/de')) {
							return 'i18n-de';
						}
						if (normalizedId.includes('libs/translations/src/languages/pt')) {
							return 'i18n-pt';
						}
						if (normalizedId.includes('libs/translations/src/languages/it')) {
							return 'i18n-it';
						}
						if (normalizedId.includes('libs/translations/src/languages/jpn')) {
							return 'i18n-jpn';
						}
						if (normalizedId.includes('libs/translations/src/languages/pl')) {
							return 'i18n-pl';
						}
					}
				}
			},
			sourcemap: mode === 'development',
			minify: mode === 'production' ? 'esbuild' : false,
			target: 'esnext',
			chunkSizeWarningLimit: 1000
		}
	};
});
