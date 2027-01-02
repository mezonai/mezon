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
import { isCappChannelApp, isHttpOrHttpsUrl } from '@mezon/utils';
import React, { useEffect } from 'react';
import { useSelector } from 'react-redux';

const LazyCappHostView = React.lazy(() => import('./capp/CappHostView').then((mod) => ({ default: mod.CappHostView })));

const SAFE_SUBPATH = /^[\w\-./~]*$/;

const isSafeSubpath = (subpath: string) => SAFE_SUBPATH.test(subpath) && !subpath.split('/').some((segment) => segment === '.' || segment === '..');

export { isCappChannelApp };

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

const MEZON_NAVIGATE_EVENT = 'mezon:navigate';

const isInternalChatPath = (pathname: string): boolean =>
	pathname.startsWith('/chat/clans/') || pathname.startsWith('/chat/direct/') || pathname.startsWith('/invite/');

export const openCappDeepLink = (rawTarget: string): void => {
	const target = rawTarget.trim();
	if (!target || typeof window === 'undefined') {
		throw new Error('Deep-link navigation is unavailable');
	}
	if (target.startsWith('https://')) {
		const parsed = new URL(target);
		if (parsed.origin === window.location.origin && isInternalChatPath(parsed.pathname)) {
			window.dispatchEvent(
				new CustomEvent(MEZON_NAVIGATE_EVENT, {
					detail: { url: `${parsed.pathname}${parsed.search}${parsed.hash}` }
				})
			);
			return;
		}
		window.open(target, '_blank', 'noopener,noreferrer');
		return;
	}
	if (target.startsWith('mezon://') || target.startsWith('mezon.ai://')) {
		const rest = (target.startsWith('mezon://') ? target.slice('mezon://'.length) : target.slice('mezon.ai://'.length)).replace(/^\/+/, '');
		const qIdx = rest.search(/[?#]/);
		const rawPath = qIdx >= 0 ? rest.slice(0, qIdx) : rest;
		const suffix = qIdx >= 0 ? rest.slice(qIdx) : '';
		const segs = rawPath.split('/').filter(Boolean);
		if ((segs[0] === 'channel' || segs[0] === 'channels') && segs.length >= 3 && /^\d+$/.test(segs[1]) && /^\d+$/.test(segs[2])) {
			window.dispatchEvent(
				new CustomEvent(MEZON_NAVIGATE_EVENT, {
					detail: { url: `/chat/clans/${segs[1]}/channels/${segs[2]}` }
				})
			);
			return;
		}
		const slashPath = `/${rawPath}`;
		if (isInternalChatPath(slashPath)) {
			window.dispatchEvent(
				new CustomEvent(MEZON_NAVIGATE_EVENT, {
					detail: { url: `${slashPath}${suffix}` }
				})
			);
			return;
		}
		window.open(target, '_blank', 'noopener,noreferrer');
		return;
	}
	throw new Error('Unsupported deep link scheme');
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
		if (appChannel?.channel_id) {
			dispatch(channelAppActions.setRoomId({ channelId: appChannel.channel_id, roomId: null }));
		}
		dispatch(channelAppActions.setChannelId(appChannel?.channel_id || '0'));
		dispatch(channelAppActions.setClanId(appChannel?.clan_id || null));
	}, [appChannel?.channel_id, appChannel?.clan_id, dispatch, store]);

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

	if (useCappHost) {
		return (
			<React.Suspense
				fallback={
					<div className="w-full h-full flex items-center justify-center rounded-b-lg">
						<Loading />
					</div>
				}
			>
				<LazyCappHostView appChannel={appChannel} bundleUrl={cappBundleUrl} onOpenDeepLink={openCappDeepLink} />
			</React.Suspense>
		);
	}

	return renderLegacyWebView();
});
