import { useAuth, useChatReaction, useUserById } from '@mezon/core';
import {
	getStore,
	selectChannelMemberByUserId,
	selectClanMemberInLoadedClans,
	selectClanView,
	selectClickedOnTopicStatus,
	selectCurrentChannel,
	selectCurrentClanId,
	selectEmojiSrcById,
	selectMemberByIdAndClanId,
	selectMemberDMByUserId,
	selectRolesClanEntities,
	useAppDispatch,
	useAppSelector,
	usersClanActions
} from '@mezon/store';
import { MezonIcon, MzIcons20, NameComponent } from '@mezon/ui';
import type { EmojiDataOptionals, IMessageWithUser, SenderInfoOptionals } from '@mezon/utils';
import { calculateTotalCount, createImgproxyUrl, getSrcEmoji, isPublicChannel, isRealClanId } from '@mezon/utils';
import type { ForwardedRef } from 'react';
import { Fragment, forwardRef, useCallback, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { shallowEqual, useSelector } from 'react-redux';
import { AvatarImage } from '../../AvatarImage/AvatarImage';
import { ProNameBadge, UserAvatarFrame } from '../../ProfileBadges';

type UserReactionPanelProps = {
	emojiShowPanel: EmojiDataOptionals;
	message: IMessageWithUser;
	isTopic: boolean;
};

const UserReactionPanel = forwardRef(({ emojiShowPanel, message, isTopic }: UserReactionPanelProps, ref: ForwardedRef<HTMLDivElement>) => {
	const dispatch = useAppDispatch();
	const isFocusTopicBox = useSelector(selectClickedOnTopicStatus);
	const isClanView = useAppSelector(selectClanView);
	const currentClanId = useAppSelector(selectCurrentClanId);
	const targetClanId = message?.clan_id && isRealClanId(message.clan_id) ? message.clan_id : (currentClanId ?? '');
	const clanEntities = useAppSelector((state) => (targetClanId ? state?.usersClan?.byClans?.[targetClanId]?.entities?.entities : undefined));
	const profileCache = useAppSelector((state) => (targetClanId ? state?.usersClan?.byClans?.[targetClanId]?.profileCache : undefined));
	const profileNotFound = useAppSelector((state) => (targetClanId ? state?.usersClan?.byClans?.[targetClanId]?.profileNotFound : undefined));
	const profileCacheEpochKey = useAppSelector((state) => {
		const reconnectEpoch = state?.usersClan?.reconnectEpoch ?? 0;
		const clanEpoch = targetClanId ? (state?.usersClan?.byClans?.[targetClanId]?.profileCacheEpoch ?? 0) : 0;
		return `${reconnectEpoch}:${clanEpoch}`;
	});
	const attemptedLookupRef = useRef<{ clanId: string; cacheEpoch: string; ids: Set<string> }>({ clanId: '', cacheEpoch: '', ids: new Set() });

	const missingSenderKey = useMemo(() => {
		if (!isClanView || !targetClanId || !isRealClanId(targetClanId) || !clanEntities) return '';
		const senders = emojiShowPanel?.senders ?? [];
		const missing: string[] = [];
		const now = Date.now();
		for (const sender of senders) {
			const sid = sender?.sender_id;
			const hasSenderName = Boolean(sender?.sender_name?.trim());
			const notFoundTs = sid ? profileNotFound?.[sid] : undefined;
			const isFreshNotFound = Boolean(sid && typeof notFoundTs === 'number' && now - notFoundTs < 120_000);
			if ((sender?.count ?? 0) > 0 && sid && sid !== '0' && !hasSenderName && !clanEntities[sid] && !profileCache?.[sid] && !isFreshNotFound) {
				missing.push(sid);
			}
		}
		return Array.from(new Set(missing)).join(',');
	}, [isClanView, targetClanId, emojiShowPanel?.senders, clanEntities, profileCache, profileNotFound]);

	useEffect(() => {
		if (!missingSenderKey || !targetClanId || !isRealClanId(targetClanId)) return;
		if (attemptedLookupRef.current.clanId !== targetClanId || attemptedLookupRef.current.cacheEpoch !== profileCacheEpochKey) {
			attemptedLookupRef.current = { clanId: targetClanId, cacheEpoch: profileCacheEpochKey, ids: new Set() };
		}
		const toFetch = missingSenderKey.split(',').filter((id) => !attemptedLookupRef.current.ids.has(id));
		if (toFetch.length === 0) return;
		for (const id of toFetch) {
			attemptedLookupRef.current.ids.add(id);
		}
		dispatch(usersClanActions.fetchMissingClanMembers({ clanId: targetClanId, userIds: toFetch }));
	}, [missingSenderKey, targetClanId, profileCacheEpochKey, dispatch]);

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
												channelId={message?.channel_id ?? ''}
												targetClanId={targetClanId}
												isClanView={isClanView}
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
	sender: SenderInfoOptionals;
	emojiShowPanel: EmojiDataOptionals;
	userId: { userId?: string | null };
	channelId: string;
	targetClanId: string;
	isClanView: boolean;
	removeEmojiSender: (id: string, emoji_id: string, emoji: string, message_sender_id: string, countRemoved: number) => Promise<void>;
	hideSenderOnPanel: (emojiData: EmojiDataOptionals, senderId: string) => void;
};

const SenderItem: React.FC<SenderItemProps> = ({
	sender,
	emojiShowPanel,
	userId,
	channelId,
	targetClanId,
	isClanView,
	removeEmojiSender,
	hideSenderOnPanel
}) => {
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
	const fallbackProfile = useAppSelector((state) => {
		const sid = sender?.sender_id;
		if (!sid || !isClanView || user) return undefined;
		if (targetClanId) {
			const targetMember = selectMemberByIdAndClanId(state, targetClanId, sid);
			if (targetMember) {
				return {
					name: targetMember.clan_nick || targetMember.user?.display_name || targetMember.user?.username || '',
					avatar: targetMember.clan_avatar || targetMember.user?.avatar_url || ''
				};
			}
		}
		const channelMember = channelId && state?.channelMembers ? selectChannelMemberByUserId(state, channelId, sid) : undefined;
		if (channelMember?.clan_nick || channelMember?.user?.display_name || channelMember?.user?.username) {
			return {
				name: channelMember.clan_nick || channelMember.user?.display_name || channelMember.user?.username || '',
				avatar: channelMember.clan_avatar || channelMember.user?.avatar_url || ''
			};
		}
		const acrossClans = selectClanMemberInLoadedClans(state, sid);
		if (acrossClans) {
			return {
				name: acrossClans.clan_nick || acrossClans.user?.display_name || acrossClans.user?.username || '',
				avatar: acrossClans.clan_avatar || acrossClans.user?.avatar_url || ''
			};
		}
		const selfUser = state?.account?.userProfile?.user;
		if (selfUser?.id === sid && (selfUser.display_name || selfUser.username || selfUser.avatar_url)) {
			return {
				name: selfUser.display_name || selfUser.username || '',
				avatar: selfUser.avatar_url || ''
			};
		}
		const roles = state?.clans?.currentClanId && state?.rolesclan?.byClans ? selectRolesClanEntities(state) : {};
		for (const role of Object.values(roles)) {
			const found = role?.role_user_list?.role_users?.find((ru) => ru?.id === sid);
			if (found && (found.display_name || found.username || found.avatar_url)) {
				return {
					name: found.display_name || found.username || '',
					avatar: found.avatar_url || ''
				};
			}
		}
		const friendUser = state?.friends?.entities?.[sid]?.user;
		if (friendUser && (friendUser.display_name || friendUser.username || friendUser.avatar_url)) {
			return {
				name: friendUser.display_name || friendUser.username || '',
				avatar: friendUser.avatar_url || ''
			};
		}
		const dmUser = state?.direct ? selectMemberDMByUserId(state, sid) : undefined;
		if (dmUser && (dmUser.display_name || dmUser.username || dmUser.avatar_url)) {
			return {
				name: dmUser.display_name || dmUser.username || '',
				avatar: dmUser.avatar_url || ''
			};
		}
		return undefined;
	}, shallowEqual);

	const resolvedName = user?.clan_nick || user?.user?.display_name || user?.user?.username || fallbackProfile?.name || sender?.sender_name?.trim();
	const displayName = resolvedName || t('labels.noInformationShort');
	const avatarUrl = user?.clan_avatar || user?.user?.avatar_url || fallbackProfile?.avatar || sender?.sender_avatar;

	return (
		<div className="flex flex-row items-center gap-2 px-1">
			<div className="w-8 h-8 shrink-0">
				<UserAvatarFrame userId={sender?.sender_id}>
					<AvatarImage
						className="w-8 h-8"
						alt="user avatar"
						useUserPlaceholder
						username={resolvedName}
						srcImgProxy={createImgproxyUrl(avatarUrl ?? '', {
							width: 100,
							height: 100,
							resizeType: 'fill-down'
						})}
						src={avatarUrl}
					/>
				</UserAvatarFrame>
			</div>

			<div className="flex flex-1 items-center min-w-0 max-w-[150px]">
				<NameComponent id={sender.sender_id ?? ''} name={displayName} />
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
