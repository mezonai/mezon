/* eslint-disable @nx/enforce-module-boundaries */
import { useEnsureClanMember } from '@mezon/core';
import {
	getStore,
	selectChannelMemberByUserIds,
	selectCurrentChannelId,
	selectCurrentChannelType,
	selectCurrentClanId,
	selectCurrentUserId,
	selectDmGroupCurrentId,
	selectMemberByUsername,
	useAppSelector
} from '@mezon/store';
import {
	HEIGHT_PANEL_PROFILE,
	HEIGHT_PANEL_PROFILE_DM,
	HEIGHT_PANEL_PROFILE_DM_PEER,
	TITLE_MENTION_HERE,
	WIDTH_CHANNEL_LIST_BOX,
	WIDTH_CLAN_SIDE_BAR,
	WIDTH_PANEL_PROFILE,
	generateE2eId,
	getNameForPrioritize
} from '@mezon/utils';
import { ChannelStreamMode, ChannelType } from 'mezon-js';
import type { ReactNode, RefObject } from 'react';
import { Fragment, memo, useCallback, useMemo, useState } from 'react';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';
import ModalUserProfile from '../ModalUserProfile';

type ChannelHashtagProps = {
	tagUserName?: string;
	tagUserId?: string;
	mode?: number;
	isJumMessageEnabled: boolean;
	isTokenClickAble: boolean;
	tagRoleName?: string;
	tagRoleId?: string;
	mention?: string;
	onCloseTooltip?: () => void;
};

enum MentionType {
	HERE = 'HERE',
	ROLE_EXIST = 'ROLE_EXIST',
	USER_EXIST = 'USER_EXIST'
}

type UserProfilePopupProps = {
	userID: string;
	channelId?: string;
	mode?: number;
	positionShortUser: { top: number; left: number } | null;
	isDm?: boolean;
	rootRef?: RefObject<HTMLElement>;
	onClose: () => void;
	username?: string;
};

const MentionUser = ({
	mention,
	tagUserName,
	mode,
	isJumMessageEnabled,
	isTokenClickAble,
	tagUserId,
	tagRoleName,
	tagRoleId,
	onCloseTooltip
}: ChannelHashtagProps) => {
	const currentChannelId = useSelector(selectCurrentChannelId);
	const displayToken = useMemo(() => {
		if (tagRoleId) {
			return {
				display: tagRoleName,
				type: MentionType.ROLE_EXIST
			};
		}

		if (tagUserName === TITLE_MENTION_HERE) {
			return {
				display: TITLE_MENTION_HERE,
				type: MentionType.HERE
			};
		}

		if (tagUserId && tagUserName !== TITLE_MENTION_HERE) {
			return {
				display: tagUserName,
				type: MentionType.USER_EXIST
			};
		}
		if (mention) {
			return {
				display: `@${mention}`,
				type: MentionType.USER_EXIST
			};
		}
	}, [tagUserName, tagRoleName, tagUserId, tagRoleId, mention]);

	const checkAnonymous = tagUserId === process.env.NX_CHAT_APP_ANNONYMOUS_USER_ID;
	const currentDirectId = useSelector(selectDmGroupCurrentId);
	const isDM = Boolean(mode && [ChannelStreamMode.STREAM_MODE_DM, ChannelStreamMode.STREAM_MODE_GROUP].includes(mode));
	const channelId = isDM ? currentDirectId : currentChannelId;

	const [showProfileUser, setIsShowPanelChannel] = useState(false);

	const [positionShortUser, setPositionShortUser] = useState<{ top: number; left: number } | null>(null);

	const [openProfileItem, closeProfileItem] = useModal(() => {
		return (
			<UserProfilePopup
				userID={tagUserId ?? ''}
				channelId={channelId ?? ''}
				mode={mode}
				isDm={isDM}
				positionShortUser={positionShortUser}
				onClose={closeProfileItem}
				username={mention}
			/>
		);
	}, [positionShortUser]);

	const handleOpenShortUser = useCallback(
		(e: React.MouseEvent<HTMLElement, MouseEvent>) => {
			if (checkAnonymous) {
				return;
			}
			onCloseTooltip?.();
			const screenX = window.innerWidth;
			const heightPanel =
				mode === ChannelStreamMode.STREAM_MODE_CHANNEL || mode === ChannelStreamMode.STREAM_MODE_THREAD
					? HEIGHT_PANEL_PROFILE
					: tagUserId === selectCurrentUserId(getStore().getState())
						? Math.min(HEIGHT_PANEL_PROFILE_DM, window.innerHeight)
						: HEIGHT_PANEL_PROFILE_DM_PEER;
			if (window.innerHeight - e.clientY > heightPanel) {
				setPositionShortUser({
					top: e.clientY,
					left:
						e.clientX < WIDTH_CLAN_SIDE_BAR + WIDTH_CHANNEL_LIST_BOX + WIDTH_PANEL_PROFILE
							? WIDTH_CLAN_SIDE_BAR + WIDTH_CHANNEL_LIST_BOX + e.currentTarget.offsetWidth + 24
							: screenX < e.clientX + WIDTH_PANEL_PROFILE
								? screenX - WIDTH_PANEL_PROFILE
								: e.clientX
				});
			} else {
				setPositionShortUser({
					top: window.innerHeight - heightPanel,
					left:
						e.clientX < WIDTH_CLAN_SIDE_BAR + WIDTH_CHANNEL_LIST_BOX + WIDTH_PANEL_PROFILE
							? WIDTH_CLAN_SIDE_BAR + WIDTH_CHANNEL_LIST_BOX + e.currentTarget.offsetWidth + 24
							: screenX < e.clientX + WIDTH_PANEL_PROFILE
								? screenX - WIDTH_PANEL_PROFILE
								: e.clientX
				});
			}
			setIsShowPanelChannel(!showProfileUser);
			openProfileItem();
		},
		[checkAnonymous, mode, tagUserId, onCloseTooltip, openProfileItem, showProfileUser]
	);

	const renderPerLine = (render: (line: string) => ReactNode) =>
		`${displayToken?.display ?? ''}`.split('\n').map((line, index) => (
			<Fragment key={index}>
				{index > 0 && '\n'}
				{line && render(line)}
			</Fragment>
		));

	return (
		<>
			{displayToken?.type === MentionType.ROLE_EXIST &&
				renderPerLine((line) => (
					<span
						data-entity-type="MessageEntityMentionRole"
						data-user-id={tagRoleId}
						className="font-medium px-[0.1rem] rounded-sm color-mention-everyone-hover bg-mention-everyone-hover bg-mention-everyone color-mention-everyone   "
					>
						{line}
					</span>
				))}
			{displayToken?.type === MentionType.HERE && (
				<span
					className={`font-medium px-0.1 rounded-sm cursor-text whitespace-nowrap bg-mention color-mention   ${isJumMessageEnabled ? 'hover-mention underline decoration-1' : 'hover:none'}`}
				>
					{displayToken.display}
				</span>
			)}
			{displayToken?.type === MentionType.USER_EXIST &&
				renderPerLine((line) => (
					<a
						contentEditable="false"
						data-entity-type="MessageEntityMentionName"
						data-user-id={tagUserId}
						onMouseDown={!isJumMessageEnabled || isTokenClickAble ? (e) => handleOpenShortUser(e) : () => {}}
						className={`no-underline select-all cursor-pointer outline-none font-medium px-0.1 rounded-sm whitespace-nowrap bg-mention color-mention hover-mention   ${isJumMessageEnabled ? '' : 'hover:none'}`}
						suppressContentEditableWarning={true}
						data-e2e={generateE2eId('chat.channel_message.mention_user')}
					>
						{line}
					</a>
				))}
		</>
	);
};

export default memo(MentionUser);

const UserProfilePopup = ({ username, userID, channelId, mode, isDm, positionShortUser, onClose, rootRef }: UserProfilePopupProps) => {
	const currentClanId = useSelector(selectCurrentClanId);
	const getUserByUsername = useAppSelector((state) => selectMemberByUsername(state, channelId ?? '', username ?? ''));
	const getUserByUserId = useAppSelector((state) =>
		selectChannelMemberByUserIds(
			state,
			channelId ?? '',
			userID,
			mode === ChannelStreamMode.STREAM_MODE_CHANNEL || mode === ChannelStreamMode.STREAM_MODE_THREAD ? '' : '1'
		)
	)[0];

	const userGetByNameOrId = useMemo(() => {
		return getUserByUserId || getUserByUsername;
	}, [getUserByUserId, getUserByUsername]);
	const userId = userGetByNameOrId?.id ?? userID;
	useEnsureClanMember(currentClanId, userId, !isDm);

	const currentChannelType = useSelector(selectCurrentChannelType);
	const positionStyle = currentChannelType === ChannelType.CHANNEL_TYPE_STREAMING ? { right: `120px` } : { left: `${positionShortUser?.left}px` };
	const prioritizeName = getNameForPrioritize(
		userGetByNameOrId?.clan_nick ?? '',
		userGetByNameOrId?.user?.display_name ?? '',
		userGetByNameOrId?.user?.username ?? ''
	);
	const prioritizeAvt = userGetByNameOrId?.clan_avatar ? userGetByNameOrId?.clan_avatar : userGetByNameOrId?.user?.avatar_url;

	const updatedUserByUserId = {
		...userGetByNameOrId,
		prioritizeName,
		prioritizeAvt
	};

	return (
		<div
			className={`mz-glass-elevated mz-profile-panel fixed z-50 max-[480px]:!left-16 max-[700px]:!left-9 bg-outside-footer w-[300px] max-w-[89vw] rounded-xl flex flex-col duration-300 ease-in-out animate-fly_in`}
			style={{
				top: `${positionShortUser?.top}px`,
				...positionStyle
			}}
		>
			<ModalUserProfile
				onClose={onClose}
				userID={userId}
				classBanner="rounded-tl-lg rounded-tr-lg h-[105px]"
				mode={mode}
				positionType={''}
				avatar={updatedUserByUserId.prioritizeAvt}
				name={updatedUserByUserId.prioritizeName}
				isDM={isDm}
				isUserRemoved={!userId}
			/>
		</div>
	);
};
