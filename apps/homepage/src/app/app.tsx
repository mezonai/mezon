import { CustomCookieConsent, ScrollToTop, TalkToUsWidget, useCanonicalHeadTags, useDiscoverAnalytics } from '@mezon/site-shell';
import i18n from '@mezon/translations';
import { Suspense, useLayoutEffect } from 'react';
import { I18nextProvider } from 'react-i18next';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import { lazyPage } from './lazyPage';
import MezonPage from './pages/mezonpage';
import { BOTS_APPS_URL } from './pages/mezonpage/icons';

const AboutMezon = lazyPage(() => import('./pages/aboutmezon'));
const AiAgentPage = lazyPage(() => import('./pages/aiagent'));
const AIGenerationPage = lazyPage(() => import('./pages/aigeneration'));
const BrandCenterPage = lazyPage(() => import('./pages/brandcenter'));
const ClanWorld = lazyPage(() => import('./pages/clandetail'));
const ContactUsPage = lazyPage(() => import('./pages/contactus'));
const CustomizePage = lazyPage(() => import('./pages/customize'));
const IntegrationsPage = lazyPage(() => import('./pages/integrations'));
const MezonDongPage = lazyPage(() => import('./pages/mezondong'));
const MobileDownload = lazyPage(() => import('./pages/mobile-download'));
const OrganizePage = lazyPage(() => import('./pages/organize'));
const PrivacyMezonPage = lazyPage(() => import('./pages/privacymezon'));
const TermOfServivePage = lazyPage(() => import('./pages/termofservices'));
const TextChannelPage = lazyPage(() => import('./pages/textchannel'));

export const externalRedirect = {
	replace: (url: string) => {
		window.location.replace(url);
	}
};

const ExternalRedirect = ({ to }: { to: string }) => {
	useLayoutEffect(() => {
		externalRedirect.replace(to);
	}, [to]);
	return null;
};

const LoadingSpinner = () => (
	<div className="flex items-center justify-center min-h-screen">
		<div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-[var(--color-brand-primary)]"></div>
	</div>
);

function AppRoutes() {
	const location = useLocation();
	const isAppsRedirect = /^\/apps\/?$/i.test(location.pathname);

	useDiscoverAnalytics();
	useCanonicalHeadTags();

	if (isAppsRedirect) {
		return <ExternalRedirect to={BOTS_APPS_URL} />;
	}

	return (
		<div className="min-h-screen bg-[var(--surface-page)]">
			<ToastContainer position="bottom-center" autoClose={2000} hideProgressBar />
			<Suspense fallback={<LoadingSpinner />}>
				<ScrollToTop />
				<Routes>
					<Route path="/" element={<MezonPage />} />
					<Route path="/about" element={<AboutMezon />} />
					<Route path="/contact-us" element={<ContactUsPage />} />
					<Route path="/terms-of-service" element={<TermOfServivePage />} />
					<Route path="/terms" element={<Navigate to="/terms-of-service" replace />} />
					<Route path="/privacy-policy" element={<PrivacyMezonPage />} />
					<Route path="/privacy" element={<Navigate to="/privacy-policy" replace />} />
					<Route path="/integrations" element={<IntegrationsPage />} />
					<Route path="/clanworld" element={<ClanWorld />} />
					<Route path="/organize" element={<OrganizePage />} />
					<Route path="/customize" element={<CustomizePage />} />
					<Route path="/aigeneration" element={<AIGenerationPage />} />
					<Route path="/aiagent" element={<AiAgentPage />} />
					<Route path="/fastmessage" element={<TextChannelPage />} />
					<Route path="/mezondong" element={<MezonDongPage />} />
					<Route path="/mobile-download" element={<MobileDownload />} />
					<Route path="/brand-center" element={<BrandCenterPage />} />
					<Route path="*" element={<Navigate to="/" replace />} />
				</Routes>
			</Suspense>
			<TalkToUsWidget />
			<CustomCookieConsent />
		</div>
	);
}

export default function App() {
	return (
		<I18nextProvider i18n={i18n}>
			<AppRoutes />
		</I18nextProvider>
	);
}
