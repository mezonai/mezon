import { selectAllChannels, selectCategoryEntityStateByClanId, selectCurrentClanId, useAppSelector } from '@mezon/store';
import { Menu, MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import { generateE2eId } from '@mezon/utils';
import type { ApiSystemMessage, ApiSystemMessageRequest } from 'mezon-js';
import { ChannelType } from 'mezon-js';
import type { ReactElement } from 'react';
import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

enum ETypeUpdateSystemMessage {
	WELCOME_RANDOM = 1,
	WELCOME_STICKER = 2,
	BOOTS_MESSAGE = 3,
	SETUP_TIPS = 4,
	HIDE_AUDIT_LOG = 5,
	CHANNEL = 6
}

type SystemMessagesManagementProps = {
	updateSystem: ApiSystemMessage | null;
	setUpdateSystemMessageRequest: React.Dispatch<React.SetStateAction<ApiSystemMessageRequest | null>>;
	channelSelectedId: string;
	setClanRequest: (channel: any) => void;
};

const SystemMessagesManagement = ({
	updateSystem,
	setUpdateSystemMessageRequest,
	channelSelectedId,
	setClanRequest
}: SystemMessagesManagementProps) => {
	const { t } = useTranslation('clanSettings');
	const { t: tCommon } = useTranslation('common');
	const [channelSearch, setChannelSearch] = useState('');
	const currentClanId = useAppSelector(selectCurrentClanId);
	const channelsList = useAppSelector(selectAllChannels);
	const selectCategoryEntites = useAppSelector((state) => selectCategoryEntityStateByClanId(state, currentClanId || ''))?.entities;
	const selectedChannel = useMemo(() => {
		return channelsList.find((channel) => channel.id === channelSelectedId);
	}, [channelSelectedId, channelsList]);

	const renderChannelIcon = (channel?: { age_restricted?: number; channel_private?: number }) => {
		if (channel?.age_restricted === 1) {
			return <MezonIcon icon={MzIcons16.mzChannelWarning} className="dark:text-channelTextLabel" />;
		}
		if (channel?.channel_private) {
			return <MezonIcon icon={MzIcons16.mzChannelPrivate} className="text-[var(--mz-icon)]" />;
		}
		return <MezonIcon icon={MzIcons16.mzChannel} className="dark:text-channelTextLabel" />;
	};

	const handleToggleSetting = (checked: boolean, type: ETypeUpdateSystemMessage, channelId?: string) => {
		if (channelId && channelId !== channelSelectedId && type === ETypeUpdateSystemMessage.CHANNEL) {
			setUpdateSystemMessageRequest({ ...updateSystem, channel_id: channelId });
			setClanRequest((prev: any) => ({ ...prev, welcome_channel_id: channelId }));
			return;
		}
		switch (type) {
			case ETypeUpdateSystemMessage.HIDE_AUDIT_LOG:
				setUpdateSystemMessageRequest({ ...updateSystem, hide_audit_log: checked ? false : true });
				break;
			case ETypeUpdateSystemMessage.SETUP_TIPS:
				setUpdateSystemMessageRequest({ ...updateSystem, setup_tips: checked ? '1' : '0' });
				break;
			case ETypeUpdateSystemMessage.WELCOME_RANDOM:
				setUpdateSystemMessageRequest({ ...updateSystem, welcome_random: checked ? '1' : '0' });
				break;
			default:
				break;
		}
	};
	const menu = useMemo(() => {
		const menuItems: ReactElement[] = [];
		const normalizedSearch = channelSearch.trim().toLocaleLowerCase();
		channelsList
			.filter((channel) => {
				if (channel.clan_id !== currentClanId || channel.type !== ChannelType.CHANNEL_TYPE_CHANNEL) return false;
				if (!normalizedSearch) return true;

				const channelName = channel.channel_label?.toLocaleLowerCase() || '';
				const categoryName = selectCategoryEntites?.[channel.category_id || '']?.category_name?.toLocaleLowerCase() || '';
				return channelName.includes(normalizedSearch) || categoryName.includes(normalizedSearch);
			})
			.map((channel) => {
				if (channel.id !== selectedChannel?.id) {
					menuItems.push(
						<Menu.Item
							key={channel.id}
							className="flex justify-between flex-row items-center rounded-sm text-sm w-full py-2 px-4 text-left cursor-pointer bg-item-hover transition-colors"
							onClick={() => handleToggleSetting(true, ETypeUpdateSystemMessage.CHANNEL, channel.id)}
						>
							<div className="flex min-w-0 flex-1 flex-row items-center gap-2">
								{renderChannelIcon(channel)}
								<p
									className="truncate"
									data-e2e={generateE2eId('clan_page.settings.overview.system_messages_channel.selection.item.channel_name')}
								>
									{channel.channel_label ?? ''}
								</p>
							</div>
							<p
								data-e2e={generateE2eId('clan_page.settings.overview.system_messages_channel.selection.item.category_name')}
								className="ml-5 max-w-[40%] shrink truncate text-right font-semibold uppercase"
								title={selectCategoryEntites?.[channel.category_id || '']?.category_name}
							>
								{selectCategoryEntites?.[channel.category_id || '']?.category_name}
							</p>
						</Menu.Item>
					);
				}
			});
		return (
			<div className="w-full">
				<div className="sticky top-0 z-10 p-2">
					<input
						type="search"
						value={channelSearch}
						onChange={(event) => setChannelSearch(event.target.value)}
						onClick={(event) => event.stopPropagation()}
						placeholder={tCommon('searchModal.search')}
						aria-label={tCommon('searchModal.search')}
						className="w-full rounded-md border border-theme-primary bg-theme-input px-3 py-2 text-sm outline-none focus:border-theme-primary-hover"
					/>
				</div>
				{menuItems.length ? menuItems : <p className="px-4 py-3 text-sm text-theme-secondary">{tCommon('searchModal.noResults')}</p>}
			</div>
		);
	}, [channelsList, selectedChannel?.id, currentClanId, selectCategoryEntites, channelSearch, tCommon]);
	return (
		<div className={'border-t-theme-primary mt-10 pt-10 flex flex-col '}>
			<h3 className="text-sm font-bold uppercase mb-2">{t('systemMessages.title')}</h3>
			<Menu
				menu={menu}
				className={'h-fit max-h-[260px] text-xs overflow-y-auto customSmallScrollLightMode '}
				onVisibleChange={(visible) => {
					if (!visible) setChannelSearch('');
				}}
			>
				<div
					className="w-full cursor-pointer  h-10 rounded-md flex flex-row p-3 justify-between items-center text-sm border border-theme-primary "
					data-e2e={generateE2eId('clan_page.settings.overview.system_messages_channel')}
				>
					<div className="flex min-w-0 flex-1 flex-row items-center justify-between gap-4">
						{selectedChannel ? (
							<>
								<div className="flex min-w-0 flex-1 flex-row items-center gap-2">
									{renderChannelIcon(selectedChannel)}
									<p
										className="truncate"
										data-e2e={generateE2eId(
											'clan_page.settings.overview.system_messages_channel.selection.selected.channel_name'
										)}
									>
										{selectedChannel?.channel_label}
									</p>
								</div>
								<p
									className="ml-5 max-w-[40%] shrink truncate text-right font-semibold"
									data-e2e={generateE2eId('clan_page.settings.overview.system_messages_channel.selection.selected.category_name')}
									title={selectCategoryEntites?.[selectedChannel?.category_id || '']?.category_name}
								>
									{selectCategoryEntites?.[selectedChannel?.category_id || '']?.category_name}
								</p>
							</>
						) : (
							<div className="flex min-w-0 flex-1 flex-row items-center gap-2">
								<MezonIcon icon={MzIcons16.mzChannelPrivate} className="text-[var(--mz-icon)]" />
								<p>{t('systemMessages.privateWelcome')}</p>
							</div>
						)}
					</div>
					<div>
						<MezonIcon icon={MzIcons20.mzCaretDown} />
					</div>
				</div>
			</Menu>
			<p className={'text-sm py-2'}>{t('systemMessages.description')}</p>
			<ToggleItem
				label={t('systemMessages.welcomeRandom')}
				value={updateSystem?.welcome_random === '1'}
				handleToggle={(e) => handleToggleSetting(e, ETypeUpdateSystemMessage.WELCOME_RANDOM)}
			/>
			<ToggleItem
				label={t('systemMessages.setupTips')}
				value={updateSystem?.setup_tips === '1'}
				handleToggle={(e) => handleToggleSetting(e, ETypeUpdateSystemMessage.SETUP_TIPS)}
			/>
			<ToggleItem
				label={t('systemMessages.auditLog')}
				value={updateSystem?.hide_audit_log !== true}
				handleToggle={(e) => handleToggleSetting(e, ETypeUpdateSystemMessage.HIDE_AUDIT_LOG)}
			/>
		</div>
	);
};

export default SystemMessagesManagement;

type ToggleItemProps = {
	label: string;
	value: boolean;
	handleToggle: (checked: boolean) => void;
};

export const ToggleItem: React.FC<ToggleItemProps> = ({ label, value, handleToggle }) => {
	return (
		<div
			className="self-stretch justify-start items-center gap-3 inline-flex text-sm py-1"
			data-e2e={generateE2eId('clan_page.settings.overview.system_messages_channel.message_management')}
		>
			<div className="grow shrink basis-0 h-6 justify-start items-center gap-1 flex">
				<p>{label}</p>
			</div>
			<div className="relative flex flex-wrap items-center">
				<input
					className="peer relative h-4 w-8 cursor-pointer appearance-none rounded-full
						bg-[var(--mz-hover-strong)] ring-1 ring-inset ring-[var(--mz-line)] transition-colors after:absolute after:top-0 after:left-0 after:h-4 after:w-4 after:rounded-full
						after:bg-[var(--mz-t2)] after:transition-all
						checked:bg-[var(--mz-accent,var(--button-theme-primary))] checked:ring-transparent checked:after:left-4 checked:after:bg-[var(--mz-on-accent,#ffffff)]
						checked:hover:brightness-110
						focus:outline-none focus-visible:outline focus-visible:outline-[length:var(--mz-focus-w,2px)] focus-visible:outline-offset-2 focus-visible:outline-[color:var(--mz-orbit)]"
					type="checkbox"
					checked={value}
					onChange={(e) => handleToggle(e.target.checked)}
					data-e2e={generateE2eId('input.base')}
				/>
			</div>
		</div>
	);
};
