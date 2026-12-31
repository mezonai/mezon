import { useEnsureClanMembers, usePermissionChecker } from '@mezon/core';
import {
	selectAccountProPlan,
	selectAudioByClanId,
	selectCurrentClanId,
	selectCurrentClanProPlan,
	selectCurrentUserId,
	selectMemberClanByUserId,
	soundEffectActions,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { MezonIcon, MzIcons16, MzIcons20, MzIcons40 } from '@mezon/ui';
import { EPermission, createImgproxyUrl, generateE2eId, getClanUploadLimits } from '@mezon/utils';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { toast } from 'react-toastify';
import ModalConfirm from '../../ModalConfirm';
import { ProNameBadge, UserAvatarFrame } from '../../ProfileBadges';
import ModalUploadSound from './ModalUploadSound';

export type SoundType = {
	id: string;
	name: string;
	url: string;
	creator_id?: string;
};

const SettingSoundEffect = () => {
	const { t } = useTranslation('clanSoundSetting');
	const [showModal, setShowModal] = useState(false);
	const [selectedSound, setSelectedSound] = useState<SoundType | null>(null);
	const [soundToDelete, setSoundToDelete] = useState<SoundType | null>(null);
	const dispatch = useAppDispatch();
	const currentClanId = useAppSelector(selectCurrentClanId) || '';
	const isClanPro = useAppSelector(selectCurrentClanProPlan);
	const isUserPro = useAppSelector(selectAccountProPlan);
	const { sounds: soundLimit, soundMb: maxSizeMb } = getClanUploadLimits(isClanPro, isUserPro);
	const currentUserId = useAppSelector(selectCurrentUserId) || '';
	const [canManageClan] = usePermissionChecker([EPermission.manageClan]);

	const sounds = useAppSelector((state) => selectAudioByClanId(state, currentClanId));
	const usedSoundCount = sounds.filter((sound) => !sound.is_for_sale).length;
	const left = Math.max(0, soundLimit - usedSoundCount);

	const soundList: SoundType[] = sounds.map((sound) => ({
		id: sound.id || '',
		name: sound.shortname || '',
		url: sound.source || '',
		creator_id: sound.creator_id || ''
	}));
	const creatorIds = useMemo(() => sounds.map((sound) => sound.creator_id), [sounds]);
	useEnsureClanMembers(currentClanId, creatorIds);

	useEffect(() => {
		dispatch(soundEffectActions.fetchSoundByUserId({ noCache: false, clanId: currentClanId }));
	}, [dispatch, currentClanId]);

	const handleUploadSuccess = (_newSound: SoundType) => {
		setShowModal(false);
		setSelectedSound(null);
		dispatch(soundEffectActions.fetchSoundByUserId({ noCache: true, clanId: currentClanId }));
	};

	const handleEditSound = (sound: SoundType) => {
		setSelectedSound(sound);
		setShowModal(true);
	};

	const handleDeleteSound = async () => {
		closeDeleteModal();
		if (!soundToDelete) return;
		const result = await dispatch(
			soundEffectActions.deleteSound({
				soundId: soundToDelete.id,
				clan_id: currentClanId,
				soundLabel: soundToDelete.name
			})
		);
		if (soundEffectActions.deleteSound.fulfilled.match(result)) {
			toast.success(t('deleteModal.success', { name: soundToDelete.name }));
		}
		dispatch(soundEffectActions.fetchSoundByUserId({ noCache: true, clanId: currentClanId }));
	};

	const [openDeleteModal, closeDeleteModal] = useModal(
		() => (
			<ModalConfirm
				handleCancel={closeDeleteModal}
				handleConfirm={handleDeleteSound}
				title={t('deleteModal.title')}
				buttonName={t('button.delete')}
				message={t('deleteModal.message', { name: soundToDelete?.name })}
			/>
		),
		[soundToDelete, currentClanId]
	);

	const handleOpenDeleteModal = (sound: SoundType) => {
		setSoundToDelete(sound);
		openDeleteModal();
	};

	const canManageSound = (creatorId: string) => {
		return canManageClan || creatorId === currentUserId;
	};

	return (
		<div className="flex flex-col gap-6 pb-[40px] dark:text-textSecondary text-textSecondary800 text-sm">
			<div className="flex flex-col gap-2 pb-6 border-b-[0.08px] dark:border-borderDividerLight border-bgModifierHoverLight">
				<div className="flex items-center text-theme-primary-active gap-2 font-bold text-xs uppercase">
					<span>{t('main.uploadInstructions')}</span>
				</div>
				<p className="text-theme-primary">{t('main.fileRequirements', { size: maxSizeMb })}</p>
			</div>
			<div className="flex p-4 bg-theme-setting-nav rounded-lg shadow-sm hover:shadow-md transition duration-200  border-theme-primary">
				<div className="flex-1 w-full flex flex-col">
					<div className="flex items-center gap-2 text-base font-bold text-theme-primary-active">
						<span>{t('main.uploadHere')}</span>
					</div>
					<p className="text-xs  text-theme-primary">{t('main.personalizeDescription')}</p>
				</div>
				<button
					className=" font-[500] capitalize disabled:opacity-50 disabled:cursor-not-allowed ease-linear transition-all duration-150  px-2 py-2.5 btn-primary btn-primary-hover rounded-lg"
					onClick={() => {
						setSelectedSound(null);
						setShowModal(true);
					}}
					data-e2e={generateE2eId('clan_page.settings.voice_sticker.button_upload')}
				>
					<span className="flex items-center gap-2">{t('main.uploadSound')}</span>
				</button>
			</div>
			<p className="font-bold text-xs uppercase text-theme-primary-active">{t('main.slotsAvailable', { left })}</p>
			<div className="flex flex-col gap-4">
				<div className="flex items-center gap-2 font-semibold text-sm text-theme-primary-active">
					<MezonIcon icon={MzIcons20.mzSpeaker} className="text-[var(--mz-icon)]" />
					<span>{t('main.soundEffectList')}</span>
				</div>
				<div className="w-full grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
					{soundList.length === 0 && (
						<div className="col-span-full flex flex-col items-center justify-center py-10 border-2 border-dashed border-theme-primary bg-theme-setting-nav text-center">
							<MezonIcon icon={MzIcons40.mzSpeaker} className="text-[var(--mz-icon)] mb-2" />
							<p className="text-theme-primary text-sm">{t('main.noSoundEffects')}</p>
						</div>
					)}
					{soundList.map((sound) => (
						<div
							key={sound.id}
							className="flex flex-col w-full p-4 border rounded-lg bg-theme-setting-nav shadow-sm hover:shadow-md transition duration-200 border-theme-primary"
						>
							<div className="flex items-center justify-between mb-3">
								<p
									className="font-semibold truncate w-full text-center text-theme-primary-active"
									data-e2e={generateE2eId('clan_page.settings.voice_sticker.item.name')}
								>
									{sound.name}
								</p>
								{canManageSound(sound.creator_id || '') && (
									<div className="flex items-center gap-1">
										<button
											className="aspect-square w-6 rounded-full text-theme-primary-active bg-theme-setting-primary flex items-center justify-center shadow-sm"
											onClick={() => handleEditSound(sound)}
											data-e2e={generateE2eId('clan_page.settings.voice_sticker.item.actions.edit')}
										>
											<MezonIcon icon={MzIcons16.mzEdit} className="text-[var(--mz-icon)]" />
										</button>
										<button
											className="aspect-square w-6 text-sm rounded-full bg-theme-setting-primary hover:bg-theme-setting-primary flex items-center justify-center mb-[1px] font-medium text-red-600 shadow-sm"
											onClick={() => handleOpenDeleteModal(sound)}
											data-e2e={generateE2eId('clan_page.settings.voice_sticker.item.actions.delete')}
										>
											x
										</button>
									</div>
								)}
							</div>
							<audio controls src={sound.url} className="w-full rounded-full border dark:border-borderDivider border-gray-200 mb-2" />
							{sound.creator_id && <CreatorInfo creatorId={sound.creator_id} />}
						</div>
					))}
				</div>
			</div>
			{showModal && (
				<ModalUploadSound
					sound={selectedSound}
					onSuccess={handleUploadSuccess}
					onClose={() => {
						setShowModal(false);
						setSelectedSound(null);
					}}
				/>
			)}
		</div>
	);
};

const CreatorInfo = ({ creatorId }: { creatorId: string }) => {
	const creator = useAppSelector((state) => selectMemberClanByUserId(state, creatorId));
	const avatarUrl = creator?.clan_avatar || creator?.user?.avatar_url;
	if (!creator) return null;
	return (
		<div className="flex items-center justify-center gap-1 mt-1">
			<UserAvatarFrame userId={creatorId}>
				{avatarUrl ? (
					<img
						className="w-4 h-4 rounded-full select-none object-cover"
						src={createImgproxyUrl(avatarUrl, { width: 100, height: 100, resizeType: 'fill-down' })}
						alt="User avatar"
					/>
				) : (
					<div className="size-4 rounded-full bg-bgDisable flex items-center justify-center">
						<MezonIcon icon={MzIcons16.mzUser} className="text-[var(--mz-icon)]" />
					</div>
				)}
			</UserAvatarFrame>

			<div className="flex items-center min-w-0">
				<p
					className="text-xs text-theme-primary max-w-20 truncate"
					data-e2e={generateE2eId('clan_page.settings.voice_sticker.item.created_by')}
				>
					{creator?.clan_nick || creator?.user?.username}
				</p>
				<ProNameBadge userId={creatorId} className="ml-1" />
			</div>
		</div>
	);
};

export default SettingSoundEffect;
