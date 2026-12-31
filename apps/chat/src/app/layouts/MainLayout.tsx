import {
	ChatContext,
	ChatContextProvider,
	ColorRoleProvider,
	useCdnFallbackOnMediaError,
	useCdnSignatureRefreshOnMediaError,
	useDragAndDrop,
	useFriends,
	useIdleRender,
	usePersonalReminderAlerts,
	useReconnectOnForeground
} from '@mezon/core';
import {
	appActions,
	e2eeActions,
	gifsStickerEmojiActions,
	invalidateQuickReactionSetting,
	selectAllAccount,
	selectBadgeCountAllClan,
	useAppDispatch
} from '@mezon/store';
import { IS_SAFARI, MessageCrypt, UploadLimitReason, throttle } from '@mezon/utils';

// eslint-disable-next-line @nx/enforce-module-boundaries -- shared shell components are required before route-level lazy chunks mount
import {
	AudioPlayerSession,
	BreakoutSessionHost,
	LivePublishSession,
	PlanLimitModal,
	StreamPipSession,
	StreamPlaybackSession,
	TooManyUpload,
	useClanLimitModalErrorHandler
} from '@mezon/components';
import { selectTotalUnreadDM, useAppSelector } from '@mezon/store';
import { MezonSuspense, WINDOW_EVENTS } from '@mezon/transport';
import { SubPanelName } from '@mezon/utils';

import { memo, useContext, useEffect, useMemo, useRef } from 'react';
import { useDispatch } from 'react-redux';
import { Outlet } from 'react-router-dom';
import MezonSfuChannelVoice from '../pages/channel/MezonSfuChannelVoice';

const GlobalEventListener = () => {
	const { handleReconnect } = useContext(ChatContext);
	const dispatch = useAppDispatch();
	useClanLimitModalErrorHandler();
	usePersonalReminderAlerts();

	const allNotificationReplyMentionAllClan = useAppSelector(selectBadgeCountAllClan);

	const totalUnreadMessages = useAppSelector(selectTotalUnreadDM);

	const user = useAppSelector(selectAllAccount);

	const { quantityPendingRequest } = useFriends();

	useReconnectOnForeground({
		scheduleReconnect: handleReconnect,
		debouncedScheduleMs: 3000
	});
	useCdnSignatureRefreshOnMediaError();
	useCdnFallbackOnMediaError();

	const handleReconnectSuccess = useMemo(
		() =>
			throttle(() => {
				dispatch(appActions.refreshApp());
				invalidateQuickReactionSetting();
			}, 2000),
		[dispatch]
	);

	useEffect(() => {
		const mainLayout = document.getElementById('main-layout');
		if (!mainLayout) return;
		if (IS_SAFARI) {
			mainLayout.classList.add('is-safari');
		}
		return () => {
			mainLayout.classList.remove('is-safari');
		};
	}, []);

	useEffect(() => {
		if (typeof window === 'undefined') return;

		window.addEventListener(WINDOW_EVENTS.mezonSocketReconnect, handleReconnectSuccess);
		return () => {
			window.removeEventListener(WINDOW_EVENTS.mezonSocketReconnect, handleReconnectSuccess);
		};
	}, [handleReconnectSuccess]);

	useEffect(() => {
		let notificationCountAllClan = 0;
		notificationCountAllClan = allNotificationReplyMentionAllClan < 0 ? 0 : allNotificationReplyMentionAllClan;
		const notificationCount = notificationCountAllClan + totalUnreadMessages + quantityPendingRequest;
		const displayCountBrowser = notificationCount > 99 ? '99+' : notificationCount.toString();

		document.title = notificationCount > 0 ? `(${displayCountBrowser}) Mezon` : 'Mezon';
	}, [allNotificationReplyMentionAllClan, totalUnreadMessages, quantityPendingRequest]);

	useEffect(() => {
		const userId = user?.user?.id;
		if (!user?.encrypt_private_key || !userId) return;
		let cancelled = false;
		MessageCrypt.checkExistingKeys(userId as string)
			.then((found) => {
				if (cancelled) return;
				if (found) {
					dispatch(e2eeActions.setHasKey(true));
				}
			})
			.catch((error) => {
				if (cancelled) return;
				console.error(error);
			});
		return () => {
			cancelled = true;
		};
	}, [dispatch, user?.encrypt_private_key, user?.user?.id]);

	const encryptPrivateKeyRef = useRef(user?.encrypt_private_key);
	encryptPrivateKeyRef.current = user?.encrypt_private_key;

	useEffect(() => {
		const userId = user?.user?.id;
		if (encryptPrivateKeyRef.current || !userId) return;
		let cancelled = false;
		MessageCrypt.checkExistingKeys(userId as string)
			.then((found) => {
				if (cancelled) return;
				if (found) {
					MessageCrypt.clearKeys(userId as string);
				}
			})
			.catch((error) => {
				if (cancelled) return;
				console.error(error);
			});
		return () => {
			cancelled = true;
		};
	}, [user?.user?.id]);

	return null;
};

const TooManyUploadWrapper = memo(
	() => {
		const { isOverUploading, setOverUploadingState, overLimitReason, limitSize } = useDragAndDrop();

		if (!isOverUploading) return null;

		return (
			<TooManyUpload
				togglePopup={() => setOverUploadingState(false, UploadLimitReason.COUNT, limitSize)}
				limitReason={overLimitReason}
				limitSize={limitSize}
			/>
		);
	},
	() => true
);

const MainLayout = memo(
	() => {
		const dispatch = useDispatch();
		const handleClickingOutside = () => {
			dispatch(gifsStickerEmojiActions.setSubPanelActive(SubPanelName.NONE));
		};
		const shouldRender = useIdleRender();

		return (
			<div
				id="main-layout"
				className="w-full bg-theme-primary"
				onClick={handleClickingOutside}
				onContextMenu={(event: React.MouseEvent) => {
					event.preventDefault();
				}}
			>
				{shouldRender && <MezonSfuChannelVoice />}
				{shouldRender && <BreakoutSessionHost />}
				<StreamPlaybackSession />
				<StreamPipSession />
				<AudioPlayerSession />
				<LivePublishSession />
				<Outlet />
				<GlobalEventListener />

				<TooManyUploadWrapper />
				<PlanLimitModal />
			</div>
		);
	},
	() => true
);

const MainLayoutWrapper = () => {
	return (
		<MezonSuspense>
			<ChatContextProvider>
				<ColorRoleProvider>
					<MainLayout />
				</ColorRoleProvider>
			</ChatContextProvider>
		</MezonSuspense>
	);
};

export default MainLayoutWrapper;
