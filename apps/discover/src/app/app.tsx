import { CustomCookieConsent, ScrollToTop, TalkToUsWidget, useCanonicalHeadTags, useDiscoverAnalytics } from '@mezon/site-shell';
import i18n from '@mezon/translations';
import { Suspense, lazy } from 'react';
import { I18nextProvider } from 'react-i18next';
import { Navigate, Route, Routes } from 'react-router-dom';
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import { DiscoverProvider } from './context/DiscoverContext';
import { useMezonDiscover } from './hooks/useMezonDiscover';
import ClanDetailPage from './pages/dicoverpage/ClanDetailPage';

const DiscoverPage = lazy(() => import('./pages/dicoverpage/DiscoverPage'));

const LoadingSpinner = () => (
	<div className="flex items-center justify-center min-h-screen">
		<div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-[var(--color-brand-primary)]"></div>
	</div>
);

function AppWithStore() {
	useDiscoverAnalytics();
	useCanonicalHeadTags();

	return (
		<div className="min-h-screen bg-[var(--surface-page)]">
			<ToastContainer position="bottom-center" autoClose={2000} hideProgressBar />
			<Suspense fallback={<LoadingSpinner />}>
				<ScrollToTop />
				<Routes>
					<Route path="/clans" element={<DiscoverPage />} />
					<Route path="/clans/clan/:id" element={<ClanDetailPage />} />
					<Route path="/clans/:id" element={<ClanDetailPage />} />
					<Route path="*" element={<Navigate to="/clans" replace />} />
				</Routes>
			</Suspense>
			<TalkToUsWidget />
			<CustomCookieConsent useNativePolicyLink />
		</div>
	);
}

export default function App() {
	const { isLoading, error } = useMezonDiscover();

	if (isLoading) {
		return <LoadingSpinner />;
	}

	if (error) {
		return <div className="text-center py-20 text-red-500">{error}</div>;
	}

	return (
		<I18nextProvider i18n={i18n}>
			<DiscoverProvider>
				<AppWithStore />
			</DiscoverProvider>
		</I18nextProvider>
	);
}
