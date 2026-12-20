/* eslint-disable no-console */
import type { SendInviteOgpPreview } from '@mezon/core';
import { useInvite } from '@mezon/core';
import type { InvitePeopleTarget } from '@mezon/store';
import {
	fetchSystemMessageByClanId,
	getStore,
	referencesActions,
	selectChannelByIdAndClanId,
	selectCurrentClan,
	selectCurrentClanId,
	selectMembersClanCount,
	useAppDispatch
} from '@mezon/store';
import { Button } from '@mezon/ui';
import { generateE2eId, safeShareUrl } from '@mezon/utils';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import ListMemberInvite from '.';
import ModalLayout from '../Modal';
import { ShareQrModal, formatInviteExpiryTime } from '../SettingAccount/ShareQrModal';

export type ModalParam = {
	onClose: () => void;
	open: boolean;
	confirmButton?: () => void;
	setShowClanListMenuContext?: () => void;
	isInviteExternalCalling?: boolean;
	privateRoomLink?: string;
	privateChannelTarget?: InvitePeopleTarget;
	preparedInvite?: InviteLoadState;
};

export type InviteLoadState = {
	clanId: string;
	targetChannelId: string | null;
	shareUrl?: string;
	expiryTimeSeconds?: number;
	previewData?: SendInviteOgpPreview;
	error?: string;
};

export function useInviteLink(privateChannelTarget?: InvitePeopleTarget, skipFetch = false) {
	const { t } = useTranslation('invitation');
	const [revision, setRevision] = useState(0);
	const [inviteState, setInviteState] = useState<InviteLoadState | null>(null);
	const currentClanId = useSelector(selectCurrentClanId);
	const { createLinkInviteUser } = useInvite();
	const dispatch = useAppDispatch();

	const isPrivateChannelInvite = Boolean(privateChannelTarget);
	const privateTargetClanId = privateChannelTarget?.clanId?.trim() || '';
	const privateTargetChannelId = privateChannelTarget?.channelId?.trim() || '';
	const expectedTargetChannelId = isPrivateChannelInvite ? privateTargetChannelId : null;
	const isInvalidPrivateTarget =
		isPrivateChannelInvite &&
		(!currentClanId || privateTargetClanId !== currentClanId || !privateTargetChannelId || privateTargetChannelId === '0');
	const matchedState =
		inviteState && currentClanId && inviteState.clanId === currentClanId && inviteState.targetChannelId === expectedTargetChannelId
			? inviteState
			: null;
	const inviteError = isInvalidPrivateTarget ? t('errors.createInviteLink') : (matchedState?.error ?? '');
	const activeInvite = !isInvalidPrivateTarget && matchedState && !matchedState.error ? matchedState : null;
	const refresh = useCallback(() => {
		if (!matchedState || isInvalidPrivateTarget) return;
		setInviteState(null);
		setRevision((value) => value + 1);
	}, [matchedState, isInvalidPrivateTarget]);

	useEffect(() => {
		if (skipFetch || !currentClanId || isInvalidPrivateTarget) return;

		let active = true;
		const setError = () =>
			setInviteState({
				clanId: currentClanId,
				targetChannelId: expectedTargetChannelId,
				error: t('errors.createInviteLink')
			});

		const createInvite = async () => {
			try {
				let targetChannelId = '0';
				if (isPrivateChannelInvite) {
					targetChannelId = privateTargetChannelId;
				} else {
					try {
						const welcomeChannel = await dispatch(fetchSystemMessageByClanId({ clanId: currentClanId })).unwrap();
						if (!active) return;
						const welcomeChannelEntity =
							welcomeChannel?.channel_id && welcomeChannel.channel_id !== '0'
								? selectChannelByIdAndClanId(getStore().getState(), currentClanId, welcomeChannel.channel_id)
								: null;
						if (
							welcomeChannel?.channel_id &&
							welcomeChannelEntity &&
							!welcomeChannelEntity.channel_private &&
							(!welcomeChannelEntity.parent_id || welcomeChannelEntity.parent_id === '0')
						) {
							targetChannelId = welcomeChannel.channel_id;
						}
					} catch {
						if (!active) return;
					}
				}

				const res = await createLinkInviteUser(currentClanId, targetChannelId, 10);
				if (!active) return;

				const rawInviteCode = res.invite_link?.trim() || (res.id && res.id !== '0' ? res.id : '');
				const canonicalUrl = rawInviteCode ? `${window.location.origin}/invite/${encodeURIComponent(rawInviteCode)}` : '';
				const shareUrl = safeShareUrl(res?.short_url) || canonicalUrl;
				if (!shareUrl) {
					setError();
					return;
				}

				const expiryTimeSeconds = isPrivateChannelInvite ? res.expiry_time_seconds : undefined;
				const state = getStore().getState();
				const currentClan = selectCurrentClan(state);
				const previewData: SendInviteOgpPreview = {
					url: canonicalUrl || shareUrl,
					image: currentClan?.logo || '',
					banner: currentClan?.banner || '',
					member_count: selectMembersClanCount(state),
					clan_id: currentClanId,
					is_community: currentClan?.is_community,
					type: 'invite',
					title: currentClan?.clan_name || '',
					index: 0
				};
				if (!isPrivateChannelInvite) {
					dispatch(
						referencesActions.setOgpData({
							...previewData,
							channel_id: targetChannelId,
							image: previewData.image || '',
							index: 0
						})
					);
				}
				setInviteState({
					clanId: currentClanId,
					targetChannelId: expectedTargetChannelId,
					shareUrl,
					expiryTimeSeconds,
					previewData
				});
			} catch {
				if (active) {
					setError();
				}
			}
		};

		createInvite();
		return () => {
			active = false;
		};
	}, [
		revision,
		currentClanId,
		skipFetch,
		isPrivateChannelInvite,
		isInvalidPrivateTarget,
		privateTargetChannelId,
		expectedTargetChannelId,
		createLinkInviteUser,
		dispatch,
		t
	]);

	return { activeInvite, inviteError, refresh };
}

const ModalInvite = (props: ModalParam) => {
	const { t, i18n } = useTranslation('invitation');
	const [modalQR, setModalQR] = useState(false);
	const [isCopied, setIsCopied] = useState(false);
	const copiedTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const { onClose, setShowClanListMenuContext, isInviteExternalCalling = false, privateChannelTarget, preparedInvite } = props;
	const clan = useSelector(selectCurrentClan);
	const currentClanId = useSelector(selectCurrentClanId);
	const membersCount = useSelector(selectMembersClanCount);
	const isPrivateChannelInvite = !isInviteExternalCalling && Boolean(privateChannelTarget);
	const privateTargetName = privateChannelTarget?.name?.trim() || '';
	const { activeInvite: fetchedInvite, inviteError } = useInviteLink(privateChannelTarget, isInviteExternalCalling || Boolean(preparedInvite));
	const activeInvite =
		preparedInvite && preparedInvite.clanId === currentClanId && preparedInvite.targetChannelId === privateChannelTarget?.channelId
			? preparedInvite
			: fetchedInvite;
	const urlInvite = activeInvite?.shareUrl ?? '';
	const inviteExpiryTimeSeconds = isPrivateChannelInvite ? activeInvite?.expiryTimeSeconds : undefined;
	const formattedExpiryTime = formatInviteExpiryTime(inviteExpiryTimeSeconds, i18n.language);
	const displayUrl = isInviteExternalCalling ? (props.privateRoomLink ?? '') : urlInvite;
	const modalTitleTarget = isInviteExternalCalling
		? t('modal.privateEvent')
		: isPrivateChannelInvite && privateTargetName
			? `#${privateTargetName}`
			: clan?.clan_name;

	useEffect(() => {
		setModalQR(false);
		setIsCopied(false);
	}, [displayUrl]);

	useEffect(() => {
		return () => {
			if (copiedTimeoutRef.current) {
				clearTimeout(copiedTimeoutRef.current);
			}
		};
	}, []);

	const unsecuredCopyToClipboard = (text: string) => {
		const textArea = document.createElement('textarea');
		textArea.value = text;
		document.body.appendChild(textArea);
		textArea.focus();
		textArea.select();
		try {
			document.execCommand('copy');
		} catch (err) {
			console.error(t('errors.copyToClipboard'), err);
		}
		document.body.removeChild(textArea);
	};

	const handleCopyToClipboard = async (content: string) => {
		try {
			if (window.isSecureContext && navigator.clipboard) {
				await navigator.clipboard.writeText(content);
			} else {
				unsecuredCopyToClipboard(content);
			}
			return true;
		} catch (err) {
			console.error(t('errors.copyToClipboard'), err);
			return false;
		}
	};

	const closeModalEdit = useCallback(() => {
		setModalQR(false);
	}, []);

	if (!isInviteExternalCalling && modalQR && urlInvite) {
		return (
			<ShareQrModal
				kind="clan"
				onClose={closeModalEdit}
				value={urlInvite}
				displayName={clan?.clan_name || 'Clan'}
				avatarUrl={clan?.logo || ''}
				memberCount={clan?.total_members || membersCount || (clan as { member_count?: number })?.member_count || 0}
				expiryTimeSeconds={inviteExpiryTimeSeconds}
			/>
		);
	}
	return (
		<ModalLayout onClose={onClose}>
			<div
				className="bg-theme-setting-primary rounded-xl flex flex-col md:w-[480px]"
				data-e2e={generateE2eId('clan_page.modal.invite_people.container')}
			>
				<div className="flex-1 flex items-center justify-between border-b-theme-primary rounded-t p-3 md:p-4 gap-2">
					<p title={modalTitleTarget} className="font-bold text-base md:text-xl text-theme-primary-active break-words flex-1 min-w-0">
						{t('modal.title', { target: modalTitleTarget })}
					</p>

					<Button
						className="rounded-full aspect-square w-6 h-6 text-5xl leading-3 !p-0 opacity-50 text-theme-primary-hover flex-shrink-0"
						onClick={onClose}
					>
						×
					</Button>
				</div>
				<div className="flex flex-col w-full px-3 md:px-5 py-4 overflow-hidden">
					<ListMemberInvite
						key={displayUrl}
						isInviteExternalCalling={isInviteExternalCalling}
						includeClanMembers={isPrivateChannelInvite}
						url={displayUrl}
						inviteOgp={isInviteExternalCalling ? null : (activeInvite?.previewData ?? null)}
					/>
					<div className="relative w-full">
						<p className="pt-4 pb-1 text-[12px] mb-12px cursor-default uppercase font-semibold text-theme-primary-active">
							{t('modal.sendLinkText', { type: isInviteExternalCalling ? t('modal.privateRoom') : t('modal.clanInvite') })}
							{!isInviteExternalCalling && (
								<button
									type="button"
									disabled={!urlInvite}
									className="ml-3 uppercase text-blue-600 hover:underline disabled:opacity-50 disabled:cursor-not-allowed"
									onClick={() => setModalQR(true)}
								>
									{t('buttons.copyQR')}
								</button>
							)}
						</p>
						<div className="relative">
							<input
								type="text"
								className="w-full h-11 border-theme-primary text-theme-primary-active bg-theme-input rounded-lg px-[16px] py-[13px] text-[14px] outline-none pr-[120px] md:pr-[140px] "
								value={displayUrl}
								readOnly
								data-e2e={generateE2eId('clan_page.modal.invite_people.url_invite')}
							/>
							<button
								type="button"
								disabled={!displayUrl}
								className={`absolute right-0 top-0 h-11 font-semibold text-sm px-4 md:px-8 py-1.5
								shadow outline-none focus:outline-none ease-linear transition-all duration-150
								text-[14px] md:text-[16px] leading-6 rounded-lg whitespace-nowrap text-center min-w-[90px] md:min-w-[120px] disabled:opacity-50 disabled:cursor-not-allowed ${isCopied ? '!bg-green-600 text-white' : 'btn-primary btn-primary-hover'}`}
								onClick={async () => {
									if (!displayUrl) return;
									const copied = await handleCopyToClipboard(displayUrl);
									if (copied) {
										setIsCopied(true);
										if (copiedTimeoutRef.current) {
											clearTimeout(copiedTimeoutRef.current);
										}
										copiedTimeoutRef.current = setTimeout(() => setIsCopied(false), 1500);
									}
									setShowClanListMenuContext?.();
								}}
							>
								{isCopied ? t('buttons.copied') : t('buttons.copy')}
							</button>
						</div>
						{!isInviteExternalCalling && inviteError && (
							<p role="alert" className="pt-2 text-xs text-red-500">
								{inviteError}
							</p>
						)}
						{isPrivateChannelInvite && !inviteError && formattedExpiryTime && (
							<p className="pt-2 text-xs text-theme-secondary">{t('modal.expiresAt', { time: formattedExpiryTime })}</p>
						)}
					</div>
				</div>
			</div>
		</ModalLayout>
	);
};

export default ModalInvite;
