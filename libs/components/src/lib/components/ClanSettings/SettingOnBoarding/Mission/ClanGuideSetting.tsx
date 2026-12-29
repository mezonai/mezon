import { useEnsureClanMember } from '@mezon/core';
import {
	selectChannelById,
	selectCurrentClanCreatorId,
	selectCurrentClanId,
	selectFormOnboarding,
	selectOnboardingByClan,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20 } from '@mezon/ui';
import { createImgproxyUrl, generateE2eId, titleMission } from '@mezon/utils';
import type { ApiOnboardingItem } from 'mezon-js';
import type { ReactNode } from 'react';
import { useEffect } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';
import GuideItemLayout from '../GuideItemLayout';
import ModalAddMission from './ModalAddMission';
import ModalAddRules from './ModalAddRule';

// Declare an interface for props
interface ClanGuideSettingProps {
	setOpenModalSaveChanges?: (isOpen: boolean) => void;
}

function ClanGuideSetting({ setOpenModalSaveChanges }: ClanGuideSettingProps = {}) {
	const { t } = useTranslation('onBoardingClan');
	const [openModalAddTask, closeModalAddTask] = useModal(() => {
		return (
			<ModalAddMission
				onClose={() => {
					closeModalAddTask();
					if (setOpenModalSaveChanges) setOpenModalSaveChanges(true);
				}}
			/>
		);
	});

	const [openModalAddRules, closeModalAddRule] = useModal(() => {
		return (
			<ModalAddRules
				onClose={() => {
					closeModalAddRule();
					if (setOpenModalSaveChanges) setOpenModalSaveChanges(true);
				}}
			/>
		);
	});

	const currentClanId = useSelector(selectCurrentClanId);
	const onboardingByClan = useAppSelector((state) => selectOnboardingByClan(state, currentClanId as string));
	const onboardingTemp = useSelector(selectFormOnboarding);

	// Listen for changes in onboardingTemp to trigger the save modal
	useEffect(() => {
		if (setOpenModalSaveChanges && (onboardingTemp.task.length > 0 || onboardingTemp.rules.length > 0)) {
			setOpenModalSaveChanges(true);
		}
	}, [onboardingTemp.task.length, onboardingTemp.rules.length, setOpenModalSaveChanges]);

	return (
		<div className="h-full flex gap-8 md:gap-8 text-gray-700 dark:text-channelTextLabel w-full max-w-[660px] text-sm md:text-sm font-medium overflow-x-hidden">
			<div className="flex flex-col w-full min-w-0">
				<SectionDescription title={t('clanGuideSetting.welcomeSign.title')} description={t('clanGuideSetting.welcomeSign.description')} />

				<OwnerGreeting />
				<div className="w-full h-[1px] my-8 text-theme-primary"></div>
				<SectionDescription
					title={t('clanGuideSetting.newMemberToDos.title')}
					description={
						<Trans
							i18nKey="clanGuideSetting.newMemberToDos.description"
							ns="onBoardingClan"
							components={{ strong: <strong className="font-semibold" /> }}
						/>
					}
				/>

				<div className="flex flex-col gap-2 pb-8 md:pb-8">
					<div className="uppercase font-bold text-gray-700 dark:text-channelTextLabel">{t('clanGuideSetting.dontDoThis')}</div>
					<GuideItemLayout
						hightLightIcon={true}
						icon={<MezonIcon icon={MzIcons20.mzClose} className="text-[var(--mz-icon)]" />}
						className="px-2 md:px-3 py-2 md:py-[10px] bg-item-theme hover:bg-item-theme-hover-status-hover border-2 border-gray-300 dark:border-channelTextarea rounded-md"
						title={t('clanGuideSetting.exampleTask.title')}
						description={t('clanGuideSetting.exampleTask.description')}
					/>
				</div>

				<div className="flex flex-col gap-3">
					{onboardingByClan.mission.map((mission) => (
						<MissionItem mission={mission} key={mission.title} setOpenModalSaveChanges={setOpenModalSaveChanges} />
					))}

					{onboardingTemp.task.map((mission, index) => (
						<MissionItem mission={mission} key={mission.title} temp={index} setOpenModalSaveChanges={setOpenModalSaveChanges} />
					))}

					<GuideItemLayout
						hightLightIcon={true}
						gap={16}
						icon={<MezonIcon icon={MzIcons20.mzRules} className="text-[var(--mz-icon)]" />}
						className="px-3"
						description={
							<div className="h-full flex items-center text-base text-theme-primary font-bold">
								{t('clanGuideSetting.readTheRules')}
							</div>
						}
					/>

					<button
						onClick={openModalAddTask}
						className="flex items-center justify-center p-4 md:p-4 text-primary text-base md:text-base gap-1 border-dashed border-2 border-gray-400 dark:border-channelTextLabel rounded-md bg-item-theme-hover transition-colors"
					>
						<MezonIcon icon={MzIcons16.mzPlusCircle} className="flex-shrink-0" />{' '}
						<span className="break-words" data-e2e={generateE2eId('clan_page.settings.onboarding.button.add_task')}>
							{t('clanGuideSetting.addTask')}
						</span>
					</button>
				</div>

				<div className="w-full h-[1px] my-8 bg-gray-300 dark:bg-channelTextLabel"></div>
				<SectionDescription
					title={t('clanGuideSetting.resourcePages.title')}
					description={
						<div className="flex flex-col gap-2">
							<div>{t('clanGuideSetting.resourcePages.description')}</div>
							<div>
								<li>{t('clanGuideSetting.resourcePages.perk1')}</li>
								<li>{t('clanGuideSetting.resourcePages.perk2')}</li>
								<li>{t('clanGuideSetting.resourcePages.perk3')}</li>
							</div>
						</div>
					}
				/>

				<div className="flex flex-col gap-3">
					{onboardingByClan.rule.map((rule) => (
						<RuleItem rule={rule} key={rule.title} setOpenModalSaveChanges={setOpenModalSaveChanges} />
					))}

					{onboardingTemp.rules.map((rule, index) => (
						<RuleItem rule={rule} temp={index} key={rule.title} setOpenModalSaveChanges={setOpenModalSaveChanges} />
					))}

					<button
						className="flex items-center justify-center p-4 md:p-4 text-primary text-base md:text-base gap-1 border-dashed border-2 border-gray-400 dark:border-channelTextLabel rounded-md bg-item-theme-hover transition-colors"
						onClick={openModalAddRules}
						data-e2e={generateE2eId('clan_page.settings.onboarding.button.add_resources')}
					>
						<MezonIcon icon={MzIcons16.mzPlusCircle} className="flex-shrink-0" />{' '}
						<span className="break-words">{t('clanGuideSetting.addResource')}</span>
					</button>
				</div>
			</div>
		</div>
	);
}

const SectionDescription = ({ title, description }: { title: string; description: ReactNode }) => {
	return (
		<>
			<h2 className="text-theme-primary text-xl md:text-xl font-bold break-words">{title}</h2>
			<div className="pt-2 pb-8 md:pb-8 text-theme-primary break-words">{description}</div>
		</>
	);
};
const OwnerGreeting = () => {
	const { t } = useTranslation('onBoardingClan');
	const currentClanId = useSelector(selectCurrentClanId);
	const creatorId = useSelector(selectCurrentClanCreatorId);
	const clanOwner = useEnsureClanMember(currentClanId, creatorId);
	return (
		<div className="p-[2px] flex items-center justify-center bg-gradient-to-br from-indigo-300 to-purple-300 dark:from-[#9e9e9e] dark:to-[#494949]">
			<div className="w-full p-3 md:p-4 pt-2 flex flex-col gap-2 bg-gradient-to-br rounded-md">
				<div className="flex gap-2 md:gap-3">
					<div className="w-12 relative">
						<img
							src={createImgproxyUrl((clanOwner?.clan_avatar || clanOwner?.user?.avatar_url) ?? '', {
								width: 100,
								height: 100,
								resizeType: 'fill-down'
							})}
							className="w-12 aspect-square rounded-full absolute bottom-0 left-0"
						/>
					</div>
					<div className="flex font-semibold text-indigo-600 dark:text-white items-center gap-1 text-sm md:text-base">
						{clanOwner?.clan_nick ?? clanOwner?.user?.display_name ?? clanOwner?.user?.username}{' '}
						<MezonIcon icon={MzIcons16.mzOwner} className="text-[#F0B132]" />
					</div>
				</div>
				<div className="text-sm md:text-base text-indigo-700 dark:text-white">{t('clanGuideSetting.ownerGreeting')}</div>
			</div>
		</div>
	);
};

interface MissionItemProps {
	mission: ApiOnboardingItem;
	temp?: number;
	setOpenModalSaveChanges?: (isOpen: boolean) => void;
}

const MissionItem = ({ mission, temp, setOpenModalSaveChanges }: MissionItemProps) => {
	const channelById = useSelector((state) => selectChannelById(state, mission.channel_id as string));

	const [openEditModal, closeEditModal] = useModal(() => {
		return (
			<ModalAddMission
				onClose={() => {
					closeEditModal();
					if (setOpenModalSaveChanges) setOpenModalSaveChanges(true);
				}}
				missionEdit={mission}
				tempId={temp}
			/>
		);
	}, [mission]);

	return (
		<GuideItemLayout
			key={mission.title}
			hightLightIcon={true}
			icon={<MezonIcon icon={MzIcons16.mzChannel} className="text-[var(--mz-icon)] flex-shrink-0" />}
			gap={16}
			className="px-3 md:px-3"
			title={mission.title}
			description={
				<span className="break-words">
					{' '}
					{titleMission[mission?.task_type ? mission?.task_type - 1 : 0]}{' '}
					<span className="font-semibold text-gray-800 dark:text-white">#{channelById?.channel_label}</span>{' '}
				</span>
			}
			action={
				<button
					className="w-8 h-8 md:w-8 md:h-8 rounded bg-buttonPrimary hover:bg-blue-600 flex items-center justify-center text-white transition-colors flex-shrink-0"
					onClick={openEditModal}
				>
					{' '}
					<MezonIcon icon={MzIcons20.mzEdit} />{' '}
				</button>
			}
		/>
	);
};

interface RuleItemProps {
	rule: ApiOnboardingItem;
	temp?: number;
	setOpenModalSaveChanges?: (isOpen: boolean) => void;
}

const RuleItem = ({ rule, temp, setOpenModalSaveChanges }: RuleItemProps) => {
	const [openEditModal, closeEditModal] = useModal(() => {
		return (
			<ModalAddRules
				onClose={() => {
					closeEditModal();
					if (setOpenModalSaveChanges) setOpenModalSaveChanges(true);
				}}
				ruleEdit={rule}
				tempId={temp}
			/>
		);
	}, [rule]);

	return (
		<GuideItemLayout
			key={rule.title}
			icon={<MezonIcon icon={MzIcons20.mzRules} className="text-[var(--mz-icon)]" />}
			gap={16}
			className="px-4 md:px-4 py-3 md:py-3"
			description={rule.content}
			title={rule.title}
			action={
				<button
					className="w-8 h-8 md:w-8 md:h-8 rounded bg-buttonPrimary hover:bg-blue-600 flex items-center justify-center text-white transition-colors flex-shrink-0"
					onClick={openEditModal}
				>
					{' '}
					<MezonIcon icon={MzIcons20.mzEdit} />{' '}
				</button>
			}
		/>
	);
};
export default ClanGuideSetting;
