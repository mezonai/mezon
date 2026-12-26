import {
	channelAppActions,
	channelsActions,
	getChannelsState,
	getStore,
	inviteActions,
	resolveClanInvitePath,
	selectAppChannelById,
	selectAppChannelsList,
	selectChannelById,
	selectClanExists,
	selectTheme,
	seletClanNameById,
	useAppDispatch
} from '@mezon/store';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
import {
	EBacktickType,
	buildChannelAppLaunchUrl,
	extractYouTubeVideoId,
	getFacebookEmbedSize,
	getFacebookEmbedUrl,
	getTikTokEmbedSize,
	getTikTokEmbedUrl,
	getYouTubeEmbedSize,
	isChannelInvite,
	isHttpOrHttpsUrl,
	sanitizeHref,
	type ObserveFn
} from '@mezon/utils';
import type { Element, Root } from 'hast';
import { common, createLowlight } from 'lowlight';
import { ChannelStreamMode } from 'mezon-js';
import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { useMessageContextMenu } from '../ContextMenu';
import InviteAcceptModal from '../InviteAcceptModal';
import './highlight-github-dark.scss';

type MarkdownContentOpt = {
	content?: string;
	linkLabel?: string;
	isJumMessageEnabled: boolean;
	isTokenClickAble: boolean;
	isInPinMsg?: boolean;
	isLink?: boolean;
	isBacktick?: boolean;
	typeOfBacktick?: EBacktickType;
	isReply?: boolean;
	language?: string;
	isSearchMessage?: boolean;
	messageId?: string;
	onContextMenu?: (event: React.MouseEvent<HTMLElement>) => void;
	quickReaction?: React.ReactNode;
};

const extractChannelParams = (url: string) => {
	const pattern = /mezon\.ai\/chat\/clans\/([^/]+)\/channels\/([^/]+)\?([^#]+)/i;
	const match = url.match(pattern);

	if (match) {
		const params = new URLSearchParams(match[3]);
		return {
			channelId: match[2],
			clanId: match[1],
			code: params.get('code'),
			subpath: params.get('subpath')
		};
	}

	return null;
};

const isGoogleMapsLink = (url?: string) => {
	return (
		url?.startsWith('https://www.google.com/maps?') ||
		url?.startsWith('https://maps.google.com/maps?') ||
		url?.startsWith('https://www.google.com/maps?q=')
	);
};

const extractLanguageFromCodeBlock = (content: string, language: boolean): { code: string } => {
	if (!content) return { code: content };

	const lines = content.split('\n');
	if (language) {
		return {
			code: lines.slice(1).join('\n')
		};
	}

	return { code: content };
};

let lowlightInstance: ReturnType<typeof createLowlight> | null = null;

function getLowlight() {
	if (!lowlightInstance) {
		lowlightInstance = createLowlight(common);
	}
	return lowlightInstance;
}

function isLanguageRegistered(language: string): boolean {
	const lowLang = language.toLowerCase();
	return getLowlight().registered(lowLang);
}

function highlightCode(text: string, language: string | null): Root | null {
	if (!text) {
		return null;
	}

	if (!language) {
		try {
			return getLowlight().highlightAuto(text);
		} catch {
			return null;
		}
	}

	const lowLang = language.toLowerCase();

	if (isLanguageRegistered(lowLang)) {
		try {
			return getLowlight().highlight(lowLang, text);
		} catch (error) {
			try {
				return getLowlight().highlightAuto(text);
			} catch {
				return null;
			}
		}
	}

	try {
		return getLowlight().highlightAuto(text);
	} catch {
		return null;
	}
}

type LinkContentProps = {
	content: string;
	linkLabel?: string;
	messageId?: string;
	isJumMessageEnabled: boolean;
	isTokenClickAble: boolean;
	onContextMenu?: (event: React.MouseEvent<HTMLElement>) => void;
};

const LinkContent = memo<LinkContentProps>(({ content, linkLabel, messageId, isJumMessageEnabled, isTokenClickAble, onContextMenu }) => {
	const { t } = useTranslation('common');
	const navigate = useNavigate();
	const dispatch = useAppDispatch();
	const { showMessageContextMenu } = useMessageContextMenu();
	const origin = `${process.env.NX_CHAT_APP_REDIRECT_URI}/invite/`;
	const originClan = `${process.env.NX_CHAT_APP_REDIRECT_URI}/chat/clans/`;
	const originDirect = `${process.env.NX_CHAT_APP_REDIRECT_URI}/chat/direct/message/`;

	const [isLoadingInvite, setIsLoadingInvite] = useState(false);
	const [inviteError, setInviteError] = useState<string | null>(null);
	const mountedRef = useRef(true);
	const inviteClickSeqRef = useRef(0);

	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
		};
	}, []);

	const extractInviteId = useCallback(
		(url: string) => {
			if (url.startsWith(origin)) {
				return url.slice(origin.length).split(/[?#]/, 1)[0];
			}
			return null;
		},
		[origin]
	);

	const [openInviteModal, closeInviteModal] = useModal(() => {
		const inviteId = extractInviteId(content);
		if (!inviteId) return null;

		return (
			<InviteAcceptModal
				inviteId={inviteId}
				onClose={() => {
					closeInviteModal();
					setInviteError(null);
					setIsLoadingInvite(false);
				}}
				showModal={true}
			/>
		);
	}, [content, extractInviteId]);

	const [openLoadingModal, closeLoadingModal] = useModal(() => {
		if (!isLoadingInvite && !inviteError) return null;

		return (
			<div className="fixed inset-0 flex items-center justify-center z-50 bg-modal-overlay">
				<div className="mz-glass-modal bg-theme-setting-primary border border-theme-primary text-theme-primary rounded-xl p-6 w-full max-w-[400px] flex flex-col items-center">
					{isLoadingInvite && (
						<>
							<div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500 mb-4"></div>
							<p>{t('loadingInvite')}</p>
						</>
					)}
					{inviteError && (
						<>
							<div className="text-red-500 text-center mb-4">
								<p className="font-semibold mb-2">{t('canvas.error')}</p>
								<p className="text-sm">{inviteError}</p>
							</div>
							<button
								onClick={() => {
									setInviteError(null);
									closeLoadingModal();
								}}
								className="px-4 py-2 bg-blue-500 text-white rounded hover:bg-blue-600"
							>
								{t('close')}
							</button>
						</>
					)}
				</div>
			</div>
		);
	}, [isLoadingInvite, inviteError, t]);

	const handleClickLink = useCallback(
		async (e: React.MouseEvent) => {
			e.preventDefault();
			if (!isJumMessageEnabled || isTokenClickAble) {
				const store = getStore();

				if (content.startsWith(origin)) {
					const inviteId = extractInviteId(content);
					if (inviteId) {
						const clickSeq = ++inviteClickSeqRef.current;
						const getCurrentLocation = () =>
							typeof window !== 'undefined' && window.location ? `${window.location.pathname}${window.location.search}` : '';
						const startLocation = getCurrentLocation();
						const isActiveAttempt = () =>
							mountedRef.current && inviteClickSeqRef.current === clickSeq && getCurrentLocation() === startLocation;
						const cleanupLoadingIfMounted = () => {
							if (mountedRef.current && inviteClickSeqRef.current === clickSeq) {
								closeLoadingModal();
								setIsLoadingInvite(false);
							}
						};
						try {
							setIsLoadingInvite(true);
							setInviteError(null);
							openLoadingModal();

							dispatch(inviteActions.setIsClickInvite(true));
							const result = await dispatch(inviteActions.getLinkInvite({ inviteId })).unwrap();
							if (!isActiveAttempt()) {
								cleanupLoadingIfMounted();
								return;
							}
							if (result) {
								if (result.clan_id) {
									const clanExist = selectClanExists(store.getState(), result.clan_id);
									if (clanExist && !isChannelInvite(result)) {
										const path = await dispatch(resolveClanInvitePath({ clanId: result.clan_id })).unwrap();
										if (!isActiveAttempt()) {
											cleanupLoadingIfMounted();
											return;
										}
										navigate(path);
										closeLoadingModal();
										setIsLoadingInvite(false);
										return;
									}
								}
								closeLoadingModal();
								setIsLoadingInvite(false);
								openInviteModal();
							} else {
								setIsLoadingInvite(false);
								setInviteError(t('inviteLoadFailed'));
							}
						} catch {
							if (!isActiveAttempt()) {
								cleanupLoadingIfMounted();
								return;
							}
							setIsLoadingInvite(false);
							setInviteError(t('inviteLoadFailed'));
						}
					}
					return;
				}

				if (content.startsWith(originClan) || content.startsWith(originDirect)) {
					const urlInvite = new URL(content);
					dispatch(inviteActions.setIsClickInvite(true));

					navigate(urlInvite.pathname + urlInvite.search);

					const params = extractChannelParams(content);

					if (!params?.channelId || !params?.clanId || !params?.code) return;

					const appChannel = selectAppChannelById(store.getState(), params.channelId);

					if (appChannel) {
						dispatch(
							channelsActions.setAppChannelsListShowOnPopUp({
								clanId: params.clanId,
								channelId: params.channelId,
								appChannel: {
									...appChannel,
									code: params.code as string,
									subpath: params.subpath as string
								}
							})
						);
					}
				} else {
					try {
						const parsedContent = new URL(content);
						const state = store.getState();
						const toPathPrefix = (url: string) => `${url.split(/[?#]/)[0].replace(/\/+$/, '')}/`;
						const linkPrefix = toPathPrefix(parsedContent.toString());
						const appChannel = [
							...selectAppChannelsList(state),
							...Object.values(getChannelsState(state).byClans).flatMap((clan) => Object.values(clan.appChannelsList ?? {}))
						]
							.flatMap((app) => {
								const appPrefix =
									app.app_id && isHttpOrHttpsUrl(app.app_url) ? toPathPrefix(new URL(app.app_url.trim()).toString()) : null;
								return appPrefix && linkPrefix.startsWith(appPrefix) ? [{ app, appPrefix }] : [];
							})
							.sort((a, b) => b.appPrefix.length - a.appPrefix.length)[0]?.app;
						if (appChannel?.app_id) {
							const hashData = await dispatch(channelAppActions.generateAppUserHash({ appId: appChannel.app_id })).unwrap();
							if (hashData.web_app_data) {
								const clanId = appChannel.clan_id ?? '';
								parsedContent.searchParams.delete('clanName');
								const urlWithHash = buildChannelAppLaunchUrl(parsedContent.toString(), {
									webAppData: hashData.web_app_data,
									clanId,
									clanName: seletClanNameById(state, clanId) ?? ''
								});
								if (urlWithHash) {
									window.open(
										urlWithHash,
										selectChannelById(state, appChannel.channel_id ?? '')?.channel_label,
										'width=900,height=700,noopener,noreferrer'
									);
								}
							}
							return;
						}
						if (
							((parsedContent.protocol === 'http:' || parsedContent.protocol === 'https:') &&
								!parsedContent.username &&
								!parsedContent.password) ||
							parsedContent.protocol === 'mailto:'
						) {
							window.open(content, '_blank', 'noopener,noreferrer');
						}
					} catch (error) {
						console.error(error);
					}
				}
			}
		},
		[
			isJumMessageEnabled,
			isTokenClickAble,
			content,
			origin,
			extractInviteId,
			originClan,
			originDirect,
			dispatch,
			navigate,
			openInviteModal,
			openLoadingModal,
			closeLoadingModal,
			t
		]
	);

	const handleContextMenu = useCallback(
		(event: React.MouseEvent<HTMLElement>) => {
			event.preventDefault();
			event.stopPropagation();

			if (messageId) {
				showMessageContextMenu(event, messageId, ChannelStreamMode.STREAM_MODE_CHANNEL, false, {
					linkContent: content,
					isLinkContent: true
				});
			} else if (onContextMenu) {
				onContextMenu(event);
			}
		},
		[content, messageId, showMessageContextMenu, onContextMenu]
	);

	const isGoogleMaps = !linkLabel && isGoogleMapsLink(content);
	const safeHref = sanitizeHref(content);

	return (
		<a
			href={safeHref}
			title={linkLabel ? content : undefined}
			onClick={handleClickLink}
			onContextMenu={handleContextMenu}
			rel="noopener noreferrer"
			className="text-[var(--color-theme-link)] cursor-pointer break-words underline tagLink"
			target="_blank"
		>
			{linkLabel ?? (isGoogleMaps ? <span>{t('locationSharedMessage')}</span> : content)}
		</a>
	);
});

LinkContent.displayName = 'LinkContent';

export const MarkdownContent: React.FC<MarkdownContentOpt> = ({
	content,
	linkLabel,
	isJumMessageEnabled,
	isTokenClickAble,
	isInPinMsg,
	isLink,
	isBacktick,
	typeOfBacktick,
	isReply,
	isSearchMessage,
	messageId,
	onContextMenu,
	language,
	quickReaction
}) => {
	const appearanceTheme = useSelector(selectTheme);

	const isLightMode = appearanceTheme === 'light';
	const posInNotification = !isJumMessageEnabled && !isTokenClickAble;
	const posInReply = isJumMessageEnabled && !isTokenClickAble;
	const isSocialLink =
		!linkLabel &&
		!isReply &&
		isLink &&
		content &&
		(typeOfBacktick === EBacktickType.LINKTIKTOK ||
			typeOfBacktick === EBacktickType.LINKYOUTUBE ||
			typeOfBacktick === EBacktickType.LINKFACEBOOK);

	return (
		<div className={` inline${!isLink ? ' bg-item-theme rounded-lg' : ''} ${isJumMessageEnabled ? 'whitespace-nowrap' : ''}`}>
			{isLink && content && (
				<LinkContent
					content={content}
					linkLabel={linkLabel}
					messageId={messageId}
					isJumMessageEnabled={isJumMessageEnabled}
					isTokenClickAble={isTokenClickAble}
					onContextMenu={onContextMenu}
				/>
			)}

			{isSocialLink && (
				<SocialEmbed
					url={content}
					platform={typeOfBacktick}
					isSearchMessage={isSearchMessage}
					isInPinMsg={isInPinMsg}
					quickReaction={quickReaction}
				/>
			)}
			{!isLink && isBacktick && (typeOfBacktick === EBacktickType.SINGLE || typeOfBacktick === EBacktickType.CODE) ? (
				<SingleBacktick contentBacktick={content} isInPinMsg={isInPinMsg} isLightMode={isLightMode} posInNotification={posInNotification} />
			) : isBacktick && (typeOfBacktick === EBacktickType.TRIPLE || typeOfBacktick === EBacktickType.PRE) && !isLink ? (
				!posInReply ? (
					<TripleBackticks language={language} contentBacktick={content} isLightMode={isLightMode} isInPinMsg={isInPinMsg} />
				) : (
					<div className={`py-[4px] relative bg-item-theme `}>
						<pre
							className={`w-full pre p-0 font-sans ${isInPinMsg ? `flex items-start  ${isLightMode ? 'pin-msg-modeLight' : 'pin-msg'}` : ''}`}
						>
							<code className={`${isInPinMsg ? 'whitespace-pre-wrap block break-words w-full' : ''}`}>{content}</code>
						</pre>
					</div>
				)
			) : typeOfBacktick === EBacktickType.TRIPLE && posInReply && !isLink ? (
				<SingleBacktick contentBacktick={content} isLightMode={isLightMode} />
			) : null}
		</div>
	);
};
export default MarkdownContent;

type BacktickOpt = {
	contentBacktick?: any;
	isLightMode?: boolean;
	isInPinMsg?: boolean;
	isJumMessageEnabled?: boolean;
	posInNotification?: boolean;
	language?: string;
};

const SingleBacktick: React.FC<BacktickOpt> = ({ contentBacktick, isLightMode: _isLightMode, isInPinMsg, posInNotification }) => {
	const posInPinOrNotification = isInPinMsg || posInNotification;

	return (
		<span className={`${!posInPinOrNotification ? 'inline text-theme-primary-active rounded-md p-0.5 m-0' : 'w-full'}`}>
			<code
				className={`w-full text-sm font-sans px-2 break-words ${
					posInPinOrNotification ? 'whitespace-normal' : 'whitespace-break-spaces'
				} ${posInPinOrNotification && ' text-theme-primary rounded-lg'}`}
			>
				{contentBacktick.trim() === '' ? contentBacktick : contentBacktick.trim()}
			</code>
		</span>
	);
};

const treeToElements = (tree: Element | Root): React.ReactNode => {
	const children = tree.children
		.map((child) => {
			if (child.type === 'text') {
				return child.value;
			}
			if (child.type === 'element') {
				return treeToElements(child);
			}
			return null;
		})
		.filter((child) => child !== null);

	if (tree.type === 'root') {
		return children;
	}

	const name = tree.tagName;
	const classNameArray = tree.properties?.className as string[] | undefined;
	const className = classNameArray?.join(' ');

	return React.createElement(name, { className }, ...children);
};

const CodeHighlighter: React.FC<{ code: string; language: string | null; isInPinMsg?: boolean }> = ({ code, language, isInPinMsg }) => {
	const [highlightedElements, setHighlightedElements] = useState<React.ReactNode | null>(null);

	useEffect(() => {
		if (!code || !language) {
			setHighlightedElements(null);
			return;
		}

		try {
			const result = highlightCode(code, language);
			if (result) {
				const elements = treeToElements(result);
				setHighlightedElements(elements);
			} else {
				setHighlightedElements(null);
			}
		} catch (error) {
			console.warn('Failed to highlight code:', error);
			setHighlightedElements(null);
		}
	}, [code, language]);

	const codeClassName = `text-sm w-full whitespace-pre-wrap break-words break-all text-theme-message ${isInPinMsg ? 'whitespace-pre-wrap block break-words w-full' : ''}`;

	if (language) {
		return (
			<code key={code} style={{ fontFamily: 'sans-serif', wordBreak: 'break-word', overflowWrap: 'break-word' }} className={codeClassName}>
				{highlightedElements}
			</code>
		);
	}

	return (
		<code style={{ fontFamily: 'sans-serif', wordBreak: 'break-word', overflowWrap: 'break-word' }} className={codeClassName}>
			{code}
		</code>
	);
};

const TripleBackticks: React.FC<BacktickOpt> = ({ contentBacktick, isLightMode: _isLightMode, isInPinMsg, language }) => {
	const [copied, setCopied] = useState(false);

	useEffect(() => {
		const timer = setTimeout(() => {
			setCopied(false);
		}, 5000);

		return () => clearTimeout(timer);
	}, [copied]);

	const handleCopyClick = () => {
		navigator.clipboard
			.writeText(contentBacktick)
			.then(() => setCopied(true))
			.catch((err) => console.error('Failed to copy text: ', err));
	};
	const code = language ? contentBacktick.split('\n').slice(1).join('\n') : contentBacktick;
	return (
		<div className="py-1 relative">
			<pre
				className={`pre whitespace-pre-wrap break-words break-all w-full p-3 bg-markdown-code border-theme-primary rounded-lg ${isInPinMsg ? `flex items-start` : ''}`}
				style={{ wordBreak: 'break-all', overflowWrap: 'break-word' }}
			>
				<button className="absolute right-2 top-3" onClick={handleCopyClick}>
					{copied ? <MezonIcon icon={MzIcons16.mzPaste} /> : <MezonIcon icon={MzIcons16.mzCopy} />}
				</button>
				<CodeHighlighter code={code} language={language || null} isInPinMsg={isInPinMsg} />
			</pre>
		</div>
	);
};

type SocialPlatform = EBacktickType.LINKYOUTUBE | EBacktickType.LINKTIKTOK | EBacktickType.LINKFACEBOOK;

function EmbedSkeleton({ borderColor }: { borderColor: string }) {
	return (
		<div className="flex">
			<div className="border-l-4 rounded-l" style={{ borderColor }}></div>
			<div className="p-4 bg-[#2b2d31] rounded flex-1">
				<div className="relative w-full aspect-video bg-bgLightSecondary dark:bg-bgSecondary rounded-lg flex items-center justify-center">
					<div className="w-8 h-8 border-2 border-textSecondary800 dark:border-textSecondary border-t-transparent rounded-full animate-spin" />
				</div>
			</div>
		</div>
	);
}

const SocialEmbed: React.FC<{
	url: string;
	platform: SocialPlatform;
	isSearchMessage?: boolean;
	isInPinMsg?: boolean;
	observeIntersection?: ObserveFn;
	quickReaction?: React.ReactNode;
}> = ({ url, platform, isSearchMessage, isInPinMsg, observeIntersection, quickReaction }) => {
	const containerRef = useRef<HTMLDivElement>(null);
	const [isIntersecting, setIsIntersecting] = useState(!observeIntersection);

	useEffect(() => {
		if (!observeIntersection || !containerRef.current) {
			setIsIntersecting(true);
			return;
		}

		const cleanup = observeIntersection(containerRef.current, (entry) => {
			setIsIntersecting(entry.isIntersecting);
		});

		return cleanup;
	}, [observeIntersection]);

	const getEmbedData = () => {
		switch (platform) {
			case EBacktickType.LINKYOUTUBE: {
				const videoId = extractYouTubeVideoId(url);
				const size = getYouTubeEmbedSize(url, isSearchMessage);
				return {
					type: 'youtube' as const,
					videoId,
					size,
					borderColor: '#ff001f'
				};
			}
			case EBacktickType.LINKTIKTOK: {
				const embedUrl = getTikTokEmbedUrl(url);
				const size = getTikTokEmbedSize();
				return {
					type: 'tiktok' as const,
					embedUrl,
					size,
					borderColor: '#ff0050',
					allowAttributes: 'autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share'
				};
			}
			case EBacktickType.LINKFACEBOOK: {
				const embedUrl = getFacebookEmbedUrl(url);
				const size = getFacebookEmbedSize();
				return {
					type: 'facebook' as const,
					embedUrl,
					size,
					borderColor: '#1877f2',
					allowAttributes: 'autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share'
				};
			}
			default:
				return null;
		}
	};

	const embedData = getEmbedData();

	if (!embedData) return null;

	const { borderColor, size } = embedData;
	const { width, height } = size;

	return (
		<div ref={containerRef} className={`flex ${isInPinMsg ? 'w-full' : ''}`}>
			{!isIntersecting && <EmbedSkeleton borderColor={borderColor} />}

			{isIntersecting && (
				<>
					<div className="border-l-4 rounded-l" style={{ borderColor }}></div>
					<div className={`relative p-4 bg-[#2b2d31] rounded ${isInPinMsg ? 'flex-1 min-w-0' : ''}`}>
						{embedData.type === 'youtube' && embedData.videoId && (
							<lite-youtube
								videoid={embedData.videoId}
								style={{
									width,
									height,
									maxWidth: '100%',
									borderRadius: '8px'
								}}
							/>
						)}

						{embedData.type === 'tiktok' && embedData.embedUrl && (
							<iframe
								allow={embedData.allowAttributes}
								title={url}
								src={embedData.embedUrl}
								style={{ width, height, border: 'none', maxWidth: '100%' }}
								allowFullScreen
								referrerPolicy={'strict-origin-when-cross-origin'}
							/>
						)}

						{embedData.type === 'facebook' && embedData.embedUrl && (
							<iframe
								allow={embedData.allowAttributes}
								title={url}
								src={embedData.embedUrl}
								style={{ width, height, border: 'none', maxWidth: '100%' }}
								allowFullScreen
								referrerPolicy={'strict-origin-when-cross-origin'}
							/>
						)}
						{quickReaction}
					</div>
				</>
			)}
		</div>
	);
};
