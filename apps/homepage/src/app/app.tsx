import { ScrollToTop, TalkToUsWidget, useCanonicalHeadTags, useDiscoverAnalytics } from '@mezon/site-shell';
import i18n from '@mezon/translations';
import { Suspense, lazy } from 'react';
import { I18nextProvider } from 'react-i18next';
import { Navigate, Route, Routes } from 'react-router-dom';
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import MezonPage from './pages/mezonpage';

const AboutMezon = lazy(() => import('./pages/aboutmezon'));
const AiAgentPage = lazy(() => import('./pages/aiagent'));
const AIGenerationPage = lazy(() => import('./pages/aigeneration'));
const AppDirectory = lazy(() => import('./pages/AppDirectory'));
const BrandCenterPage = lazy(() => import('./pages/brandcenter'));
const ClanWorld = lazy(() => import('./pages/clandetail'));
const ContactUsPage = lazy(() => import('./pages/contactus'));
const CustomizePage = lazy(() => import('./pages/customize'));
const IntegrationsPage = lazy(() => import('./pages/integrations'));
const MezonDongPage = lazy(() => import('./pages/mezondong'));
const MobileDownload = lazy(() => import('./pages/mobile-download'));
const OrganizePage = lazy(() => import('./pages/organize'));
const PrivacyMezonPage = lazy(() => import('./pages/privacymezon'));
const TermOfServivePage = lazy(() => import('./pages/termofservices'));
const TextChannelPage = lazy(() => import('./pages/textchannel'));

const LoadingSpinner = () => (
	<div className="flex items-center justify-center min-h-screen">
		<div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-[var(--color-brand-primary)]"></div>
	</div>
);

function AppRoutes() {
	useDiscoverAnalytics();
	useCanonicalHeadTags();

	return (
		<div className="min-h-screen bg-[var(--surface-page)]">
			<ScrollToTop />
			<ToastContainer position="bottom-center" autoClose={2000} hideProgressBar />
			<Suspense fallback={<LoadingSpinner />}>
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
					<Route path="/apps" element={<AppDirectory />} />
					<Route path="*" element={<Navigate to="/" replace />} />
				</Routes>
			</Suspense>
			<TalkToUsWidget />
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
