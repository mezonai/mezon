/* eslint-disable no-console */
import { useInvite } from '@mezon/core';
import {
	fetchSystemMessageByClanId,
	getStore,
	referencesActions,
	selectCurrentClan,
	selectCurrentClanId,
	selectMembersClanCount,
	useAppDispatch
} from '@mezon/store';
import { Button } from '@mezon/ui';
import { generateE2eId } from '@mezon/utils';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import ListMemberInvite from '.';
import ModalLayout from '../Modal';
import { ShareQrModal } from '../SettingAccount/ShareQrModal';

export type ModalParam = {
	onClose: () => void;
	open: boolean;
	confirmButton?: () => void;
	setShowClanListMenuContext?: () => void;
	isInviteExternalCalling?: boolean;
	privateRoomLink?: string;
};

const ModalInvite = (props: ModalParam) => {
	const { t } = useTranslation('invitation');
	const [modalQR, setModalQR] = useState(false);
	const [isCopied, setIsCopied] = useState(false);
	const copiedTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	const [invite, setInvite] = useState<{ clanId: string; url: string } | null>(null);
	const currentClanId = useSelector(selectCurrentClanId);
	const { createLinkInviteUser } = useInvite();
	const { onClose, setShowClanListMenuContext, isInviteExternalCalling = false } = props;
	const dispatch = useAppDispatch();

	const clan = useSelector(selectCurrentClan);
	const membersCount = useSelector(selectMembersClanCount);
	const urlInvite = invite && invite.clanId === currentClanId ? invite.url : '';

	useEffect(() => {
		if (isInviteExternalCalling || !currentClanId) return;

		let active = true;
		const createInvite = async () => {
			try {
				const welcomeChannel = await dispatch(fetchSystemMessageByClanId({ clanId: currentClanId })).unwrap();
				if (!active) return;
				if (!welcomeChannel?.channel_id) {
					console.error(t('errors.createInviteLink'));
					return;
				}

				const res = await createLinkInviteUser(currentClanId, welcomeChannel.channel_id, 10);
				if (!active || !res?.invite_link) return;

				const url = `${window.location.origin}/invite/${res.invite_link}`;
				const state = getStore().getState();
				const currentClan = selectCurrentClan(state);
				dispatch(
					referencesActions.setOgpData({
						channel_id: welcomeChannel.channel_id,
						image: currentClan?.logo || '',
						index: 0,
						url,
						banner: currentClan?.banner || '',
						member_count: selectMembersClanCount(state),
						clan_id: currentClanId,
						is_community: currentClan?.is_community,
						type: 'invite',
						title: currentClan?.clan_name || ''
					})
				);
				setInvite({ clanId: currentClanId, url });
			} catch {
				console.error(t('errors.createInviteLink'));
			}
		};

		createInvite();
		return () => {
			active = false;
		};
	}, [currentClanId, isInviteExternalCalling, createLinkInviteUser, dispatch, t]);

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
					<p title={clan?.clan_name} className="font-bold text-base md:text-xl text-theme-primary-active break-words flex-1 min-w-0">
						{t('modal.title', { target: isInviteExternalCalling ? t('modal.privateEvent') : clan?.clan_name })}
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
						isInviteExternalCalling={isInviteExternalCalling}
						url={isInviteExternalCalling ? (props.privateRoomLink as string) : urlInvite}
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
								value={isInviteExternalCalling ? (props.privateRoomLink as string) : urlInvite}
								readOnly
								data-e2e={generateE2eId('clan_page.modal.invite_people.url_invite')}
							/>
							<button
								className={`absolute right-0 top-0 h-11 font-semibold text-sm px-4 md:px-8 py-1.5
								shadow outline-none focus:outline-none ease-linear transition-all duration-150
								text-[14px] md:text-[16px] leading-6 rounded-lg whitespace-nowrap text-center min-w-[90px] md:min-w-[120px] ${isCopied ? '!bg-green-600 text-white' : 'btn-primary btn-primary-hover'}`}
								onClick={async () => {
									const copied = await handleCopyToClipboard(
										isInviteExternalCalling ? (props.privateRoomLink as string) : urlInvite
									);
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
					</div>
				</div>
			</div>
		</ModalLayout>
	);
};

export default ModalInvite;
