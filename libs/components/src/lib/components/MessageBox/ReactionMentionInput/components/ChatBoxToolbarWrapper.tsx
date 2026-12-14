import { useGifsStickersEmoji } from '@mezon/core';
import type { E2eKeyType, ILongPressType } from '@mezon/utils';
import { ChannelStreamMode } from 'mezon-js';
import React, { memo, useRef, useState } from 'react';
import GifStickerEmojiButtons from '../../GifsStickerEmojiButtons';
import { useEmojiPopupModal } from '../EmojiPopupModal';

const DEFAULT_LONG_PRESS: ILongPressType = {} as ILongPressType;

export interface EmojiActionToolbarE2E {
	gif: E2eKeyType;
	sticker: E2eKeyType;
	emoji: E2eKeyType;
	mic: E2eKeyType;
}
interface ChatBoxToolbarWrapperProps {
	isShowEmojiPicker: boolean;
	hasPermissionEdit: boolean;
	voiceLongPress: ILongPressType;
	isRecording: boolean;
	mode: ChannelStreamMode;
	isTopic: boolean;
	isThreadbox?: boolean;
	onEmojiSelect?: (emojiId: string, emojiShortname: string) => void;
	canSend?: boolean;
	onSendClick?: () => void;
}

const ChatBoxToolbarWrapper: React.FC<ChatBoxToolbarWrapperProps> = ({
	isShowEmojiPicker = false,
	hasPermissionEdit = true,
	voiceLongPress = DEFAULT_LONG_PRESS,
	isRecording = false,
	mode = ChannelStreamMode.STREAM_MODE_CHANNEL,
	isTopic = false,
	isThreadbox = false,
	onEmojiSelect,
	canSend = false,
	onSendClick
}) => {
	const [isEmojiPopupVisible, setIsEmojiPopupVisible] = useState<boolean>(false);
	const popupRef = useRef<HTMLDivElement | null>(null);
	const { setSubPanelActive, subPanelActive } = useGifsStickersEmoji();

	const { toggleEmojiPopup } = useEmojiPopupModal({
		popupRef,
		mode,
		isEmojiPopupVisible,
		setIsEmojiPopupVisible,
		setSubPanelActive,
		isTopic,
		onEmojiSelect
	});

	return (
		isShowEmojiPicker && (
			<GifStickerEmojiButtons
				activeTab={subPanelActive}
				hasPermissionEdit={hasPermissionEdit}
				voiceLongPress={voiceLongPress}
				isRecording={isRecording}
				onToggleEmojiPopup={toggleEmojiPopup}
				isEmojiPopupVisible={isEmojiPopupVisible}
				isTopic={isTopic}
				isThreadbox={isThreadbox}
				canSend={canSend}
				onSendClick={onSendClick}
			/>
		)
	);
};

export default memo(ChatBoxToolbarWrapper);
