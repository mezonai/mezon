import { EmojiSuggestionProvider, useQuickReactionEmoji } from '@mezon/core';
import {
	appActions,
	fetchDMSetting,
	selectIsQuickReactionEnabled,
	selectIsQuickReply,
	selectOnlyFriendsDM,
	updateDMSetting,
	useAppDispatch
} from '@mezon/store';
import { generateE2eId, getSrcEmoji } from '@mezon/utils';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { EmojiRolePanel } from '../EmojiPicker/EmojiRolePanel';

type SettingChatProps = {
	menuIsOpen: boolean;
};

const SettingChat = (_props: SettingChatProps) => {
	const { t } = useTranslation('setting');
	const isQuickReply = useSelector(selectIsQuickReply);
	const onlyFriendsDM = useSelector(selectOnlyFriendsDM);
	const quickReaction = useQuickReactionEmoji();
	const isQuickReactionEnabled = useSelector(selectIsQuickReactionEnabled);
	const [isQuickReactionPickerOpen, setIsQuickReactionPickerOpen] = useState(false);
	const dispatch = useAppDispatch();

	const handleSelectQuickReaction = (emojiId: string, emojiShortname: string) => {
		dispatch(appActions.setQuickReactionEmoji({ id: emojiId, shortname: emojiShortname }));
		setIsQuickReactionPickerOpen(false);
	};

	useEffect(() => {
		dispatch(fetchDMSetting());
	}, [dispatch]);

	const rows = [
		{
			id: 'quick_reply_switch',
			title: t('chat.quickReplies'),
			description: t('chat.quickRepliesDescription'),
			checked: isQuickReply,
			onChange: () => dispatch(appActions.toggleIsQuickReply())
		},
		{
			id: 'only_friends_dm_switch',
			title: t('chat.onlyFriendsDm.title'),
			description: t('chat.onlyFriendsDm.description'),
			checked: onlyFriendsDM,
			onChange: () => dispatch(updateDMSetting({ only_friends_dm: !onlyFriendsDM }))
		}
	] as const;

	const renderSwitch = (id: (typeof rows)[number]['id'] | 'quick_reaction_switch', checked: boolean, onChange: () => void) => (
		<label
			className="relative inline-flex shrink-0 cursor-pointer rounded-full border-2 border-transparent p-px"
			data-e2e={generateE2eId(`user_setting.chat.${id}`)}
		>
			<input
				type="checkbox"
				role="switch"
				checked={checked}
				onChange={onChange}
				aria-labelledby={`${id}-label`}
				aria-describedby={`${id}-description`}
				className="peer sr-only"
			/>
			<span
				className={`flex h-5 w-8 items-center rounded-full border px-0.5 transition-colors peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[color:var(--mz-orbit,#f355ff)] ${checked ? 'justify-end border-transparent bg-[var(--mz-accent,var(--button-theme-primary))]' : 'justify-start border-color-primary bg-theme-input bg-item-hover'}`}
			>
				<span
					className={`h-3 w-3 rounded-full ${checked ? 'bg-[var(--mz-on-accent,#ffffff)]' : 'bg-[var(--mz-t1,var(--text-secondary))] opacity-60'}`}
				/>
			</span>
		</label>
	);

	return (
		<div className="w-full min-w-0 flex flex-col text-theme-primary text-sm">
			<h1 className="text-xl font-semibold tracking-tight mb-6 text-theme-primary-active">{t('appSettings.chat')}</h1>
			<div className="flex flex-col gap-3">
				{rows.map(({ id, title, description, checked, onChange }) => (
					<div key={id} className="flex items-center justify-between gap-4 rounded-lg border border-color-primary bg-theme-setting-nav p-4">
						<div className="flex min-w-0 flex-col gap-1">
							<h2 id={`${id}-label`} className="text-base font-medium text-theme-primary-active">
								{title}
							</h2>
							<p id={`${id}-description`} className="text-sm text-theme-primary">
								{description}
							</p>
						</div>
						{renderSwitch(id, checked, onChange)}
					</div>
				))}
				<div className="flex flex-col gap-3 rounded-lg border border-color-primary bg-theme-setting-nav p-4">
					<div className="flex items-center justify-between gap-4">
						<div className="flex min-w-0 flex-col gap-1">
							<h2 id="quick_reaction_switch-label" className="text-base font-medium text-theme-primary-active">
								{t('chat.quickReaction')}
							</h2>
							<p id="quick_reaction_switch-description" className="text-sm text-theme-primary">
								{t('chat.quickReactionDescription')}
							</p>
						</div>
						<button
							id="quick_reaction-button"
							type="button"
							onClick={() => setIsQuickReactionPickerOpen((isOpen) => !isOpen)}
							aria-expanded={isQuickReactionPickerOpen}
							aria-labelledby="quick_reaction_switch-label quick_reaction-button"
							className="flex shrink-0 items-center gap-2 rounded-lg border border-color-primary bg-theme-input bg-item-hover px-3 py-1.5 text-theme-primary-active"
						>
							{quickReaction?.id && (
								<img
									src={getSrcEmoji(quickReaction.id, quickReaction.src)}
									alt={quickReaction.shortname}
									className="h-6 w-6 object-scale-down"
								/>
							)}
							{t('chat.quickReactionChange')}
						</button>
						{renderSwitch('quick_reaction_switch', isQuickReactionEnabled, () => dispatch(appActions.toggleIsQuickReactionEnabled()))}
					</div>
					{isQuickReactionPickerOpen && (
						<div className="rounded-lg border border-color-primary bg-theme-setting-primary">
							<EmojiSuggestionProvider>
								<EmojiRolePanel onEmojiSelect={handleSelectQuickReaction} onClose={() => setIsQuickReactionPickerOpen(false)} />
							</EmojiSuggestionProvider>
						</div>
					)}
				</div>
			</div>
		</div>
	);
};

export default SettingChat;
