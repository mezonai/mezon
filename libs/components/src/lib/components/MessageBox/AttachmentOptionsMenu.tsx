import { referencesActions, useAppDispatch } from '@mezon/store';
import { Menu, MezonIcon, MzIcons20 } from '@mezon/ui';
import type { PreSendMediaAttachment } from '@mezon/utils';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';

interface AttachmentOptionsMenuProps {
	attachments?: PreSendMediaAttachment[];
	channelId: string;
}

const AttachmentOptionsMenu: React.FC<AttachmentOptionsMenuProps> = ({ attachments = [], channelId }) => {
	const { t } = useTranslation(['message', 'channelVoice']);
	const dispatch = useAppDispatch();
	const [isOpen, setIsOpen] = useState(false);

	if (!attachments.some((attachment) => attachment._canChooseQuality)) {
		return null;
	}

	const isHighQuality = attachments.some((attachment) => attachment._highQuality);
	const handleToggleHighQuality = () => {
		dispatch(referencesActions.setAttachmentsHighQuality({ channelId, highQuality: !isHighQuality }));
		setIsOpen(false);
	};

	const menu = (
		<button
			type="button"
			role="menuitemcheckbox"
			aria-checked={isHighQuality}
			onClick={handleToggleHighQuality}
			className="flex items-center justify-between gap-4 w-full rounded-lg p-2 text-sm font-medium whitespace-nowrap text-theme-primary bg-item-theme-hover text-theme-primary-hover"
		>
			{t('sendInHighQuality')}
			<span className="w-5 h-5 flex-shrink-0">{isHighQuality && <MezonIcon icon={MzIcons20.mzCheck} />}</span>
		</button>
	);

	return (
		<Menu menu={menu} placement="topLeft" className="p-1 shadow-shadowInbox border-theme-primary" visible={isOpen} onVisibleChange={setIsOpen}>
			<button
				type="button"
				title={t('channelVoice:moreOptions')}
				aria-label={t('channelVoice:moreOptions')}
				aria-haspopup="menu"
				aria-expanded={isOpen}
				className={`sticky right-0 z-20 self-end flex-shrink-0 mb-3 h-8 w-8 rounded-full shadow-shadowInbox flex items-center justify-center ${isHighQuality ? 'btn-primary btn-primary-hover text-white' : 'mz-glass-elevated bg-theme-contexify text-theme-primary text-theme-primary-hover'}`}
			>
				<MezonIcon icon={MzIcons20.mzMore} />
			</button>
		</Menu>
	);
};

export default AttachmentOptionsMenu;
