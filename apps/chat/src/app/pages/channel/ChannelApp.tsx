import {
	channelAppActions,
	getStore,
	giveCoffeeActions,
	selectChannelAppChannelId,
	selectChannelAppClanId,
	selectSendTokenEvent,
	useAppDispatch
} from '@mezon/store';
import { Loading } from '@mezon/ui';
import type { ApiChannelAppResponseExtend } from '@mezon/utils';
import { isHttpOrHttpsUrl } from '@mezon/utils';
import React, { useEffect } from 'react';
import { useSelector } from 'react-redux';
import { CappHostView } from './capp/CappHostView';
import { isCappBundleUrl } from './capp/cappProtocol';

const SAFE_SUBPATH = /^[\w\-./~]*$/;

const isSafeSubpath = (subpath: string) => SAFE_SUBPATH.test(subpath) && !subpath.split('/').some((segment) => segment === '.' || segment === '..');

export const isCappChannelApp = (appChannel?: ApiChannelAppResponseExtend) => {
	if (!appChannel) return false;
	if (appChannel.ui_mode === 'webview') return false;
	if (appChannel.ui_mode === 'retained') return true;
	if (appChannel.bundle_url && isCappBundleUrl(appChannel.bundle_url)) return true;
	return isCappBundleUrl(appChannel.app_url || '');
};

export const buildAppUrl = (appChannel?: ApiChannelAppResponseExtend) => {
	if (!appChannel || !isHttpOrHttpsUrl(appChannel.app_url)) return '';

	const url = new URL(appChannel.app_url.trim());

	if (appChannel.subpath && isSafeSubpath(appChannel.subpath)) {
		const basePath = url.pathname;
		const basePrefix = basePath.endsWith('/') ? basePath : `${basePath}/`;
		url.pathname = `${basePath}${appChannel.subpath}`.replace(/\/\/+/g, '/');
		const candidate = url.pathname;
		if (candidate !== basePath && !candidate.startsWith(basePrefix)) {
			url.pathname = basePath;
		}
	}

	if (appChannel.code) {
		url.searchParams.set('code', appChannel.code);
	}
	return url.toString();
};

export const ChannelApps = React.memo(({ appChannel }: { appChannel: ApiChannelAppResponseExtend }) => {
	const dispatch = useAppDispatch();
	const store = getStore();

	const sendTokenEvent = useSelector(selectSendTokenEvent);

	useEffect(() => {
		const currentChannelAppClanId = selectChannelAppClanId(store.getState());
		const currentChannelAppId = selectChannelAppChannelId(store.getState());
		if (currentChannelAppId && currentChannelAppClanId) {
			dispatch(channelAppActions.setJoinChannelAppData({ dataUpdate: undefined }));
		}
		dispatch(channelAppActions.setRoomId({ channelId: appChannel?.channel_id as string, roomId: null }));
		dispatch(channelAppActions.setChannelId(appChannel?.channel_id || '0'));
		dispatch(channelAppActions.setClanId(appChannel?.clan_id || null));
	}, []);

	useEffect(() => {
		const handleTokenListerner = () => {
			dispatch(giveCoffeeActions.setSendTokenEvent(null));
			dispatch(giveCoffeeActions.setInfoSendToken(null));
		};

		if (sendTokenEvent) {
			handleTokenListerner();
		}
	}, [sendTokenEvent]);

	const appUrl = buildAppUrl(appChannel);
	const useCappHost = isCappChannelApp(appChannel);
	const cappBundleUrl = appChannel?.bundle_url || appUrl || appChannel?.app_url || '';
	const sandbox = (() => {
		const permissions = 'allow-scripts allow-forms allow-popups allow-modals allow-downloads allow-popups-to-escape-sandbox';
		if (!appUrl) return permissions;
		try {
			return typeof window !== 'undefined' && new URL(appUrl).origin === window.location.origin
				? permissions
				: `${permissions} allow-same-origin`;
		} catch {
			return permissions;
		}
	})();

	const renderLegacyWebView = () =>
		appUrl ? (
			<div className="relative w-full h-full rounded-b-lg">
				<div className="w-full h-full">
					<iframe
						allow="clipboard-read; clipboard-write; camera"
						sandbox={sandbox}
						referrerPolicy="no-referrer"
						title={appChannel?.app_url}
						src={appUrl}
						className="w-full h-full rounded-b-lg"
					/>
				</div>
			</div>
		) : (
			<div className="w-full h-full flex items-center justify-center rounded-b-lg">
				<Loading />
			</div>
		);

	if (useCappHost && cappBundleUrl) {
		return <CappHostView appChannel={appChannel} bundleUrl={cappBundleUrl} fallbackWebView={renderLegacyWebView} />;
	}

	return renderLegacyWebView();
});
