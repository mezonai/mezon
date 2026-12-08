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
		<div className="mt-4 mx-4">
			<ul className="flex gap-8 text-theme-primary border-b border-color-primary">
				{profileTabs.map((tab) => {
					const isActive = activeTab === tab.id;
					return (
						<li key={tab.id} className="-mb-px">
							<button
								type="button"
								onClick={() => handleClickTab(tab.id)}
								className={`pb-2 text-sm border-b-2 cursor-pointer transition-colors ${isActive ? 'font-medium text-theme-primary-active border-[var(--mz-accent-ink)]' : 'font-normal text-theme-primary text-theme-primary-hover border-transparent hover:border-[var(--mz-muted)]'}`}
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
