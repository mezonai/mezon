import { probeNetworkReachability, RECONNECT_NETWORK_PROBE_TIMEOUT_MS, useMezon } from '@mezon/transport';
import type { ApiSession, TopicInMessageEvent } from 'mezon-js';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import type { Persistor } from 'redux-persist';
import { authActions } from './auth/auth.slice';
import { useAppDispatch } from './store';
import { topicsActions } from './topicDiscussion/topicDiscussions.slice';

const PERSIST_AUTH_KEY = 'persist:auth';
const MAX_RETRIES_NETWORK = 4;

function readPersistedSession(): ApiSession | null {
	try {
		const raw = localStorage.getItem(PERSIST_AUTH_KEY);
		if (!raw) return null;
		const outer = JSON.parse(raw);
		if (!outer?.session) return null;
		const parsed = JSON.parse(outer.session);
		return parsed && typeof parsed === 'object' ? (parsed as ApiSession) : null;
	} catch {
		return null;
	}
}

function waitForPersistorBootstrap(persistor: Persistor): Promise<void> {
	return new Promise((resolve) => {
		if (persistor.getState().bootstrapped) {
			resolve();
			return;
		}
		const unsub = persistor.subscribe(() => {
			if (persistor.getState().bootstrapped) {
				unsub();
				resolve();
			}
		});
	});
}

type Props = {
	children: ReactNode;
	persistor: Persistor;
	fallback?: ReactNode;
};
export function BootstrapGate({ children, persistor, fallback }: Props) {
	const { sessionRef, createClient, connectSocket, askHealthyEndpoint } = useMezon();
	const dispatch = useAppDispatch();
	const [ready, setReady] = useState(false);
	const [checkConnect, setCheckConnect] = useState(false);
	const [retryCount, setRetryCount] = useState(0);

	useEffect(() => {
		const INITIAL_DELAY = 1000;

		const delay = (ms: number) => new Promise((res) => setTimeout(res, ms));

		const init = async () => {
			const client = await createClient();

			if (!client) {
				setReady(true);
				return;
			}

			const persistedSession = readPersistedSession();
			const hasSessionId = !!persistedSession?.session_id?.trim();

			if (!hasSessionId) {
				dispatch(authActions.logOut({ skipServerRevoke: true }));
				setReady(true);
				return;
			}
			client.ontopicinmessage = (event: TopicInMessageEvent) => {
				dispatch(topicsActions.addTopicMeta(event));
			};

			let shouldLogout = false;

			await Promise.all([
				(async () => {
					sessionRef.current = persistedSession as ApiSession;
					// Retry call connect socket if it fail with MAX_RETRIES time
					for (let i = 0; i <= MAX_RETRIES_NETWORK; i++) {
						setRetryCount(i);

						if (i > 0) {
							const reachable = await probeNetworkReachability({
								timeoutMs: RECONNECT_NETWORK_PROBE_TIMEOUT_MS
							});
							if (!reachable) {
								console.error(`Network probe failed before bootstrap retry ${i}`);
								if (i === MAX_RETRIES_NETWORK) {
									setCheckConnect(true);
									break;
								}
								const baseDelay = INITIAL_DELAY * Math.pow(2, i);
								await delay(baseDelay + Math.random() * 500);
								continue;
							}
						}

						try {
							await connectSocket();
							break;
						} catch (error) {
							try {
								await connectSocket({ useToken: true });
							} catch (errorToken) {
								// Ask the gateway, the only party that can tell a dead node from a dead
								// session: a different node or a renewed session is worth retrying right
								// away, a refusal means the session is gone, and anything else (including a
								// pinned server the user chose, which is never moved) lets them into the app
								// with a socket the reconnect wave keeps retrying — staying on this screen
								// would hide Settings → Server, the one way out.
								console.error('ERROR_CONNECT (socket)', errorToken);
								const verdict = await askHealthyEndpoint({ force: true });
								if (verdict === 'changed' || verdict === 'renewed') {
									continue;
								}
								if (verdict === 'rejected') {
									shouldLogout = true;
								} else if (verdict === 'unreachable') {
									setCheckConnect(true);
								}
							}
							console.error('ERROR_CONNECT', error);
							break;
						}
					}
				})(),

				waitForPersistorBootstrap(persistor)
			]);

			if (!hasSessionId || shouldLogout) {
				dispatch(authActions.logOut({ skipServerRevoke: true }));
			}

			setReady(true);
		};
		init();

		// const handleHealthCheck = async (event: Event) => {
		// 	const customEvent = event as CustomEvent;

		// 	console.log('CHECK_HEALTHY:', customEvent.detail);

		// 	const { requestId, fastRate, totalRequests, slowCount } = customEvent.detail;

		// 	try {
		// 		const response = await fetch('https://dev-mezon.nccsoft.vn:8088/v2/healthy/endpoint', {
		// 			method: 'GET',
		// 			headers: {
		// 				Authorization: `Bearer ${sessionRef.current?.session_id}`
		// 			}
		// 		}).then(async (response) => {
		// 			const payload = await response.json();
		// 			console.warn('BETTER_SERVER:', payload);
		// 			if (payload?.ws_url && payload?.ws_url !== sessionRef.current?.ws_url) {
		// 				console.warn('SWITCH TO SERVER:', payload?.ws_url);
		// 			}

		// 			return payload;
		// 		});
		// 	} catch (error) {
		// 		console.error('CHECK_HEALTHY: ', error);
		// 	}
		// };

		// window.addEventListener('CHECK_HEALTHY', handleHealthCheck);

		// return () => {
		// 	window.removeEventListener('CHECK_HEALTHY', handleHealthCheck);
		// };
	}, []);
	if (checkConnect) {
		return <NetworkErrorScreen />;
	}

	if (ready) {
		return <>{children}</>;
	}

	if (fallback !== undefined) {
		return (
			<>
				{fallback}
				{retryCount > 0 && retryCount <= MAX_RETRIES_NETWORK && (
					<div className="fixed inset-x-0 bottom-[max(24px,calc(50%-96px))] z-[10000] flex justify-center px-4 pointer-events-none">
						<RetryStatusBanner retryCount={retryCount} />
					</div>
				)}
			</>
		);
	}
	return <ConnectingScreen retryCount={retryCount} />;
}

const useRetryCountdown = (retryCount: number): number => {
	const retryDelay = Math.round(2 ** retryCount);
	const [remainingTime, setRemainingTime] = useState(0);

	useEffect(() => {
		if (retryCount === 0) {
			setRemainingTime(0);
			return;
		}

		setRemainingTime(retryDelay);

		const interval = setInterval(() => {
			setRemainingTime((prev) => {
				if (prev === 0) {
					clearInterval(interval);
					return 0;
				}
				return prev - 1;
			});
		}, 1000);

		return () => clearInterval(interval);
	}, [retryCount, retryDelay]);

	return remainingTime;
};

const RetryStatusBanner = ({ retryCount }: { retryCount: number }) => {
	const remainingTime = useRetryCountdown(retryCount);
	if (retryCount <= 0 || retryCount > MAX_RETRIES_NETWORK) {
		return null;
	}

	return (
		<p
			role="status"
			aria-live="polite"
			className="flex items-center gap-2 rounded-xl border border-black/10 bg-black/[0.04] px-4 py-3 text-sm text-neutral-700 backdrop-blur-md dark:border-white/10 dark:bg-white/5 dark:text-gray-300"
		>
			<span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
			<span>
				Connection lost — retrying attempt <span className="font-semibold text-neutral-950 dark:text-white">{retryCount}</span> in{' '}
				<span className="font-mono text-indigo-600 dark:text-blue-400">{remainingTime}s</span>
			</span>
		</p>
	);
};

const ConnectingScreen = ({ retryCount }: { retryCount: number }) => {
	return (
		<div className="fixed z-[10000] bg-black w-screen text-theme-primary h-screen flex items-center justify-center">
			<div className="flex min-h-[160px] flex-col items-center justify-center">
				<div className="mb-4 h-8 w-8 animate-spin rounded-full border-4 border-blue-500 border-t-transparent" />

				<h3 className="text-lg font-semibold text-center">Establishing a connection...</h3>

				{retryCount > 0 && retryCount <= MAX_RETRIES_NETWORK && (
					<div className="mt-4">
						<RetryStatusBanner retryCount={retryCount} />
					</div>
				)}
			</div>
		</div>
	);
};

const NetworkErrorScreen = () => {
	return (
		<div className=" fixed flex h-screen w-full text-white bg-black z-[10000] flex-col items-center justify-center gap-4 bg-background text-center">
			<div className="text-5xl">🌐</div>

			<h1 className="text-xl font-semibold">Lost Internet Connection</h1>

			<p className="max-w-sm text-sm text-muted-foreground">Please check your internet connection and try again.</p>
		</div>
	);
};
