import { getShowName } from '@mezon/core';
import { referencesActions } from '@mezon/store';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import { blankReferenceObj } from '@mezon/utils';
import classNames from 'classnames';
import type { ApiMessageRef } from 'mezon-js';
import { useTranslation } from 'react-i18next';
import { useDispatch } from 'react-redux';
import { ProNameBadge } from '../ProfileBadges';

type MessageReplyProps = {
	channelId: string;
	dataReferences: ApiMessageRef;
	className?: string;
};

export function ReplyMessageBox({ channelId, dataReferences, className }: MessageReplyProps) {
	const { t } = useTranslation('common');
	const dispatch = useDispatch();
	const nameShowed = getShowName(
		dataReferences.message_sender_clan_nick ?? '',
		dataReferences.message_sender_display_name ?? '',
		dataReferences.message_sender_username ?? '',
		dataReferences.message_sender_id ?? ''
	);

	const handleRemoveReply = () => {
		dispatch(
			referencesActions.setDataReferences({
				channelId,
				dataReferences: blankReferenceObj
			})
		);
	};

	return (
		<div
			className={classNames(
				'mz-reply-glass mz-glass-elevated flex flex-row items-center justify-between w-full border-theme-primary bg-theme-setting-nav p-2 rounded-t-xl text-[14px]',
				className
			)}
		>
			<div className="text-theme-primary flex items-center">
				<span>
					{t('replyingTo')} <span className=" text-theme-primary-active font-semibold">{nameShowed}</span>
				</span>
				<ProNameBadge userId={dataReferences.message_sender_id} className="ml-1" />
			</div>
			<button className="relative text-theme-primary-active" onClick={handleRemoveReply}>
				<MezonIcon icon={MzIcons20.mzClose} className="text-[var(--mz-icon)]" />
			</button>
		</div>
	);
}
