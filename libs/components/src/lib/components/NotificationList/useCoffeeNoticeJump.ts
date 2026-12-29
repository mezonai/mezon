import {
	appActions,
	directActions,
	getFirstMessageOfTopic,
	getStore,
	messagesActions,
	selectClanById,
	selectDirectById,
	toastActions,
	useAppDispatch
} from '@mezon/store';
import { CLOSE_CLAN_SETTINGS_EVENT } from '@mezon/transport';
import { isRealClanId } from '@mezon/utils';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import type { CoffeeNoticeTarget } from './coffeeNoticeTarget';

export const useCoffeeNoticeJump = ({ clanId, channelId, messageId, topicId }: CoffeeNoticeTarget, onCloseTooltip?: () => void) => {
	const { t } = useTranslation(['common', 'message']);
	const dispatch = useAppDispatch();
	const navigate = useNavigate();

	const loadDirectType = async () => {
		const direct = selectDirectById(getStore().getState(), channelId);
		if (direct?.type) return direct.type;
		const action = await dispatch(directActions.fetchDirectDetail({ directId: channelId }));
		return directActions.fetchDirectDetail.fulfilled.match(action) ? action.payload?.type : undefined;
	};

	const findPath = async () => {
		if (!isRealClanId(clanId)) {
			const type = await loadDirectType();
			return type && `/chat/direct/message/${channelId}/${type}`;
		}
		if (selectClanById(clanId)(getStore().getState())) {
			return `/chat/clans/${clanId}/channels/${channelId}`;
		}
		dispatch(toastActions.addToast({ message: t('modalUnknowChannel.accessDeniedDesc'), type: 'error' }));
		return undefined;
	};

	const closeCoveringPanels = () => {
		dispatch(appActions.setIsShowSettingFooterStatus(false));
		dispatch(appActions.setIsShowCanvas(false));
		window.dispatchEvent(new Event(CLOSE_CLAN_SETTINGS_EVENT));
	};

	return async () => {
		onCloseTooltip?.();
		const path = await findPath();
		if (!path) return;

		if (topicId && isRealClanId(clanId)) {
			const topic = await dispatch(getFirstMessageOfTopic({ topicId }));
			if (!getFirstMessageOfTopic.fulfilled.match(topic)) return;
			closeCoveringPanels();
			navigate(`${path}?messageId=${messageId}&topicId=${topicId}`);
			return;
		}

		const jump = await dispatch(messagesActions.jumpToMessage({ clanId, channelId, messageId }));
		if (!messagesActions.jumpToMessage.fulfilled.match(jump)) return;

		closeCoveringPanels();
		if (jump.payload) {
			navigate(`${path}?messageId=${messageId}`);
			return;
		}
		navigate(path);
		dispatch(toastActions.addToast({ message: t('messageDeleteReply', { ns: 'message' }), type: 'error' }));
	};
};
