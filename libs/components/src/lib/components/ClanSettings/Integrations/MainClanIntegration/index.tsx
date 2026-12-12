import { usePermissionChecker } from '@mezon/core';
import { MezonIcon, MzIcons20 } from '@mezon/ui';
import { EPermission, generateE2eId } from '@mezon/utils';
import type { ApiClanWebhook } from 'mezon-js';
import { useTranslation } from 'react-i18next';

interface IClanIntegrationProps {
	setIsOpenClanWebhooks(): void;
	allClanWebhooks?: ApiClanWebhook[] | undefined;
}

const MainClanIntegrations = ({ setIsOpenClanWebhooks, allClanWebhooks }: IClanIntegrationProps) => {
	const { t } = useTranslation('integrations');
	const [isOwner, isMnClan, isAdmin] = usePermissionChecker([EPermission.clanOwner, EPermission.manageClan, EPermission.administrator]);

	return (
		<>
			{(isOwner || isMnClan || isAdmin) && (
				<div
					onClick={() => {
						if (allClanWebhooks && allClanWebhooks?.length !== 0) {
							setIsOpenClanWebhooks();
						}
					}}
					className={`mz-hover mt-3 py-4 px-4 flex justify-between items-center border-theme-primary rounded-xl bg-theme-setting-nav bg-item-hover transition-colors ${allClanWebhooks?.length !== 0 ? 'cursor-pointer' : ''}`}
				>
					<div className="flex gap-3.5 max-sm:gap-2 max-sbm:w-[40%] items-center">
						<MezonIcon icon={MzIcons20.mzWebhook} className="text-[var(--mz-icon)] shrink-0" />
						<div>
							<div className="pb-[2px] font-semibold break-all text-theme-primary-active">{t('clanWebhooks')}</div>
							<div className="text-xs text-theme-muted">
								{allClanWebhooks?.length ? t('webhook_other', { count: allClanWebhooks?.length }) : t('webhookCount', { count: 0 })}
							</div>
						</div>
					</div>

					{allClanWebhooks && allClanWebhooks?.length === 0 ? (
						<div
							onClick={setIsOpenClanWebhooks}
							className="btn-primary btn-primary-hover rounded-lg py-2 px-3.5 text-sm cursor-pointer font-semibold"
							data-e2e={generateE2eId('clan_page.settings.integrations.create_clan_webhook_button')}
						>
							{t('createClanWebhook')}
						</div>
					) : (
						<div className="items-center cursor-pointer text-sm font-medium flex gap-1">
							<div className="text-theme-primary">{t('viewClanWebhook')}</div>
							<MezonIcon icon={MzIcons20.mzChevronDown} className="text-[var(--mz-icon)]" />
						</div>
					)}
				</div>
			)}
		</>
	);
};

export default MainClanIntegrations;
