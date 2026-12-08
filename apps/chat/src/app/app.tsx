import { appActions, initStore, MezonStoreProvider, selectCurrentLanguage } from '@mezon/store';
import i18n from '@mezon/translations';
import { getMezonConfig, MezonContextProvider, useMezon } from '@mezon/transport';

import { MediaPermissionPrompt, PopupManagerProvider } from '@mezon/components';
import { PermissionProvider } from '@mezon/core';
import { getDeveloperPortalRedirect } from '@mezon/utils';
import { createContext, lazy, Suspense, useContext, useEffect, useMemo, useState } from 'react';
import 'react-contexify/ReactContexify.css';
import { I18nextProvider, useTranslation } from 'react-i18next';
import { useDispatch, useSelector } from 'react-redux';
import 'react-toastify/dist/ReactToastify.css';

import { preloadedState } from './mock/state';
import { Routes } from './routes';

const mezon = getMezonConfig();

/**
 * Public pages that are only a viewer — no session, no store, no socket.
 *
 * They are mounted above `MezonStoreProvider` on purpose: its `BootstrapGate`
 * calls `connectSocket()` whenever a persisted session exists, so letting a
 * video window boot the shell would open one more socket for the account every
 * time the user opens a video.
 */
const EMBED_PATH_PREFIX = '/embed/';
const YoutubeEmbed = lazy(() => import(/* webpackChunkName: "embed-pages" */ './pages/embed/YoutubeEmbed'));

const isEmbedPath = () => typeof window !== 'undefined' && window.location.pathname.startsWith(EMBED_PATH_PREFIX);

const DeveloperPortalRedirect = ({ target }: { target: string }) => {
	useEffect(() => {
		window.location.replace(target);
	}, [target]);

	return null;
};

const getSplashLogoSrc = (selector: string, fallback: string) =>
	typeof document !== 'undefined' ? (document.querySelector(`#splash-screen ${selector}`)?.getAttribute('src') ?? fallback) : fallback;

const SPLASH_LOGO_LIGHT_SRC = getSplashLogoSrc('.splash-logo-on-light', '/assets/splash-logo-on-light.svg?v=20261112');
const SPLASH_LOGO_DARK_SRC = getSplashLogoSrc('.splash-logo-on-dark', '/assets/splash-logo-on-dark.svg?v=20261112');

export const LoadingFallbackWrapper = () => <LoadingFallback />;

const LoadingFallback = () => {
	return (
		<div className="splash-screen" role="status" aria-label="Loading Mezon">
			<img className="splash-logo splash-logo-on-light" src={SPLASH_LOGO_LIGHT_SRC} width={280} height={52} alt="Mezon" />
			<img className="splash-logo splash-logo-on-dark" src={SPLASH_LOGO_DARK_SRC} width={280} height={52} alt="Mezon" />
		</div>
	);
};

export const LoadingContext = createContext<{
	isLoading: boolean;
	setIsLoading: (value: boolean) => void;
	suspenseLoading?: boolean;
	setSuspenseLoading?: (value: boolean) => void;
}>({
	isLoading: false,
	setIsLoading: () => {
		/* empty */
	}
});

export const useLoading = () => useContext(LoadingContext);

const LanguageSyncProvider = () => {
	const currentLanguage = useSelector(selectCurrentLanguage);
	const { i18n } = useTranslation();
	const dispatch = useDispatch();

	useEffect(() => {
		const detectedLang = i18n.language;
		if (detectedLang && (detectedLang === 'vi' || detectedLang === 'en') && detectedLang !== currentLanguage) {
			dispatch(appActions.setLanguage(detectedLang));
		}
	}, []);

	useEffect(() => {
		if (currentLanguage && i18n.language !== currentLanguage) {
			i18n.changeLanguage(currentLanguage);
		}
	}, [currentLanguage]);

	return null;
};

const AppInitializer = () => {
	return null;
};

export function App() {
	const mezon = useMezon();

	const [isLoading, setIsLoading] = useState(true);
	const [suspenseLoading, setSuspenseLoading] = useState(false);

	const { store, persistor } = useMemo(() => {
		if (!mezon) {
			return { store: null, persistor: null };
		}

		return initStore(mezon, preloadedState);
	}, [mezon]);

	const loadingContextValue = useMemo(() => ({ isLoading, setIsLoading, suspenseLoading, setSuspenseLoading }), [isLoading, suspenseLoading]);

	if (!store) {
		return <LoadingFallbackWrapper />;
	}

	const showLoading = isLoading || suspenseLoading;

	return (
		<LoadingContext.Provider value={loadingContextValue}>
			{showLoading && <LoadingFallbackWrapper />}
			<MezonStoreProvider
				store={store}
				loading={null}
				persistor={persistor}
				bootstrapFallback={showLoading ? null : <LoadingFallbackWrapper />}
			>
				<LanguageSyncProvider />
				<PopupManagerProvider>
					<PermissionProvider>
						<AppInitializer />
						<Routes />
						<MediaPermissionPrompt />
					</PermissionProvider>
				</PopupManagerProvider>
			</MezonStoreProvider>
		</LoadingContext.Provider>
	);
}

function AppWrapper() {
	useEffect(() => {
		const splashScreen = document.getElementById('splash-screen');
		if (splashScreen) {
			splashScreen.style.display = 'none';
		}
	}, []);

	const developerRedirect =
		typeof window !== 'undefined' ? getDeveloperPortalRedirect(window.location.pathname, window.location.search, window.location.hash) : null;

	if (developerRedirect) {
		return <DeveloperPortalRedirect target={developerRedirect} />;
	}

	if (isEmbedPath()) {
		return (
			<Suspense fallback={<LoadingFallbackWrapper />}>
				<YoutubeEmbed />
			</Suspense>
		);
	}

	return (
		<I18nextProvider i18n={i18n}>
			<Suspense fallback={<LoadingFallbackWrapper />}>
				<MezonContextProvider mezon={mezon} connect={true}>
					<App />
				</MezonContextProvider>
			</Suspense>
		</I18nextProvider>
	);
}

export default AppWrapper;
