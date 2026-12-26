import { useAuth, useChatReaction, useUserById } from '@mezon/core';
import { getStore, selectClickedOnTopicStatus, selectCurrentChannel, selectEmojiSrcById, useAppSelector } from '@mezon/store';
import { MezonIcon, MzIcons20, NameComponent } from '@mezon/ui';
import type { EmojiDataOptionals, IMessageWithUser, SenderInfoOptionals } from '@mezon/utils';
import { calculateTotalCount, createImgproxyUrl, getSrcEmoji, isPublicChannel } from '@mezon/utils';
import type { ForwardedRef } from 'react';
import { Fragment, forwardRef, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { AvatarImage } from '../../AvatarImage/AvatarImage';
import { ProNameBadge, UserAvatarFrame } from '../../ProfileBadges';

type UserReactionPanelProps = {
	emojiShowPanel: EmojiDataOptionals;
	message: IMessageWithUser;
	isTopic: boolean;
};

const UserReactionPanel = forwardRef(({ emojiShowPanel, message, isTopic }: UserReactionPanelProps, ref: ForwardedRef<HTMLDivElement>) => {
	const isFocusTopicBox = useSelector(selectClickedOnTopicStatus);

	const { reactionMessageDispatch } = useChatReaction();
	const userId = useAuth();

	const removeEmojiSender = async (id: string, emoji_id: string, emoji: string, message_sender_id: string, countRemoved: number) => {
		const store = getStore();
		const currentChannel = selectCurrentChannel(store.getState());

		await reactionMessageDispatch({
			id,
			messageId: message?.id,
			emoji_id: emojiShowPanel?.emojiId ?? '',
			emoji: emojiShowPanel?.emoji ?? '',
			count: countRemoved,
			message_sender_id,
			action_delete: true,
			is_public: isPublicChannel(currentChannel),
			clanId: currentChannel?.clan_id ?? '',
			channelId: isTopic ? currentChannel?.id || '' : (message?.channel_id ?? ''),
			isFocusTopicBox,
			channelIdOnMessage: message?.channel_id
		});
	};

	const hideSenderOnPanel = useCallback((emojiData: EmojiDataOptionals, senderId: string) => {
		const newEmojiData = { ...emojiData };
		if (newEmojiData.senders) {
			newEmojiData.senders = newEmojiData.senders.filter((sender) => sender.sender_id !== senderId);
		}
		return newEmojiData;
	}, []);

	const count = calculateTotalCount(emojiShowPanel?.senders ?? []);

	return (
		// eslint-disable-next-line react/jsx-no-useless-fragment
		<>
			{count > 0 && (
				<div className=" flex flex-col justify-center  ">
					<div
						onClick={(e) => e.stopPropagation()}
						className={`mz-glass-elevated mz-reaction-panel z-50 w-[18rem] bg-theme-pop border-theme-primary shadow-lg rounded-lg min-h-5 max-h-[25rem] ${window.innerWidth < 640 ? 'flex flex-col justify-center' : 'p-1 bottom-0'}`}
					>
						<PanelHeader emojiId={emojiShowPanel?.emojiId} emojiName={emojiShowPanel?.emoji ?? ''} count={count} />
						<div
							ref={ref}
							tabIndex={-1}
							className="flex flex-col gap-1 p-1 max-h-40 overflow-y-auto hide-scrollbar focus-visible:outline-none"
						>
							{emojiShowPanel?.senders.map((sender: SenderInfoOptionals, index: number) => {
								if (sender.count && sender.count > 0) {
									return (
										<Fragment key={`${index}_${sender.sender_id}`}>
											<SenderItem
												sender={sender}
												emojiShowPanel={emojiShowPanel}
												userId={userId}
												removeEmojiSender={removeEmojiSender}
												hideSenderOnPanel={hideSenderOnPanel}
											/>
										</Fragment>
									);
								}
								return null;
							})}
						</div>
					</div>
				</div>
			)}
		</>
	);
});

UserReactionPanel.displayName = 'UserReactionPanel';

export default UserReactionPanel;

type PanelHeaderProps = {
	emojiId: string | undefined;
	emojiName: string;
	count: number;
};

const PanelHeader: React.FC<PanelHeaderProps> = ({ emojiId, emojiName, count }) => {
	const emojiSrc = useAppSelector((state) => selectEmojiSrcById(state, emojiId ?? ''));
	return (
		<div>
			<div className="flex flex-row items-center gap-2 p-2 text-theme-primary border-b-theme-primary">
				<img src={getSrcEmoji(emojiId ?? '', emojiSrc)} className="w-5 h-5 min-h-5 min-w-5 object-contain" alt="" />
				<p className="text-sm">{count}</p>
				<p title={emojiName} className="text-sm text-theme-secondary truncate max-w-[200px] overflow-hidden">
					{emojiName}
				</p>
			</div>
		</div>
	);
};

type SenderItemProps = {
	sender: any;
	emojiShowPanel: any;
	userId: any;
	removeEmojiSender: (id: string, emoji_id: string, emoji: string, message_sender_id: string, countRemoved: number) => Promise<void>;
	hideSenderOnPanel: (emojiData: any, senderId: string) => void;
};

const SenderItem: React.FC<SenderItemProps> = ({ sender, emojiShowPanel, userId, removeEmojiSender, hideSenderOnPanel }) => {
	const { t } = useTranslation('userProfile');
	const handleRemoveEmojiSender = async (e: React.MouseEvent<HTMLDivElement>) => {
		e.stopPropagation();
		await removeEmojiSender(
			emojiShowPanel?.id ?? '',
			emojiShowPanel?.emojiId ?? '',
			emojiShowPanel?.emoji ?? '',
			sender?.sender_id ?? '',
			sender?.count ?? 0
		);

		hideSenderOnPanel(emojiShowPanel, sender.sender_id ?? '');
	};

	const user = useUserById(sender.sender_id);

	return (
		<div className="flex flex-row items-center gap-2 px-1">
			<div className="w-8 h-8 shrink-0">
				<UserAvatarFrame userId={sender?.sender_id}>
					<AvatarImage
						className="w-8 h-8"
						alt="user avatar"
						useUserPlaceholder
						username={user?.clan_nick || user?.user?.display_name || user?.user?.username}
						srcImgProxy={createImgproxyUrl((user?.clan_avatar || user?.user?.avatar_url) ?? '', {
							width: 100,
							height: 100,
							resizeType: 'fill-down'
						})}
						src={user?.clan_avatar || user?.user?.avatar_url}
					/>
				</UserAvatarFrame>
			</div>

			<div className="flex flex-1 items-center min-w-0 max-w-[150px]">
				<NameComponent
					id={sender.sender_id ?? ''}
					name={user?.clan_nick || user?.user?.display_name || user?.user?.username || t('labels.noInformationShort')}
				/>
				<ProNameBadge userId={sender?.sender_id} className="ml-1 shrink-0" />
			</div>
			<p className="text-xs text-theme-secondary">{sender.count}</p>
			{sender.sender_id === userId.userId && sender.count && sender.count > 0 && (
				<div onClick={handleRemoveEmojiSender} className="cursor-pointer text-theme-primary hover:text-red-500 group/mzi">
					<MezonIcon icon={MzIcons20.mzClose} className="text-[var(--mz-icon)] group-hover/mzi:text-red-500" />
				</div>
			)}
		</div>
	);
};
