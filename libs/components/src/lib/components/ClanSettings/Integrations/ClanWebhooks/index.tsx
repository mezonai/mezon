import { useEnsureClanMembers } from '@mezon/core';
import { generateClanWebhook, selectCurrentClanId, useAppDispatch } from '@mezon/store';
import { Image } from '@mezon/ui';
import { generateE2eId } from '@mezon/utils';
import type { ApiClanWebhook, ApiGenerateClanWebhookRequest } from 'mezon-js';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import ClanWebhookItemModal from './ClanWebhookItemModal';

interface IClanWebhooksProps {
	allClanWebhooks?: ApiClanWebhook[] | undefined;
}

const ClanWebhooks = ({ allClanWebhooks }: IClanWebhooksProps) => {
	const { t } = useTranslation('integrations');
	const dispatch = useAppDispatch();
	const [expandedWebhookId, setExpandedWebhookId] = useState<string | null>(null);
	const webhookNames = ['Captain hook', 'Spidey bot', 'Komu Knight'];
	const getRandomWebhookName = (): string => {
		const randomIndex = Math.floor(Math.random() * webhookNames.length);
		return webhookNames[randomIndex];
	};

	const webHookAvatars = [
		`${process.env.NX_CLOUDFLARE_CDN_URL}/images/webhook-avatar-1.png`,
		`${process.env.NX_CLOUDFLARE_CDN_URL}/images/webhook-avatar-2.png`,
		`${process.env.NX_CLOUDFLARE_CDN_URL}/images/webhook-avatar-3.png `
	];

	const getRandomAvatar = (): string => {
		const randomIndex = Math.floor(Math.random() * webHookAvatars.length);
		return webHookAvatars[randomIndex];
	};
	const clanId = useSelector(selectCurrentClanId) as string;
	const creatorIds = useMemo(() => (allClanWebhooks ?? []).map((webhook) => webhook.creator_id), [allClanWebhooks]);
	useEnsureClanMembers(clanId, creatorIds);
	const handleAddWebhook = () => {
		const newWebhookReq: ApiGenerateClanWebhookRequest = {
			webhook_name: getRandomWebhookName(),
			avatar: getRandomAvatar(),
			clan_id: clanId
		};
		dispatch(generateClanWebhook({ request: newWebhookReq, clanId }));
	};

	return (
		<div className="pb-5">
			<div className=" text-sm pt-5 flex flex-col text-theme-primary">
				{t('clanWebhookDescription')}
				<span className="font-semibold text-[#00a8fc]">{t('webhookTip')}</span>
			</div>
			<div className="border-b-theme-primary my-[32px]" />
			{allClanWebhooks?.length !== 0 ? (
				<>
					<div
						onClick={handleAddWebhook}
						className="py-2 px-4 btn-primary btn-primary-hover rounded-lg mb-[24px] w-fit text-[14px] font-semibold cursor-pointer "
						data-e2e={generateE2eId('clan_page.settings.integrations.new_clan_webhook_button')}
					>
						{t('newClanWebhook')}
					</div>
					{allClanWebhooks &&
						allClanWebhooks.map((webhook) => (
							<ClanWebhookItemModal
								webhookItem={webhook}
								key={webhook.id}
								isExpanded={expandedWebhookId === webhook.id}
								onToggleExpand={() => setExpandedWebhookId(expandedWebhookId === webhook.id ? null : (webhook.id ?? null))}
							/>
						))}
				</>
			) : (
				<div className="flex items-center flex-col gap-4">
					<Image src={`/assets/images/empty-webhook.svg`} width={48} height={48} className="clan object-cover w-[272px]" />
					<div className="font-medium ">{t('noWebhooks')}</div>
					<div
						onClick={handleAddWebhook}
						className="py-2 px-4 btn-primary btn-primary-hover rounded-lg mb-[24px] w-fit text-[14px] font-semibold cursor-pointer "
						data-e2e={generateE2eId('clan_page.settings.integrations.new_clan_webhook_button')}
					>
						{t('newClanWebhook')}
					</div>
				</div>
			)}
		</div>
	);
};

export default ClanWebhooks;
