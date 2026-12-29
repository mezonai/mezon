import { useEnsureClanMembersByClan } from '@mezon/core';
import {
	fetchListNotification,
	notificationActions,
	selectCurrentClanId,
	selectHasFetchedTopics,
	selectHasMoreTopics,
	selectNotificationClan,
	selectNotificationForYou,
	selectNotificationMentions,
	selectTopicsSort,
	selectUnreadTopicCountByClan,
	topicsActions,
	useAppDispatch
} from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import type { INotification } from '@mezon/utils';
import { NX_CHAT_APP_ANNONYMOUS_USER_ID, NotificationCategory, generateE2eId, isRealClanId, sortNotificationsByDate } from '@mezon/utils';
import type { ApiSdTopic } from 'mezon-js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import AllNotification from './AllNotification';
import EmptyNotification from './EmptyNotification';
import TopicNotification from './TopicNotification';

const InboxType = {
	INDIVIDUAL: 'individual',
	MESSAGES: 'messages',
	MENTIONS: 'mentions',
	TOPICS: 'topics'
};

function InboxButton() {
	return (
		<div className="text-[var(--mz-icon)]">
			<MezonIcon icon={MzIcons20.mzInbox} />
		</div>
	);
}

interface NotificationTooltipContentProps {
	onCloseTooltip?: () => void;
}

export function NotificationTooltipContent({ onCloseTooltip }: NotificationTooltipContentProps) {
	const { t } = useTranslation('notifications');
	const currentClanId = useSelector(selectCurrentClanId);
	const dispatch = useAppDispatch();
	const [currentTabNotify, setCurrentTabNotify] = useState(InboxType.MENTIONS);

	const tabDataNotify = useMemo(
		() => [
			{ title: t('tabs.forYou'), value: InboxType.INDIVIDUAL },
			{ title: t('tabs.messages'), value: InboxType.MESSAGES },
			{ title: t('tabs.mentions'), value: InboxType.MENTIONS },
			{ title: t('tabs.topics'), value: InboxType.TOPICS }
		],
		[t]
	);

	const allNotificationForYou = useSelector(selectNotificationForYou);
	const allNotificationMentions = useSelector(selectNotificationMentions);
	const allNotificationClan = useSelector(selectNotificationClan);
	const getAllTopic = useSelector(selectTopicsSort);
	const hasMoreTopics = useSelector(selectHasMoreTopics);
	const hasFetchedTopics = useSelector(selectHasFetchedTopics);

	const topicSenderEntries = useMemo(() => {
		if (currentTabNotify !== InboxType.TOPICS || !getAllTopic.length) return [];
		return getAllTopic
			.map((topic) => {
				const userId = topic?.last_sent_message?.sender_id || topic?.creator_id || '';
				if (!userId || userId === NX_CHAT_APP_ANNONYMOUS_USER_ID) return null;
				return {
					clanId: topic?.clan_id && isRealClanId(topic.clan_id) ? topic.clan_id : currentClanId,
					userId
				};
			})
			.filter((entry): entry is { clanId: string | null | undefined; userId: string } => Boolean(entry));
	}, [currentTabNotify, getAllTopic, currentClanId]);

	useEnsureClanMembersByClan(topicSenderEntries, currentTabNotify === InboxType.TOPICS);

	const fetchedTabsRef = useRef<{ clanId: string; tabs: Set<string> }>({
		clanId: '',
		tabs: new Set()
	});

	const handleChangeTab = (valueTab: string) => {
		setCurrentTabNotify(valueTab);
	};

	useEffect(() => {
		if (!currentClanId) return;

		if (fetchedTabsRef.current.clanId !== currentClanId) {
			fetchedTabsRef.current = { clanId: currentClanId, tabs: new Set() };
		}

		if (isRealClanId(currentClanId) && !hasFetchedTopics && !fetchedTabsRef.current.tabs.has(InboxType.TOPICS)) {
			fetchedTabsRef.current.tabs.add(InboxType.TOPICS);
			dispatch(topicsActions.fetchTopics({ clanId: currentClanId }));
		}

		if (fetchedTabsRef.current.tabs.has(currentTabNotify)) {
			return;
		}

		fetchedTabsRef.current.tabs.add(currentTabNotify);

		switch (currentTabNotify) {
			case InboxType.INDIVIDUAL:
				dispatch(notificationActions.fetchListNotification({ clanId: currentClanId, category: NotificationCategory.FOR_YOU }));
				break;
			case InboxType.MESSAGES:
				dispatch(notificationActions.fetchListNotification({ clanId: currentClanId, category: NotificationCategory.MESSAGES }));
				break;
			case InboxType.MENTIONS:
				dispatch(notificationActions.fetchListNotification({ clanId: currentClanId, category: NotificationCategory.MENTIONS }));
				break;
			case InboxType.TOPICS:
				break;
		}
	}, [currentTabNotify, currentClanId, hasFetchedTopics, dispatch]);

	const getAllNotificationForYou = useMemo(() => {
		if (!allNotificationForYou?.data?.length) {
			return [];
		}
		return sortNotificationsByDate(allNotificationForYou.data);
	}, [allNotificationForYou?.data]);

	const getAllNotificationMentions = useMemo(() => {
		if (!allNotificationMentions?.data?.length) {
			return [];
		}
		return sortNotificationsByDate(allNotificationMentions.data);
	}, [allNotificationMentions?.data]);

	const getAllNotificationClan = useMemo(() => {
		if (!allNotificationClan?.data?.length) {
			return [];
		}
		return sortNotificationsByDate(allNotificationClan.data);
	}, [allNotificationClan?.data]);

	const listRefForYou = useRef<HTMLDivElement | null>(null);
	const listRefMentions = useRef<HTMLDivElement | null>(null);
	const listRefMessages = useRef<HTMLDivElement | null>(null);
	const scrollContainerRef = useRef<HTMLDivElement | null>(null);
	const sentinelRef = useRef<HTMLDivElement | null>(null);

	const observer = useRef<IntersectionObserver | null>(null);

	useEffect(() => {
		if (currentTabNotify !== InboxType.TOPICS || !hasMoreTopics || !sentinelRef.current || !scrollContainerRef.current) {
			return;
		}

		observer.current = new IntersectionObserver(
			(entries) => {
				if (entries[0].isIntersecting && currentClanId) {
					dispatch(
						topicsActions.loadMoreTopics({
							clanId: currentClanId as string,
							limit: 50
						})
					);
				}
			},
			{
				root: scrollContainerRef.current,
				rootMargin: '100px'
			}
		);

		observer.current.observe(sentinelRef.current);

		return () => {
			if (observer.current) observer.current.disconnect();
		};
	}, [currentClanId, getAllTopic.length, hasMoreTopics, currentTabNotify, dispatch]);

	const handleScroll = (category: NotificationCategory, lastId: string | null | undefined) => {
		return (event: React.UIEvent<HTMLDivElement>) => {
			const target = event.currentTarget;
			if (!lastId) return;

			const { scrollTop, scrollHeight, clientHeight } = target;

			if (scrollHeight - scrollTop !== clientHeight) return;

			dispatch(
				fetchListNotification({
					clanId: currentClanId || '',
					category,
					notificationId: lastId
				})
			);
		};
	};

	return (
		<div className="mz-glass-elevated flex flex-col bg-theme-setting-primary border border-theme-primary text-[14px] text-theme-primary rounded-xl w-[480px] max-w-[calc(100vw-24px)] max-h-[80vh] z-50 overflow-hidden [box-shadow:var(--mz-shadow-card,0_16px_40px_rgba(0,0,0,0.36))]">
			<div className="py-2 px-3 ">
				<div className="flex flex-row items-center justify-between gap-2 font-bold text-[16px]">
					<div className="flex flex-row items-center gap-2 justify-start">
						<InboxButton />
						<div>{t('inbox')}</div>
					</div>
					{onCloseTooltip && (
						<button
							type="button"
							onClick={onCloseTooltip}
							aria-label={t('common:close')}
							className="text-theme-primary text-theme-primary-hover group/mzi shrink-0"
						>
							<MezonIcon icon={MzIcons16.mzClose} className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]" />
						</button>
					)}
				</div>
				<div className="flex flex-row border-b-theme-primary">
					<div className="flex flex-row gap-4 py-3 w-full">
						{tabDataNotify.map((tab, index: number) => {
							return (
								<div key={index}>
									<button
										className={`px-2 py-[4px] rounded-[4px] text-base font-medium ${tab.value === InboxType.TOPICS ? 'relative' : ''} ${currentTabNotify === tab.value ? 'btn-primary btn-primary-hover' : ''}`}
										tabIndex={index}
										onClick={() => handleChangeTab(tab.value)}
										data-e2e={generateE2eId('chat.channel_message.inbox.action_tabs')}
									>
										{tab.title}
										{tab.value === InboxType.TOPICS && currentClanId && <BadgeTopic clanId={currentClanId} />}
									</button>
								</div>
							);
						})}
					</div>
				</div>
			</div>

			<div ref={scrollContainerRef} className={` flex flex-col max-w-[600px] max-h-heightInBox overflow-y-auto overflow-x-hidden app-scroll`}>
				{currentTabNotify === InboxType.INDIVIDUAL && (
					<div
						ref={listRefForYou}
						className={`max-w-[600px] max-h-heightInBox overflow-y-auto overflow-x-hidden app-scroll`}
						onScroll={handleScroll(NotificationCategory.FOR_YOU, allNotificationForYou?.lastId)}
					>
						{getAllNotificationForYou.length > 0 ? (
							getAllNotificationForYou.map((notification: INotification, index: number) => (
								<AllNotification
									notification={notification}
									key={`individual-${notification?.id}-${index}`}
									onCloseTooltip={onCloseTooltip}
								/>
							))
						) : (
							<EmptyNotification isEmptyForYou />
						)}
					</div>
				)}

				{currentTabNotify === InboxType.MENTIONS && (
					<div
						ref={listRefMentions}
						className={`max-w-[600px] max-h-heightInBox overflow-y-auto overflow-x-hidden app-scroll`}
						onScroll={handleScroll(NotificationCategory.MENTIONS, allNotificationMentions?.lastId)}
					>
						{getAllNotificationMentions.length > 0 ? (
							getAllNotificationMentions.map((notification: INotification, index: number) => (
								<AllNotification
									notification={notification}
									key={`mention-${notification?.id}-${index}`}
									onCloseTooltip={onCloseTooltip}
								/>
							))
						) : (
							<EmptyNotification isEmptyMentions />
						)}
					</div>
				)}

				{currentTabNotify === InboxType.MESSAGES && (
					<div
						ref={listRefMessages}
						className={`max-w-[600px] max-h-heightInBox overflow-y-auto overflow-x-hidden app-scroll`}
						onScroll={handleScroll(NotificationCategory.MESSAGES, allNotificationClan?.lastId)}
					>
						{getAllNotificationClan.length > 0 ? (
							getAllNotificationClan.map((notification: INotification, index: number) => (
								<AllNotification
									notification={notification}
									key={`message-${notification?.id}-${index}`}
									onCloseTooltip={onCloseTooltip}
								/>
							))
						) : (
							<EmptyNotification isEmptyMessages />
						)}
					</div>
				)}

				{currentTabNotify === InboxType.TOPICS && (
					<div>
						{getAllTopic.length > 0 ? (
							<>
								{getAllTopic.map((topic: ApiSdTopic, index: number) => (
									<TopicNotification topic={topic} key={`topic-${topic?.id}-${index}`} onCloseTooltip={onCloseTooltip} />
								))}
								{hasMoreTopics && <div ref={sentinelRef} className="h-4 w-full" />}
							</>
						) : (
							<EmptyNotification isEmptyMentions />
						)}
					</div>
				)}
			</div>
		</div>
	);
}

const BadgeTopic = ({ clanId }: { clanId: string }) => {
	const badgeCount = useSelector(selectUnreadTopicCountByClan(clanId));
	const displayBadgeCount = badgeCount > 9 ? '9+' : badgeCount;
	if (!badgeCount) return null;
	return (
		<div className="absolute w-4 h-4 rounded-full bg-red-600 flex items-center justify-center text-xs -top-1 -right-1 text-white">
			{displayBadgeCount}
		</div>
	);
};
