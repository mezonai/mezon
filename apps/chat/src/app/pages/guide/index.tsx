import {
	clansActions,
	selectCurrentClanBanner,
	selectCurrentClanCreatorId,
	selectCurrentClanLogo,
	selectCurrentClanName,
	selectMemberClanByUserId,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons24 } from '@mezon/ui';
import { createImgproxyUrl } from '@mezon/utils';
import { useTranslation } from 'react-i18next';
import GuideBody from './GuideBody';

function GuideMain() {
	const { t } = useTranslation('common');
	const dispatch = useAppDispatch();
	const currentClanName = useAppSelector(selectCurrentClanName);
	const currentClanBanner = useAppSelector(selectCurrentClanBanner);
	const currentClanLogo = useAppSelector(selectCurrentClanLogo);
	const currentClanCreatorId = useAppSelector(selectCurrentClanCreatorId);
	const clanOwner = useAppSelector((state) => selectMemberClanByUserId(state, currentClanCreatorId as string));
	const resolvedClanName = currentClanName ?? `${clanOwner?.user?.display_name ?? clanOwner?.user?.username}'s ${t('guide.clan')}`;

	return (
		<div className="mz-subpage-below-topbar w-full h-full overflow-x-hidden overflow-y-auto text-theme-primary scrollbar-hide">
			<div className="w-full max-w-[1040px] mx-auto px-4 sbm:px-8 py-6 flex flex-col gap-6">
				<div className="mz-glass-card w-full rounded-2xl border border-theme-primary bg-theme-setting-nav overflow-hidden [box-shadow:var(--mz-shadow-card,0_4px_20px_rgba(0,0,0,0.08))]">
					<div
						className={`h-32 sbm:h-40 w-full relative overflow-hidden ${
							currentClanBanner
								? ''
								: 'bg-[linear-gradient(135deg,color-mix(in_srgb,var(--mz-accent,var(--button-theme-primary))_24%,var(--theme-setting-nav)),color-mix(in_srgb,var(--mz-accent,var(--button-theme-primary))_8%,var(--theme-setting-primary)))]'
						}`}
					>
						{currentClanBanner ? (
							<img
								src={createImgproxyUrl(currentClanBanner, { width: 0, height: 0, resizeType: 'force' })}
								alt=""
								className="w-full h-full object-cover"
							/>
						) : null}
					</div>
					<div className="px-5 sbm:px-6 pb-5 flex flex-wrap items-end justify-between gap-4 -mt-10 relative z-10">
						<div className="flex items-end gap-4 min-w-0 flex-1">
							<div
								className={`h-20 w-20 shrink-0 rounded-2xl border-4 border-[var(--theme-setting-nav)] shadow-md overflow-hidden flex items-center justify-center ${
									currentClanLogo ? 'bg-theme-setting-primary' : 'bg-theme-setting-primary text-theme-primary-active'
								}`}
							>
								{currentClanLogo ? (
									<img
										src={createImgproxyUrl(currentClanLogo, { width: 256, height: 256, resizeType: 'fill-down' })}
										alt=""
										className="w-full h-full object-cover"
									/>
								) : (
									<p className="text-3xl font-bold">{resolvedClanName?.charAt(0)?.toUpperCase()}</p>
								)}
							</div>
							<div className="min-w-0 pb-1 flex items-center gap-2">
								<h1
									className="text-2xl sbm:text-[28px] font-bold leading-tight text-theme-primary-active truncate"
									title={resolvedClanName}
								>
									{resolvedClanName}
								</h1>
								<span className="shrink-0 flex items-center text-[var(--mz-accent-ink,var(--mz-icon))]">
									<MezonIcon icon={MzIcons24.mzClanBadge} />
								</span>
							</div>
						</div>
						<button
							type="button"
							onClick={() => dispatch(clansActions.toggleInvitePeople({ status: true }))}
							className="h-9 px-4 shrink-0 inline-flex items-center justify-center gap-2 rounded-lg btn-primary btn-primary-hover text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors"
						>
							<MezonIcon icon={MzIcons16.mzUserPlus} />
							<span>{t('guide.invite')}</span>
						</button>
					</div>
				</div>
				<GuideBody />
			</div>
		</div>
	);
}

export default GuideMain;
