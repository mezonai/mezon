import { useMemberStatus } from '@mezon/core';
import type { DirectEntity } from '@mezon/store';
import {
	directActions,
	EInvoice,
	selectBuzzStateByDirectId,
	selectDirectById,
	selectIsUnreadDMById,
	selectStatusInVoice,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
import type { ChannelMembersEntity, EUserStatus } from '@mezon/utils';
import { createImgproxyUrl, generateE2eId } from '@mezon/utils';
import { ChannelStreamMode, ChannelType } from 'mezon-js';
import { memo, useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';
import { toast } from 'react-toastify';
import { useDirectMessageContextMenu } from '../../../contexts';
import { AvatarImage } from '../../AvatarImage/AvatarImage';
import BuzzBadge from '../../BuzzBadge';
import LeaveGroupModal from '../../LeaveGroupModal';
import { UserStatusIconClan } from '../../MemberProfile';
import ModalConfirm from '../../ModalConfirm';
import { ProNameBadge, UserAvatarFrame } from '../../ProfileBadges';
export type DirectMessProp = {
	id: string;
	currentDmGroupId: string;
	joinToChatAndNavigate: (DMid: string, type: number) => void;
	navigateToFriends: () => void;
	isActive: boolean;
};

export type directMessageValueProps = {
	type?: number;
	userId: string[];
	dmID: string;
	e2ee?: number;
};

function DMListItem({ id, currentDmGroupId, joinToChatAndNavigate, navigateToFriends, isActive }: DirectMessProp) {
	const { t } = useTranslation('common');
	const { t: tDm } = useTranslation('dmMessage');
	const dispatch = useAppDispatch();
	const directMessage = useAppSelector((state) => selectDirectById(state, id));
	const isTypeDMGroup = directMessage?.type === ChannelType.CHANNEL_TYPE_GROUP;
	const isUnReadChannel = useAppSelector((state) => selectIsUnreadDMById(state, directMessage?.id as string));
	const buzzStateDM = useAppSelector((state) => selectBuzzStateByDirectId(state, directMessage?.channel_id ?? ''));

	const handleLeave = useCallback(
		async (directId: string) => {
			await dispatch(directActions.closeDirectMessage({ channel_id: directId })).unwrap();
			if (directId === currentDmGroupId) {
				dispatch(directActions.setDmGroupCurrentId(''));
				navigateToFriends();
			}
		},
		[currentDmGroupId, dispatch, navigateToFriends]
	);

	const [openUnknown, closeUnknown] = useModal(() => {
		if (isTypeDMGroup) {
			return <LeaveGroupModal navigateToFriends={navigateToFriends} groupWillBeLeave={directMessage} onClose={closeUnknown} />;
		}
	}, [directMessage, isTypeDMGroup, navigateToFriends]);

	const [openCloseDmModal, closeCloseDmModal] = useModal(() => {
		return (
			<ModalConfirm
				handleCancel={closeCloseDmModal}
				handleConfirm={async () => {
					closeCloseDmModal();
					try {
						await handleLeave(directMessage?.channel_id as string);
					} catch {
						toast.error(tDm('closeDmConfirm.error'));
					}
				}}
				title={tDm('closeDmConfirm.title')}
				buttonName={tDm('closeDmConfirm.confirmText')}
				customTitle={tDm('closeDmConfirm.content')}
			/>
		);
	}, [directMessage, handleLeave, tDm]);

	const handleCloseClick = useCallback(
		(e: React.MouseEvent) => {
			e.stopPropagation();
			if (isTypeDMGroup) {
				openUnknown();
			} else {
				openCloseDmModal();
			}
		},
		[isTypeDMGroup, openUnknown, openCloseDmModal]
	);

	const ref = useRef<HTMLDivElement>(null);
	const { showContextMenu } = useDirectMessageContextMenu();
	const handleContextMenu = (event: React.MouseEvent) => {
		if (directMessage.channel_id) {
			showContextMenu(event, directMessage.channel_id, directMessage as ChannelMembersEntity);
		}
	};

	const handleClickDM = useCallback(async () => {
		if (buzzStateDM) {
			dispatch(directActions.setBuzzStateDirect({ channelId: directMessage?.channel_id || id, buzzState: null }));
		}
		joinToChatAndNavigate(id, directMessage?.type as number);
	}, [directMessage, id, currentDmGroupId, buzzStateDM, dispatch]);

	if (!directMessage) {
		return null;
	}

	return (
		<div
			onContextMenu={handleContextMenu}
			ref={ref}
			data-mz-active={isActive ? 'true' : undefined}
			className={`dm-list-item flex items-center group/itemListDm relative cursor-pointer bg-item-hover h-[42px] px-2.5 rounded-lg w-full transition-colors ${
				isActive
					? 'bg-[color-mix(in_srgb,var(--mz-accent,var(--button-theme-primary))_12%,transparent)] text-theme-primary-active before:content-[""] before:absolute before:left-0 before:top-2 before:bottom-2 before:w-[3px] before:rounded-r-full before:bg-[var(--mz-accent,var(--button-theme-primary))]'
					: 'text-theme-primary'
			}`}
			onClick={handleClickDM}
			data-e2e={generateE2eId(`chat.direct_message.chat_list`)}
		>
			<DmItemProfile
				avatar={isTypeDMGroup ? directMessage?.channel_avatar || '/assets/images/avatar-group.png' : (directMessage?.avatars?.at(-1) ?? '')}
				name={directMessage?.usernames?.[0] || ''}
				number={directMessage?.member_count || 0}
				isTypeDMGroup={isTypeDMGroup}
				highlight={isUnReadChannel || currentDmGroupId === id}
				isUnread={isUnReadChannel}
				direct={directMessage}
				channel_label={directMessage?.channel_label || ''}
			/>
			{isUnReadChannel && !isActive ? (
				<span
					aria-hidden="true"
					className="w-2 h-2 rounded-full bg-[var(--mz-orbit)] shrink-0 ml-1 group-hover/itemListDm:opacity-0 group-focus-within/itemListDm:opacity-0"
				/>
			) : null}
			{buzzStateDM?.isReset ? (
				<BuzzBadge
					mode={directMessage.type === ChannelType.CHANNEL_TYPE_DM ? ChannelStreamMode.STREAM_MODE_DM : ChannelStreamMode.STREAM_MODE_GROUP}
				/>
			) : null}
			<button
				type="button"
				className="group-hover/itemListDm:opacity-100 focus-visible:opacity-100 opacity-0 absolute right-1.5 top-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded text-theme-primary hover:bg-[var(--mz-danger-solid,#da373c)] hover:text-[var(--mz-on-danger-solid,#ffffff)] transition-colors"
				aria-label={t('close')}
				onClick={(e) => handleCloseClick(e)}
				data-e2e={generateE2eId(`chat.direct_message.chat_item.close_dm_button`)}
			>
				<MezonIcon icon={MzIcons16.mzClose} />
			</button>
		</div>
	);
}

export default memo(DMListItem);

const DmItemProfile = ({
	avatar,
	name,
	number,
	isTypeDMGroup,
	highlight,
	isUnread,
	direct,
	channel_label
}: {
	highlight: boolean;
	isUnread: boolean;
	avatar: string;
	name: string;
	number: number;
	isTypeDMGroup: boolean;
	direct: DirectEntity;
	channel_label: string;
}) => {
	const userStatus = useMemberStatus(direct?.user_ids?.[0] || '');
	const dmPeerUserId = !isTypeDMGroup ? direct?.user_ids?.[0] : undefined;
	return (
		<div
			className={`relative flex gap-2 items-center min-w-0 flex-1 text-theme-primary-hover ${isUnread ? 'font-semibold text-theme-primary-active' : highlight ? 'text-theme-primary-active' : 'text-theme-primary'}`}
		>
			<UserAvatarFrame userId={dmPeerUserId}>
				<AvatarImage
					alt={name}
					username={name}
					className="min-w-8 min-h-8 max-w-8 max-h-8"
					classNameText="font-semibold"
					srcImgProxy={createImgproxyUrl(avatar ?? '', { width: 100, height: 100, resizeType: 'fill-down' })}
					src={avatar}
				/>
			</UserAvatarFrame>

			{isTypeDMGroup ? (
				<div className="flex flex-col justify-center min-w-0">
					<span className="one-line text-start" data-e2e={generateE2eId(`chat.direct_message.chat_item.group_name`)}>
						{channel_label}
					</span>
				</div>
			) : (
				<DmInvoiceProfile name={channel_label} directId={direct?.id} userId={direct?.user_ids?.[0] || ''} status={userStatus.status} />
			)}
		</div>
	);
};

const DmInvoiceProfile = memo(({ userId, directId, status, name }: { userId: string; directId: string; status: EUserStatus; name: string }) => {
	const { t } = useTranslation('memberPage');
	const checkUserInvoice = useSelector((state) => selectStatusInVoice(state, userId));
	return (
		<>
			<div
				className={`rounded-full absolute left-5 -bottom-[3px] p-[3px] inline-flex items-center justify-center gap-1 text-sm text-theme-primary`}
				data-e2e={generateE2eId('icon.profile_status')}
			>
				<UserStatusIconClan channelId={directId} userId={userId} status={status} />
			</div>

			<div className="flex flex-col justify-center min-w-0">
				<div className="flex items-center min-w-0">
					<span className="one-line text-start leading-4" data-e2e={generateE2eId(`chat.direct_message.chat_item.username`)}>
						{name}
					</span>
					<ProNameBadge userId={userId} className="ml-1" />
				</div>
				{!!checkUserInvoice && (
					<p
						className="text-theme-muted text-xs text-start flex gap-[2px] items-center"
						data-e2e={generateE2eId(`chat.direct_message.chat_item.in_voice_status`)}
					>
						{checkUserInvoice.status === EInvoice.INVOICE ? (
							<>
								<MezonIcon icon={MzIcons16.mzSpeaker} className="text-[var(--mz-online)]" />
								{t('inVoice')}
							</>
						) : (
							<>
								<MezonIcon icon={MzIcons16.mzScreenShare} className="text-[var(--mz-online)]" />
								{t('shareScreen')}
							</>
						)}
					</p>
				)}
			</div>
		</>
	);
});
