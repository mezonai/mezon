import { channelsActions, directActions, fetchUserChannels, messagesActions } from '@mezon/store';
import { notificationService } from '@mezon/utils';
import { ChannelType } from 'mezon-js';
import type { ShouldRevalidateFunction } from 'react-router-dom';
import type { CustomLoaderFunction } from './appLoader';

let linkJumpOnlyDirectId = '';

export const directMessageLoader: CustomLoaderFunction = async ({ params, request, dispatch }) => {
	const { directId, type } = params;
	if (!directId) {
		throw new Error('DirectMessage ID null');
	}
	const messageId = new URL(request.url).searchParams.get('messageId') || '';
	const isLinkJumpOnly = linkJumpOnlyDirectId === directId;
	linkJumpOnlyDirectId = '';
	if (isLinkJumpOnly && messageId) {
		dispatch(messagesActions.jumpToMessage({ clanId: '0', channelId: directId, messageId, mode: Number(type) }));
		return null;
	}
	if (directId && type && Number(type) === ChannelType.CHANNEL_TYPE_GROUP) {
		dispatch(
			fetchUserChannels({
				channelId: directId,
				isGroup: true
			})
		);
	}
	await dispatch(
		directActions.joinDirectMessage({
			directMessageId: directId,
			channelName: '',
			type: Number(type),
			messageId
		})
	);
	dispatch(channelsActions.setPreviousChannels({ clanId: '0', channelId: directId }));
	dispatch(directActions.setDmGroupCurrentId(directId));
	notificationService.setCurrentChannelId(directId);

	return null;
};

export const shouldRevalidateDirect: ShouldRevalidateFunction = (ctx) => {
	const { currentParams, nextParams, currentUrl, nextUrl } = ctx;
	const { directId: currentChannelId } = currentParams;
	const { directId: nextChannelId } = nextParams;

	if (currentChannelId !== nextChannelId) {
		return true;
	}
	const nextMessageId = nextUrl.searchParams.get('messageId');
	const isSameUrl = currentUrl.pathname + currentUrl.search === nextUrl.pathname + nextUrl.search;
	if (nextMessageId && (isSameUrl || nextMessageId !== currentUrl.searchParams.get('messageId'))) {
		linkJumpOnlyDirectId = nextChannelId || '';
		return true;
	}
	return false;
};
