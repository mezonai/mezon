import { DottedQrCode } from '@mezon/components';
import { MezonIcon, MzIcons16, MzIcons20, MzIcons24, SpinningIcon } from '@mezon/ui';
import { copyImageToClipboard, downloadBlob, loadPngBlob, safeShareUrl, toQrUrl } from '@mezon/utils';
import { useEffect, useId, useRef, useState, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { NAVIGATION_LINKS } from '../../constants/constants';
import { useDiscover } from '../../context/DiscoverContext';
import type { VerifiedInvite } from '../../services/clanInvite';
import { copyText, getClanHref, getClanInitials, getInviteUrl, trackDiscoverEvent, type DiscoverClan } from './communityUtils';

interface ClanModalProps {
	open: boolean;
	clan: DiscoverClan;
	onClose: () => void;
}

type ClanModalMode = 'join' | 'share';

export const JoinClanModal = (props: ClanModalProps) => <ClanDialog {...props} mode="join" />;
export const ShareClanModal = (props: ClanModalProps) => <ClanDialog {...props} mode="share" />;

const ClanDialog = ({ open, clan, mode, onClose }: ClanModalProps & { mode: ClanModalMode }) => {
	const { t } = useTranslation('discover');
	const titleId = useId();
	const clanName = clan.clan_name || t('detail.unnamed');

	useEffect(() => {
		if (!open) return;
		const previousOverflow = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') onClose();
		};
		document.addEventListener('keydown', onKeyDown);
		return () => {
			document.body.style.overflow = previousOverflow;
			document.removeEventListener('keydown', onKeyDown);
		};
	}, [open, onClose]);

	if (!open) return null;

	return (
		<div className="fixed inset-0 z-[220] flex items-center justify-center p-4">
			<button type="button" className="absolute inset-0 bg-black/50" aria-label={t('detail.back')} onClick={onClose} />
			<div
				role="dialog"
				aria-modal="true"
				aria-labelledby={titleId}
				className="relative w-full max-w-[390px] rounded-2xl bg-white p-5 text-[#111827] shadow-lg max-h-[min(92svh,640px)] overflow-y-auto sm:px-6"
			>
				<div className="mb-2 flex items-center gap-2 min-[360px]:gap-3">
					<div
						aria-hidden
						className="relative grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full bg-indigo-50 text-sm font-bold text-indigo-700"
					>
						{getClanInitials(clanName)}
						{clan.clan_logo && (
							<img
								key={clan.clan_logo}
								src={clan.clan_logo}
								alt=""
								className="absolute inset-0 h-full w-full bg-white object-cover"
								onError={(event) => (event.currentTarget.hidden = true)}
							/>
						)}
					</div>
					<div className="min-w-0 flex-1 text-left">
						<h2 id={titleId} className="text-xl font-bold leading-7">
							{mode === 'join' ? t('joinClan') : t('shareClan')}
						</h2>
						<div className="flex items-center gap-1 text-sm font-medium leading-5 text-[var(--text-secondary)]">
							<span className="truncate max-[359px]:text-[13px]" title={clanName}>
								{clanName}
							</span>
							{clan.verified && <MezonIcon icon={MzIcons16.mzVerified} className="shrink-0 text-[var(--color-brand-primary)]" />}
						</div>
					</div>
					<button
						type="button"
						onClick={onClose}
						className="-mr-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 hover:text-gray-800"
						aria-label={t('detail.back')}
					>
						<MezonIcon icon={MzIcons24.mzClose} />
					</button>
				</div>
				<ClanInviteContent key={`${clan.clan_id}:${clan.invite_id}`} clan={clan} mode={mode} />
			</div>
		</div>
	);
};

interface ClanQrCodeProps {
	value: string;
	clan: DiscoverClan;
	hint: string;
	svgRef?: Ref<SVGSVGElement>;
}

const ClanQrCode = ({ value, clan, hint, svgRef }: ClanQrCodeProps) => {
	const { t } = useTranslation('discover');

	return (
		<>
			<div className="mx-auto w-full max-w-[clamp(12rem,92svh-15rem,20rem)]">
				<DottedQrCode
					svgRef={svgRef}
					value={toQrUrl(value)}
					size={960}
					level="M"
					margin={4}
					label={`${t('joinModal.scanQr')} – ${clan.clan_name || t('detail.unnamed')}`}
				/>
			</div>
			<p className="text-balance text-center text-sm leading-5 text-[var(--text-secondary)]">
				<MezonIcon icon={MzIcons20.mzQrScan} className="mr-2 inline-block align-middle" />
				{hint}
			</p>
		</>
	);
};

const ClanInviteContent = ({ clan, mode }: { clan: DiscoverClan; mode: ClanModalMode }) => {
	const { t } = useTranslation(['discover', 'common']);
	const { inviteChecker } = useDiscover();
	const { clan_id: clanId, invite_id: inviteId } = clan;
	const inviteUrl = getInviteUrl(clan);
	const [invite, setInvite] = useState<VerifiedInvite | 'loading' | null>(() =>
		inviteId && inviteUrl ? (inviteChecker.getVerified(inviteId, clanId) ?? 'loading') : null
	);

	useEffect(() => {
		if (!inviteId || invite !== 'loading') return;
		let cancelled = false;
		inviteChecker.check(inviteId, clanId).then((result) => {
			if (cancelled) return;
			setInvite(result);
			if (!result && mode === 'join') trackDiscoverEvent('clan_join_failure', { clan_id: clanId, reason: 'invite_load_failed' });
		});
		return () => {
			cancelled = true;
		};
	}, [inviteChecker, clanId, inviteId, invite, mode]);

	if (invite === 'loading') {
		return (
			<div role="status" className="flex items-center justify-center gap-2 py-6 text-sm text-gray-600">
				<SpinningIcon icon={MzIcons20.mzSpinner} className="text-[var(--color-brand-primary)]" />
				{t('common:loadingInvite')}
			</div>
		);
	}

	const shortUrl = safeShareUrl(invite?.shortUrl);
	if (mode === 'share') {
		return <ShareClanContent clan={clan} url={shortUrl || inviteUrl || getClanHref(clan)} />;
	}

	if (!inviteUrl || !invite) {
		return (
			<>
				<div role="alert" className="mt-4 flex items-start gap-2 rounded-lg bg-red-50 p-3 text-sm leading-5 text-red-800">
					<MezonIcon icon={MzIcons20.mzError} className="shrink-0" />
					<p>{inviteUrl ? t('joinModal.loadFailed') : t('detail.noInvite')}</p>
				</div>
				{inviteUrl && (
					<button
						type="button"
						onClick={() => setInvite('loading')}
						className="mt-4 w-full rounded-xl bg-[var(--color-brand-primary)] px-6 py-3 font-semibold text-white hover:bg-[var(--color-brand-primary-hover)]"
					>
						{t('error.retry')}
					</button>
				)}
			</>
		);
	}

	const handleJoinNow = () => {
		trackDiscoverEvent('clan_join_success', { clan_id: clanId, method: 'direct' });
		window.open(inviteUrl, '_blank', 'noopener,noreferrer');
	};

	return (
		<>
			<ClanQrCode value={shortUrl || inviteUrl} clan={clan} hint={t('joinModal.scanHint')} />
			<button
				type="button"
				onClick={handleJoinNow}
				title={t('joinModal.openHint')}
				className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--color-brand-primary)] px-6 py-3 font-semibold text-white transition-colors hover:bg-[var(--color-brand-primary-hover)]"
			>
				{t('joinNow')}
				<MezonIcon icon={MzIcons20.mzArrowUpRight} />
			</button>
		</>
	);
};

const ShareClanContent = ({ clan, url }: { clan: DiscoverClan; url: string }) => {
	const { t } = useTranslation('discover');
	const { clan_id: clanId } = clan;
	const shareUrl = new URL(url, NAVIGATION_LINKS.HOME.url).href;

	const [isLinkVisible, setIsLinkVisible] = useState(false);
	const linkId = useId();
	const linkLabel = isLinkVisible ? t('shareModal.hideLink') : t('shareModal.showLink');
	const qrRef = useRef<SVGSVGElement>(null);

	const getQrSrc = () => {
		if (!qrRef.current) return '';
		const svg = new XMLSerializer().serializeToString(qrRef.current);
		return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
	};

	const handleCopyQr = async () => {
		const copied = await copyImageToClipboard(getQrSrc());
		if (!copied) {
			toast.error(t('shareModal.qrCopyFailed'));
			return;
		}
		toast.success(t('shareModal.qrCopied'));
		trackDiscoverEvent('clan_share_click', { clan_id: clanId, method: 'copy_qr' });
	};

	const handleDownloadQr = async () => {
		try {
			const png = await loadPngBlob(getQrSrc());
			if (!png) throw new Error('Could not render QR code');
			downloadBlob(png, `mezon-${clan.short_url || clanId || 'clan'}-qr.png`);
			trackDiscoverEvent('clan_share_click', { clan_id: clanId, method: 'download_qr' });
		} catch {
			toast.error(t('shareModal.qrDownloadFailed'));
		}
	};

	const handleCopyLink = async () => {
		const copied = await copyText(shareUrl);
		if (!copied) {
			toast.error(t('copyFailed'));
			return;
		}
		toast.success(t('linkCopied'));
		trackDiscoverEvent('clan_share_click', { clan_id: clanId, method: 'copy' });
	};

	return (
		<>
			<ClanQrCode value={shareUrl} clan={clan} hint={t('shareModal.scanHint')} svgRef={qrRef} />
			<div className="mt-4 flex items-center justify-center gap-2 min-[360px]:gap-3">
				<button
					type="button"
					onClick={handleCopyQr}
					aria-label={t('shareModal.copyQr')}
					title={t('shareModal.copyQr')}
					className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[var(--color-brand-primary)] text-white transition-colors hover:bg-[var(--color-brand-primary-hover)]"
				>
					<MezonIcon icon={MzIcons24.mzCopy} />
				</button>
				<button
					type="button"
					onClick={handleDownloadQr}
					aria-label={t('shareModal.downloadQr')}
					title={t('shareModal.downloadQr')}
					className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-indigo-50 text-[var(--color-brand-primary-hover)] transition-colors hover:bg-indigo-100"
				>
					<MezonIcon icon={MzIcons24.mzDownload} />
				</button>
			</div>
			<div
				className={`mt-2 flex h-11 items-center justify-center gap-1 overflow-hidden rounded-xl p-1 text-gray-500 transition-colors ${isLinkVisible ? 'bg-gray-50' : ''}`}
			>
				<button
					type="button"
					onClick={() => setIsLinkVisible((visible) => !visible)}
					aria-expanded={isLinkVisible}
					aria-controls={isLinkVisible ? linkId : undefined}
					aria-label={linkLabel}
					title={isLinkVisible ? linkLabel : undefined}
					className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full bg-gray-50 px-3 text-[13px] font-medium transition-colors hover:bg-gray-100 hover:text-gray-800 aria-expanded:w-9 aria-expanded:px-0"
				>
					<MezonIcon icon={isLinkVisible ? MzIcons20.mzEyeOff : MzIcons16.mzLink} />
					{!isLinkVisible && linkLabel}
				</button>
				{isLinkVisible && (
					<div id={linkId} className="flex min-w-0 flex-1 items-center gap-1 motion-safe:animate-fly_in">
						<span
							className="line-clamp-2 min-w-0 flex-1 select-all text-balance break-all text-left text-[13px] leading-4"
							title={shareUrl}
						>
							{shareUrl}
						</span>
						<button
							type="button"
							onClick={handleCopyLink}
							aria-label={t('shareModal.copyLink')}
							title={t('shareModal.copyLink')}
							className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--color-brand-primary-hover)] transition-colors hover:bg-indigo-100"
						>
							<MezonIcon icon={MzIcons20.mzCopy} />
						</button>
					</div>
				)}
			</div>
		</>
	);
};
