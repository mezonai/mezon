import { TopicHeader } from '@mezon/components';
import { useEscapeKey } from '@mezon/core';
import { selectCurrentChannelId, selectCurrentTopicId, topicsActions, useAppDispatch } from '@mezon/store';
import { useCallback } from 'react';
import { useSelector } from 'react-redux';
import TopicDiscussionBox from './TopicDiscussionBox';
import TopicReactionEmojiPanel from './TopicReactionEmojiPanel';

const TopicDiscussionMain = () => {
	const dispatch = useAppDispatch();
	const currentTopicId = useSelector(selectCurrentTopicId);
	const currentChannelId = useSelector(selectCurrentChannelId);
	const setIsShowCreateTopic = useCallback(
		(isShowCreateTopic: boolean) => {
			dispatch(topicsActions.setIsShowCreateTopic(isShowCreateTopic));
		},
		[currentChannelId, dispatch]
	);

	useEscapeKey(() => {
		setIsShowCreateTopic(false);
		dispatch(topicsActions.setCurrentTopicId(''));
		dispatch(topicsActions.setFocusTopicBox(false));
	});

	return (
		<div className="relative flex flex-col h-full overflow-hidden bg-theme-chat border-l border-color-primary">
			<TopicHeader />
			<div className="flex flex-col flex-1 min-h-0 overflow-hidden">
				<TopicDiscussionBox currentTopicId={currentTopicId || ''} />
			</div>
			<TopicReactionEmojiPanel />
		</div>
	);
};

export default TopicDiscussionMain;
