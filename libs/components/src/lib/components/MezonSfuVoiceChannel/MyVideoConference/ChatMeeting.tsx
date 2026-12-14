import { selectAllAccount, selectExternalChatUnread, selectOpenExternalChatBox, voiceActions } from '@mezon/store';
import { MezonIcon, MzIcons16 } from '@mezon/ui';
import { createImgproxyUrl } from '@mezon/utils';
import { safeJSONParse } from 'mezon-js';
import React, { forwardRef, useCallback, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { ProNameBadge, UserAvatarFrame } from '../../ProfileBadges';

interface MessageExternal {
	id: string;
	timestamp?: number;
	name?: string;
	content?: string;
	avatar?: string;
	isMe?: boolean;
}

export type ExternalChatRef = {
	setMessages: React.Dispatch<React.SetStateAction<string[]>>;
};

interface ChatStreamExternalProps {
	handleWriteChatExternal: (message: string) => void;
	userId: string;
	name?: string;
	avatar?: string;
}

const ChatStreamExternal = forwardRef<ExternalChatRef, ChatStreamExternalProps>(({ name, avatar, handleWriteChatExternal, userId }, ref) => {
	const openChatBox = useSelector(selectOpenExternalChatBox);
	const profile = useSelector(selectAllAccount);
	const [messages, setMessages] = useState<string[]>([]);
	const dispatch = useDispatch();
	useImperativeHandle(ref, () => ({
		setMessages
	}));

	const handleSendMessage = (event: React.KeyboardEvent<HTMLInputElement>) => {
		if (!event.shiftKey && event.key === 'Enter') {
			const value = event.currentTarget.value.trim();

			if (!value) return;

			const message: MessageExternal = {
				id: userId,
				content: value,
				timestamp: Date.now(),
				name: name || profile?.user?.display_name || profile?.user?.username || '',
				avatar: profile?.user?.avatar_url || avatar || ''
			};

			handleWriteChatExternal(JSON.stringify(message));

			event.currentTarget.value = '';
			setMessages((pre) => [...pre, JSON.stringify({ ...message, isMe: true })]);
		}
	};

	const messagesContainerRef = useRef<HTMLDivElement>(null);

	React.useEffect(() => {
		const container = messagesContainerRef.current;

		if (!container) return;

		const threshold = 50;

		const isAtBottom = container.scrollHeight - container.scrollTop - container.clientHeight <= threshold;

		if (!isAtBottom) {
			container.scrollTo({
				top: container.scrollHeight,
				behavior: 'smooth'
			});
		}
	}, [messages]);

	const handleClose = useCallback(() => {
		dispatch(voiceActions.setToggleChatBox());
	}, [dispatch]);
	return (
		<>
			{openChatBox && (
				<div className="max-w-[480px] bg-theme-setting-nav border-l border-color-primary min-w-[300px] w-1/4 h-full flex-col flex p-2 py-4 gap-2 select-text text-theme-primary">
					<div className="flex justify-between p-3 items-center text-theme-primary-active font-semibold border-b border-color-primary">
						<div>External Message Chat</div>
						<div
							onClick={handleClose}
							className="cursor-pointer bg-item-hover text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)] p-2 rounded-full text-sm"
						>
							<MezonIcon icon={MzIcons16.mzClose} />
						</div>
					</div>
					<div ref={messagesContainerRef} className="flex-1 bg-theme-chat rounded-md flex flex-col gap-2 overflow-y-auto thread-scroll">
						{messages.map((message) => (
							<MessageItem key={message} message={message} />
						))}
					</div>

					<div id="external_chat" className="w-full h-10">
						<input
							placeholder="Write your thought..."
							className="text-theme-primary-active placeholder:text-[var(--text-muted)] bg-theme-input border border-theme-primary w-full h-full rounded-full outline-none px-4"
							onKeyDown={handleSendMessage}
						/>
					</div>
				</div>
			)}
		</>
	);
});

ChatStreamExternal.displayName = 'ChatStreamExternal';

const MessageItem = ({ message }: { message: string }) => {
	const parsed = safeJSONParse(message) as MessageExternal;

	const senderUserId = parsed?.id?.trim() || undefined;
	const nameSender = parsed.name || 'Guest';
	const avatarUrl = parsed.avatar || '';
	const iseMe = parsed?.isMe;
	const time = useMemo(() => {
		const timestamp = parsed?.timestamp || Date.now();
		const date = new Date(timestamp);

		const hours = date.getHours().toString().padStart(2, '0');
		const minutes = date.getMinutes().toString().padStart(2, '0');

		return `${hours}:${minutes}`;
	}, []);

	return (
		<div className={`flex gap-2 p-2 text-theme-primary ${iseMe ? 'flex-row-reverse' : 'flex-row'}`}>
			<div className="flex-shrink-0 pt-1">
				<UserAvatarFrame userId={senderUserId}>
					{avatarUrl ? (
						<img
							src={createImgproxyUrl(avatarUrl, { width: 100, height: 100, resizeType: 'fill-down' })}
							alt={nameSender}
							className="w-8 h-8 rounded-full object-cover"
						/>
					) : (
						<div className="w-8 h-8 rounded-full btn-primary flex items-center justify-center text-sm font-semibold">
							{nameSender.charAt(0).toUpperCase()}
						</div>
					)}
				</UserAvatarFrame>
			</div>

			<div className={`flex flex-col min-w-0  ${iseMe && 'items-end'}`}>
				<p
					className={`text-base font-semibold leading-5 gap-2 flex items-center text-theme-primary-active ${iseMe ? 'flex-row-reverse' : 'flex-row'}`}
				>
					<span className="inline-flex items-center">
						{nameSender}
						<ProNameBadge userId={senderUserId} className="ml-1" />
					</span>
					<span className="font-normal text-xs text-theme-muted">{time}</span>
				</p>

				<p className="text-sm break-words max-w-64">{parsed.content}</p>
			</div>
		</div>
	);
};

export const ExternalChatUnreadBadge = React.memo(() => {
	const unreadCount = useSelector(selectExternalChatUnread);
	const badgeLabel = unreadCount > 99 ? '99+' : String(unreadCount);

	if (!unreadCount || unreadCount <= 0) {
		return null;
	}

	return (
		<span className="pointer-events-none absolute -right-2 -top-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--mz-danger-solid,#da373c)] px-1 text-[10px] font-semibold leading-none text-[var(--mz-on-danger-solid,#ffffff)]">
			{badgeLabel}
		</span>
	);
});

ExternalChatUnreadBadge.displayName = 'ExternalChatUnreadBadge';

export default ChatStreamExternal;
