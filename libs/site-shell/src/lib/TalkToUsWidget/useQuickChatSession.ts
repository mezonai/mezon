import {
	fetchHealthyEndpoint,
	fetchSessionRefresh,
	getSessionUserId,
	isAllowedHost,
	isAllowedWsUrl,
	isJwtExpired,
	isRefreshRefused,
	isSameSessionAccount,
	noteServerIssuedToken,
	persistSessionTokens,
	readStoredSession,
	resolveSessionWsUrl,
	withSessionRecoveryLock
} from '@mezon/transport';
import type { ApiSession, ChannelMessage } from 'mezon-js';
import { ChannelStreamMode, ChannelType, Client } from 'mezon-js';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
	QUICK_CHAT_AUTH_STORAGE_KEY,
	clearPersistedQuickChatSession,
	mergeQuickChatMessages,
	normalizeChannelMessage,
	readPersistedQuickChatSession,
	type QuickChatAuthState,
	type QuickChatMessage
} from './quickChatHelpers';

export type QuickChatStatus = 'idle' | 'unauthenticated' | 'connecting' | 'ready' | 'error';
export type QuickChatErrorCode = 'connectFailed' | 'sendFailed' | 'disconnected';

export interface UseQuickChatSessionOptions {
	enabled: boolean;
	isOpen: boolean;
	peerId: string;
}

export interface UseQuickChatSessionResult {
	status: QuickChatStatus;
	isAuthenticated: boolean;
	sessionExpired: boolean;
	channelId: string | null;
	messages: QuickChatMessage[];
	unreadCount: number;
	error: QuickChatErrorCode | null;
	isSending: boolean;
	sendMessage: (text: string) => Promise<boolean>;
	retry: () => void;
	clearUnread: () => void;
	refreshAuth: () => boolean;
}

const MESSAGE_HISTORY_LIMIT = 30;
const CHAT_MESSAGE_CODE_DELETE = 2;
const SOCKET_RETRY_DELAY_MS = 1100;

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

function getConnectionIdentity(isLoggedIn: boolean, userId: string | null, peerId: string): string {
	return `${isLoggedIn ? `user:${userId || ''}` : 'anonymous'}:${peerId}`;
}

function getGatewayConfig() {
	const host = (process.env.NX_CHAT_APP_API_GW_HOST || '').trim() || 'gw.mezon.ai';
	const port = (process.env.NX_CHAT_APP_API_GW_PORT || '').trim() || '443';
	const useSSL = (process.env.NX_CHAT_APP_API_SECURE || '').trim().toLowerCase() !== 'false';
	const serverKey = (process.env.NX_CHAT_APP_API_KEY || '').trim() || 'defaultkey';
	const basePath = `${useSSL ? 'https://' : 'http://'}${host}:${port}`;
	return { host, port, useSSL, serverKey, basePath };
}

function resolveRefreshApiUrl(session: ApiSession, fallbackBasePath: string): string {
	const candidate = session.api_url?.trim();
	if (candidate) {
		try {
			const parsed = new URL(candidate);
			if (isAllowedHost(parsed.hostname)) {
				return candidate;
			}
		} catch {
			return fallbackBasePath;
		}
	}
	return fallbackBasePath;
}

async function refreshSessionIfNeeded(
	session: ApiSession,
	forceRefresh: boolean
): Promise<{ session: ApiSession; refreshed: boolean; refused: boolean }> {
	const token = session.token?.trim() || '';
	const needsRefresh = forceRefresh || (Boolean(token) && isJwtExpired(token)) || (!token && !session.session_id?.trim());
	if (!needsRefresh) {
		return { session, refreshed: false, refused: false };
	}

	const refreshToken = session.refresh_token?.trim();
	if (!refreshToken) {
		return { session, refreshed: false, refused: true };
	}

	return withSessionRecoveryLock(async () => {
		const latestStored = readStoredSession();
		const active = isSameSessionAccount(latestStored, session) ? { ...session, ...latestStored } : session;
		if (!forceRefresh && active.token && !isJwtExpired(active.token)) {
			return { session: active, refreshed: true, refused: false };
		}

		const latestRefreshToken = active.refresh_token?.trim();
		if (!latestRefreshToken) {
			return { session: active, refreshed: false, refused: true };
		}

		const cfg = getGatewayConfig();
		const apiUrl = resolveRefreshApiUrl(active, cfg.basePath);
		const { status, tokens } = await fetchSessionRefresh(apiUrl, cfg.serverKey, latestRefreshToken, Boolean(active.is_remember));
		if (tokens) {
			const nextSession: ApiSession = { ...active, ...tokens };
			if (typeof noteServerIssuedToken === 'function') {
				noteServerIssuedToken(tokens.token);
			}
			if (isSameSessionAccount(readStoredSession(), active)) {
				persistSessionTokens(nextSession);
			}
			return { session: nextSession, refreshed: true, refused: false };
		}

		return { session: active, refreshed: false, refused: isRefreshRefused(status) };
	});
}

async function resolveHealthySession(session: ApiSession): Promise<{ session: ApiSession; rejected: boolean }> {
	const cfg = getGatewayConfig();
	const credential = session.token?.trim() || session.session_id?.trim();
	if (!credential) {
		return { session, rejected: true };
	}

	const { status, payload } = await fetchHealthyEndpoint(cfg.basePath, credential);
	if (!payload) {
		return { session, rejected: status === 401 || status === 403 };
	}

	const answeredWs = (payload.ws_url || '').trim();
	const nextWsUrl = answeredWs && isAllowedWsUrl(answeredWs) ? answeredWs : session.ws_url;
	const latestStored = readStoredSession();
	const baseSession = isSameSessionAccount(latestStored, session) ? { ...session, ...latestStored } : session;
	const nextSession: ApiSession = {
		...baseSession,
		ws_url: nextWsUrl,
		api_url: (payload.api_url || '').trim() || baseSession.api_url,
		session_id: (payload.session_id || '').trim() || baseSession.session_id
	};
	if (isSameSessionAccount(latestStored, session)) {
		persistSessionTokens(nextSession);
	}
	return { session: nextSession, rejected: false };
}

export function useQuickChatSession({ enabled, isOpen, peerId }: UseQuickChatSessionOptions): UseQuickChatSessionResult {
	const [authState, setAuthState] = useState<QuickChatAuthState>(() => readPersistedQuickChatSession());
	const [status, setStatus] = useState<QuickChatStatus>(() => (readPersistedQuickChatSession().isLoggedIn ? 'idle' : 'unauthenticated'));
	const [sessionExpired, setSessionExpired] = useState(false);
	const [channelId, setChannelId] = useState<string | null>(null);
	const [messages, setMessages] = useState<QuickChatMessage[]>([]);
	const [unreadCount, setUnreadCount] = useState(0);
	const [error, setError] = useState<QuickChatErrorCode | null>(null);
	const [isSending, setIsSending] = useState(false);
	const [connectAttempt, setConnectAttempt] = useState(0);

	const clientRef = useRef<Client | null>(null);
	const sessionRef = useRef<ApiSession | null>(null);
	const channelIdRef = useRef<string | null>(null);
	const authStateRef = useRef<QuickChatAuthState>(authState);
	const userIdRef = useRef<string | null>(authState.userId);
	const isOpenRef = useRef(isOpen);
	const connectionIdentityKey = getConnectionIdentity(authState.isLoggedIn, authState.userId, peerId);
	const sessionScopeRef = useRef({ key: connectionIdentityKey, generation: 0 });

	authStateRef.current = authState;
	isOpenRef.current = isOpen;

	const disconnectClient = useCallback(() => {
		const client = clientRef.current;
		clientRef.current = null;
		channelIdRef.current = null;
		sessionRef.current = null;
		if (client) {
			client.onchannelmessage = () => undefined;
			client.ondisconnect = () => undefined;
			client.onrefreshsession = () => undefined;
			client.disconnect(false);
		}
	}, []);

	const resetSession = useCallback(
		(nextStatus: QuickChatStatus, nextIdentityKey: string) => {
			sessionScopeRef.current = {
				key: nextIdentityKey,
				generation: sessionScopeRef.current.generation + 1
			};
			disconnectClient();
			setChannelId(null);
			setMessages([]);
			setUnreadCount(0);
			setError(null);
			setIsSending(false);
			setStatus(nextStatus);
		},
		[disconnectClient]
	);

	const expireSession = useCallback(() => {
		clearPersistedQuickChatSession();
		userIdRef.current = null;
		setAuthState({ isLoggedIn: false, session: null, userId: null });
		setSessionExpired(true);
		resetSession('unauthenticated', getConnectionIdentity(false, null, peerId));
	}, [peerId, resetSession]);

	const syncAuthFromStorage = useCallback((): boolean => {
		const next = readPersistedQuickChatSession();
		const nextIdentityKey = getConnectionIdentity(next.isLoggedIn, next.userId, peerId);
		const identityChanged = sessionScopeRef.current.key !== nextIdentityKey;
		setAuthState((prev) => {
			if (
				prev.isLoggedIn === next.isLoggedIn &&
				prev.userId === next.userId &&
				prev.session?.token === next.session?.token &&
				prev.session?.session_id === next.session?.session_id
			) {
				return prev;
			}
			return next;
		});
		userIdRef.current = next.userId;
		if (identityChanged) {
			resetSession(next.isLoggedIn ? 'idle' : 'unauthenticated', nextIdentityKey);
		}
		if (!next.isLoggedIn) {
			if (!identityChanged) {
				setStatus('unauthenticated');
			}
			return false;
		}
		setSessionExpired(false);
		if (!identityChanged) {
			setStatus((prev) => (prev === 'unauthenticated' ? 'idle' : prev));
		}
		return true;
	}, [peerId, resetSession]);

	useEffect(() => {
		if (!enabled) {
			disconnectClient();
			return;
		}
		syncAuthFromStorage();
		const handleStorage = (event: StorageEvent) => {
			if (event.key === null || event.key === QUICK_CHAT_AUTH_STORAGE_KEY) {
				syncAuthFromStorage();
			}
		};
		const handleFocusOrVisibility = () => {
			if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
			syncAuthFromStorage();
		};
		window.addEventListener('storage', handleStorage);
		window.addEventListener('focus', handleFocusOrVisibility);
		if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
			document.addEventListener('visibilitychange', handleFocusOrVisibility);
		}
		return () => {
			window.removeEventListener('storage', handleStorage);
			window.removeEventListener('focus', handleFocusOrVisibility);
			if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
				document.removeEventListener('visibilitychange', handleFocusOrVisibility);
			}
		};
	}, [enabled, syncAuthFromStorage, disconnectClient]);

	useEffect(() => {
		if (isOpen) {
			setUnreadCount(0);
		}
	}, [isOpen]);

	const authSessionKey = authState.isLoggedIn
		? `${authState.userId || ''}:${authState.session?.session_id || ''}:${Boolean(authState.session?.token)}`
		: '';

	useEffect(() => {
		if (sessionScopeRef.current.key === connectionIdentityKey) {
			return;
		}
		resetSession(authState.isLoggedIn ? 'idle' : 'unauthenticated', connectionIdentityKey);
	}, [authState.isLoggedIn, connectionIdentityKey, resetSession]);

	useEffect(() => {
		if (!enabled || !peerId) {
			disconnectClient();
			return;
		}
		const currentAuth = authStateRef.current;
		if (!authSessionKey || !currentAuth.isLoggedIn || !currentAuth.session) {
			setStatus('unauthenticated');
			return;
		}
		if (!isOpen) {
			setStatus((prev) => (prev === 'connecting' ? 'idle' : prev));
			return;
		}
		if (clientRef.current?.isOpen() && channelIdRef.current) {
			return;
		}

		let cancelled = false;
		let finished = false;
		let aborted = false;
		const generation = sessionScopeRef.current.generation;
		const isStale = () => cancelled || sessionScopeRef.current.generation !== generation;
		const cfg = getGatewayConfig();
		const client = new Client(cfg.serverKey, cfg.host, cfg.port, cfg.useSSL);

		const abortClient = () => {
			if (aborted) return;
			aborted = true;
			client.onchannelmessage = () => undefined;
			client.ondisconnect = () => undefined;
			client.onrefreshsession = () => undefined;
			if (clientRef.current === client) {
				clientRef.current = null;
				channelIdRef.current = null;
				sessionRef.current = null;
			}
			client.disconnect(false);
		};

		const bootstrap = async () => {
			setStatus('connecting');
			setError(null);

			const persisted = readPersistedQuickChatSession();
			if (getConnectionIdentity(persisted.isLoggedIn, persisted.userId, peerId) !== connectionIdentityKey) {
				syncAuthFromStorage();
				return;
			}
			let activeSession = persisted.session || authStateRef.current.session;
			if (!activeSession) {
				if (!isStale()) {
					setStatus('unauthenticated');
				}
				return;
			}

			const initialRefresh = await refreshSessionIfNeeded(activeSession, false);
			if (isStale()) return;
			if (initialRefresh.refused) {
				expireSession();
				return;
			}
			activeSession = initialRefresh.session;

			if (!activeSession.ws_url || !isAllowedWsUrl(activeSession.ws_url)) {
				const healthy = await resolveHealthySession(activeSession);
				if (isStale()) return;
				if (!healthy.rejected) {
					activeSession = healthy.session;
				}
			}

			const persistRefreshedSessionId = (nextSidRaw?: string, refreshedSession?: ApiSession) => {
				const nextSid = nextSidRaw?.trim();
				const baseSession = sessionRef.current || activeSession;
				if (!nextSid || !baseSession || baseSession.session_id === nextSid) {
					return;
				}
				const latestStored = readStoredSession();
				const mergedBase = isSameSessionAccount(latestStored, baseSession) ? { ...baseSession, ...latestStored } : baseSession;
				const candidateToken = refreshedSession?.token?.trim();
				const adoptToken = Boolean(candidateToken && !isJwtExpired(candidateToken) && isJwtExpired(mergedBase.token || ''));
				const incomingToken = adoptToken ? candidateToken : undefined;
				const candidateRt = refreshedSession?.refresh_token?.trim();
				const incomingRefreshToken =
					candidateRt && (adoptToken || !mergedBase.refresh_token?.trim()) && !isJwtExpired(candidateRt) ? candidateRt : undefined;
				const updated: ApiSession = {
					...mergedBase,
					...(incomingToken ? { token: incomingToken } : {}),
					...(incomingRefreshToken ? { refresh_token: incomingRefreshToken } : {}),
					session_id: nextSid
				};
				activeSession = updated;
				if (sessionRef.current) {
					sessionRef.current = updated;
				}
				if (isSameSessionAccount(latestStored, baseSession)) {
					persistSessionTokens(updated);
				}
			};

			client.onrefreshsession = (refreshed: ApiSession) => {
				if (isStale()) return;
				persistRefreshedSessionId(refreshed?.session_id, refreshed);
			};

			const openSessionAndConversation = async (
				candidate: ApiSession,
				useToken = false
			): Promise<{ channelId: string; historyMessages: ChannelMessage[] }> => {
				const credential = useToken
					? candidate.token?.trim() || candidate.session_id?.trim() || ''
					: candidate.session_id?.trim() || candidate.token?.trim() || '';
				if (!credential) {
					throw new Error('Missing session credential');
				}
				const wsUrl = resolveSessionWsUrl(candidate);

				let rejectOnDisconnect: ((err: Error) => void) | null = null;
				let droppedDuringBootstrap = false;
				const disconnectGuard = new Promise<never>((_, reject) => {
					rejectOnDisconnect = reject;
				});
				disconnectGuard.catch(() => undefined);

				client.ondisconnect = () => {
					droppedDuringBootstrap = true;
					rejectOnDisconnect?.(new Error('Socket disconnected during bootstrap'));
				};

				const raceWithDisconnect = async <T>(work: Promise<T>): Promise<T> => {
					work.catch(() => undefined);
					if (droppedDuringBootstrap || !client.isOpen()) {
						throw new Error('Socket disconnected during bootstrap');
					}
					return Promise.race([work, disconnectGuard]);
				};

				try {
					await client.connect(credential, wsUrl, true);
					if (isStale()) {
						throw new Error('Cancelled');
					}
					if (droppedDuringBootstrap || !client.isOpen()) {
						throw new Error('Socket disconnected after handshake');
					}

					const dmChannel = await raceWithDisconnect(
						client.createChannelDesc(candidate, {
							clan_id: '0',
							type: ChannelType.CHANNEL_TYPE_DM,
							channel_private: 1,
							user_ids: [peerId]
						})
					);
					if (isStale()) {
						throw new Error('Cancelled');
					}

					const resolvedChannelId = dmChannel?.channel_id;
					if (!resolvedChannelId) {
						throw new Error('Unable to open support conversation.');
					}

					await raceWithDisconnect(client.joinChat(candidate, '0', resolvedChannelId, ChannelType.CHANNEL_TYPE_DM, false));
					if (isStale()) {
						throw new Error('Cancelled');
					}

					const history = await raceWithDisconnect(
						client.listChannelMessages(candidate, '0', resolvedChannelId, undefined, undefined, MESSAGE_HISTORY_LIMIT)
					);
					if (isStale()) {
						throw new Error('Cancelled');
					}
					if (droppedDuringBootstrap || !client.isOpen()) {
						throw new Error('Socket disconnected during bootstrap');
					}

					return {
						channelId: resolvedChannelId,
						historyMessages: history?.messages || []
					};
				} catch (err) {
					client.ondisconnect = () => undefined;
					client.disconnect(false);
					throw err;
				}
			};

			let opened: { channelId: string; historyMessages: ChannelMessage[] };
			try {
				opened = await openSessionAndConversation(activeSession, false);
			} catch {
				if (isStale()) return;
				await sleep(SOCKET_RETRY_DELAY_MS);
				if (isStale()) return;
				try {
					opened = await openSessionAndConversation(activeSession, false);
				} catch {
					if (isStale()) return;
					let hasForcedRefresh = false;
					const currentToken = activeSession.token?.trim() || '';
					const tokenFreshBeforeRecovery = Boolean(currentToken) && !isJwtExpired(currentToken);
					if (!tokenFreshBeforeRecovery) {
						const retryRefresh = await refreshSessionIfNeeded(activeSession, true);
						hasForcedRefresh = true;
						if (isStale()) return;
						if (retryRefresh.refused) {
							expireSession();
							return;
						}
						activeSession = retryRefresh.session;
						if (!retryRefresh.refreshed && (!activeSession.token?.trim() || isJwtExpired(activeSession.token))) {
							throw new Error('Unable to refresh session.');
						}
					}

					let healthy = await resolveHealthySession(activeSession);
					if (isStale()) return;
					if (healthy.rejected && !hasForcedRefresh) {
						const retryRefresh = await refreshSessionIfNeeded(activeSession, true);
						if (isStale()) return;
						if (retryRefresh.refused) {
							expireSession();
							return;
						}
						activeSession = retryRefresh.session;
						if (!retryRefresh.refreshed && (!activeSession.token?.trim() || isJwtExpired(activeSession.token))) {
							throw new Error('Unable to refresh session.');
						}
						healthy = await resolveHealthySession(activeSession);
						if (isStale()) return;
					}
					if (!healthy.rejected) {
						activeSession = healthy.session;
					}
					await sleep(SOCKET_RETRY_DELAY_MS);
					if (isStale()) return;
					opened = await openSessionAndConversation(activeSession, true);
				}
			}

			if (isStale()) {
				abortClient();
				return;
			}

			const currentUserId = getSessionUserId(activeSession) || authStateRef.current.userId;
			const resolvedChannelId = opened.channelId;
			userIdRef.current = currentUserId;
			sessionRef.current = activeSession;
			clientRef.current = client;
			channelIdRef.current = resolvedChannelId;
			setChannelId(resolvedChannelId);

			client.ondisconnect = () => {
				if (clientRef.current !== client) {
					return;
				}
				client.onchannelmessage = () => undefined;
				client.ondisconnect = () => undefined;
				clientRef.current = null;
				channelIdRef.current = null;
				sessionRef.current = null;
				if (!isOpenRef.current) {
					setStatus('idle');
					return;
				}
				setError('disconnected');
				setStatus('error');
			};

			client.onchannelmessage = (incoming: ChannelMessage) => {
				if (clientRef.current !== client || incoming.channel_id !== resolvedChannelId) {
					return;
				}
				if (incoming.code === CHAT_MESSAGE_CODE_DELETE) {
					const deletedId = String(incoming.message_id || incoming.id || '');
					if (deletedId) {
						setMessages((prev) => prev.filter((item) => item.id !== deletedId));
					}
					return;
				}
				const normalized = normalizeChannelMessage(incoming, userIdRef.current);
				if (!normalized) return;

				setMessages((prev) => {
					const withoutMatchingTemp = prev.filter(
						(item) => !(item.pending && item.isOwn && normalized.isOwn && item.text === normalized.text)
					);
					return mergeQuickChatMessages(withoutMatchingTemp, [normalized]);
				});
				if (!isOpenRef.current && !normalized.isOwn) {
					setUnreadCount((count) => count + 1);
				}
			};

			const normalizedHistory = opened.historyMessages
				.map((item) => normalizeChannelMessage(item, currentUserId))
				.filter((item): item is QuickChatMessage => item !== null);
			setMessages(mergeQuickChatMessages([], normalizedHistory));
			setSessionExpired(false);
			finished = true;
			setStatus('ready');
		};

		bootstrap().catch(() => {
			if (isStale()) return;
			abortClient();
			setError('connectFailed');
			setStatus('error');
		});

		return () => {
			cancelled = true;
			if (!finished) {
				abortClient();
			}
		};
	}, [enabled, isOpen, peerId, authSessionKey, connectionIdentityKey, connectAttempt, disconnectClient, expireSession, syncAuthFromStorage]);

	useEffect(() => {
		if (!enabled || !isOpen || status !== 'error' || error !== 'disconnected' || typeof window === 'undefined') {
			return;
		}
		const handleOnline = () => {
			setConnectAttempt((n) => n + 1);
		};
		window.addEventListener('online', handleOnline);
		return () => {
			window.removeEventListener('online', handleOnline);
		};
	}, [enabled, isOpen, status, error]);

	useEffect(() => {
		return () => {
			disconnectClient();
		};
	}, [disconnectClient]);

	const sendMessage = useCallback(
		async (rawText: string): Promise<boolean> => {
			const trimmed = rawText.trim();
			if (!trimmed) {
				return false;
			}
			const persistedAuth = readPersistedQuickChatSession();
			if (getConnectionIdentity(persistedAuth.isLoggedIn, persistedAuth.userId, peerId) !== sessionScopeRef.current.key) {
				syncAuthFromStorage();
				return false;
			}
			const client = clientRef.current;
			const activeSession = sessionRef.current;
			const activeChannelId = channelIdRef.current;
			if (!client || !activeSession || !activeChannelId || !client.isOpen()) {
				disconnectClient();
				setError('disconnected');
				setStatus('error');
				return false;
			}

			const tempId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
			const nowSeconds = Math.floor(Date.now() / 1000);
			const generation = sessionScopeRef.current.generation;
			const optimistic: QuickChatMessage = {
				id: tempId,
				senderId: userIdRef.current || '',
				senderName: '',
				text: trimmed,
				timestampSeconds: nowSeconds,
				isOwn: true,
				pending: true
			};

			setMessages((prev) => mergeQuickChatMessages(prev, [optimistic]));
			setIsSending(true);
			setError(null);

			try {
				const ack = await client.writeChatMessage(
					activeSession,
					'0',
					activeChannelId,
					ChannelStreamMode.STREAM_MODE_DM,
					false,
					{ t: trimmed },
					[],
					[],
					[],
					false,
					false,
					'',
					0
				);
				if (sessionScopeRef.current.generation !== generation) {
					return false;
				}
				const ackId = String(ack?.message_id || '').trim();
				setMessages((prev) => {
					const filtered = prev.filter((item) => item.id !== tempId);
					if (!ackId) {
						return mergeQuickChatMessages(filtered, [{ ...optimistic, pending: false }]);
					}
					return mergeQuickChatMessages(filtered, [
						{
							...optimistic,
							id: ackId,
							pending: false
						}
					]);
				});
				return true;
			} catch {
				if (sessionScopeRef.current.generation !== generation) {
					return false;
				}
				setMessages((prev) => prev.filter((item) => item.id !== tempId));
				setError('sendFailed');
				return false;
			} finally {
				if (sessionScopeRef.current.generation === generation) {
					setIsSending(false);
				}
			}
		},
		[disconnectClient, peerId, syncAuthFromStorage]
	);

	const retry = useCallback(() => {
		disconnectClient();
		setConnectAttempt((n) => n + 1);
	}, [disconnectClient]);

	const clearUnread = useCallback(() => {
		setUnreadCount(0);
	}, []);

	return {
		status,
		isAuthenticated: authState.isLoggedIn && !sessionExpired,
		sessionExpired,
		channelId,
		messages,
		unreadCount,
		error,
		isSending,
		sendMessage,
		retry,
		clearUnread,
		refreshAuth: syncAuthFromStorage
	};
}
