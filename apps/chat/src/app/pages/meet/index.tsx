import { DottedQrCode, ModalInvite, buildDottedQrDataUrl } from '@mezon/components';
import { accountActions, authActions, createExternalMezonMeet, directActions, friendsActions, selectIsLogin, useAppDispatch } from '@mezon/store';
import { socketState, useMezon } from '@mezon/transport';
import { MezonIcon, MzIcons16, MzIcons32 } from '@mezon/ui';
import { buildLoginPath, copyImageToClipboard, toQrUrl } from '@mezon/utils';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import { connectSocketWithBackoff } from '../../loaders/socketUtils';

const isMeetAuthError = (error: unknown): boolean => {
	if (!error || typeof error !== 'object') return false;
	const err = error as { status?: number; code?: number; message?: string };
	if (err.status === 401 || err.code === 16) return true;
	const msg = typeof err.message === 'string' ? err.message.toLowerCase() : '';
	return msg.includes('unauthenticated') || msg.includes('invalid token') || msg.includes('token expired') || msg.includes('auth token');
};

const MEET_QR_EXPORT_SIZE = 512;

export default function MeetPage() {
	const { t } = useTranslation(['homepage', 'common', 'invitation']);
	const dispatch = useAppDispatch();
	const [error, setError] = useState<string | null>(null);
	const [externalLink, setExternalLink] = useState<string | null>(null);
	const [isCreating, setIsCreating] = useState(false);
	const [isConnecting, setIsConnecting] = useState(false);
	const { sessionRef, connectSocket, askHealthyEndpoint } = useMezon();
	const navigate = useNavigate();
	const { pathname, search, hash } = useLocation();
	const isLogin = useSelector(selectIsLogin);
	const mountedRef = useRef(false);
	const inviteContactsLoadedRef = useRef(false);

	const createMeeting = useCallback(async () => {
		const loginRedirectPath = buildLoginPath(`${pathname}${search}${hash}`);
		if (isCreating || externalLink || !sessionRef.current) {
			navigate(isLogin ? '/mezon' : loginRedirectPath, { replace: true });
			return;
		}

		setIsCreating(true);
		setError(null);
		setIsConnecting(!socketState.isConnected);
		let sessionRejected = false;

		const redirectAfterRejectedSession = async () => {
			// Clear isLogin before redirecting to /mezon?redirect=/meet so InitialRoutes enters OAuth instead of looping back to /meet.
			await dispatch(authActions.logOut({ skipServerRevoke: true }));
			if (!mountedRef.current) return;
			setIsCreating(false);
			navigate(loginRedirectPath, { replace: true });
		};

		const connectWithSessionRecovery = async () => {
			try {
				await connectSocket();
				return;
			} catch {
				if (!mountedRef.current) return;
			}
			try {
				await connectSocket({ useToken: true });
				return;
			} catch {
				if (!mountedRef.current) return;
			}
			const verdict = await askHealthyEndpoint?.({ force: true });
			if (!mountedRef.current) return;
			if (verdict === 'rejected') {
				sessionRejected = true;
				return;
			}
			if (verdict === 'changed' || verdict === 'renewed') {
				try {
					await connectSocket();
				} catch {
					await connectSocket({ useToken: true });
				}
			}
		};

		if (!socketState.isConnected) {
			await connectWithSessionRecovery().catch(() => undefined);
			if (!socketState.isConnected && !sessionRejected && mountedRef.current) {
				await connectSocketWithBackoff({
					connect: connectWithSessionRecovery,
					isConnected: () => socketState.isConnected,
					isCancelled: () => !mountedRef.current || sessionRejected
				});
			}
		}
		if (!mountedRef.current) return;
		setIsConnecting(false);
		if (sessionRejected) {
			await redirectAfterRejectedSession();
			return;
		}

		try {
			let result: string | undefined;
			try {
				result = await dispatch(createExternalMezonMeet()).unwrap();
			} catch (firstErr) {
				if (!isMeetAuthError(firstErr) || typeof askHealthyEndpoint !== 'function') {
					throw firstErr;
				}
				const verdict = await askHealthyEndpoint({ force: true });
				if (!mountedRef.current) return;
				if (verdict === 'rejected') {
					await redirectAfterRejectedSession();
					return;
				}
				if (verdict !== 'changed' && verdict !== 'renewed') {
					throw firstErr;
				}
				await connectWithSessionRecovery().catch(() => undefined);
				if (!mountedRef.current) return;
				if (sessionRejected) {
					await redirectAfterRejectedSession();
					return;
				}
				result = await dispatch(createExternalMezonMeet()).unwrap();
			}

			if (result) {
				setExternalLink(result);
			} else {
				setError('Failed to create meeting. Please try again.');
			}
		} catch (err) {
			console.error('Error creating meeting:', err);
			setError('Failed to create meeting. Please try again.');
		} finally {
			if (mountedRef.current) {
				setIsCreating(false);
			}
		}
	}, [isCreating, externalLink, sessionRef, navigate, isLogin, pathname, search, hash, connectSocket, askHealthyEndpoint, dispatch]);

	const createMeetingOnMountRef = useRef(createMeeting);
	createMeetingOnMountRef.current = createMeeting;

	useEffect(() => {
		mountedRef.current = true;
		void createMeetingOnMountRef.current();
		return () => {
			mountedRef.current = false;
		};
	}, []);

	const handleJoin = useCallback(() => {
		if (!externalLink) return;
		try {
			const parsed = new URL(externalLink);
			if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;
		} catch {
			return;
		}
		window.location.href = externalLink;
	}, [externalLink]);

	const handleCopyLink = useCallback(async () => {
		if (!externalLink) return;
		try {
			await navigator.clipboard.writeText(externalLink);
			toast.success(t('externalMeet.toastSuccess'));
		} catch (err) {
			toast.error(t('externalMeet.toastFail'));
			console.error('Copy error:', err);
		}
	}, [externalLink, t]);

	const handleCopyQr = useCallback(async () => {
		if (!externalLink) return;
		const qrDataUrl = buildDottedQrDataUrl(toQrUrl(externalLink), {
			size: MEET_QR_EXPORT_SIZE,
			margin: 4,
			level: 'M'
		});
		const copied = await copyImageToClipboard(qrDataUrl);
		if (copied) {
			toast.success(t('invitation:messages.qrCopiedSuccess'));
		} else {
			toast.error(t('invitation:errors.copyFailed'));
		}
	}, [externalLink, t]);

	const [openInviteModal, closeInviteModal] = useModal(
		() => (
			<ModalInvite
				onClose={closeInviteModal}
				open={true}
				isInviteExternalCalling={true}
				privateRoomLink={externalLink || ''}
				sendInviteAsQr={true}
			/>
		),
		[externalLink]
	);

	const handleInvite = useCallback(() => {
		if (!externalLink) return;
		openInviteModal();
		if (!inviteContactsLoadedRef.current) {
			inviteContactsLoadedRef.current = true;
			void (async () => {
				await Promise.resolve(dispatch(accountActions.getUserProfile())).catch(() => undefined);
				if (!mountedRef.current) return;
				void Promise.resolve(dispatch(friendsActions.fetchListFriends({}))).catch(() => undefined);
				void Promise.resolve(dispatch(directActions.fetchDirectMessage({}))).catch(() => undefined);
			})();
		}
	}, [dispatch, externalLink, openInviteModal]);

	return (
		<div
			className="flex flex-col items-center justify-center min-h-screen text-white"
			style={{
				background: 'linear-gradient(135deg, #2b0a3d 0%, #4b137a 35%, #7c1fff 55%, #c026d3 75%, #ec4899 100%)'
			}}
		>
			<div className="w-full max-w-2xl px-4 py-8 flex flex-col items-center">
				{isCreating && !externalLink && (
					<div className="mz-glass-modal w-full max-w-lg bg-theme-setting-primary border border-theme-primary text-theme-primary rounded-2xl p-8 flex flex-col items-center shadow-2xl">
						<div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[var(--mz-accent,white)]"></div>
						{isConnecting && <p className="mt-4 text-sm text-theme-muted">{t('common:errorBoundary.connecting')}</p>}
					</div>
				)}

				{externalLink && !isCreating && (
					<div className="mz-glass-modal w-full max-w-lg bg-theme-setting-primary border border-theme-primary text-theme-primary rounded-2xl p-6 flex flex-col items-center gap-4 shadow-2xl">
						<div className="text-center">
							<h1 className="text-3xl font-bold text-theme-primary-active">{t('externalMeet.title')}</h1>
						</div>
						<div className="text-center">
							<div className="w-16 h-16 mx-auto mb-2 flex items-center justify-center rounded-full bg-green-500/20">
								<MezonIcon icon={MzIcons32.mzCheck} className="text-[#10b981]" />
							</div>
							<p className="text-lg font-semibold text-theme-primary-active">{t('externalMeet.creatingMeeting')}</p>
						</div>
						<div className="w-52 max-w-full overflow-hidden rounded-2xl bg-white p-2 shadow-lg">
							<DottedQrCode
								value={toQrUrl(externalLink)}
								size={MEET_QR_EXPORT_SIZE}
								level="M"
								margin={4}
								label={t('externalMeet.title')}
							/>
						</div>

						<div className="flex flex-wrap gap-2 w-full flex-col sm:flex-row justify-center">
							<button
								onClick={handleJoin}
								className="flex-1 px-4 py-3 btn-primary btn-primary-hover text-white rounded-xl font-medium transition-colors flex items-center justify-center gap-2 whitespace-nowrap text-sm cursor-pointer"
							>
								<MezonIcon icon={MzIcons16.mzVideo} />
								<span>{t('externalMeet.joinMeeting')}</span>
							</button>
							<button
								onClick={handleInvite}
								className="px-4 py-3 bg-button-secondary bg-secondary-button-hover border border-theme-primary text-theme-primary-active rounded-xl font-medium transition-colors flex items-center justify-center gap-2 whitespace-nowrap text-sm cursor-pointer"
							>
								<MezonIcon icon={MzIcons16.mzEvent} />
								<span>{t('externalMeet.invite')}</span>
							</button>
							<button
								onClick={handleCopyLink}
								className="px-4 py-3 bg-button-secondary bg-secondary-button-hover border border-theme-primary text-theme-primary-active rounded-xl font-medium transition-colors flex items-center justify-center gap-2 whitespace-nowrap text-sm cursor-pointer"
							>
								<MezonIcon icon={MzIcons16.mzLink} />
								<span>{t('externalMeet.copyLink')}</span>
							</button>
							<button
								onClick={handleCopyQr}
								className="px-4 py-3 bg-button-secondary bg-secondary-button-hover border border-theme-primary text-theme-primary-active rounded-xl font-medium transition-colors flex items-center justify-center gap-2 whitespace-nowrap text-sm cursor-pointer"
							>
								<MezonIcon icon={MzIcons16.mzCopy} />
								<span>{t('invitation:buttons.copyQR')}</span>
							</button>
						</div>
					</div>
				)}

				{error && (
					<div className="w-full max-w-md mt-4 p-4 bg-red-500/15 border border-red-500/30 rounded-xl text-red-200 text-sm text-center">
						{error}
					</div>
				)}
				{error && !isCreating && (
					<button
						onClick={createMeeting}
						className="mt-3 px-4 py-2 bg-button-secondary bg-secondary-button-hover border border-theme-primary text-theme-primary-active rounded-xl font-medium transition-colors text-sm cursor-pointer"
					>
						{t('common:errorBoundary.reload')}
					</button>
				)}
			</div>
		</div>
	);
}
