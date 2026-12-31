import { useAccount, useAppNavigation, useAuth } from '@mezon/core';
import { selectCurrentChannelId, selectCurrentClanId } from '@mezon/store';
import { DatePicker } from '@mezon/ui';
import { safeJSONParse } from 'mezon-js';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useSelector } from 'react-redux';
import { ModalLayout } from '../../components';

const BirthdayForm = ({ onSubmit }: { onSubmit: (dob: Date) => void }) => {
	const { t } = useTranslation('ageRestricted');
	const [dob, setDob] = useState<Date | null>(null);
	const lastYear = new Date().getFullYear() - 1;

	return (
		<div className="bg-theme-setting-primary  pt-4 rounded flex flex-col items-center text-theme-primary w-[550px]">
			<img src={'/assets/images/warning.svg'} alt="warning" width={200} height={200} />
			<div className="text-center ml-6 mr-6">
				<h2 className="text-2xl font-bold text-center mb-4 text-theme-primary-active">{t('confirmBirthdayTitle')}</h2>
				<p>{t('confirmBirthdayMessage')}</p>
			</div>
			<div className="w-9/10 flex flex-col gap-2 mt-5">
				<div className="text-left text-xs font-semibold text-theme-primary-active uppercase tracking-widest">{t('dateOfBirth')}</div>
				<DatePicker
					label={t('dateOfBirth')}
					selected={dob}
					onChange={setDob}
					onClear={() => setDob(null)}
					clearOnInvalidInput
					minDate={new Date(lastYear - 120, 0, 1)}
					maxDate={new Date(lastYear, 11, 31)}
					wrapperClassName="mb-4"
				/>
			</div>
			<div className="flex space-x-4 mb-4 w-9/10">
				<button
					type="button"
					onClick={dob ? () => onSubmit(dob) : undefined}
					disabled={!dob}
					className={`border-2 rounded-lg px-6 py-2 w-full ${
						!dob ? 'border-gray-400 bg-gray-400 text-gray-600 cursor-not-allowed' : 'border-blue-600 bg-blue-600 text-white'
					}`}
				>
					{t('submit')}
				</button>
			</div>
		</div>
	);
};

const AgeRestricted = ({ closeAgeRestricted }: { closeAgeRestricted: () => void }) => {
	const { t } = useTranslation('ageRestricted');
	const currentChannelId = useSelector(selectCurrentChannelId);
	const { userProfile } = useAuth();
	const { updateUser } = useAccount();
	const { navigate, toMembersPage } = useAppNavigation();
	const currentClanId = useSelector(selectCurrentClanId);

	const handleSubmit = useCallback(
		(dob: Date) =>
			updateUser(
				userProfile?.user?.username || '',
				userProfile?.user?.avatar_url || '',
				userProfile?.user?.display_name || '',
				userProfile?.user?.about_me || '',
				Date.UTC(dob.getFullYear(), dob.getMonth(), dob.getDate()) / 1000,
				userProfile?.logo || ''
			),
		[updateUser, userProfile]
	);

	const handleCloseModal = useCallback(() => {
		const link = toMembersPage(currentClanId as string);
		navigate(link);
	}, [currentClanId, navigate, toMembersPage]);

	const handleSaveChannelId = () => {
		const parsed = safeJSONParse(localStorage.getItem('agerestrictedchannelIds') || '[]');
		const channelIds = Array.isArray(parsed) ? parsed : [];
		if (!channelIds.includes(currentChannelId) && currentChannelId) {
			channelIds.push(currentChannelId);
		}
		closeAgeRestricted();
		localStorage.setItem('agerestrictedchannelIds', JSON.stringify(channelIds));
	};

	const [openModalConfirmAge, closeModalConfirmAge] = useModal(
		() => (
			<ModalLayout onClose={handleCloseModal}>
				<BirthdayForm onSubmit={handleSubmit} />
			</ModalLayout>
		),
		[handleCloseModal, handleSubmit]
	);

	useEffect(() => {
		if (!userProfile?.user?.dob_seconds || userProfile?.user?.dob_seconds === 0) {
			openModalConfirmAge();
		} else {
			closeModalConfirmAge();
		}
	}, [closeModalConfirmAge, openModalConfirmAge, userProfile?.user?.dob_seconds]);

	return (
		<div>
			<div className="w-full h-full max-w-[100%] flex justify-center items-center text-theme-primary ">
				<div className="flex flex-col items-center">
					<img src={'/assets/images/warning.svg'} alt="warning" width={200} height={200} />

					<div className="text-center mt-4">
						<h1 className="text-3xl font-bold mb-2 text-theme-primary-active ">{t('title')}</h1>
						<p className="mb-4">{t('description')}</p>
					</div>

					<div className="flex space-x-4">
						<button className="border-2 border-theme-primary text-theme-primary-active rounded-lg px-6 py-2 y" onClick={handleCloseModal}>
							{t('nope')}
						</button>
						<button className="border-2 border-colorDanger text-white rounded-lg px-6 py-2 bg-colorDanger " onClick={handleSaveChannelId}>
							{t('continue')}
						</button>
					</div>
				</div>
			</div>
		</div>
	);
};

export default AgeRestricted;
