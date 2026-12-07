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

const DEFAULT_MAX_RECONNECT_ATTEMPTS = 10;
const DEFAULT_RECONNECT_INTERVAL = 1000; // 1s
const DEFAULT_MAX_RECONNECT_INTERVAL = 32000; // 32s (after 5 reconnect attempts)
const PING_TIMEOUT = 60000; // 60 seconds

interface UserNotificationConnection {
	userId: string;
	ws: WebSocket | null;
	wsActive: boolean;
	reconnectAttempts: number;
	reconnectInterval: number;
	currentChannelId: string | undefined;
	pingTimeout: NodeJS.Timeout | null;
	reconnectTimeout: ReturnType<typeof setTimeout> | null;
	previousAppId: number;
	activeNotifications: Map<string, Notification>;
	token: string;
	userStatus?: string;
}

export class MezonNotificationService {
	private maxReconnectAttempts = DEFAULT_MAX_RECONNECT_ATTEMPTS;
	private maxReconnectInterval = DEFAULT_MAX_RECONNECT_INTERVAL;

	// Track connections per user ID
	private userConnections: Map<string, UserNotificationConnection> = new Map();

	// Current active user for primary operations
	private currentActiveUserId: string | null = null;

	private userStatuses: Map<string, string> = new Map();

	private e2eeSenderPublicKeyResolver: ((senderId: string) => Promise<PublicKeyMaterial | undefined>) | null = null;

	private connectionGeneration = 0;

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
		const generation = this.connectionGeneration;
		const hasPermission = await this.checkNotificationPermission();

		if (generation !== this.connectionGeneration) {
			return;
		}

		if (!hasPermission) {
			return;
		}

		if (!token || !userId) {
			return;
		}

		// Check if user already has an active connection
		const existingConnection = this.userConnections.get(userId);
		if (existingConnection && existingConnection.wsActive) {
			return;
		}

		// Close existing connection if it exists but not active
		if (existingConnection) {
			this.closeUserConnection(userId);
		}

		const wsUrl = process.env.NX_CHAT_APP_NOTIFICATION_WS_URL;
		const ws = new WebSocket(`${wsUrl}/stream?token=${token}`);

		// Create new connection object
		const connection: UserNotificationConnection = {
			userId,
			ws,
			wsActive: false,
			reconnectAttempts: 0,
			reconnectInterval: DEFAULT_RECONNECT_INTERVAL,
			currentChannelId: undefined,
			pingTimeout: null,
			reconnectTimeout: null,
			previousAppId: 0,
			activeNotifications: new Map(),
			token
		};

		ws.onopen = (_event) => {
			connection.wsActive = true;
			this.restReconnectParam(connection);
			this.startPingMonitoring(connection);
		};

		ws.onmessage = async (data: MessageEvent<string>) => {
			try {
				const objMsg = safeJSONParse(data.data);
				if (objMsg === 'ping') {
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

					if (
						(msg?.channel_id && msg?.channel_id === connection.currentChannelId && isFocus) ||
						msg?.sender_id === this.currentActiveUserId
					) {
						return;
					}
					let msgContent = message;
					if (e2eemess === 'true') {
						const senderPublicKey =
							msg?.sender_id && msg.sender_id !== userId && this.e2eeSenderPublicKeyResolver
								? await this.e2eeSenderPublicKeyResolver(msg.sender_id)
								: undefined;
						msgContent = await MessageCrypt.mapE2EEcontent(message, userId, true, senderPublicKey, msg?.sender_id);
					}
					this.pushNotification(title, msgContent, image, link, msg, connection);
				}
			} catch (err) {
				// eslint-disable-next-line no-console
				console.log(err);
			}
		};

		ws.onerror = () => {
			connection.wsActive = false;
			this.reconnect(connection);
		};

		ws.onclose = () => {
			connection.wsActive = false;
		};

		// Store the connection
		this.userConnections.set(userId, connection);
		this.setCurrentActiveUserId(userId);
	};

	public disconnect = (userId: string) => {
		this.connectionGeneration++;
		this.closeUserConnection(userId);
		this.userConnections.delete(userId);
	};

	public disconnectAll = () => {
		this.connectionGeneration++;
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
		if (!('Notification' in window)) {
			console.warn('This browser does not support desktop notification');
			return;
		}

		switch (Notification.permission) {
			case NotificationPermissionStatus.GRANTED:
				return true;
			case NotificationPermissionStatus.DENIED:
				return false;
			case NotificationPermissionStatus.DEFAULT: {
				const permission = await Notification.requestPermission();
				return permission === NotificationPermissionStatus.GRANTED;
			}
			default:
				return false;
		}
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

				if (connection?.userId && this.currentActiveUserId !== connection.userId) {
					this.setCurrentActiveUserId(connection.userId);
				}

				setTimeout(() => {
					window.dispatchEvent(
						new CustomEvent('mezon:navigate', {
							detail: { url: path, msg: fromTopic ? enrichedMsg : null, userId: connection?.userId }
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

		connection.ws?.close(1000, 'WebSocketStore#close');
		if (connection.pingTimeout) {
			clearTimeout(connection.pingTimeout);
			connection.pingTimeout = null;
		}
		if (connection.reconnectTimeout) {
			clearTimeout(connection.reconnectTimeout);
			connection.reconnectTimeout = null;
		}

		// Close all active notifications for this user
		connection.activeNotifications.forEach((notification) => notification.close());
		connection.activeNotifications.clear();
	};

	public setCurrentChannelId = (channelId: string, userId?: string) => {
		const targetUserId = userId || this.currentActiveUserId;
		if (!targetUserId) return;

		const connection = this.userConnections.get(targetUserId);
		if (connection) {
			connection.currentChannelId = channelId;
		}
	};

	private reconnect = (connection: UserNotificationConnection) => {
		if (connection.reconnectAttempts < this.maxReconnectAttempts) {
			if (connection.reconnectTimeout) {
				clearTimeout(connection.reconnectTimeout);
			}
			connection.reconnectTimeout = setTimeout(() => {
				connection.reconnectTimeout = null;
				if (this.userConnections.get(connection.userId) !== connection) {
					return;
				}
				connection.reconnectAttempts++;
				this.connect(connection.token, connection.userId);
			}, connection.reconnectInterval);

			// Exponentially increase the interval for the next reconnection attempt
			if (connection.reconnectInterval < this.maxReconnectInterval) {
				connection.reconnectInterval = connection.reconnectInterval * 2;
			}
		}
	};

	private restReconnectParam = (connection: UserNotificationConnection) => {
		connection.reconnectAttempts = 0;
		connection.reconnectInterval = DEFAULT_RECONNECT_INTERVAL;
	};

	public startPingMonitoring = (connection: UserNotificationConnection) => {
		if (connection.pingTimeout) {
			clearTimeout(connection.pingTimeout);
		}
		connection.pingTimeout = setTimeout(() => {
			connection.wsActive = false;
			this.reconnect(connection);
		}, PING_TIMEOUT);
	};

	private handlePong = (connection: UserNotificationConnection) => {
		connection.ws?.send('pong');
	};
}

export const notificationService = MezonNotificationService.getInstance();
