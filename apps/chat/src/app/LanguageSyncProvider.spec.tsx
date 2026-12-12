/** @jest-environment jsdom */
import { describe, expect, it, jest } from '@jest/globals';
import { configureStore } from '@reduxjs/toolkit';
import { act, render } from '@testing-library/react';
import { StrictMode } from 'react';
import { Provider } from 'react-redux';
import { LanguageSyncProvider } from './LanguageSyncProvider';

const mockI18n = {
	language: 'en',
	changeLanguage: jest.fn(async (language: string) => {
		mockI18n.language = language;
	})
};

jest.mock('@mezon/store', () => ({
	appActions: { setLanguage: (language: string) => ({ type: 'setLanguage', payload: language }) },
	selectCurrentLanguage: (state: { language: string }) => state.language
}));

jest.mock('@mezon/translations', () => ({
	SUPPORTED_LANGUAGES: ['en', 'vi', 'ru', 'ukr', 'es', 'tt', 'de', 'it', 'pt', 'jpn', 'pl', 'kr', 'swe', 'blr', 'fr', 'nl']
}));

jest.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: mockI18n }) }));

const mount = (detectedLanguage: string, storedLanguage = 'en') => {
	mockI18n.language = detectedLanguage;
	mockI18n.changeLanguage.mockClear();
	const store = configureStore({
		reducer: (state = { language: storedLanguage }, action: { type: string; payload?: string }) =>
			action.type === 'setLanguage' ? { language: action.payload as string } : state
	});
	const view = render(
		<StrictMode>
			<Provider store={store}>
				<LanguageSyncProvider />
			</Provider>
		</StrictMode>
	);
	return { store, view };
};

describe('initial and subsequent language synchronization', () => {
	it.each(['en', 'vi', 'nl', 'fr', 'ru', 'jpn'])('keeps the detected %s language without loading the previous Redux language', (language) => {
		const { store, view } = mount(language, 'de');
		expect(store.getState().language).toBe(language);
		expect(mockI18n.language).toBe(language);
		expect(mockI18n.changeLanguage).not.toHaveBeenCalled();
		view.unmount();
	});

	it('continues to apply language selections after initialization', async () => {
		const { store, view } = mount('nl');
		await act(async () => {
			store.dispatch({ type: 'setLanguage', payload: 'jpn' });
		});
		expect(mockI18n.changeLanguage).toHaveBeenCalledTimes(1);
		expect(mockI18n.changeLanguage).toHaveBeenCalledWith('jpn');
		expect(mockI18n.language).toBe('jpn');
		view.unmount();
	});
});
