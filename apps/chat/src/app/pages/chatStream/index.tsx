import { useEscapeKey } from '@mezon/core';
import { appActions, selectCurrentChannelLabel, selectIsShowCreateTopic, selectIsShowMemberList, useAppDispatch } from '@mezon/store';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import { memo, useEffect, useRef } from 'react';
import { useSelector } from 'react-redux';
import ChannelMain from '../channel';
import TopicDiscussionMain from '../topicDiscussion';

type ChatStreamProps = {
	topicChannelId?: string;
};

const ChatHeader = () => {
	const dispatch = useAppDispatch();
	const currentChannelLabel = useSelector(selectCurrentChannelLabel);

	const handleCloseModal = () => {
		dispatch(appActions.setIsShowChatStream(false));
		dispatch(appActions.setIsShowChatVoice(false));
	};

	return (
		<div className="mz-chat-stream-header flex flex-row items-center justify-between px-4 h-heightTopBar border-b-theme-primary bg-theme-chat text-theme-primary">
			<div className="flex flex-row items-center gap-2">
				<MezonIcon icon={MzIcons20.mzChat} className="text-[var(--mz-icon)]" />
				<span className="text-base font-semibold text-theme-primary">
					{currentChannelLabel && currentChannelLabel.length > 30 ? `${currentChannelLabel.substring(0, 30)}...` : currentChannelLabel}
				</span>
			</div>
			<button onClick={handleCloseModal} className="group/mzi text-theme-primary text-theme-primary-hover transition-colors">
				<MezonIcon icon={MzIcons20.mzClose} className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]" />
			</button>
		</div>
	);
};

const ChatStream = ({ topicChannelId }: ChatStreamProps) => {
	const dispatch = useAppDispatch();
	const isShowCreateTopic = useSelector(selectIsShowCreateTopic);
	const isShowMemberList = useSelector(selectIsShowMemberList);
	const shouldRestoreMemberListRef = useRef(isShowMemberList);
	useEscapeKey(() => dispatch(appActions.setIsShowChatStream(false)));

	useEffect(() => {
		const shouldRestoreMemberList = shouldRestoreMemberListRef.current;
		if (shouldRestoreMemberList) dispatch(appActions.setIsShowMemberList(false));
		return () => {
			if (shouldRestoreMemberList) dispatch(appActions.setIsShowMemberList(true));
		};
	}, [dispatch]);

	return (
		<div className="flex flex-col h-full max-h-full overflow-hidden">
			{isShowCreateTopic ? (
				<TopicDiscussionMain />
			) : (
				<>
					<ChatHeader />
					<div className="flex-1 overflow-hidden min-h-0">
						<ChannelMain topicChannelId={topicChannelId} />
					</div>
				</>
			)}
		</div>
	);
};

export default memo(ChatStream);
