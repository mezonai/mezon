import type { AppDispatch } from '@mezon/store';
import {
	appActions,
	channelsActions,
	getFirstMessageOfTopic,
	getStore,
	messagesActions,
	quickMenuActions,
	selectChannelById,
	selectCurrentChannelId,
	selectCurrentTopicId,
	selectIsShowCreateTopic,
	threadsActions,
	toastActions,
	topicsActions
} from '@mezon/store';
import i18n from '@mezon/translations';
import { QUICK_MENU_TYPE } from '@mezon/utils';
import { ChannelType } from 'mezon-js';
import type { ShouldRevalidateFunction } from 'react-router-dom';
import type { CustomLoaderFunction } from './appLoader';

const TOPIC_FETCH_TIMEOUT = 15000;

let linkJumpOnlyChannelId = '';

const getLinkTarget = (url: URL) => ({
	messageId: url.searchParams.get('messageId') || '',
	topicId: url.searchParams.get('topicId') || ''
});

const waitForTopicFetch = (topicId: string) =>
	new Promise<boolean>((resolve) => {
		const store = getStore();
		let started = false;
		const isDone = () => {
			const pending = store.getState().messages.loadingRequestsByChannel?.[topicId] || 0;
			started = started || pending > 0;
			return started && pending === 0;
		};
		const timer = setTimeout(() => {
			unsubscribe();
			resolve(false);
		}, TOPIC_FETCH_TIMEOUT);
		const unsubscribe = store.subscribe(() => {
			if (!isDone()) return;
			clearTimeout(timer);
			unsubscribe();
			resolve(true);
		});
		isDone();
	});

const openLinkedTopic = async (dispatch: AppDispatch, clanId: string, channelId: string, topicId: string, messageId: string) => {
	const state = getStore().getState();
	const isTopicOpen = selectIsShowCreateTopic(state) && selectCurrentTopicId(state) === topicId;
	if (!isTopicOpen) {
		dispatch(topicsActions.setIsShowCreateTopic(true));
		dispatch(threadsActions.setIsShowCreateThread({ channelId, isShowCreateThread: false }));
		dispatch(topicsActions.setCurrentTopicId(topicId));
		dispatch(getFirstMessageOfTopic({ topicId })).then((action) => {
			if (!getFirstMessageOfTopic.rejected.match(action) || selectCurrentTopicId(getStore().getState()) !== topicId) return;
			dispatch(topicsActions.setIsShowCreateTopic(false));
			dispatch(topicsActions.setCurrentTopicId(''));
		});
	}
	if (!messageId || (!isTopicOpen && !(await waitForTopicFetch(topicId)))) return;
	if (selectCurrentTopicId(getStore().getState()) !== topicId) return;
	const jump = await dispatch(messagesActions.jumpToMessage({ clanId, channelId, messageId, topicId }));
	if (messagesActions.jumpToMessage.fulfilled.match(jump) && !jump.payload) {
		dispatch(toastActions.addToast({ message: i18n.t('message:messageDeleteReply'), type: 'error' }));
	}
};

let linkedChatChannelId = '';

export const isLinkedChatChannel = (channelId?: string) => !!channelId && channelId === linkedChatChannelId;

const openLinkedChatPanel = (dispatch: AppDispatch, channelId: string, channelType?: number) => {
	if (!isLinkedChatChannel(channelId) || selectCurrentChannelId(getStore().getState()) !== channelId) return;
	if (channelType === ChannelType.CHANNEL_TYPE_MEZON_VOICE) {
		dispatch(appActions.setIsShowChatVoice(true));
	} else if (channelType === ChannelType.CHANNEL_TYPE_STREAMING) {
		dispatch(appActions.setIsShowChatStream(true));
	}
};

export const channelLoader: CustomLoaderFunction = async ({ params, request, dispatch }) => {
	const { channelId, clanId, canvasId } = params;
	const { messageId, topicId } = getLinkTarget(new URL(request.url));
	if (!channelId || !clanId) {
		throw new Error('Channel ID null');
	}
	linkedChatChannelId = topicId || messageId ? channelId : '';

	const isLinkJumpOnly = linkJumpOnlyChannelId === channelId;
	linkJumpOnlyChannelId = '';
	if (isLinkJumpOnly) {
		openLinkedChatPanel(dispatch, channelId, selectChannelById(getStore().getState(), channelId)?.type);
		if (topicId) {
			openLinkedTopic(dispatch, clanId, channelId, topicId, messageId);
		} else if (messageId) {
			dispatch(messagesActions.jumpToMessage({ clanId, channelId, messageId }));
		}
		return null;
	}

	dispatch(quickMenuActions.listQuickMenuAccess({ channelId, menuType: QUICK_MENU_TYPE.QUICK_MENU }));
	dispatch(channelsActions.joinChannel({ clanId, channelId, noFetchMembers: false, messageId: topicId ? '' : messageId })).then((action) => {
		if (channelsActions.joinChannel.fulfilled.match(action)) {
			openLinkedChatPanel(dispatch, channelId, action.payload?.type);
		}
	});
	dispatch(channelsActions.setPreviousChannels({ clanId, channelId }));
	dispatch(topicsActions.setIsShowCreateTopic(false));
	dispatch(topicsActions.setCurrentTopicId(''));
	if (!canvasId) {
		dispatch(appActions.setIsShowCanvas(false));
	}
	dispatch(topicsActions.setFocusTopicBox(false));
	dispatch(threadsActions.setFocusThreadBox(false));
	dispatch(threadsActions.hideThreadModal());
	if (topicId) {
		openLinkedTopic(dispatch, clanId, channelId, topicId, messageId);
	}
	return null;
};

export const shouldRevalidateChannel: ShouldRevalidateFunction = (ctx) => {
	const { currentParams, nextParams, currentUrl, nextUrl } = ctx;
	const { channelId: currentChannelId } = currentParams;
	const { channelId: nextChannelId } = nextParams;
	if (currentChannelId !== nextChannelId) {
		return true;
	}
	const current = getLinkTarget(currentUrl);
	const next = getLinkTarget(nextUrl);
	const isSameUrl = currentUrl.pathname + currentUrl.search === nextUrl.pathname + nextUrl.search;
	const hasNewLinkTarget =
		Boolean(next.messageId || next.topicId) && (isSameUrl || next.messageId !== current.messageId || next.topicId !== current.topicId);
	if (hasNewLinkTarget) {
		linkJumpOnlyChannelId = nextChannelId || '';
	}
	return hasNewLinkTarget;
};
