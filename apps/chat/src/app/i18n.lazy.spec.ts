/** @jest-environment jsdom */
import { beforeAll, describe, expect, it, jest } from '@jest/globals';
import type { i18n as I18nInstance } from 'i18next';
import './mock/memoryLocalStorage';

let i18n: I18nInstance;

beforeAll(async () => {
	localStorage.setItem('i18nextLng', 'vi');
	const translations = jest.requireActual<{ default: I18nInstance; i18nReady: Promise<unknown> }>('@mezon/translations');
	i18n = translations.default;
	await translations.i18nReady;
});

describe('lazy language resources', () => {
	it('initializes only the saved language and English fallback', () => {
		expect(i18n.language).toBe('vi');
		expect(Object.keys(i18n.store.data).sort()).toEqual(['en', 'vi']);
	});

	it('makes namespaces available to non-React callers before rendering', () => {
		expect(i18n.t('invitation:acceptModal.memberCount', { count: 1 })).toBe('1 Thành viên');
		expect(i18n.hasResourceBundle('vi', 'token')).toBe(true);
		expect(i18n.hasResourceBundle('en', 'discover')).toBe(true);
	});

	it('loads another language on demand and reuses it on subsequent switches', async () => {
		await i18n.changeLanguage('jpn');
		expect(Object.keys(i18n.store.data).sort()).toEqual(['en', 'jpn', 'vi']);
		const japanese = i18n.getResourceBundle('jpn', 'common');
		expect(japanese).toBeDefined();
		await i18n.changeLanguage('vi');
		await i18n.changeLanguage('jpn');
		expect(i18n.getResourceBundle('jpn', 'common')).toBe(japanese);
	});
});
