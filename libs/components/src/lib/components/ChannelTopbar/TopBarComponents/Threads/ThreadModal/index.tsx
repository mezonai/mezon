import { useAppNavigation, useEscapeKeyClose, useOnClickOutside, usePermissionChecker, useReference } from '@mezon/core';
import type { ChannelsEntity } from '@mezon/store';
import {
	hasGrandchildModal,
	searchMessagesActions,
	selectCurrentChannel,
	selectCurrentClanId,
	selectSearchedThreadResult,
	selectThreadsByParentChannelId,
	threadsActions,
	topicsActions,
	useAppDispatch
} from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import { EOverriddenPermission, LIMIT, checkIsThread, generateE2eId } from '@mezon/utils';
import type { RefObject } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import EmptyThread from './EmptyThread';
import GroupThreads from './GroupThreads';
import SearchThread from './SearchThread';
import ThreadList from './ThreadList';

type ThreadsProps = {
	onClose: () => void;
	rootRef?: RefObject<HTMLElement>;
};

const ThreadModal = ({ onClose, rootRef }: ThreadsProps) => {
	const { t } = useTranslation('channelTopbar');
	const dispatch = useAppDispatch();
	const navigate = useNavigate();
	const { toChannelPage } = useAppNavigation();

	const currentChannel = useSelector(selectCurrentChannel);
	const currentClanId = useSelector(selectCurrentClanId);
	const isThread = checkIsThread(currentChannel as ChannelsEntity);
	const currentChannelId = isThread ? (currentChannel?.parent_id ?? '') : (currentChannel?.channel_id ?? '');

	const setIsShowCreateThread = useCallback(
		(isShowCreateThread: boolean, channelId?: string) => {
			channelId && dispatch(threadsActions.setIsShowCreateThread({ channelId, isShowCreateThread }));
			dispatch(topicsActions.setIsShowCreateTopic(false));
		},
		[currentChannel]
	);

	const { setOpenThreadMessageState } = useReference();
	const hasChildModal = useSelector(hasGrandchildModal);
	const [canManageThread] = usePermissionChecker([EOverriddenPermission.manageThread], currentChannel?.id ?? '');

	const handleCreateThread = () => {
		setOpenThreadMessageState(false);
		if (currentChannel && currentChannel?.parent_id !== '0') {
			navigate(toChannelPage(currentChannel.parent_id as string, currentChannel.clan_id as string));
		}
		onClose();
		setIsShowCreateThread(true, currentChannel?.parent_id !== '0' ? currentChannel?.parent_id : currentChannel.channel_id);
		dispatch(threadsActions.setNameThreadError(''));
		dispatch(threadsActions.setMessageThreadError(''));
		dispatch(searchMessagesActions.setIsSearchMessage({ channelId: currentChannel?.channel_id as string, isSearchMessage: false }));
	};

	const modalRef = useRef<HTMLDivElement>(null);
	const preventClosePannel = useRef<boolean>(false);
	useEscapeKeyClose(modalRef, onClose);
	useOnClickOutside(
		modalRef,
		() => {
			if (!hasChildModal && !preventClosePannel.current) {
				onClose();
			}
		},
		rootRef
	);

	const threadFetched = useSelector((state) => selectThreadsByParentChannelId(state, currentChannelId));
	const threadsSearched = useSelector((state) => selectSearchedThreadResult(state, currentChannelId));
	const noResultSearched = threadsSearched?.length === 0;

	const showThreadList = threadFetched.length > 0 && !threadsSearched;
	const showEmpty = noResultSearched || threadFetched.length === 0;
	const showThreadSearch = threadsSearched && threadsSearched?.length > 0;
	const [page, setPage] = useState(1);
	const [hasMore, setHasMore] = useState(false);
	const [isLoading, setIsLoading] = useState(false);

	const fetchThreads = async (pageNumber: number) => {
		setIsLoading(true);
		try {
			const body = {
				channelId: currentChannelId,
				clanId: currentClanId ?? '',
				page: pageNumber
			};

			const payload = await dispatch(threadsActions.fetchThreads(body)).unwrap();
			const isLastPage = payload?.threads?.length < LIMIT;
			setHasMore(!isLastPage);
		} catch (error) {
			console.error('Error fetching threads:', error);
		}
		setIsLoading(false);
	};

	useEffect(() => {
		fetchThreads(1);
	}, []);

	const loadMore = useCallback(() => {
		if (hasMore) {
			setPage((prevPage) => {
				const nextPage = prevPage + 1;
				fetchThreads(nextPage);
				return nextPage;
			});
		}
	}, [hasMore]);

	return (
		<div
			ref={modalRef}
			tabIndex={-1}
			className="absolute top-10 right-0 max-md:fixed max-md:top-14 max-md:left-3 max-md:right-3 z-[9999] origin-top-right text-theme-primary"
		>
			<div className="mz-glass-elevated flex flex-col w-full md:w-[500px] lg:w-[540px] max-md:w-auto min-h-[420px] max-h-[80vh] rounded-xl border border-theme-primary bg-theme-setting-primary text-theme-primary [box-shadow:var(--mz-shadow-card,0_16px_40px_rgba(0,0,0,0.36))] overflow-hidden">
				<div className="bg-theme-setting-nav flex flex-row items-center justify-between gap-3 px-4 h-[52px] shrink-0 border-b border-color-primary">
					<div className="flex flex-row items-center gap-2.5 shrink-0">
						<MezonIcon icon={MzIcons20.mzThread} className="shrink-0 text-[var(--mz-icon-selected,var(--mz-icon))]" />
						<span className="text-[15px] font-semibold text-theme-primary-active whitespace-nowrap cursor-default">
							{t('modals.threads.title')}
						</span>
					</div>
					<SearchThread channelId={currentChannelId} />
					<div className="flex flex-row items-center gap-2 shrink-0">
						{canManageThread && (
							<button
								type="button"
								onClick={handleCreateThread}
								className="h-8 px-3 inline-flex items-center justify-center rounded-lg btn-primary btn-primary-hover text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer"
								data-e2e={generateE2eId('chat.channel_message.header.button.thread.modal.thread_management.button.create_thread')}
							>
								{t('modals.threads.create')}
							</button>
						)}
						<button
							type="button"
							onClick={onClose}
							aria-label="Close"
							className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-[var(--mz-icon)] bg-item-hover hover:text-[var(--mz-icon-selected)] transition-colors cursor-pointer"
						>
							<MezonIcon icon={MzIcons16.mzClose} />
						</button>
					</div>
				</div>
				{showThreadSearch && (
					<ul className="py-3 px-4 flex-1 max-h-[500px] overflow-y-auto overflow-x-hidden thread-scroll">
						<GroupThreads preventClosePannel={preventClosePannel} title={t('modals.threads.results')} threads={threadsSearched} />
					</ul>
				)}
				{showThreadList && (
					<div className="flex-1 max-h-[500px] overflow-hidden">
						<ThreadList preventClosePannel={preventClosePannel} isLoading={isLoading} loadMore={loadMore} threads={threadFetched} />
					</div>
				)}
				{showEmpty && <EmptyThread onClick={handleCreateThread} />}
			</div>
		</div>
	);
};

export default ThreadModal;
