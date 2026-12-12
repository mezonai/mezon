import { useMessageValue } from '@mezon/core';
import { selectComposeInputByChannelId, selectCurrentChannelId, topicsActions, useAppDispatch, useAppSelector } from '@mezon/store';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import { generateE2eId } from '@mezon/utils';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

const TopicHeader = () => {
	const { t } = useTranslation('channelTopbar');
	const dispatch = useAppDispatch();
	const currentChannelId = useSelector(selectCurrentChannelId);

	const setIsShowCreateTopic = useCallback(
		(isShowCreateTopic: boolean, channelId?: string) => {
			dispatch(topicsActions.setIsShowCreateTopic(isShowCreateTopic));
		},
		[currentChannelId, dispatch]
	);

	const setTurnOffThreadMessage = useCallback(() => {
		dispatch(topicsActions.setOpenTopicMessageState(false));
		dispatch(topicsActions.setCurrentTopicInitMessage(null));
	}, [dispatch]);

	const { setRequestInput } = useMessageValue();

	const request = useAppSelector((state) => selectComposeInputByChannelId(state, currentChannelId as string));

	const handleCloseModal = useCallback(
		(event?: React.MouseEvent) => {
			event?.stopPropagation();
			setTurnOffThreadMessage();
			setIsShowCreateTopic(false);
			dispatch(topicsActions.setCurrentTopicId(''));
			dispatch(topicsActions.setFocusTopicBox(false));
			setRequestInput({ ...request, valueTextInput: '' }, true);
		},
		[dispatch]
	);

	return (
		<div
			className="flex flex-row items-center justify-between px-4 h-[50px] shrink-0 border-b-theme-primary z-10 bg-theme-chat"
			data-e2e={generateE2eId('chat.topic.header')}
		>
			<div className="flex flex-row items-center text-theme-primary gap-2 pointer-events-none">
				<MezonIcon icon={MzIcons20.mzTopic} className="text-[var(--mz-icon)]" />
				<span className="text-base font-semibold text-theme-primary-active">{t('topic')}</span>
			</div>
			<button
				type="button"
				aria-label={t('close', { defaultValue: 'Close' })}
				onClick={(e) => handleCloseModal(e)}
				className="relative right-0 text-theme-primary-hover group/mzi"
				data-e2e={generateE2eId('chat.topic.header.button.close')}
			>
				<MezonIcon icon={MzIcons20.mzClose} className="text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)]" />
			</button>
		</div>
	);
};

export default TopicHeader;
