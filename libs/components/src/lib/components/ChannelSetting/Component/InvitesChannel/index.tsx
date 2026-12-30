import type { InvitePeopleTarget } from '@mezon/store';
import { selectCurrentClan, selectMembersClanCount } from '@mezon/store';
import { toQrUrl } from '@mezon/utils';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { toast } from 'react-toastify';
import ModalInvite, { useInviteLink } from '../../../ListMemberInvite/modalInvite';
import { DottedQrCode } from '../../../SettingAccount/DottedQrCode';
import { ShareQrModal, formatInviteExpiryTime } from '../../../SettingAccount/ShareQrModal';

const InvitesChannel = ({ target }: { target: InvitePeopleTarget }) => {
	const { t, i18n } = useTranslation(['channelSetting', 'invitation', 'common', 'inviteToChannel']);
	const clan = useSelector(selectCurrentClan);
	const membersCount = useSelector(selectMembersClanCount);
	const { activeInvite, inviteError, refresh } = useInviteLink(target);
	const [dialog, setDialog] = useState<'qr' | 'send' | null>(null);
	const [expiredAt, setExpiredAt] = useState<number>();
	const expiry = activeInvite?.expiryTimeSeconds;
	const url = activeInvite?.shareUrl;
	const loading = !url && !inviteError;
	const expired = Boolean(url && expiry && (expiredAt === expiry || expiry * 1000 <= Date.now()));
	const caption = formatInviteExpiryTime(expiry, i18n.language);

	useEffect(() => {
		setDialog(null);
		if (!expiry) return;
		const delay = expiry * 1000 - Date.now();
		if (delay <= 0) {
			setExpiredAt(expiry);
			return;
		}
		const timer = setTimeout(() => {
			setExpiredAt(expiry);
			setDialog(null);
		}, delay);
		return () => clearTimeout(timer);
	}, [expiry, url]);

	const openQr = useCallback(() => setDialog('qr'), []);
	const openSend = useCallback(() => setDialog('send'), []);
	const close = useCallback(() => setDialog(null), []);
	const copy = useCallback(async () => {
		if (!url || expired || (expiry && expiry * 1000 <= Date.now())) return;
		try {
			await navigator.clipboard.writeText(url);
			toast.success(t('inviteToChannel:copyLink'));
		} catch {
			toast.error(t('invitation:errors.copyToClipboard'));
		}
	}, [expired, expiry, url, t]);

	return (
		<section className="flex flex-col gap-4 w-full lg:pt-[94px] sbm:pb-7 pr-[10px] pl-[10px] sbm:pl-[40px] sbm:min-w-[600px] max-w-[740px]">
			<div className="flex items-center justify-between gap-3">
				<h2 className="text-xl font-bold text-theme-primary-active">{t('tabs.invites')}</h2>
				<button
					type="button"
					onClick={refresh}
					disabled={loading}
					className="rounded-md px-3 py-2 text-sm font-medium bg-theme-input text-theme-primary-active hover:underline disabled:opacity-50"
				>
					{t('common:refresh')}
				</button>
			</div>
			{loading && <p role="status">{t('inviteToChannel:loadingInviteLink')}</p>}
			{inviteError && (
				<p role="alert" className="text-red-500">
					{inviteError}
				</p>
			)}
			{expired && <p role="status">{t('common:timeFormat.timeAgo.expired')}</p>}
			{!expired && url && (
				<div className="flex flex-col items-center rounded-xl gap-4 bg-theme-setting-nav p-5 sm:p-6">
					<div className="rounded-xl bg-white p-6 max-w-full">
						<DottedQrCode value={toQrUrl(url)} size={204} label={t('invitation:modal.clanInvite')} />
					</div>
					{caption && <p className="text-sm text-theme-secondary">{t('invitation:modal.expiresAt', { time: caption })}</p>}
					<div className="flex flex-wrap justify-center gap-3 text-sm font-medium">
						<button type="button" onClick={openQr} className="rounded-md px-4 py-2 bg-theme-input text-theme-primary-active">
							{t('invitation:buttons.copyQR')}
						</button>
						<button type="button" onClick={openSend} className="rounded-md px-4 py-2 btn-primary btn-primary-hover text-white">
							{t('invitation:buttons.invite')}
						</button>
					</div>
					<div className="flex items-center w-full gap-2 rounded-lg p-2 bg-theme-setting-primary">
						<input
							readOnly
							aria-label={t('invitation:modal.clanInvite')}
							className="flex-1 min-w-0 bg-transparent px-2 text-theme-primary-active text-sm"
							value={url}
						/>
						<button type="button" onClick={copy} className="rounded-md px-3 py-2 text-sm btn-primary btn-primary-hover text-white">
							{t('inviteToChannel:iconTitle.copyLink')}
						</button>
					</div>
					{dialog === 'qr' && (
						<ShareQrModal
							kind="clan"
							onClose={close}
							value={url}
							displayName={clan?.clan_name || ''}
							avatarUrl={clan?.logo || ''}
							memberCount={clan?.total_members || membersCount || 0}
							expiryTimeSeconds={expiry}
						/>
					)}
					{dialog === 'send' && (
						<ModalInvite open onClose={close} privateChannelTarget={target} preparedInvite={activeInvite ?? undefined} />
					)}
				</div>
			)}
		</section>
	);
};

export default InvitesChannel;
