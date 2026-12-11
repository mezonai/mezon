import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { OpenAppCta, isEmbeddedWebView, isIOSSafari, mobileAppPathFor, readBrowserEnv } from '../../layouts/MobileOpenAppGate';
import { buildMobileAppLink, getMobileDownloadUrl, useMobileAppLaunch } from '../../layouts/OpenInMobileAppPrompt';

export const OpenChannelInAppButton = () => {
	const { pathname } = useLocation();
	const { t } = useTranslation('common');
	const env = useMemo(readBrowserEnv, []);
	const channelPath = mobileAppPathFor(pathname);
	const eligible = env.isTopLevel && isIOSSafari(env) && !isEmbeddedWebView(env) && Boolean(channelPath);
	const link = eligible ? buildMobileAppLink(channelPath, 'ios') : null;
	const { launchState, launch } = useMobileAppLaunch(link);

	if (!eligible) return null;

	return (
		<OpenAppCta
			launchState={launchState}
			onOpen={launch}
			downloadUrl={getMobileDownloadUrl('ios')}
			label={t('mobileOpenApp.openMezon')}
			testId="open-channel-in-app-cta"
			className="mx-2 shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold"
		/>
	);
};
