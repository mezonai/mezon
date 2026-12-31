import { WINDOW_EVENTS } from '@mezon/transport';
import { safeJSONParse } from 'mezon-js';
import type { PublicKeyMaterial } from '../e2ee';
import { MessageCrypt } from '../e2ee';
import { isBackgroundModeActive } from '../hooks/useBackgroundMode';
import { EUserStatus } from '../types';

export interface IMessageExtras {
	link: string; // link for navigating
	e2eemess: string;
	topicId: string;
	messageId?: string;
	channel?: string;
	topic?: string;
}

export interface NotificationData {
	id: number;
	appid: number;
	channel_id: string;
	message: string;
	title: string;
	priority: number;
	date: string;
	image: string;
	extras?: IMessageExtras;
	sender_id?: string;
}

export enum NotificationPermissionStatus {
	DEFAULT = 'default',
	DENIED = 'denied',
	GRANTED = 'granted'
}

const DEFAULT_RECONNECT_INTERVAL = 1000; // 1s
const MAX_RECONNECT_INTERVAL = 32000; // 32s
const PING_TIMEOUT = 60000; // 60 seconds
const AUTH_CHECK_TIMEOUT = 5000;
const NUMERIC_ID_REGEX = /"(channel_id|sender_id)"\s*:\s*([1-9]\d*)/g;

interface UserNotificationConnection {
	userId: string;
	ws: WebSocket | null;
	wsActive: boolean;
	reconnectInterval: number;
	reconnectTimer: NodeJS.Timeout | null;
	isDisconnected: boolean;
	authController: AbortController | null;
	pingTimeout: NodeJS.Timeout | null;
	previousAppId: number;
	activeNotifications: Map<string, Notification>;
	token: string;
	userStatus?: string;
}

export class MezonNotificationService {
	// Track connections per user ID
	private userConnections: Map<string, UserNotificationConnection> = new Map();

	// Current active user for primary operations
	private currentActiveUserId: string | null = null;

	private userStatuses: Map<string, string> = new Map();

	private e2eeSenderPublicKeyResolver: ((senderId: string) => Promise<PublicKeyMaterial | undefined>) | null = null;

	private onScreenResolver: ((channelId: string, topicId?: string) => boolean) | null = null;

	public static instance: MezonNotificationService;

	public static getInstance() {
		if (!MezonNotificationService.instance) {
			MezonNotificationService.instance = new MezonNotificationService();
		}
		return MezonNotificationService.instance;
	}

	public setCurrentActiveUserId = (userId: string) => {
		this.currentActiveUserId = userId;
	};

	public setE2eeSenderPublicKeyResolver = (resolver: ((senderId: string) => Promise<PublicKeyMaterial | undefined>) | null) => {
		this.e2eeSenderPublicKeyResolver = resolver;
	};

	public setOnScreenResolver = (resolver: ((channelId: string, topicId?: string) => boolean) | null) => {
		this.onScreenResolver = resolver;
	};

	public getCurrentActiveUserId = (): string | null => {
		return this.currentActiveUserId;
	};

	public setUserStatus = (userId: string, status: string) => {
		this.userStatuses.set(userId, status);
		const connection = this.userConnections.get(userId);
		if (connection) {
			connection.userStatus = status;
		}
	};

	public getUserStatus = (userId: string): string | undefined => {
		return this.userStatuses.get(userId);
	};

	private isUserInDNDMode = (userId: string): boolean => {
		const status = this.getUserStatus(userId);
		return status === EUserStatus.DO_NOT_DISTURB;
	};

	public connect = async (token: string, userId: string) => {
		if (!token || !userId) {
			return;
		}

		const existingConnection = this.userConnections.get(userId);
		// Preserve pending retries and avoid reconnecting with a token already rejected by Gotify.
		if (existingConnection?.token === token) {
			return;
		}

		if (existingConnection) {
			this.closeUserConnection(userId);
		}

		const connection: UserNotificationConnection = {
			userId,
			ws: null,
			wsActive: false,
			reconnectInterval: DEFAULT_RECONNECT_INTERVAL,
			reconnectTimer: null,
			isDisconnected: false,
			authController: null,
			pingTimeout: null,
			previousAppId: 0,
			activeNotifications: new Map(),
			token
		};

		// Register before awaiting permission so logout can invalidate this attempt too.
		this.userConnections.set(userId, connection);
		let hasPermission: boolean | undefined;
		try {
			hasPermission = await this.checkNotificationPermission();
		} catch {
			if (this.isCurrentConnection(connection)) this.disconnect(userId);
			return;
		}
		if (!this.isCurrentConnection(connection)) return;
		if (!hasPermission) {
			this.disconnect(userId);
			return;
		}

		this.setCurrentActiveUserId(userId);
		this.openConnection(connection);
	};

	private isCurrentConnection = (connection: UserNotificationConnection): boolean =>
		!connection.isDisconnected && this.userConnections.get(connection.userId) === connection;

	private openConnection = (connection: UserNotificationConnection) => {
		if (!this.isCurrentConnection(connection)) return;

		const wsUrl = process.env.NX_CHAT_APP_NOTIFICATION_WS_URL;
		let ws: WebSocket;
		try {
			ws = new WebSocket(`${wsUrl}/stream?token=${encodeURIComponent(connection.token)}`);
		} catch {
			this.reconnect(connection);
			return;
		}
		connection.ws = ws;
		const isCurrentSocket = () => this.isCurrentConnection(connection) && connection.ws === ws;

		ws.onopen = (_event) => {
			if (!isCurrentSocket()) return;
			connection.wsActive = true;
			this.startPingMonitoring(connection);
		};

		ws.onmessage = async (data: MessageEvent<string>) => {
			if (!isCurrentSocket()) return;
			try {
				const objMsg = data.data === 'ping' ? 'ping' : safeJSONParse(data.data.replace(NUMERIC_ID_REGEX, '"$1":"$2"'));
				if (objMsg === 'ping') {
					// Gotify can drop a newly opened socket before enrollment succeeds.
					connection.reconnectInterval = DEFAULT_RECONNECT_INTERVAL;
					this.handlePong(connection);
					this.startPingMonitoring(connection);
				} else {
					if (this.isUserInDNDMode(this.currentActiveUserId as string)) {
						return;
					}

					const isFocus = !isBackgroundModeActive();
					const msg = objMsg as NotificationData;
					const { title, message, image } = msg ?? {};

					const { link, e2eemess } = msg?.extras ?? {};

					const channelId = msg?.channel_id || msg?.extras?.channel;

					if ((isFocus && this.isOnScreen(channelId, msg?.extras?.topic)) || msg?.sender_id === this.currentActiveUserId) {
						return;
					}
					let msgContent = message;
					if (e2eemess === 'true') {
						const senderPublicKey =
							msg?.sender_id && msg.sender_id !== connection.userId && this.e2eeSenderPublicKeyResolver
								? await this.e2eeSenderPublicKeyResolver(msg.sender_id)
								: undefined;
						if (!isCurrentSocket()) return;
						msgContent = await MessageCrypt.mapE2EEcontent(message, connection.userId, true, senderPublicKey, msg?.sender_id);
					}
					if (!isCurrentSocket()) return;
					this.pushNotification(title, msgContent, image, link, msg, connection);
				}
			} catch (err) {
				// eslint-disable-next-line no-console
				console.log(err);
			}
		};

		ws.onerror = () => {
			if (!isCurrentSocket()) return;
			this.reconnect(connection);
		};

		ws.onclose = () => {
			if (!isCurrentSocket()) return;
			this.reconnect(connection);
		};
	};

	public disconnect = (userId: string) => {
		this.closeUserConnection(userId);
		this.userConnections.delete(userId);
	};

	public disconnectAll = () => {
		for (const [userId] of this.userConnections) {
			this.closeUserConnection(userId);
		}
		this.userConnections.clear();
		this.currentActiveUserId = null;
	};

	public getActiveConnections = (): string[] => {
		const activeUsers: string[] = [];
		for (const [userId, connection] of this.userConnections) {
			if (connection.wsActive) {
				activeUsers.push(userId);
			}
		}
		return activeUsers;
	};

	public isUserConnected = (userId: string): boolean => {
		const connection = this.userConnections.get(userId);
		return connection?.wsActive || false;
	};

	private async checkNotificationPermission() {
		// Connecting after login or reconnecting must never prompt for browser permission.
		return typeof window !== 'undefined' && 'Notification' in window && Notification.permission === NotificationPermissionStatus.GRANTED;
	}

	public pushNotification(
		title: string,
		message: string,
		image: string,
		link: string | undefined,
		msg?: NotificationData,
		connection?: UserNotificationConnection
	) {
		if (this.isUserInDNDMode(this.currentActiveUserId as string)) {
			return;
		}

		const hideContent = localStorage.getItem('hideNotificationContent') === 'true';
		const notificationBody = hideContent ? '' : message;

		// Web notification handling
		if (!('Notification' in window)) {
			console.warn('This browser does not support desktop notification');
			return;
		}

		const channelId = msg?.channel_id;
		const activeNotifications = connection?.activeNotifications || new Map();

		if (channelId && activeNotifications.has(channelId)) {
			const previousNotification = activeNotifications.get(channelId);
			previousNotification?.close();
		}

		const notification = new Notification(title, {
			body: notificationBody,
			icon: image ?? '',
			data: {
				link: link ?? '',
				userId: connection?.userId
			},
			tag: channelId
		});

		if (channelId && connection) {
			connection.activeNotifications.set(channelId, notification);
		}

		notification.onclick = (event) => {
			event.preventDefault();

			if (!link) {
				notification.close();
				return;
			}

			notification.close();
			if (channelId && connection) {
				connection.activeNotifications.delete(channelId);
			}

			window.focus();

			const existingWindow = window.open('', '_self');

			if (existingWindow) {
				existingWindow.focus();

				let notificationUrl: URL | null = null;
				try {
					notificationUrl = new URL(link);
				} catch (urlError) {
					console.error('Invalid notification URL:', link, urlError);
					return;
				}
				if (notificationUrl.protocol !== 'http:' && notificationUrl.protocol !== 'https:') {
					console.error('Blocked notification with unsafe protocol:', notificationUrl.protocol);
					return;
				}

				const path = notificationUrl.pathname;
				const extras = msg?.extras as unknown as Record<string, string | undefined>;
				let topicId: string | undefined | null = extras?.topicId ?? extras?.topic_id ?? extras?.topic;

				if (!topicId && msg?.extras?.link) {
					try {
						const linkUrl = new URL(msg.extras.link);
						topicId = linkUrl.searchParams.get('topicId') ?? linkUrl.searchParams.get('topic_id');
					} catch (linkUrlError) {
						console.error('Invalid extras link URL:', msg.extras.link, linkUrlError);
					}
				}

				const fromTopic = Boolean(topicId && topicId !== '0');
				const enrichedMsg = fromTopic && topicId ? { ...msg, extras: { ...msg?.extras, topicId } } : msg;

				const messageId = safeJSONParse(extras?.message ?? '{}')?.id;
				const params = new URLSearchParams();
				if (fromTopic && topicId) params.set('topicId', topicId);
				if (messageId && messageId !== '0') params.set('messageId', messageId);
				const search = params.toString();
				const url = search ? `${path}?${search}` : path;

				if (connection?.userId && this.currentActiveUserId !== connection.userId) {
					this.setCurrentActiveUserId(connection.userId);
				}

				setTimeout(() => {
					window.dispatchEvent(
						new CustomEvent(WINDOW_EVENTS.mezonNavigate, {
							detail: { url, msg: fromTopic ? enrichedMsg : null, userId: connection?.userId }
						})
					);
				}, 100);
			} else {
				try {
					const parsed = new URL(link);
					if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
						window.location.href = `${window.location.origin}${parsed.pathname}${parsed.search}${parsed.hash}`;
					}
				} catch {
					// ignore invalid URL
				}
			}
		};
	}

	public get isActive() {
		// Return true if any connection is active
		for (const [, connection] of this.userConnections) {
			if (connection.wsActive) {
				return true;
			}
		}
		return false;
	}

	public isActiveForUser = (userId: string): boolean => {
		const connection = this.userConnections.get(userId);
		return connection?.wsActive || false;
	};

	private closeUserConnection = (userId: string) => {
		const connection = this.userConnections.get(userId);
		if (!connection) return;

		connection.isDisconnected = true;
		if (connection.reconnectTimer !== null) {
			clearTimeout(connection.reconnectTimer);
			connection.reconnectTimer = null;
		}
		connection.authController?.abort();
		this.closeSocket(connection);

		// Close all active notifications for this user
		connection.activeNotifications.forEach((notification) => notification.close());
		connection.activeNotifications.clear();
	};

	private closeSocket = (connection: UserNotificationConnection) => {
		connection.wsActive = false;
		if (connection.pingTimeout) {
			clearTimeout(connection.pingTimeout);
			connection.pingTimeout = null;
		}

		const ws = connection.ws;
		connection.ws = null;
		if (ws) {
			// Closing intentionally must not schedule another retry from a late socket event.
			ws.onopen = null;
			ws.onmessage = null;
			ws.onerror = null;
			ws.onclose = null;
			ws.close(1000, 'WebSocketStore#close');
		}
	};

	private isOnScreen = (channelId?: string, topicId?: string): boolean => {
		if (!channelId) return false;
		const { pathname } = window.location;
		if (pathname.includes('/canvas/') || !pathname.split('/').includes(channelId)) return false;
		return Boolean(this.onScreenResolver?.(channelId, topicId));
	};

	private reconnect = (connection: UserNotificationConnection) => {
		if (!this.isCurrentConnection(connection) || connection.reconnectTimer !== null || connection.authController) return;
		const handshakeFailed = !connection.wsActive;
		this.closeSocket(connection);

		// Equal jitter keeps retries spread out, including once the backoff reaches its cap.
		const delay = connection.reconnectInterval * (0.5 + Math.random() * 0.5);
		connection.reconnectInterval = Math.min(connection.reconnectInterval * 2, MAX_RECONNECT_INTERVAL);
		connection.reconnectTimer = setTimeout(async () => {
			connection.reconnectTimer = null;
			if (!this.isCurrentConnection(connection)) return;
			if (handshakeFailed) {
				const rejected = await this.isTokenRejected(connection);
				if (!this.isCurrentConnection(connection)) return;
				if (rejected) {
					this.closeUserConnection(connection.userId);
					return;
				}
			}
			this.openConnection(connection);
		}, delay);
	};

	private isTokenRejected = async (connection: UserNotificationConnection): Promise<boolean> => {
		const controller = new AbortController();
		connection.authController = controller;
		const timeout = setTimeout(() => controller.abort(), AUTH_CHECK_TIMEOUT);
		try {
			// Browsers hide the HTTP status of a failed WebSocket handshake. Check the same
			// client token over HTTP; only a visible 401 proves it must no longer be retried.
			const url = new URL(`${process.env.NX_CHAT_APP_NOTIFICATION_WS_URL}/current/user`);
			if (url.protocol === 'wss:') url.protocol = 'https:';
			else if (url.protocol === 'ws:') url.protocol = 'http:';
			url.searchParams.set('token', connection.token);
			const response = await fetch(url.toString(), { signal: controller.signal, credentials: 'omit', cache: 'no-store' });
			return response.status === 401;
		} catch {
			// Network/CORS failures and timeouts do not establish that the token was revoked.
			return false;
		} finally {
			clearTimeout(timeout);
			connection.authController = null;
		}
	};

	public startPingMonitoring = (connection: UserNotificationConnection) => {
		if (!this.isCurrentConnection(connection)) return;
		if (connection.pingTimeout) {
			clearTimeout(connection.pingTimeout);
		}
		connection.pingTimeout = setTimeout(() => this.reconnect(connection), PING_TIMEOUT);
	};

	private handlePong = (connection: UserNotificationConnection) => {
		connection.ws?.send('pong');
	};
}

export const notificationService = MezonNotificationService.getInstance();
