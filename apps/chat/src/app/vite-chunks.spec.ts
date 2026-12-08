import { describe, expect, it } from '@jest/globals';
// eslint-disable-next-line @nx/enforce-module-boundaries -- Exercise the shared build config directly.
import { manualChunks } from '../../../vite.manual-chunks';

describe('Web vendor chunk boundaries', () => {
	it.each([
		['react-router', 'vendor-router'],
		['react-router-dom', 'vendor-router'],
		['react-redux', 'vendor-redux'],
		['@reduxjs/toolkit', 'vendor-redux'],
		['react', 'vendor-react'],
		['react-dom', 'vendor-react'],
		['mezon-js-protobuf', 'vendor-protobuf'],
		['mezon-js', 'vendor-mezon']
	])('keeps %s in %s on POSIX and Windows', (name, chunk) => {
		const id = `/workspace/node_modules/${name}/dist/index.js`;
		expect(manualChunks(id)).toBe(chunk);
		expect(manualChunks(id.replace(/\//g, '\\'))).toBe(chunk);
	});

	it('does not pull unrelated React packages into the initial React chunk', () => {
		expect(manualChunks('/workspace/node_modules/react-select/dist/index.js')).toBeUndefined();
		expect(manualChunks('/workspace/node_modules/@sentry/react/build/index.js')).toBeUndefined();
		expect(manualChunks('/workspace/node_modules/.pnpm/react-redux@9/node_modules/react-redux/dist/index.js')).toBe('vendor-redux');
	});

	it.each(['en', 'vi', 'ru', 'ukr', 'es', 'tt', 'de', 'it', 'pt', 'jpn', 'pl', 'kr', 'swe', 'blr', 'fr', 'nl'])(
		'keeps the %s language bundle separate',
		(language) => {
			const id = `/workspace/libs/translations/src/languages/${language}/common.json`;
			expect(manualChunks(id)).toBe(`i18n-${language}`);
			expect(manualChunks(id.replace(/\//g, '\\'))).toBe(`i18n-${language}`);
		}
	);
});
