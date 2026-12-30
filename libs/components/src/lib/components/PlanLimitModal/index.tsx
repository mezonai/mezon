import type { PlanLimitBenefitPlan } from '@mezon/store';
import {
	planLimitActions,
	selectCurrentClanCreatorId,
	selectCurrentClanId,
	selectCurrentClanProPlan,
	selectCurrentUserId,
	selectPlanLimitReached,
	useAppDispatch
} from '@mezon/store';
import {
	CLAN_CHANNEL_LIMIT_FREE,
	CLAN_CHANNEL_LIMIT_PRO,
	CLAN_UPLOAD_LIMITS_FREE,
	CLAN_UPLOAD_LIMITS_PRO,
	MESSAGE_CHAR_LIMIT,
	MESSAGE_CHAR_LIMIT_PRO
} from '@mezon/utils';
import { useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import ModalLayout from '../Modal';

const LIMIT_PARAMS = {
	emoji: { free: CLAN_UPLOAD_LIMITS_FREE.emojis, pro: CLAN_UPLOAD_LIMITS_PRO.emojis },
	sticker: { free: CLAN_UPLOAD_LIMITS_FREE.stickers, pro: CLAN_UPLOAD_LIMITS_PRO.stickers },
	sound: { free: CLAN_UPLOAD_LIMITS_FREE.sounds, pro: CLAN_UPLOAD_LIMITS_PRO.sounds },
	soundFile: {
		freeSeconds: CLAN_UPLOAD_LIMITS_FREE.soundSeconds,
		freeMb: CLAN_UPLOAD_LIMITS_FREE.soundMb,
		proSeconds: CLAN_UPLOAD_LIMITS_PRO.soundSeconds,
		proMb: CLAN_UPLOAD_LIMITS_PRO.soundMb
	},
	channel: { free: CLAN_CHANNEL_LIMIT_FREE, pro: CLAN_CHANNEL_LIMIT_PRO },
	message: { free: MESSAGE_CHAR_LIMIT, pro: MESSAGE_CHAR_LIMIT_PRO }
};

const PlanLimitModal = () => {
	const dispatch = useAppDispatch();
	const { t } = useTranslation('benefitModal');
	const reached = useSelector(selectPlanLimitReached);
	const currentClanId = useSelector(selectCurrentClanId);
	const isClanPro = useSelector(selectCurrentClanProPlan);
	const currentClanCreatorId = useSelector(selectCurrentClanCreatorId);
	const currentUserId = useSelector(selectCurrentUserId);

	const plan: PlanLimitBenefitPlan = reached === 'soundFile' || reached === 'message' ? 'user' : 'clan';

	useEffect(() => {
		dispatch(planLimitActions.close());
	}, [currentClanId, dispatch]);

	const handleClose = useCallback(() => {
		dispatch(planLimitActions.close());
	}, [dispatch]);

	const handleUpgrade = useCallback(() => {
		dispatch(planLimitActions.openBenefit(plan));
	}, [dispatch, plan]);

	if (!reached) {
		return null;
	}

	const isAlreadyPro = plan === 'clan' && isClanPro;
	const isClanOwner = Boolean(currentUserId && currentClanCreatorId && currentClanCreatorId === currentUserId);
	const showUpgrade = !isAlreadyPro && (plan === 'user' || isClanOwner);
	const showAskOwner = !isAlreadyPro && plan === 'clan' && !isClanOwner;
	const planLabel = isAlreadyPro ? t('plans.clan.name') : t('limit.freePlan');
	const title = t('limit.title', { plan: planLabel });
	const bodyKey = isAlreadyPro ? `limit.proReached.${reached}` : `limit.reached.${reached}`;
	const body = t(bodyKey, LIMIT_PARAMS[reached]);

	return (
		<ModalLayout onClose={handleClose}>
			<div className="mz-glass-modal relative w-[440px] max-w-[90vw] bg-theme-setting-primary rounded-xl overflow-hidden border-theme-primary shadow-xl">
				<div className="p-5 flex flex-col gap-3">
					<h2 className="text-lg font-semibold text-theme-primary-active">{title}</h2>
					<p className="text-sm text-theme-primary leading-relaxed">{body}</p>
					{showAskOwner && <p className="text-sm font-medium text-theme-primary-active">{t('limit.askOwner')}</p>}
				</div>
				<div className="bg-theme-setting-nav flex justify-end items-center gap-3 px-5 py-3.5 text-sm font-medium">
					{showUpgrade ? (
						<>
							<button
								type="button"
								onClick={handleClose}
								className="px-4 py-2 rounded-lg text-theme-primary hover:underline cursor-pointer transition-colors"
							>
								{t('limit.maybeLater')}
							</button>
							<button
								type="button"
								onClick={handleUpgrade}
								className="btn-primary btn-primary-hover text-white rounded-lg px-4 py-2 cursor-pointer transition-colors"
							>
								{t('limit.upgrade')}
							</button>
						</>
					) : (
						<button
							type="button"
							onClick={handleClose}
							className="btn-primary btn-primary-hover text-white rounded-lg px-4 py-2 cursor-pointer transition-colors"
						>
							{t('close')}
						</button>
					)}
				</div>
			</div>
		</ModalLayout>
	);
};

export default PlanLimitModal;
