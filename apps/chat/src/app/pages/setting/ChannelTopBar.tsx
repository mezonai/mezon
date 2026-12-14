import { MezonIcon, MzIcons20 } from '@mezon/ui';
import type { ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';

const ChannelTopBar = ({
	searchQuery,
	handleSearchChange
}: {
	searchQuery?: string;
	handleSearchChange: (e: ChangeEvent<HTMLInputElement>) => void;
}) => {
	const { t } = useTranslation('setting');
	return (
		<div className="flex flex-row justify-between items-center gap-2 py-2 px-4 border-b-theme-primary flex-1">
			<h2 className="text-base font-semibold truncate text-theme-primary-active">{t('channelSetting.recentChannels')}</h2>
			<div className="flex flex-row items-center gap-2 min-w-0">
				<div className="relative w-full sm:w-[300px] lg:w-[450px]">
					<div className="transition-all duration-300 w-full h-8 pl-4 pr-8 py-1 rounded-lg items-center inline-flex bg-theme-input border-theme-primary focus-within:border-[var(--focus-input)]">
						<input
							type="text"
							placeholder={t('channelSetting.searchByChannelLabel')}
							className="outline-none bg-transparent text-theme-message w-full"
							value={searchQuery}
							onChange={handleSearchChange}
						/>
					</div>
					<div className="w-5 h-6 flex items-center pointer-events-none absolute right-2 top-1/2 -translate-y-1/2">
						<MezonIcon icon={MzIcons20.mzSearch} className="text-[var(--mz-icon)]" />
					</div>
				</div>
			</div>
		</div>
	);
};

export default ChannelTopBar;
