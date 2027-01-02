import { getTagById, useAppNavigation } from '@mezon/core';
import {
	categoriesActions,
	getStore,
	getStoreAsync,
	listChannelsByUserActions,
	putFetchedChannel,
	selectChannelById,
	selectChannelDetailById,
	selectChannelFetchSuccessByClanId,
	selectClanById,
	selectClanExists,
	selectClanView,
	selectDirectById,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
import type { IChannel } from '@mezon/utils';
import { isRealClanId } from '@mezon/utils';
import { ChannelStreamMode, ChannelType } from 'mezon-js';
import type { MouseEvent } from 'react';
import { memo, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';
import { useMessageContextMenu } from '../ContextMenu';
import ModalUnknowChannel from './ModalUnknowChannel';
type ChannelHashtagProps = {
	channelHashtagId: string;
	isJumMessageEnabled: boolean;
	isTokenClickAble: boolean;
	channelLabel?: string;
	channelType?: number;
	channelPrivate?: number;
	clanId?: string;
	parentId?: string;
	channelId?: string;
	isLink?: boolean;
	linkUrl?: string;
	messageId?: string;
	directType?: number;
};

const ChannelHashtag = ({
	channelHashtagId,
	isJumMessageEnabled,
	isTokenClickAble,
	parentId,
	channelLabel,
	channelType,
	channelPrivate,
	channelId,
	clanId,
	isLink,
	linkUrl,
	messageId,
	directType
}: ChannelHashtagProps) => {
	const dispatch = useAppDispatch();
	const { t } = useTranslation('channelTopbar');
	const { showMessageContextMenu } = useMessageContextMenu();
	const jumpSearch = linkUrl ? `?${linkUrl.split('#')[0].split('?')[1] ?? ''}` : '';
	const handleLinkContextMenu = useCallback(
		(event: MouseEvent<HTMLElement>) => {
			if (!linkUrl || !messageId) return;
			event.preventDefault();
			event.stopPropagation();
			showMessageContextMenu(event, messageId, ChannelStreamMode.STREAM_MODE_CHANNEL, false, { linkContent: linkUrl, isLinkContent: true });
		},
		[linkUrl, messageId, showMessageContextMenu]
	);
	const isClanView = useSelector(selectClanView);
	const { toChannelPage, toDmGroupPage, navigate } = useAppNavigation();
	const direct = useAppSelector((state) => (directType === undefined ? undefined : selectDirectById(state, channelHashtagId)));

	const storedChannel = useAppSelector((state) => selectChannelById(state, channelHashtagId)) || undefined;
	const channelDetail = useAppSelector((state) => selectChannelDetailById(state, channelHashtagId));
	const knownClanId = storedChannel?.clan_id || channelDetail?.clan_id;
	const channelClanId = isRealClanId(knownClanId) ? knownClanId : clanId || '';
	const clanExist = useAppSelector((state) => selectClanExists(state, channelClanId));
	const checkFetchChannel = useAppSelector((state) => selectChannelFetchSuccessByClanId(state, clanId || ''));
	const metaVisible =
		channelType === ChannelType.CHANNEL_TYPE_THREAD ? !!parentId && !!getTagById(parentId) && !channelPrivate : !checkFetchChannel;
	const sentChannel = useMemo<IChannel | undefined>(
		() =>
			metaVisible && channelType !== undefined && channelLabel && clanId && clanExist
				? {
						id: channelHashtagId,
						channel_id: channelHashtagId,
						channel_label: channelLabel,
						channel_private: channelPrivate,
						clan_id: clanId,
						parent_id: parentId,
						type: channelType
					}
				: undefined,
		[metaVisible, channelHashtagId, channelLabel, channelType, channelPrivate, clanId, parentId, clanExist]
	);
	const channel = storedChannel || sentChannel || channelDetail;
	const parentChannel = getTagById(parentId);
	const threadNeedsDetail = channelType === ChannelType.CHANNEL_TYPE_THREAD && clanExist && !storedChannel && !metaVisible;

	const [openUnknown, closeUnknown] = useModal(() => {
		return <ModalUnknowChannel onClose={closeUnknown} />;
	}, []);

	const checkGetChannelData = checkFetchChannel && !channel;

	const handleClick = useCallback(async () => {
		if (!clanExist && (storedChannel || channelDetail)) {
			if (isClanView) openUnknown();
			return;
		}
		const store = await getStoreAsync();
		if (clanId) {
			const clan = selectClanById(channelClanId)(store.getState());
			if (!clan) {
				openUnknown();
				return;
			}
			if (!channel && threadNeedsDetail && channelDetail === undefined && channelHashtagId) {
				const action = await dispatch(listChannelsByUserActions.fetchChannelDetail({ channelId: channelHashtagId }));
				const detail = listChannelsByUserActions.fetchChannelDetail.fulfilled.match(action)
					? action.payload
					: selectChannelDetailById(getStore().getState(), channelHashtagId);
				if (detail === undefined) return;
				if (!detail) {
					openUnknown();
					return;
				}
				const detailClanId = isRealClanId(detail.clan_id) ? detail.clan_id : clanId;
				const opened = putFetchedChannel(dispatch, detailClanId, detail);
				dispatch(categoriesActions.setCtrlKFocusChannel({ id: opened.id, parentId: opened.parent_id ?? '' }));
				navigate(toChannelPage(opened.id, detailClanId) + jumpSearch);
				return;
			}
			if (checkFetchChannel && !channel) {
				openUnknown();
				return;
			}
			if (!checkFetchChannel && !channel && channelHashtagId) {
				const channelUrl = toChannelPage(channelHashtagId, clanId);
				dispatch(categoriesActions.setCtrlKFocusChannel({ id: channelHashtagId, parentId: parentId ?? '' }));
				navigate(channelUrl + jumpSearch);
			}
		}

		if (!channel && !parentId) return;

		if (channel) {
			const channelUrl = toChannelPage(channel?.id, channelClanId);
			dispatch(categoriesActions.setCtrlKFocusChannel({ id: channel?.id, parentId: channel?.parent_id ?? '' }));
			navigate(channelUrl + jumpSearch);
			return;
		}
		if (channelId && clanId && parentId) {
			const channelUrl = toChannelPage(channelId, clanId);
			dispatch(categoriesActions.setCtrlKFocusChannel({ id: channelId, parentId }));
			navigate(channelUrl + jumpSearch);
		}
	}, [
		channel,
		channelClanId,
		storedChannel,
		clanExist,
		isClanView,
		channelDetail,
		checkFetchChannel,
		channelHashtagId,
		clanId,
		dispatch,
		navigate,
		threadNeedsDetail,
		toChannelPage,
		jumpSearch
	]);

	const tokenClickAble = () => {
		if (!isJumMessageEnabled || isTokenClickAble) {
			handleClick();
		}
	};

	if (directType !== undefined) {
		return (
			<span
				data-copy-text={linkUrl}
				onClick={() => (!isJumMessageEnabled || isTokenClickAble) && navigate(toDmGroupPage(channelHashtagId, directType) + jumpSearch)}
				onContextMenu={handleLinkContextMenu}
				className={`no-underline font-medium rounded-sm inline whitespace-nowrap cursor-pointer bg-mention color-mention ${!isJumMessageEnabled ? 'hover-mention' : 'cursor-text'}`}
			>
				<MezonIcon
					icon={directType === ChannelType.CHANNEL_TYPE_GROUP ? MzIcons16.mzFriends : MzIcons16.mzUser}
					className="inline-block -mt-[0.2rem]"
				/>
				<span className="inline-block max-w-[15rem] truncate align-bottom">{direct?.channel_label || t('directMessage')}</span>
				<MezonIcon icon={MzIcons16.mzChevronRight} className="inline-block -mt-[0.2rem] opacity-70" />
				<MezonIcon icon={MzIcons16.mzChat} className="inline-block -mt-[0.2rem]" />
			</span>
		);
	}

	const isTextChannel = channel?.type === ChannelType.CHANNEL_TYPE_CHANNEL;
	const isStreamingChannel = channel?.type === ChannelType.CHANNEL_TYPE_STREAMING;
	const isThreadChannel = channel?.type === ChannelType.CHANNEL_TYPE_THREAD || (metaVisible && parentId && parentChannel);
	const isAppChannel = channel?.type === ChannelType.CHANNEL_TYPE_APP;
	const isVoiceChannel = channel?.type === ChannelType.CHANNEL_TYPE_MEZON_VOICE;

	const existHashtagAndChannelView = channelHashtagId && !isClanView && channel?.id;
	const isValidChannel =
		clanExist && (isTextChannel || isStreamingChannel || isThreadChannel || isVoiceChannel || existHashtagAndChannelView || isAppChannel);

	return isValidChannel ? (
		<span
			data-entity-type="MessageEntityHashtag"
			data-id={channel?.id || channelHashtagId}
			data-copy-text={linkUrl}
			onClick={tokenClickAble}
			onContextMenu={handleLinkContextMenu}
			className={`no-underline font-medium rounded-sm ${isStreamingChannel ? 'inline-flex items-center gap-0.5 align-baseline' : 'inline'} whitespace-nowrap cursor-pointer bg-mention color-mention ${!isJumMessageEnabled ? 'hover-mention' : 'cursor-text'}`}
		>
			{isVoiceChannel ? (
				channel.channel_private ? (
					<MezonIcon icon={MzIcons16.mzSpeakerLock} className={`inline mt-[-0.2rem]`} />
				) : (
					<MezonIcon icon={MzIcons16.mzSpeaker} className={`inline mt-[-0.2rem]`} />
				)
			) : isStreamingChannel ? (
				<MezonIcon icon={MzIcons16.mzLive} className="shrink-0 text-[#3297FF]" />
			) : isAppChannel ? (
				<MezonIcon icon={MzIcons16.mzChannelApp} className={`inline mt-[-0.2rem]`} />
			) : isTextChannel ? (
				channel?.age_restricted === 1 ? (
					<MezonIcon icon={MzIcons16.mzChannelWarning} className={`inline-block -mt-[0.2rem]`} />
				) : !channel.channel_private || channel.channel_private === 0 ? (
					<MezonIcon icon={MzIcons16.mzChannel} className={`inline-block -mt-[0.2rem]`} />
				) : (
					<MezonIcon icon={MzIcons16.mzChannelPrivate} className={`inline-block -mt-[0.2rem]`} />
				)
			) : isThreadChannel ? (
				(channel && (!channel.channel_private || channel.channel_private === 0)) || parentId ? (
					<MezonIcon icon={MzIcons16.mzThread} className={`inline-block -mt-[0.2rem]`} />
				) : (
					<MezonIcon icon={MzIcons16.mzThreadPrivate} className={`inline-block -mt-[0.2rem]`} />
				)
			) : null}
			<span className="inline">{channel ? channel.channel_label : channelLabel || null}</span>
			{jumpSearch && (
				<>
					<MezonIcon icon={MzIcons16.mzChevronRight} className="inline-block -mt-[0.2rem] opacity-70" />
					<MezonIcon
						icon={/[?&]messageId=/.test(jumpSearch) ? MzIcons16.mzChat : MzIcons16.mzTopic}
						className="inline-block -mt-[0.2rem]"
					/>
				</>
			)}
		</span>
	) : (
		<PrivateChannel
			onClick={handleClick}
			onContextMenu={handleLinkContextMenu}
			isLink={isLink}
			linkUrl={linkUrl}
			channelLabel={clanExist && metaVisible ? channelLabel : ''}
			checkGetChannelData={checkGetChannelData}
		/>
	);
};

export default memo(ChannelHashtag);
function PrivateChannel({
	onClick,
	onContextMenu,
	isLink,
	linkUrl,
	channelLabel,
	checkGetChannelData
}: {
	onClick: () => void;
	onContextMenu: (event: MouseEvent<HTMLElement>) => void;
	isLink?: boolean;
	linkUrl?: string;
	channelLabel?: string;
	checkGetChannelData: boolean;
}) {
	const { t } = useTranslation('message');
	return (
		<span
			data-copy-text={linkUrl}
			onClick={onClick}
			onContextMenu={onContextMenu}
			className={`px-0.1 items-center rounded-sm inline-flex w-fit whitespace-nowrap color-mention bg-mention relative top-[3px] cursor-pointer`}
		>
			{channelLabel ? null : <MezonIcon icon={MzIcons16.mzLock} />}
			<span className={`${isLink ? 'italic' : ''}`}>{channelLabel && !checkGetChannelData ? channelLabel : t('noAccess')}</span>
		</span>
	);
}
