import { mezonMarkOnDark } from '@mezon/assets';
import { Buffer } from 'buffer';
import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { SUPPORT_DISPLAY_NAME, SUPPORT_PEER_ID } from '../supportConstants';
import {
	QUICK_CHAT_AUTH_COMPLETE_MESSAGE,
	QUICK_CHAT_HEADER_MENU_BREAKPOINT,
	buildCenteredPopupFeatures,
	buildQuickChatLoginUrl,
	formatQuickChatTime,
	hasOpenChatQueryParam,
	isMobileMenuViewport,
	shouldUsePopupQuickChatLogin,
	stripOpenChatQueryParam
} from './quickChatHelpers';
import { useQuickChatSession } from './useQuickChatSession';

const globalScope = globalThis as typeof globalThis & { Buffer?: typeof Buffer };
if (!globalScope.Buffer) {
	globalScope.Buffer = Buffer;
}

interface TalkToUsWidgetProps {
	peerId?: string;
}

function useIsMobileMenuViewport(): boolean {
	const [isMobileMenu, setIsMobileMenu] = useState<boolean>(() => {
		if (typeof window === 'undefined') return false;
		if (typeof window.matchMedia === 'function') {
			return !window.matchMedia(`(min-width: ${QUICK_CHAT_HEADER_MENU_BREAKPOINT}px)`).matches;
		}
		return isMobileMenuViewport(window.innerWidth);
	});

	useEffect(() => {
		if (typeof window === 'undefined') return;
		if (typeof window.matchMedia === 'function') {
			const mediaQuery = window.matchMedia(`(min-width: ${QUICK_CHAT_HEADER_MENU_BREAKPOINT}px)`);
			const update = () => setIsMobileMenu(!mediaQuery.matches);
			update();
			if (typeof mediaQuery.addEventListener === 'function') {
				mediaQuery.addEventListener('change', update);
				return () => mediaQuery.removeEventListener('change', update);
			}
			mediaQuery.addListener(update);
			return () => mediaQuery.removeListener(update);
		}
		const handleResize = () => setIsMobileMenu(isMobileMenuViewport(window.innerWidth));
		handleResize();
		window.addEventListener('resize', handleResize);
		return () => window.removeEventListener('resize', handleResize);
	}, []);

	return isMobileMenu;
}

const ChatBubbleIcon = () => (
	<svg
		viewBox="0 0 24 24"
		className="w-5 h-5 flex-shrink-0"
		fill="none"
		stroke="currentColor"
		strokeWidth="2"
		strokeLinecap="round"
		strokeLinejoin="round"
		aria-hidden="true"
	>
		<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
	</svg>
);

const CloseIcon = ({ className = 'w-5 h-5' }: { className?: string }) => (
	<svg
		viewBox="0 0 24 24"
		className={className}
		fill="none"
		stroke="currentColor"
		strokeWidth="2.2"
		strokeLinecap="round"
		strokeLinejoin="round"
		aria-hidden="true"
	>
		<line x1="18" y1="6" x2="6" y2="18" />
		<line x1="6" y1="6" x2="18" y2="18" />
	</svg>
);

const SendIcon = () => (
	<svg
		viewBox="0 0 24 24"
		className="w-4 h-4"
		fill="none"
		stroke="currentColor"
		strokeWidth="2.2"
		strokeLinecap="round"
		strokeLinejoin="round"
		aria-hidden="true"
	>
		<line x1="22" y1="2" x2="11" y2="13" />
		<polygon points="22 2 15 22 11 13 2 9 22 2" />
	</svg>
);

const ExternalLinkIcon = () => (
	<svg
		viewBox="0 0 24 24"
		className="w-4 h-4"
		fill="none"
		stroke="currentColor"
		strokeWidth="2"
		strokeLinecap="round"
		strokeLinejoin="round"
		aria-hidden="true"
	>
		<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
		<polyline points="15 3 21 3 21 9" />
		<line x1="10" y1="14" x2="21" y2="3" />
	</svg>
);

const TalkToUsPanel = memo(({ peerId }: { peerId: string }) => {
	const { t } = useTranslation('discover');
	const location = useLocation();
	const [isOpen, setIsOpen] = useState<boolean>(() => (typeof window !== 'undefined' ? hasOpenChatQueryParam(window.location.search) : false));
	const [isAuthenticating, setIsAuthenticating] = useState(false);
	const [draft, setDraft] = useState('');
	const messagesEndRef = useRef<HTMLDivElement>(null);
	const inputRef = useRef<HTMLTextAreaElement>(null);
	const authPopupRef = useRef<Window | null>(null);

	const {
		status,
		isAuthenticated,
		sessionExpired,
		channelId,
		messages,
		unreadCount,
		error,
		isSending,
		sendMessage,
		retry,
		clearUnread,
		refreshAuth
	} = useQuickChatSession({
		enabled: true,
		isOpen,
		peerId
	});

	useEffect(() => {
		const currentSearch = typeof window !== 'undefined' ? window.location.search : location.search;
		if (!hasOpenChatQueryParam(currentSearch)) return;
		setIsOpen(true);
		const cleanedUrl = stripOpenChatQueryParam(location.pathname, currentSearch, location.hash);
		if (typeof window !== 'undefined' && typeof window.history?.replaceState === 'function') {
			window.history.replaceState(window.history.state, '', cleanedUrl);
		}
	}, [location.pathname, location.search, location.hash]);

	useEffect(() => {
		if (!isOpen) return;
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				setIsOpen(false);
			}
		};
		window.addEventListener('keydown', handleKeyDown);
		return () => window.removeEventListener('keydown', handleKeyDown);
	}, [isOpen]);

	useEffect(() => {
		if (isOpen && status === 'ready') {
			messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
		}
	}, [isOpen, status, messages.length]);

	useEffect(() => {
		if (isOpen && status === 'ready' && typeof window !== 'undefined' && shouldUsePopupQuickChatLogin(window.innerWidth)) {
			inputRef.current?.focus();
		}
	}, [isOpen, status]);

	const closeAuthPopup = useCallback(() => {
		const popup = authPopupRef.current;
		authPopupRef.current = null;
		setIsAuthenticating(false);
		if (popup && !popup.closed) {
			try {
				popup.close();
			} catch {
				void 0;
			}
		}
	}, []);

	useEffect(() => {
		if (isAuthenticated && isAuthenticating) {
			closeAuthPopup();
		}
	}, [isAuthenticated, isAuthenticating, closeAuthPopup]);

	useEffect(() => {
		if (!isAuthenticating || typeof window === 'undefined') return;

		const checkAuth = () => {
			if (refreshAuth()) {
				closeAuthPopup();
				return true;
			}
			return false;
		};

		const handleAuthMessage = (event: MessageEvent) => {
			if (event.origin !== window.location.origin) return;
			if (!event.data || typeof event.data !== 'object') return;
			if ((event.data as { type?: unknown }).type !== QUICK_CHAT_AUTH_COMPLETE_MESSAGE) return;
			checkAuth();
		};

		const handleFocusOrVisibility = () => {
			if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
			checkAuth();
		};

		window.addEventListener('message', handleAuthMessage);
		window.addEventListener('focus', handleFocusOrVisibility);
		if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
			document.addEventListener('visibilitychange', handleFocusOrVisibility);
		}
		const pollTimer = window.setInterval(() => {
			if (checkAuth()) {
				return;
			}
			const popup = authPopupRef.current;
			if (popup && popup.closed) {
				authPopupRef.current = null;
				setIsAuthenticating(false);
			}
		}, 500);

		return () => {
			window.removeEventListener('message', handleAuthMessage);
			window.removeEventListener('focus', handleFocusOrVisibility);
			if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
				document.removeEventListener('visibilitychange', handleFocusOrVisibility);
			}
			window.clearInterval(pollTimer);
		};
	}, [isAuthenticating, refreshAuth, closeAuthPopup]);

	useEffect(() => {
		return () => {
			closeAuthPopup();
		};
	}, [closeAuthPopup]);

	const handleToggle = useCallback(() => {
		setIsOpen((prev) => {
			const next = !prev;
			if (next) {
				clearUnread();
			}
			return next;
		});
	}, [clearUnread]);

	const handleLoginClick = useCallback(() => {
		if (typeof window === 'undefined') return;
		const existingPopup = authPopupRef.current;
		if (existingPopup && !existingPopup.closed) {
			existingPopup.focus();
			setIsAuthenticating(true);
			return;
		}
		const popupLoginUrl = buildQuickChatLoginUrl(
			window.location.pathname,
			window.location.search,
			window.location.hash,
			process.env.NX_CHAT_APP_REDIRECT_URI,
			window.location.origin,
			true
		);
		const popup = shouldUsePopupQuickChatLogin(window.innerWidth)
			? window.open(popupLoginUrl, 'mezon-quick-chat-login', buildCenteredPopupFeatures())
			: window.open(popupLoginUrl, 'mezon-quick-chat-login');
		if (popup) {
			authPopupRef.current = popup;
			setIsAuthenticating(true);
			popup.focus();
			return;
		}
		const fallbackLoginUrl = buildQuickChatLoginUrl(
			window.location.pathname,
			window.location.search,
			window.location.hash,
			process.env.NX_CHAT_APP_REDIRECT_URI,
			window.location.origin,
			false
		);
		window.location.assign(fallbackLoginUrl);
	}, []);

	const handleSend = useCallback(async () => {
		const trimmed = draft.trim();
		if (!trimmed || isSending || status !== 'ready') return;
		setDraft('');
		inputRef.current?.focus();
		const sent = await sendMessage(trimmed);
		if (!sent) {
			setDraft(trimmed);
		}
		inputRef.current?.focus();
	}, [draft, isSending, status, sendMessage]);

	const handleFormSubmit = useCallback(
		(event: React.FormEvent) => {
			event.preventDefault();
			void handleSend();
		},
		[handleSend]
	);

	const handleKeyDown = useCallback(
		(event: React.KeyboardEvent<HTMLTextAreaElement>) => {
			if (event.key === 'Enter' && !event.shiftKey) {
				event.preventDefault();
				void handleSend();
			}
		},
		[handleSend]
	);

	const supportTitle = SUPPORT_DISPLAY_NAME || t('talkToUs.supportTitle');
	const launcherLabel = t('talkToUs.launcher');
	const closeLabel = t('talkToUs.closeAriaLabel');
	const openInMezonLabel = t('talkToUs.openInMezon');
	const statusLabel = !isAuthenticated
		? t('talkToUs.status.hereToHelp')
		: status === 'ready'
			? t('talkToUs.status.online')
			: status === 'connecting'
				? t('talkToUs.status.connecting')
				: status === 'error'
					? t('talkToUs.status.unableToConnect')
					: t('talkToUs.status.hereToHelp');
	const errorMessage = error ? t(`talkToUs.errors.${error}`) : null;

	const chatBaseUrl = (process.env.NX_CHAT_APP_REDIRECT_URI || '').trim().replace(/\/+$/, '');
	const openInMezonHref = channelId ? `${chatBaseUrl}/chat/direct/message/${channelId}/3` : '';
	const isClanDetailPage = /^\/clans\/[^/]+/.test(location.pathname);

	return (
		<div
			className={`lg:hidden fixed right-3 sm:right-6 z-[60] flex flex-col items-end font-sans ${
				isClanDetailPage ? 'bottom-[84px]' : 'bottom-4 sm:bottom-6'
			}`}
			data-testid="talk-to-us-widget"
		>
			{isOpen && (
				<section
					role="dialog"
					aria-label={t('talkToUs.panelAriaLabel')}
					data-testid="talk-to-us-panel"
					className={`mb-3 w-[calc(100vw-24px)] max-w-[370px] sm:w-[370px] h-[460px] sm:h-[520px] ${
						isClanDetailPage ? 'max-h-[calc(100vh-168px)]' : 'max-h-[calc(100vh-100px)] sm:max-h-[calc(100vh-116px)]'
					} bg-white text-slate-900 rounded-2xl shadow-[0_20px_50px_rgba(15,23,42,0.22)] border border-[#8960e0]/20 flex flex-col overflow-hidden`}
				>
					<div className="bg-gradient-to-r from-[#8960e0] to-[#6E4A9E] px-4 py-3.5 text-white flex items-center justify-between gap-3 flex-shrink-0">
						<div className="flex items-center gap-3 min-w-0">
							<div className="relative w-10 h-10 rounded-full bg-white/15 border border-white/25 flex items-center justify-center flex-shrink-0">
								<img src={mezonMarkOnDark} alt="Mezon" className="w-6 h-6 object-contain" />
								{isAuthenticated && status === 'ready' && (
									<span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#7a54c7]" />
								)}
							</div>
							<div className="min-w-0">
								<div className="font-semibold text-[15px] leading-tight truncate">{supportTitle}</div>
								<div className="text-[12px] text-white/85 truncate">{statusLabel}</div>
							</div>
						</div>
						<div className="flex items-center gap-1 flex-shrink-0">
							{isAuthenticated && openInMezonHref && (
								<a
									href={openInMezonHref}
									target="_blank"
									rel="noopener noreferrer"
									title={openInMezonLabel}
									aria-label={openInMezonLabel}
									className="w-8 h-8 rounded-full flex items-center justify-center text-white/85 hover:text-white hover:bg-white/15 transition-colors"
								>
									<ExternalLinkIcon />
								</a>
							)}
							<button
								type="button"
								onClick={() => setIsOpen(false)}
								aria-label={closeLabel}
								className="w-8 h-8 rounded-full flex items-center justify-center text-white/90 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
							>
								<CloseIcon className="w-4 h-4" />
							</button>
						</div>
					</div>

					{!isAuthenticated ? (
						<div className="flex-1 flex flex-col justify-between p-5 bg-[#f8f7fc]" data-testid="talk-to-us-guest-view">
							<div className="flex flex-col items-start gap-3">
								<div className="bg-white rounded-2xl rounded-tl-sm border border-[#8960e0]/15 px-4 py-3.5 shadow-sm">
									<p className="text-[14px] font-semibold text-slate-900 mb-1">{t('talkToUs.guest.greeting')}</p>
									<p className="text-[13px] leading-relaxed text-slate-600">{t('talkToUs.guest.description')}</p>
								</div>
								{sessionExpired && (
									<div className="w-full rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-[12px] text-amber-800">
										{t('talkToUs.guest.sessionExpired')}
									</div>
								)}
							</div>

							<div className="flex flex-col gap-2.5">
								{isAuthenticating ? (
									<>
										<div
											className="w-full rounded-xl bg-white border border-[#8960e0]/20 px-4 py-3.5 text-center shadow-sm"
											data-testid="talk-to-us-auth-waiting"
										>
											<div className="mx-auto mb-2 w-6 h-6 rounded-full border-2 border-[#8960e0]/30 border-t-[#8960e0] animate-spin" />
											<p className="text-[13px] font-medium text-slate-800">{t('talkToUs.guest.signingIn')}</p>
										</div>
										<div className="flex items-center gap-2">
											<button
												type="button"
												onClick={handleLoginClick}
												className="flex-1 py-2.5 px-3 rounded-xl bg-[#8960e0] hover:bg-[#744ad1] text-white font-semibold text-[13px] transition-colors cursor-pointer"
											>
												{t('talkToUs.guest.continue')}
											</button>
											<button
												type="button"
												onClick={closeAuthPopup}
												className="py-2.5 px-3.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-medium text-[13px] transition-colors cursor-pointer"
											>
												{t('talkToUs.guest.cancel')}
											</button>
										</div>
									</>
								) : (
									<button
										type="button"
										onClick={handleLoginClick}
										data-testid="talk-to-us-login-btn"
										className="w-full py-3 px-4 rounded-xl bg-[#8960e0] hover:bg-[#744ad1] active:scale-[0.99] text-white font-semibold text-[14px] shadow-[0_6px_18px_rgba(137,96,224,0.35)] transition-all flex items-center justify-center gap-2.5 cursor-pointer"
									>
										<img src={mezonMarkOnDark} alt="" className="w-5 h-5 object-contain" />
										<span>{t('talkToUs.guest.loginWithMezon')}</span>
									</button>
								)}
							</div>
						</div>
					) : (
						<>
							<div className="flex-1 overflow-y-auto px-4 py-3.5 bg-[#f8f7fc] flex flex-col gap-2.5" data-testid="talk-to-us-messages">
								{status === 'connecting' && messages.length === 0 && (
									<div className="flex-1 flex flex-col items-center justify-center gap-2.5 text-slate-500 text-[13px]">
										<div className="w-7 h-7 rounded-full border-2 border-[#8960e0]/30 border-t-[#8960e0] animate-spin" />
										<span>{t('talkToUs.status.connecting')}</span>
									</div>
								)}

								{status === 'error' && (
									<div className="m-auto w-full rounded-xl bg-white border border-rose-200 p-4 text-center shadow-sm">
										<p className="text-[13px] text-rose-700 mb-3">{errorMessage || t('talkToUs.errors.connectFailed')}</p>
										<button
											type="button"
											onClick={retry}
											data-testid="talk-to-us-retry-btn"
											className="px-4 py-1.5 rounded-lg bg-[#8960e0] hover:bg-[#744ad1] text-white text-[13px] font-semibold transition-colors cursor-pointer"
										>
											{t('talkToUs.chat.tryAgain')}
										</button>
									</div>
								)}

								{status === 'ready' && messages.length === 0 && (
									<div className="bg-white rounded-2xl rounded-tl-sm border border-[#8960e0]/15 px-4 py-3 shadow-sm max-w-[85%]">
										<p className="text-[13px] leading-relaxed text-slate-700">{t('talkToUs.chat.emptyGreeting')}</p>
									</div>
								)}

								{messages.map((msg) => (
									<div key={msg.id} className={`flex flex-col ${msg.isOwn ? 'items-end' : 'items-start'}`}>
										{!msg.isOwn && (
											<span className="text-[11px] font-medium text-slate-500 ml-1 mb-0.5">
												{msg.senderId === peerId || !msg.senderName ? supportTitle : msg.senderName}
											</span>
										)}
										<div
											className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-[13.5px] leading-relaxed whitespace-pre-wrap break-words shadow-xs ${
												msg.isOwn
													? 'bg-[#8960e0] text-white rounded-br-sm'
													: 'bg-white text-slate-800 border border-slate-200/80 rounded-bl-sm'
											} ${msg.pending ? 'opacity-75' : ''}`}
										>
											{msg.text || (msg.hasAttachment ? t('talkToUs.chat.attachment') : '')}
										</div>
										<span className="text-[10px] text-slate-400 mt-0.5 px-1">
											{msg.pending ? t('talkToUs.chat.sending') : formatQuickChatTime(msg.timestampSeconds)}
										</span>
									</div>
								))}

								{errorMessage && status === 'ready' && (
									<div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-1.5 text-[12px] text-rose-700">
										{errorMessage}
									</div>
								)}
								<div ref={messagesEndRef} />
							</div>

							<form onSubmit={handleFormSubmit} className="border-t border-slate-200 bg-white p-3 flex-shrink-0">
								<div className="flex items-end gap-2">
									<textarea
										ref={inputRef}
										rows={1}
										value={draft}
										onChange={(event) => setDraft(event.target.value)}
										onKeyDown={handleKeyDown}
										disabled={status !== 'ready'}
										placeholder={
											status === 'ready'
												? t('talkToUs.chat.inputPlaceholder')
												: status === 'error'
													? t('talkToUs.status.unableToConnect')
													: t('talkToUs.status.connecting')
										}
										aria-label={t('talkToUs.chat.inputAriaLabel')}
										data-testid="talk-to-us-input"
										className="flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[16px] sm:text-[13.5px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#8960e0] focus:bg-white max-h-[88px] disabled:opacity-60"
									/>
									<button
										type="submit"
										disabled={!draft.trim() || status !== 'ready' || isSending}
										onMouseDown={(event) => event.preventDefault()}
										aria-label={t('talkToUs.chat.sendAriaLabel')}
										data-testid="talk-to-us-send-btn"
										className="w-9 h-9 rounded-xl bg-[#8960e0] hover:bg-[#744ad1] disabled:bg-slate-300 text-white flex items-center justify-center transition-colors flex-shrink-0 cursor-pointer disabled:cursor-not-allowed"
									>
										<SendIcon />
									</button>
								</div>
							</form>
						</>
					)}
				</section>
			)}

			<button
				type="button"
				onClick={handleToggle}
				aria-expanded={isOpen}
				aria-label={isOpen ? closeLabel : launcherLabel}
				title={isOpen ? closeLabel : launcherLabel}
				data-testid="talk-to-us-launcher"
				className="relative flex items-center justify-center gap-2.5 w-[52px] h-[52px] p-0 sm:w-auto sm:h-auto sm:px-5 sm:py-3 rounded-full bg-[#8960e0] hover:bg-[#744ad1] active:scale-95 text-white font-semibold text-[14px] shadow-[0_10px_28px_rgba(137,96,224,0.42)] transition-all duration-200 cursor-pointer"
			>
				{isOpen ? <CloseIcon className="w-5 h-5" /> : <ChatBubbleIcon />}
				<span className="hidden sm:inline">{launcherLabel}</span>
				{!isOpen && unreadCount > 0 && (
					<span
						data-testid="talk-to-us-unread"
						className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1.5 rounded-full bg-rose-500 text-white text-[11px] font-bold flex items-center justify-center shadow"
					>
						{unreadCount > 9 ? '9+' : unreadCount}
					</span>
				)}
			</button>
		</div>
	);
});

const TalkToUsWidget = memo(({ peerId = SUPPORT_PEER_ID }: TalkToUsWidgetProps) => {
	const isMobileMenu = useIsMobileMenuViewport();
	const normalizedPeerId = (peerId || '').trim();

	if (!isMobileMenu || !normalizedPeerId) {
		return null;
	}

	return <TalkToUsPanel peerId={normalizedPeerId} />;
});

export default TalkToUsWidget;
