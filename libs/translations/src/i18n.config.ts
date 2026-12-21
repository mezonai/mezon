import i18n from 'i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import resourcesToBackend from 'i18next-resources-to-backend';
import { initReactI18next } from 'react-i18next';

export const defaultNS = 'common';
const defaultNamespaces = ['common', 'friends', 'errors'];

export const SUPPORTED_LANGUAGES = ['en', 'vi', 'ru', 'ukr', 'es', 'tt', 'de', 'it', 'pt', 'jpn', 'pl', 'kr', 'swe', 'blr', 'fr', 'nl'] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

const isStoredLanguage = (value: string | null): value is SupportedLanguage =>
	value !== null && (SUPPORTED_LANGUAGES as readonly string[]).includes(value);

const timezoneDetector = {
	name: 'timezone',
	lookup() {
		try {
			const storedLang = localStorage.getItem('i18nextLng');

			if (isStoredLanguage(storedLang)) {
				return undefined;
			}
		} catch {
			void 0;
		}

		const browserLanguage = navigator.language || (navigator as Navigator & { userLanguage?: string }).userLanguage;
		if (!browserLanguage) return undefined;

		const languageCode = browserLanguage.toLowerCase();
		if (languageCode.startsWith('vi')) {
			return 'vi';
		}
		if (languageCode.startsWith('en')) {
			return 'en';
		}
		if (languageCode.startsWith('ru')) {
			return 'ru';
		}
		if (languageCode.startsWith('es')) {
			return 'es';
		}
		if (languageCode.startsWith('tt')) {
			return 'tt';
		}
		if (languageCode.startsWith('pt')) {
			return 'pt';
		}
		if (languageCode.startsWith('it')) {
			return 'it';
		}
		if (languageCode.startsWith('ja')) {
			return 'jpn';
		}
		if (languageCode.startsWith('pl')) {
			return 'pl';
		}
		if (languageCode.startsWith('ko')) {
			return 'kr';
		}
		if (languageCode.startsWith('sv')) {
			return 'swe';
		}
		if (languageCode.startsWith('de')) {
			return 'de';
		}
		if (languageCode.startsWith('fr')) {
			return 'fr';
		}
		if (languageCode.startsWith('nl')) {
			return 'nl';
		}
		if (languageCode.startsWith('uk')) {
			return 'ukr';
		}
		if (languageCode.startsWith('be')) {
			return 'blr';
		}

		return undefined;
	},
	cacheUserLanguage(lng: string) {
		if (isStoredLanguage(lng)) {
			try {
				localStorage.setItem('i18nextLng', lng);
			} catch {
				void 0;
			}
		}
	}
};

const languageDetector = new LanguageDetector();
languageDetector.addDetector(timezoneDetector);

type NamespaceBundle = Record<string, unknown>;
type LanguageBundle = Record<string, NamespaceBundle>;
const bundleCache = new Map<string, Promise<LanguageBundle>>();

const registerLanguageBundle = (language: string, bundle: LanguageBundle): LanguageBundle => {
	for (const [namespace, resources] of Object.entries(bundle)) {
		if (!i18n.hasResourceBundle(language, namespace)) {
			i18n.addResourceBundle(language, namespace, resources, false, false, { skipCopy: true });
		}
	}
	return bundle;
};

const loadLanguageBundle = (language: string): Promise<LanguageBundle> => {
	let cached = bundleCache.get(language);
	if (cached) return cached;
	cached = (async () => {
		switch (language) {
			case 'en':
				return (await import('./languages/en/index')).default as LanguageBundle;
			case 'vi':
				return (await import('./languages/vi/index')).default as LanguageBundle;
			case 'ru':
				return (await import('./languages/ru/index')).default as LanguageBundle;
			case 'ukr':
				return (await import('./languages/ukr/index')).default as LanguageBundle;
			case 'es':
				return (await import('./languages/es/index')).default as LanguageBundle;
			case 'tt':
				return (await import('./languages/tt/index')).default as LanguageBundle;
			case 'pt':
				return (await import('./languages/pt/index')).default as LanguageBundle;
			case 'it':
				return (await import('./languages/it/index')).default as LanguageBundle;
			case 'jpn':
				return (await import('./languages/jpn/index')).default as LanguageBundle;
			case 'pl':
				return (await import('./languages/pl/index')).default as LanguageBundle;
			case 'de':
				return (await import('./languages/de/index')).default as LanguageBundle;
			case 'fr':
				return (await import('./languages/fr/index')).default as LanguageBundle;
			case 'nl':
				return (await import('./languages/nl/index')).default as LanguageBundle;
			case 'kr':
				return (await import('./languages/kr/index')).default as LanguageBundle;
			case 'swe':
				return (await import('./languages/swe/index')).default as LanguageBundle;
			case 'blr':
				return (await import('./languages/blr/index')).default as LanguageBundle;
			default:
				return {} as LanguageBundle;
		}
	})()
		.then((bundle) => registerLanguageBundle(language, bundle))
		.catch((error) => {
			bundleCache.delete(language);
			throw error;
		});
	bundleCache.set(language, cached);
	return cached;
};

export const i18nReady = i18n
	.use(languageDetector)
	.use(initReactI18next)
	.use(
		resourcesToBackend(async (language: string, namespace: string) => {
			const bundle = await loadLanguageBundle(language);
			return bundle[namespace] ?? {};
		})
	)
	.init({
		defaultNS,
		ns: defaultNamespaces,
		fallbackLng: 'en',
		supportedLngs: [...SUPPORTED_LANGUAGES],
		detection: {
			order: ['timezone', 'localStorage', 'navigator', 'htmlTag'],
			lookupLocalStorage: 'i18nextLng',
			caches: ['localStorage']
		},
		load: 'currentOnly',
		debug: false,
		interpolation: {
			escapeValue: false
		},
		compatibilityJSON: 'v4',
		react: {
			useSuspense: false
		},
		initAsync: false
	});

export default i18n;
