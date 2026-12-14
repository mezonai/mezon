import type { DirectEntity } from '@mezon/store';
import {
	channelMembersActions,
	channelMetaActions,
	directActions,
	getStore,
	selectAllAccount,
	selectDmGroupCurrentId,
	selectLatestMessageId,
	useAppDispatch
} from '@mezon/store';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import { generateE2eId } from '@mezon/utils';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

interface LeaveGroupModalProps {
	onClose: () => void;
	groupWillBeLeave: DirectEntity;
	navigateToFriends: () => void;
}

function LeaveGroupModal({ groupWillBeLeave, onClose, navigateToFriends }: LeaveGroupModalProps) {
	const { t } = useTranslation('leaveGroup');
	const [isChecked, setIsChecked] = useState(false);
	const [isshowcheckbox, setIsShowCheckbox] = useState(false);
	const dispatch = useAppDispatch();
	const currentDmGroupId = useSelector(selectDmGroupCurrentId);
	const userProfile = useSelector(selectAllAccount);
	const handleCheckboxChange = () => {
		setIsChecked(!isChecked);
	};

	const handleLeaveAndClose = async (e: React.MouseEvent<HTMLButtonElement>) => {
		e.stopPropagation();
		if (groupWillBeLeave.channel_id) {
			await dispatch(
				channelMembersActions.removeMemberChannel({
					channelId: groupWillBeLeave.channel_id,
					userIds: [userProfile?.user?.id || ''],
					kickMember: false
				})
			);
			dispatch(directActions.remove(groupWillBeLeave.channel_id));
			const timestamp = Date.now() / 1000;
			const store = getStore();
			const messageId = store ? selectLatestMessageId(store.getState(), groupWillBeLeave.channel_id) : undefined;
			dispatch(channelMetaActions.setDirectLastSeenTimestamp({ channelId: groupWillBeLeave.channel_id, timestamp, messageId }));
			if (groupWillBeLeave.channel_id === currentDmGroupId) {
				dispatch(directActions.setDmGroupCurrentId(''));
				navigateToFriends();
			}
		}
		onClose();
	};

	return (
		<div className="fixed inset-0 flex items-center justify-center z-50 px-4" onClick={onClose}>
			<div className="fixed inset-0 bg-modal-overlay backdrop-blur-[2px]" />
			<form
				role="dialog"
				aria-modal="true"
				onClick={(e) => e.stopPropagation()}
				className="relative z-10 w-full max-w-[440px] rounded-2xl border border-theme-primary bg-theme-setting-primary text-theme-primary [box-shadow:var(--mz-shadow-card,0_20px_48px_rgba(0,0,0,0.42))] overflow-hidden"
			>
				<div className="px-6 pt-6 pb-5 flex flex-col gap-4">
					<div className="flex items-start gap-4">
						<div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[color-mix(in_srgb,var(--mz-danger)_14%,transparent)] text-[var(--mz-danger)] border border-[color-mix(in_srgb,var(--mz-danger)_28%,transparent)]">
							<MezonIcon icon={MzIcons20.mzLeave} />
						</div>
						<div className="min-w-0 flex-1">
							<h2 className="text-lg font-semibold leading-snug text-theme-primary-active break-words">
								{t('title', { groupName: groupWillBeLeave?.channel_label })}
							</h2>
							<p className="mt-1.5 text-sm leading-relaxed text-theme-muted break-words">
								{t('confirmMessage', { groupName: groupWillBeLeave?.channel_label })}
							</p>
						</div>
					</div>

					{isshowcheckbox && (
						<label
							htmlFor="confirmLeaveNoNotifying"
							className="flex items-center gap-2.5 cursor-pointer text-sm text-theme-primary-active"
						>
							<input
								type="checkbox"
								id="confirmLeaveNoNotifying"
								checked={isChecked}
								onChange={handleCheckboxChange}
								className="h-4 w-4 rounded border-theme-primary"
								style={{ accentColor: 'var(--mz-accent, var(--button-theme-primary))' }}
							/>
							<span>{t('leaveWithoutNotifying')}</span>
						</label>
					)}
				</div>
				<div className="flex items-center justify-end gap-2.5 border-t border-color-primary bg-theme-setting-nav px-6 py-3.5">
					<button
						type="button"
						onClick={onClose}
						className="h-9 px-4 inline-flex items-center justify-center rounded-lg border border-theme-primary bg-button-secondary bg-secondary-button-hover text-theme-primary-active text-sm font-medium transition-colors cursor-pointer"
					>
						{t('cancel')}
					</button>
					<button
						type="button"
						onClick={handleLeaveAndClose}
						className="h-9 px-4 inline-flex items-center justify-center rounded-lg bg-[var(--mz-danger-solid,#da373c)] hover:bg-[var(--mz-danger-solid-hover,#a1282c)] text-[var(--mz-on-danger-solid,#ffffff)] text-sm font-semibold transition-all cursor-pointer"
						data-e2e={generateE2eId(`chat.direct_message.leave_group.button`)}
					>
						{t('leaveGroup')}
					</button>
				</div>
			</form>
		</div>
	);
}

export default LeaveGroupModal;
