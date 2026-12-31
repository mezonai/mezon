import * as mezonStore from '@mezon/store';
import { authActions, ensureAdminSession, isAdminSessionExpiredError, selectAllSession, useAppDispatch } from '@mezon/store';
import { sanitizePostLoginRedirect, savePostLoginRedirect } from '@mezon/utils';
import { useEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { PAUSE } from 'redux-persist';

type StoredSessionLike = {
	token?: string;
	refresh_token?: string;
	user_id?: string;
};

function readIdentityClaim(payload: Record<string, unknown>, rawPayload: string, claim: 'uid' | 'sub'): string | null {
	if (!(claim in payload)) return null;
	const val = payload[claim];
	if (typeof val === 'number') {
		if (val === 0 || !Number.isInteger(val)) return null;
		if (Number.isSafeInteger(val)) return String(val);
		const exactPayload = JSON.parse(
			rawPayload.replace(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g, (value) => (/^-?\d+$/.test(value) ? `"${value}"` : value))
		);
		const exact = exactPayload?.[claim];
		return typeof exact === 'string' && exact !== '0' ? exact : null;
	}
	if (typeof val === 'string') {
		const trimmed = val.trim();
		return trimmed && trimmed !== '0' ? trimmed : null;
	}
	return null;
}

function readJwtUid(token?: string): string | null {
	const trimmed = token?.trim();
	if (!trimmed) return null;
	try {
		const rawPayload = atob(trimmed.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'));
		const payload = JSON.parse(rawPayload);
		if (!payload || typeof payload !== 'object') return null;
		return (
			readIdentityClaim(payload as Record<string, unknown>, rawPayload, 'uid') ??
			readIdentityClaim(payload as Record<string, unknown>, rawPayload, 'sub')
		);
	} catch {
		return null;
	}
}

function resolveAccountId(candidate?: StoredSessionLike | null): string | null {
	if (!candidate) return null;
	const explicitId = candidate.user_id?.trim();
	return readJwtUid(candidate.token) ?? readJwtUid(candidate.refresh_token) ?? (explicitId && explicitId !== '0' ? explicitId : null);
}

function clearPersistedAuthSession(expiredSession: StoredSessionLike | null): void {
	if (typeof localStorage === 'undefined') return;
	try {
		const raw = localStorage.getItem('persist:auth');
		if (!raw) return;
		const outer = JSON.parse(raw);
		if (outer?.session && typeof outer.session === 'string' && outer.session !== 'null') {
			try {
				const stored = JSON.parse(outer.session) as StoredSessionLike | null;
				if (stored && typeof stored === 'object') {
					if (!expiredSession) {
						if (stored.token?.trim() && stored.refresh_token?.trim()) {
							return;
						}
					} else {
						const storedUid = resolveAccountId(stored);
						const expiredUid = resolveAccountId(expiredSession);
						if (storedUid && expiredUid && storedUid !== expiredUid) {
							return;
						}
						const tokenRotated = Boolean(stored.token?.trim() && stored.token.trim() !== (expiredSession.token?.trim() || ''));
						const refreshRotated = Boolean(
							stored.refresh_token?.trim() && stored.refresh_token.trim() !== (expiredSession.refresh_token?.trim() || '')
						);
						if (tokenRotated && refreshRotated) {
							return;
						}
					}
				}
			} catch {
				// Clear malformed persisted session below.
			}
		}
		outer.session = 'null';
		outer.isLogin = 'false';
		localStorage.setItem('persist:auth', JSON.stringify(outer));
	} catch {
		return;
	}
}

export default function AdminGate({ children }: { children: React.ReactNode }) {
	const session = useSelector(selectAllSession);
	const currentSessionRef = useRef<StoredSessionLike | null>(session);
	currentSessionRef.current = session;
	const lastKnownSessionRef = useRef<StoredSessionLike | null>(session);
	if (session) {
		lastKnownSessionRef.current = session;
	}
	const dispatch = useAppDispatch();
	const [status, setStatus] = useState<'loading' | 'authorized' | 'unauthenticated' | 'error'>('loading');
	const [retryCount, setRetryCount] = useState(0);

	useEffect(() => {
		if (status !== 'loading') {
			return;
		}
		// Reject ephemeral guest sessions (e.g. external meeting guest tokens) that carry no refresh_token.
		if (currentSessionRef.current && !currentSessionRef.current.refresh_token?.trim()) {
			setStatus('unauthenticated');
			return;
		}
		let active = true;
		dispatch(ensureAdminSession())
			.unwrap()
			.then(() => {
				if (active) setStatus('authorized');
			})
			.catch((error) => {
				if (!active) return;
				setStatus(isAdminSessionExpiredError(error) ? 'unauthenticated' : 'error');
			});

		return () => {
			active = false;
		};
	}, [dispatch, status, retryCount]);

	useEffect(() => {
		if (status !== 'unauthenticated' && !(status === 'authorized' && !session)) return;
		const returnTo = sanitizePostLoginRedirect(`${window.location.pathname}${window.location.search}${window.location.hash}`);
		savePostLoginRedirect(returnTo);
		// Pause auth persistence and redux-persist before resetting Redux state so an async persistoid flush
		// cannot overwrite newer credentials that clearPersistedAuthSession intentionally preserved for a sibling tab.
		if (typeof mezonStore.setAuthPersistPaused === 'function') {
			mezonStore.setAuthPersistPaused(true);
		}
		dispatch({ type: PAUSE });
		dispatch(authActions.resetSession());
		clearPersistedAuthSession(lastKnownSessionRef.current);
		const redirectOrigin = (process.env.NX_CHAT_APP_REDIRECT_URI || window.location.origin).replace(/\/+$/, '');
		const loginUrl = returnTo ? `${redirectOrigin}/login?redirect=${encodeURIComponent(returnTo)}` : `${redirectOrigin}/login`;
		window.location.replace(loginUrl);
	}, [status, session, dispatch]);

	if (status === 'loading') {
		return <div>Loading...</div>;
	}

	if (status === 'error') {
		return (
			<div className="flex flex-col items-center justify-center min-h-screen gap-4 p-4">
				<div className="text-white">Unable to verify your session. Please try again.</div>
				<button
					className="px-4 py-2 rounded bg-buttonPrimary text-white cursor-pointer"
					onClick={() => {
						setStatus('loading');
						setRetryCount((count) => count + 1);
					}}
				>
					Retry
				</button>
			</div>
		);
	}

	if (!session || status !== 'authorized') {
		return null;
	}

	return children;
}
