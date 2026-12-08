import { useTranslation } from 'react-i18next';

type ProfileTabsProps = {
	activeTab: string;
	onActiveTabChange: (tabId: string) => void;
};

export const typeTab = {
	ABOUT_ME: 'aboutMe',
	ACTIVITY: 'activity',
	MUTUAL_FRIENDS: 'mutualFriends',
	MUTUAL_SERVERS: 'mutualServers'
};

const ProfileTabs = ({ activeTab, onActiveTabChange }: ProfileTabsProps) => {
	const { t } = useTranslation('common');

	const profileTabs = [{ id: typeTab.ABOUT_ME, name: t('userProfile.aboutMe') }];

	const handleClickTab = (tabId: string) => {
		onActiveTabChange(tabId);
	};

	return (
		<div className="px-4 pt-3 bg-theme-setting-nav/60 border-b border-color-primary">
			<ul className="flex gap-6 text-theme-primary">
				{profileTabs.map((tab) => {
					const isActive = activeTab === tab.id;
					return (
						<li key={tab.id} className="-mb-px">
							<button
								type="button"
								onClick={() => handleClickTab(tab.id)}
								className={`pb-2.5 text-xs uppercase tracking-wider border-b-2 cursor-pointer transition-colors ${isActive ? 'font-semibold text-theme-primary-active border-[var(--mz-accent-ink,var(--mz-accent))]' : 'font-medium text-theme-muted text-theme-primary-hover border-transparent hover:border-[var(--mz-muted)]'}`}
							>
								{tab.name}
							</button>
						</li>
					);
				})}
			</ul>
		</div>
	);
};

export default ProfileTabs;
