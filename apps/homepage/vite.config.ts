import react from '@vitejs/plugin-react';
import * as fs from 'fs';
import * as path from 'path';
import { visualizer } from 'rollup-plugin-visualizer';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { viteStaticCopy } from 'vite-plugin-static-copy';
// eslint-disable-next-line @nx/enforce-module-boundaries
import { manualChunks } from '../vite.manual-chunks';
import { DESKTOP_RELEASE_BASE_URL } from './src/app/services/desktopRelease';

function nodePolyfillsPlugin(workspaceRoot: string): Plugin {
	return {
		name: 'node-polyfills',
		config() {
			return {
				resolve: {
					alias: {
						buffer: path.resolve(workspaceRoot, 'node_modules/buffer/index.js'),
						stream: 'stream-browserify',
						util: 'util'
					}
				}
			};
		}
	};
}

const packageJson = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf-8'));
const APP_VERSION = packageJson.version;

export default defineConfig(({ mode }) => {
	const workspaceRoot = path.resolve(__dirname, '../..');
	const appRoot = path.join(workspaceRoot, 'apps/homepage');
	const env = {
		...loadEnv(mode, workspaceRoot, 'NX_'),
		...loadEnv(mode, appRoot, 'NX_')
	};
	return {
		root: path.join(appRoot, 'src'),
		publicDir: mode === 'production' ? false : path.join(appRoot, 'src/assets'),
		cacheDir: path.join(workspaceRoot, 'node_modules/.vite/apps/homepage'),
		base: mode === 'production' ? '/homepage/' : './',

		server: {
			port: 4201,
			host: '127.0.0.1',
			open: false,
			proxy: {
				'/desktop-release': {
					target: DESKTOP_RELEASE_BASE_URL,
					changeOrigin: true,
					rewrite: (requestPath: string) => requestPath.replace(/^\/desktop-release/, '')
				}
			},
			fs: {
				allow: [workspaceRoot, path.join(workspaceRoot, 'libs/assets/src/assets')]
			}
		},

		preview: {
			port: 4301,
			host: 'localhost'
		},

		plugins: [
			react({
				babel: {
					plugins: [
						['@babel/plugin-proposal-decorators', { legacy: true }],
						['@babel/plugin-proposal-class-properties', { loose: true }]
					]
				}
			}),
			nodePolyfillsPlugin(workspaceRoot),
			viteStaticCopy({
				targets: [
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
					const wrongPath = path.join(workspaceRoot, 'apps/dist/apps/homepage');
					const correctPath = path.join(workspaceRoot, 'dist/apps/homepage');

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
		],

		define: {
			global: 'globalThis',
			'process.env.NODE_ENV': JSON.stringify(mode),
			'process.env.APP_VERSION': JSON.stringify(APP_VERSION),
			...Object.keys(env).reduce(
				(acc, key) => {
					acc[`process.env.${key}`] = JSON.stringify(env[key]);
					return acc;
				},
				{} as Record<string, string>
			)
		},

		optimizeDeps: {
			include: ['react', 'react-dom', 'react-router-dom']
		},

		resolve: {
			alias: {
				'@mezon/store': path.resolve(__dirname, '../../libs/store/src/index.ts'),
				'@mezon/core': path.resolve(__dirname, '../../libs/core/src/index.ts'),
				'@mezon/components': path.resolve(__dirname, '../../libs/components/src/index.ts'),
				'@mezon/transport': path.resolve(__dirname, '../../libs/transport/src/index.ts'),
				'@mezon/utils': path.resolve(__dirname, '../../libs/utils/src/index.ts'),
				'@mezon/ui/lib': path.resolve(__dirname, '../../libs/ui/src/lib'),
				'@mezon/ui': path.resolve(__dirname, '../../libs/ui/src/index.ts'),
				'@mezon/themes': path.resolve(__dirname, '../../libs/themes/src/index.ts'),
				'@mezon/translations': path.resolve(__dirname, '../../libs/translations/src/index.ts'),
				'@mezon/logger': path.resolve(__dirname, '../../libs/logger/src/index.ts'),
				'@mezon/site-shell': path.resolve(__dirname, '../../libs/site-shell/src/index.ts'),
				'@mezon/assets': path.resolve(__dirname, '../../libs/assets/src/index.ts'),
				'@mezon/chat-scroll': path.resolve(__dirname, '../../libs/chat-scroll/src/index.ts'),
				'@mezon/package-js': path.resolve(__dirname, '../../package.json'),
				'mezon-js-protobuf': path.resolve(__dirname, '../../node_modules/mezon-js-protobuf/dist/mezon-js-protobuf.esm.mjs'),
				buffer: path.resolve(workspaceRoot, 'node_modules/buffer/index.js')
			},
			extensions: ['.mjs', '.js', '.ts', '.jsx', '.tsx', '.json'],
			conditions: ['import', 'module', 'browser', 'default']
		},

		css: {
			preprocessorOptions: {
				scss: {
					api: 'modern-compiler'
				}
			}
		},

		build: {
			outDir: path.resolve(__dirname, '../../dist/apps/homepage'),
			emptyOutDir: true,
			assetsInlineLimit: 0,
			reportCompressedSize: true,
			rollupOptions: {
				treeshake: {
					moduleSideEffects: (id, external) => {
						if (external) return true;
						const normalized = id.replace(/\\/g, '/');
						if (/\.(css|scss|sass|less)$/.test(normalized)) return true;
						if (/\/libs\/(ui|transport|utils|store)\/src\//.test(normalized)) return false;
						return true;
					}
				},
				output: {
					entryFileNames: '[name].[hash].js',
					chunkFileNames: '[name].[hash].chunk.js',
					assetFileNames: (assetInfo) => {
						if (assetInfo.name?.endsWith('.css')) {
							return '[name].[hash].css';
						}
						return 'assets/[name].[hash][extname]';
					},
					manualChunks
				}
			},
			sourcemap: mode === 'development',
			minify: mode === 'production',
			target: ['es2022', 'safari15', 'chrome90'],
			chunkSizeWarningLimit: 1000
		}
	};
});
