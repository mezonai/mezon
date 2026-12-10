/* eslint-env node, es2022 */
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { test } = require('node:test');

test('Web Chat reads plain-text and structured SDK messages without logging a parse error', async (t) => {
	const { createServer } = await import('vite');
	const server = await createServer({
		configFile: resolve(__dirname, 'vite.config.ts'),
		server: { middlewareMode: true, hmr: false, watch: null },
		ssr: { noExternal: ['mezon-js'] },
		logLevel: 'error'
	});
	t.after(() => server.close());
	const client = server.environments.client;
	const sdk = await client.pluginContainer.resolveId('mezon-js', resolve(__dirname, 'src/main.tsx'));
	const transformed = await client.transformRequest('/@fs/' + sdk.id);
	assert.doesNotMatch(transformed.code, /JSON Parse failed completely/);

	const { safeJSONParse } = await server.ssrLoadModule('mezon-js');
	const errors = t.mock.method(console, 'error', () => {});
	assert.deepEqual(safeJSONParse('hello 👋'), { t: 'hello 👋' });
	assert.deepEqual(safeJSONParse(new TextEncoder().encode('xin chào')), { t: 'xin chào' });
	assert.deepEqual(safeJSONParse('{"t":"a\nb","id":1}'), { t: 'a\nb', id: 1 });
	assert.equal(errors.mock.callCount(), 0);
});
