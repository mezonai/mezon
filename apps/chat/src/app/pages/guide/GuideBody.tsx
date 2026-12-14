/* eslint-disable react/jsx-no-useless-fragment */
import { GuideItemLayout } from '@mezon/components';
import { useAppNavigation } from '@mezon/core';
import {
	ETypeMission,
	fetchOnboarding,
	onboardingActions,
	selectAllUserClans,
	selectAnswerByClanId,
	selectAnswerByQuestionId,
	selectChannelById,
	selectCurrentClanId,
	selectFormOnboarding,
	selectMembersClanCount,
	selectMissionDone,
	selectMissionSum,
	selectOnboardingByClan,
	selectOnboardingMode,
	selectOnlineUserIdsSet,
	selectProcessingByClan,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import { DONE_ONBOARDING_STATUS, createImgproxyUrl, generateE2eId, titleMission } from '@mezon/utils';
import type { ApiOnboardingItem } from 'mezon-js';
import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

function GuideBody() {
	const { t } = useTranslation('common');
	const onboadingMode = useSelector(selectOnboardingMode);
	const currentClanId = useSelector(selectCurrentClanId);
	const { navigate, toChannelPage } = useAppNavigation();
	const dispatch = useAppDispatch();
	const formOnboarding = useSelector(selectFormOnboarding);
	const missionSum = useSelector((state) => selectMissionSum(state, currentClanId as string));
	const missionDone = useSelector((state) => selectMissionDone(state, currentClanId as string));
	const selectUserProcessing = useSelector((state) => selectProcessingByClan(state, currentClanId as string));
	const answerByClanId = useAppSelector((state) => selectAnswerByClanId(state, currentClanId as string));
	const totalMembers = useAppSelector(selectMembersClanCount);
	const onlineCount = useAppSelector((state) => {
		const members = selectAllUserClans(state);
		const onlineIds = selectOnlineUserIdsSet(state);
		let count = 0;
		for (let i = 0; i < members.length; i++) {
			if (onlineIds.has(members[i].id)) {
				count++;
			}
		}
		return count;
	});

	const doneAllMission = (indexMision: number) => {
		if (indexMision + 1 === missionSum) {
			dispatch(onboardingActions.doneOnboarding({ clan_id: currentClanId as string }));
		}
	};

	const handleDoMission = (mission: ApiOnboardingItem, index: number) => {
		if (index === missionDone || selectUserProcessing?.onboarding_step === DONE_ONBOARDING_STATUS) {
			switch (mission.task_type) {
				case ETypeMission.SEND_MESSAGE: {
					const link = toChannelPage(mission.channel_id as string, currentClanId as string);
					navigate(link);
					break;
				}
				case ETypeMission.VISIT: {
					const linkChannel = toChannelPage(mission.channel_id as string, currentClanId as string);
					navigate(linkChannel);
					dispatch(onboardingActions.doneMission({ clan_id: currentClanId as string }));
					doneAllMission(index);
					break;
				}
				case ETypeMission.DOSOMETHING: {
					dispatch(onboardingActions.doneMission({ clan_id: currentClanId as string }));
					doneAllMission(index);
					break;
				}
				default:
					break;
			}
		}
	};

	const onboardingItem = useAppSelector((state) => selectOnboardingByClan(state, currentClanId as string));

	const visibleQuestions = useMemo(() => {
		return (onboardingItem?.question || []).filter((q) => Boolean(q?.title?.trim()) || Boolean(q?.answers && q.answers.length > 0));
	}, [onboardingItem?.question]);

	const totalAnswersLength = useMemo(() => {
		return visibleQuestions.reduce((sum, question) => {
			return sum + (question.answers?.length || 0);
		}, 0);
	}, [visibleQuestions]);

	const totalNumberAnswer = answerByClanId?.length || 0;
	const answerPercent = totalAnswersLength > 0 ? Math.min(100, (totalNumberAnswer * 100) / totalAnswersLength) : 0;
	const missionPercent = missionSum > 0 ? Math.min(100, Math.round((missionDone / missionSum) * 100)) : 0;

	useEffect(() => {
		if (!currentClanId) return;
		dispatch(fetchOnboarding({ clan_id: currentClanId }));
	}, [currentClanId, dispatch]);

	const hasRules = onboardingItem?.rule?.length > 0 || (onboadingMode?.open && formOnboarding?.rules?.length > 0);
	const hasMissions = onboardingItem?.mission?.length > 0 || (onboadingMode?.open && formOnboarding?.task?.length > 0);
	const isEmpty = visibleQuestions.length === 0 && !hasRules && !hasMissions;

	return (
		<div className="w-full pb-8">
			<div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_280px] gap-6 items-start">
				<div className="min-w-0 flex flex-col gap-6">
					{visibleQuestions.length > 0 && (
						<section className="flex flex-col gap-3">
							<div className="flex items-center justify-between gap-2">
								<h2
									className="text-base font-bold text-theme-primary-active"
									data-e2e={generateE2eId('onboarding.clan_guide_page.label')}
								>
									{t('guide.questions')}
								</h2>
								{totalAnswersLength > 0 && (
									<div className="flex items-center gap-2">
										<span className="text-xs font-medium text-theme-muted tabular-nums">
											{totalNumberAnswer}/{totalAnswersLength}
										</span>
										<div className="w-20 h-1.5 rounded-full bg-theme-setting-nav overflow-hidden border border-theme-primary">
											<div
												className="h-full rounded-full bg-[var(--mz-online)] transition-all duration-500"
												style={{ width: `${answerPercent}%` }}
											/>
										</div>
									</div>
								)}
							</div>
							<div className="flex flex-col gap-3">
								{visibleQuestions.map((question) => (
									<QuestionItems question={question} key={question.id} />
								))}
							</div>
						</section>
					)}

					{hasRules && (
						<section className="flex flex-col gap-3">
							<h2
								className="text-base font-bold text-theme-primary-active"
								data-e2e={generateE2eId('onboarding.clan_guide_page.label')}
							>
								{t('guide.resources')}
							</h2>
							<div className="flex flex-col gap-2.5">
								{onboardingItem?.rule?.length > 0
									? onboardingItem.rule.map((rule) => (
											<GuideItemLayout
												key={rule.id}
												title={rule.title}
												description={rule.content}
												icon={
													<div className="h-10 w-10 rounded-xl bg-[color-mix(in_srgb,var(--mz-accent,var(--button-theme-primary))_14%,transparent)] border border-[color-mix(in_srgb,var(--mz-accent,var(--button-theme-primary))_26%,transparent)] text-[var(--mz-accent-ink,var(--mz-accent))] flex items-center justify-center shrink-0">
														<MezonIcon icon={MzIcons20.mzRules} />
													</div>
												}
												noNeedHover
												height="h-auto"
												gap={14}
												className="mz-glass-card rounded-xl border border-theme-primary bg-theme-setting-nav items-center"
												action={
													rule.image_url ? (
														<div className="w-14 h-14 rounded-lg overflow-hidden border border-theme-primary shrink-0">
															<img
																src={createImgproxyUrl(rule.image_url, {
																	width: 300,
																	height: 300,
																	resizeType: 'fit'
																})}
																alt={rule.title || ''}
																className="w-full h-full object-cover"
															/>
														</div>
													) : undefined
												}
											/>
										))
									: null}
								{onboadingMode?.open &&
									formOnboarding?.rules?.length > 0 &&
									formOnboarding.rules.map((rule, index) => (
										<GuideItemLayout
											key={index}
											title={rule.title}
											description={rule.content}
											icon={
												<div className="h-10 w-10 rounded-xl bg-[color-mix(in_srgb,var(--mz-accent,var(--button-theme-primary))_14%,transparent)] border border-[color-mix(in_srgb,var(--mz-accent,var(--button-theme-primary))_26%,transparent)] text-[var(--mz-accent-ink,var(--mz-accent))] flex items-center justify-center shrink-0">
													<MezonIcon icon={MzIcons20.mzRules} />
												</div>
											}
											noNeedHover
											height="h-auto"
											gap={14}
											className="rounded-xl border border-theme-primary bg-theme-setting-nav items-center"
										/>
									))}
							</div>
						</section>
					)}

					{hasMissions && (
						<section className="flex flex-col gap-3">
							<h2
								className="text-base font-bold text-theme-primary-active"
								data-e2e={generateE2eId('onboarding.clan_guide_page.label')}
							>
								{t('guide.missions')}
							</h2>
							<div className="flex flex-col gap-2.5">
								{onboardingItem?.mission?.length > 0
									? onboardingItem.mission.map((mission, index) => (
											<GuideItemMission
												key={mission.id}
												mission={mission}
												onClick={() => handleDoMission(mission, index)}
												tick={missionDone > index || selectUserProcessing?.onboarding_step === DONE_ONBOARDING_STATUS}
											/>
										))
									: null}
								{onboadingMode?.open &&
									formOnboarding?.task?.length > 0 &&
									formOnboarding.task.map((mission, index) => (
										<GuideItemMission
											key={mission.title}
											mission={mission}
											onClick={() => handleDoMission(mission, index)}
											tick={true}
										/>
									))}
							</div>
						</section>
					)}

					{isEmpty && (
						<div className="mz-glass-card rounded-xl border border-theme-primary bg-theme-setting-nav px-6 py-10 flex flex-col items-center justify-center text-center gap-3">
							<div className="h-12 w-12 rounded-2xl bg-theme-setting-primary border border-theme-primary flex items-center justify-center text-[var(--mz-icon)]">
								<MezonIcon icon={MzIcons20.mzGuide} />
							</div>
							<p className="text-sm font-medium text-theme-muted" data-e2e={generateE2eId('onboarding.clan_guide_page.label')}>
								{t('guide.emptyGuideLine')}
							</p>
						</div>
					)}
				</div>

				<aside className="mz-glass-card rounded-xl border border-theme-primary bg-theme-setting-nav p-4 flex flex-col gap-4 self-start">
					<div className="flex items-center justify-between border-b border-color-primary pb-2.5">
						<h3 className="text-xs font-semibold uppercase tracking-wider text-theme-muted">{t('guide.about')}</h3>
						<MezonIcon icon={MzIcons16.mzMembers} className="text-[var(--mz-icon)]" />
					</div>
					<div className="flex flex-col gap-2.5">
						<div className="flex items-center justify-between gap-2 text-sm">
							<span className="inline-flex items-center gap-2 text-theme-muted">
								<span className="h-2.5 w-2.5 rounded-full bg-[var(--mz-online)] shrink-0" />
								<span>{t('guide.membersOnline')}</span>
							</span>
							<span className="font-semibold text-theme-primary-active tabular-nums">{onlineCount}</span>
						</div>
						{totalMembers > 0 && (
							<div className="flex items-center justify-between gap-2 text-sm">
								<span className="inline-flex items-center gap-2 text-theme-muted">
									<span className="h-2.5 w-2.5 rounded-full bg-[var(--mz-icon)] opacity-50 shrink-0" />
									<span>{t('members')}</span>
								</span>
								<span className="font-semibold text-theme-primary-active tabular-nums">{totalMembers}</span>
							</div>
						)}
					</div>
					{missionSum > 0 && (
						<div className="pt-3 border-t border-color-primary flex flex-col gap-2">
							<div className="flex items-center justify-between text-xs">
								<span className="font-medium text-theme-muted">{t('guide.missions')}</span>
								<span className="font-semibold text-theme-primary-active tabular-nums">
									{missionDone}/{missionSum}
								</span>
							</div>
							<div className="w-full h-1.5 rounded-full bg-theme-setting-primary overflow-hidden">
								<div
									className="h-full rounded-full bg-[var(--mz-online)] transition-all duration-500"
									style={{ width: `${missionPercent}%` }}
								/>
							</div>
						</div>
					)}
				</aside>
			</div>
		</div>
	);
}

type TypeItemMission = {
	mission: ApiOnboardingItem;
	onClick: () => void;
	tick: boolean;
};

const GuideItemMission = ({ mission, onClick, tick }: TypeItemMission) => {
	const channelById = useSelector((state) => selectChannelById(state, mission.channel_id as string));
	return (
		<GuideItemLayout
			key={mission.id}
			title={mission.title}
			noNeedHover
			height="h-auto"
			gap={14}
			className="mz-glass-card mz-hover cursor-pointer rounded-xl border border-theme-primary bg-theme-setting-nav bg-item-hover items-center transition-colors"
			icon={
				<div
					className={`h-10 w-10 rounded-xl border flex items-center justify-center shrink-0 ${
						tick
							? 'bg-[color-mix(in_srgb,var(--mz-online)_14%,transparent)] border-[color-mix(in_srgb,var(--mz-online)_30%,transparent)] text-[var(--mz-online)]'
							: 'bg-theme-setting-primary border-theme-primary text-[var(--mz-icon)]'
					}`}
				>
					<MezonIcon icon={MzIcons20.mzTarget} />
				</div>
			}
			onClick={onClick}
			description={
				<span className="text-theme-muted">
					{titleMission[mission.task_type ? mission.task_type - 1 : 0] || ''}{' '}
					{channelById?.channel_label ? (
						<span className="inline-flex items-center rounded-md bg-theme-setting-primary border border-theme-primary px-1.5 py-0.5 text-[11px] font-semibold text-theme-primary-active">
							#{channelById.channel_label}
						</span>
					) : null}
				</span>
			}
			action={
				tick ? (
					<div className="h-7 w-7 rounded-full bg-[color-mix(in_srgb,var(--mz-online)_14%,transparent)] text-[var(--mz-online)] flex items-center justify-center shrink-0">
						<MezonIcon icon={MzIcons16.mzCheck} />
					</div>
				) : (
					<div className="h-7 w-7 rounded-full bg-theme-setting-primary border border-theme-primary text-[var(--mz-icon)] flex items-center justify-center shrink-0">
						<MezonIcon icon={MzIcons16.mzChevronRight} />
					</div>
				)
			}
		/>
	);
};

const QuestionItems = ({ question }: { question: ApiOnboardingItem }) => {
	const dispatch = useAppDispatch();
	const selectAnswer = useSelector((state) => selectAnswerByQuestionId(state, question.id as string));

	const currentClanId = useSelector(selectCurrentClanId);
	const handleOnClickQuestion = (index: number) => {
		dispatch(
			onboardingActions.doAnswer({
				answer: index,
				idQuestion: question.id as string
			})
		);

		dispatch(
			onboardingActions.setAnswerByClanId({
				clanId: currentClanId as string,
				answerState: {
					clanIdQuestionIdAndIndex: `${currentClanId}-${question.id}-${index}`
				}
			})
		);
	};
	return (
		<div className="mz-glass-card w-full p-4 flex flex-col gap-3 bg-theme-setting-nav border border-theme-primary rounded-xl">
			{question.title && (
				<p className="text-sm font-semibold text-theme-primary-active" data-e2e={generateE2eId('onboarding.clan_guide_page.question')}>
					{question.title}
				</p>
			)}
			<div className="flex flex-wrap gap-2.5">
				{question.answers &&
					question.answers.map((answer, index) => {
						const isActive = selectAnswer.includes(index);
						return (
							<button
								type="button"
								key={`${question.id}-${index}`}
								data-mz-active={isActive ? 'true' : undefined}
								onClick={() => handleOnClickQuestion(index)}
								className={`min-w-[132px] max-w-full rounded-xl px-3.5 py-2.5 border text-left cursor-pointer flex items-center gap-2.5 transition-all ${
									isActive
										? 'border-[var(--mz-accent,var(--button-theme-primary))] bg-[color-mix(in_srgb,var(--mz-accent,var(--button-theme-primary))_14%,var(--theme-setting-primary))] text-theme-primary-active'
										: 'border-theme-primary bg-theme-setting-primary bg-item-hover text-theme-primary'
								}`}
								data-e2e={generateE2eId('button.base')}
							>
								{answer.emoji && <span className="text-base leading-none shrink-0">{answer.emoji}</span>}
								<div className="min-w-0 flex-1">
									{answer.title && (
										<div
											className="text-sm font-semibold text-theme-primary-active truncate"
											data-e2e={generateE2eId('onboarding.clan_guide_page.title')}
										>
											{answer.title}
										</div>
									)}
									{answer.description && (
										<div
											className="text-xs text-theme-muted truncate mt-0.5"
											data-e2e={generateE2eId('onboarding.clan_guide_page.description')}
										>
											{answer.description}
										</div>
									)}
								</div>
								{isActive && (
									<MezonIcon icon={MzIcons16.mzCheckCircle} className="shrink-0 text-[var(--mz-accent-ink,var(--mz-accent))]" />
								)}
							</button>
						);
					})}
			</div>
		</div>
	);
};

export default GuideBody;
