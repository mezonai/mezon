import { probeNetworkReachability, RECONNECT_NETWORK_PROBE_TIMEOUT_MS, useMezon } from '@mezon/transport';
import type { ApiSession, TopicInMessageEvent } from 'mezon-js';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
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

function waitForPersistorBootstrap(persistor: Persistor, signal: AbortSignal): Promise<void> {
	return new Promise((resolve) => {
		if (persistor.getState().bootstrapped || signal.aborted) {
			resolve();
			return;
		}
		const finish = () => {
			unsub();
			signal.removeEventListener('abort', finish);
			resolve();
		};
		const unsub = persistor.subscribe(() => {
			if (persistor.getState().bootstrapped) {
				finish();
			}
		});
		signal.addEventListener('abort', finish, { once: true });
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
	const retryRef = useRef<() => void>(() => undefined);

	useEffect(() => {
		const INITIAL_DELAY = 1000;
		const controller = new AbortController();
		const { signal } = controller;
		let inFlight = false;
		let completed = false;

		const delay = (ms: number) =>
			new Promise<void>((resolve) => {
				const finish = () => {
					clearTimeout(timer);
					signal.removeEventListener('abort', finish);
					resolve();
				};
				const timer = setTimeout(finish, ms);
				signal.addEventListener('abort', finish, { once: true });
			});

		const init = async () => {
			if (signal.aborted || inFlight || completed) return;
			inFlight = true;
			setReady(false);
			setCheckConnect(false);
			setRetryCount(0);

			try {
				const client = await createClient();
				if (signal.aborted) return;

				if (!client) {
					completed = true;
					setReady(true);
					return;
				}

				const persistedSession = readPersistedSession();
				const hasSessionId = !!persistedSession?.session_id?.trim();

				if (!hasSessionId) {
					dispatch(authActions.logOut({ skipServerRevoke: true }));
					completed = true;
					setReady(true);
					return;
				}
				client.ontopicinmessage = (event: TopicInMessageEvent) => {
					dispatch(topicsActions.addTopicMeta(event));
				};

				let shouldLogout = false;
				let networkFailed = false;

				await Promise.all([
					(async () => {
						sessionRef.current = persistedSession as ApiSession;
						let backoff = false;
						for (let i = 0; i <= MAX_RETRIES_NETWORK && !signal.aborted; i++) {
							setRetryCount(i);

							if (i > 0) {
								if (backoff) {
									await delay(INITIAL_DELAY * 2 ** i + Math.random() * 500);
									if (signal.aborted) return;
								}
								const reachable = await probeNetworkReachability({
									timeoutMs: RECONNECT_NETWORK_PROBE_TIMEOUT_MS
								});
								if (signal.aborted) return;
								if (!reachable) {
									console.error(`Network probe failed before bootstrap retry ${i}`);
									if (i === MAX_RETRIES_NETWORK) {
										networkFailed = true;
										break;
									}
									backoff = true;
									continue;
								}
							}

							try {
								await connectSocket();
								break;
							} catch (error) {
								if (signal.aborted) return;
								try {
									await connectSocket({ useToken: true });
								} catch (errorToken) {
									if (signal.aborted) return;
									// Ask the gateway, the only party that can tell a dead node from a dead
									// session: a different node or a renewed session is worth retrying right
									// away, a refusal means the session is gone, and anything else (including a
									// pinned server the user chose, which is never moved) lets them into the app
									// with a socket the reconnect wave keeps retrying — staying on this screen
									// would hide Settings → Server, the one way out.
									console.error('ERROR_CONNECT (socket)', errorToken);
									const verdict = await askHealthyEndpoint({ force: true });
									if (signal.aborted) return;
									if (verdict === 'changed' || verdict === 'renewed') {
										backoff = false;
										continue;
									}
									if (verdict === 'rejected') {
										shouldLogout = true;
									} else if (verdict === 'unreachable') {
										if (i === MAX_RETRIES_NETWORK) {
											networkFailed = true;
											break;
										}
										backoff = true;
										continue;
									}
								}
								console.error('ERROR_CONNECT', error);
								break;
							}
						}
					})(),

					waitForPersistorBootstrap(persistor, signal)
				]);
				if (signal.aborted) return;

				if (!hasSessionId || shouldLogout) {
					dispatch(authActions.logOut({ skipServerRevoke: true }));
				}

				if (networkFailed) {
					setCheckConnect(true);
				} else {
					completed = true;
					setReady(true);
				}
			} catch (error) {
				if (!signal.aborted) {
					console.error('ERROR_BOOTSTRAP', error);
					setCheckConnect(true);
				}
			} finally {
				inFlight = false;
			}
		};
		const retry = () => void init();
		retryRef.current = retry;
		window.addEventListener('online', retry);
		retry();

		return () => {
			controller.abort();
			window.removeEventListener('online', retry);
			retryRef.current = () => undefined;
		};
	}, [askHealthyEndpoint, connectSocket, createClient, dispatch, persistor, sessionRef]);
	if (checkConnect) {
		return <NetworkErrorScreen onRetry={() => retryRef.current()} />;
	}

	if (ready) {
		return <>{children}</>;
	}

	if (fallback !== undefined) {
		return (
			<>
				{fallback}
				{retryCount > 0 && (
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
	if (retryCount <= 0) {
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

				{retryCount > 0 && (
					<div className="mt-4">
						<RetryStatusBanner retryCount={retryCount} />
					</div>
				)}
			</div>
		</div>
	);
};

const NetworkErrorScreen = ({ onRetry }: { onRetry: () => void }) => {
	return (
		<div className=" fixed flex h-screen w-full text-white bg-black z-[10000] flex-col items-center justify-center gap-4 bg-background text-center">
			<div className="text-5xl">
				<span role="img" aria-label="Network">
					🌐
				</span>
			</div>

			<h1 className="text-xl font-semibold">Lost Internet Connection</h1>

			<p className="max-w-sm text-sm text-muted-foreground">Please check your internet connection and try again.</p>
			<button type="button" className="rounded bg-blue-600 px-4 py-2 font-semibold hover:bg-blue-500" onClick={onRetry}>
				Retry
			</button>
		</div>
	);
};
