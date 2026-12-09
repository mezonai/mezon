import { MezonIcon, MzIcons20 } from '@mezon/ui';
import { generateE2eId } from '@mezon/utils';
import type { ApiWebhook } from 'mezon-js';
import { useTranslation } from 'react-i18next';

interface IIntegrationProps {
	setIsOpenWebhooks(): void;
	allWebhooks?: ApiWebhook[] | undefined;
}

const MainIntegrations = ({ setIsOpenWebhooks, allWebhooks }: IIntegrationProps) => {
	const { t } = useTranslation('integrations');

	const openWebhookLearnMore = () => {
		window.open('https://mezon.ai/docs/en/developer/webhooks/overview', '_blank', 'noopener,noreferrer');
	};

	return (
		<>
			<div className="text-sm text-theme-primary">
				{t('description')}{' '}
				<b className="font-semibold text-[var(--mz-link)] hover:underline cursor-pointer" onClick={openWebhookLearnMore}>
					{t('learnMore')}
				</b>
			</div>
			<div className="border-b-theme-primary my-5" />
			<div
				onClick={() => {
					if (allWebhooks && allWebhooks?.length !== 0) {
						setIsOpenWebhooks();
					}
				}}
				className={`mz-hover py-4 px-4 flex justify-between items-center border-theme-primary rounded-xl bg-theme-setting-nav bg-item-hover transition-colors ${allWebhooks?.length !== 0 ? 'cursor-pointer' : ''}`}
			>
				<div className="flex gap-3.5 max-sm:gap-2 max-sbm:w-[40%] items-center">
					<MezonIcon icon={MzIcons20.mzWebhook} className="text-[var(--mz-icon)] shrink-0" />
					<div>
						<div className="pb-[2px] font-semibold break-all text-theme-primary-active">{t('webhooks')}</div>
						<div className="text-xs text-theme-muted">
							{allWebhooks?.length ? t('webhook_other', { count: allWebhooks?.length }) : t('webhookCount', { count: 0 })}
						</div>
					</div>
				</div>
				{allWebhooks && allWebhooks?.length === 0 ? (
					<div
						onClick={setIsOpenWebhooks}
						className="btn-primary btn-primary-hover rounded-lg py-2 px-3.5 text-sm cursor-pointer font-semibold"
						data-e2e={generateE2eId('channel_setting_page.webhook.button.create_webhook')}
					>
						{t('createWebhook')}
					</div>
				) : (
					<div className="items-center cursor-pointer text-sm font-medium flex gap-1">
						<div className="text-theme-primary">{t('viewWebhook')}</div>
						<MezonIcon icon={MzIcons20.mzChevronDown} className="text-[var(--mz-icon)]" />
					</div>
				)}
			</div>
		</>
	);
};

export default MainIntegrations;
