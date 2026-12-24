import { CaptchaFailedError, useMezonCaptcha } from '@mezon/core';
import {
	accountActions,
	isLinkConflictError,
	isLinkedToAnotherAccountError,
	isLinkedToThisAccountError,
	isRateLimitedError,
	useAppDispatch
} from '@mezon/store';
import { Button, FormError, Input, MezonIcon, MzIcons16 } from '@mezon/ui';
import { ECountryCode, parsePhoneVN, validatePhoneNumber, type LoadingStatus } from '@mezon/utils';
import type { ChangeEvent } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { OtpConfirm } from '../OtpConfirm';

interface SetPhoneProps {
	title?: string;
	description?: string;
	isLoading?: LoadingStatus;
	onClose?: () => void;
}

const phoneLinkConflictKey = (error: unknown): string => {
	if (isLinkedToAnotherAccountError(error)) return 'setPhoneModal.alreadyLinkedToAnother';
	if (isLinkedToThisAccountError(error)) return 'setPhoneModal.alreadyLinked';
	return 'setPhoneModal.accountHasPhone';
};

const SettingPhone = ({ title, description, isLoading, onClose }: SetPhoneProps) => {
	const { t } = useTranslation('accountSetting');

	const [validateOTP, setValidateOTP] = useState<string | undefined>(undefined);
	const [openConfirm, setOpenConfirm] = useState(false);
	const [errors, setErrors] = useState<{
		phone?: string;
		OTP?: string;
	}>({});
	const [phone, setPhone] = useState<string>('');

	const dispatch = useAppDispatch();
	const [otp, setOtp] = useState<string[]>(Array(6).fill(''));
	const { acquireCaptchaToken, captchaOverlay } = useMezonCaptcha();
	const [isSendingOtp, setIsSendingOtp] = useState(false);
	const sendingOtpRef = useRef(false);

	const handleSubmit = useCallback((event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
	}, []);

	const handleChangePhone = useCallback(
		(e: ChangeEvent<HTMLInputElement>) => {
			const value = e.target.value;
			if (/^\+?\d*$/.test(value)) {
				setPhone(value);
				setOpenConfirm(false);
				setOtp(Array(6).fill(''));
				setErrors({});
				setCount(0);
			}
		},
		[setPhone]
	);

	const handleSetOTP = (e: string[]) => {
		setOtp(e);
	};

	const [count, setCount] = useState(0);

	useEffect(() => {
		if (!openConfirm) return;

		const timer = setInterval(() => {
			setCount((prev) => {
				if (prev <= 1) {
					clearInterval(timer);
					setErrors({
						OTP: 'Invalid time OTP'
					});
					return 0;
				}
				return prev - 1;
			});
		}, 1000);

		return () => clearInterval(timer);
	}, [openConfirm, count]);

	useEffect(() => {
		if (otp.join('').length === 6 && !errors.OTP) {
			handleSendOTPChangePhone();
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [otp, errors.OTP]);

	const handleSendOTPChangePhone = async () => {
		if (otp && count > 0) {
			if (otp.join('').length < 6) {
				toast.warning(t('setPhoneModal.emptyOtp'));
				return;
			}
			const validate = await dispatch(
				accountActions.verifyPhone({
					data: {
						otp_code: otp.join(''),
						req_id: validateOTP
					}
				})
			).unwrap();
			if (validate && onClose) {
				toast.success(t('setPhoneModal.updatePhoneSuccess'));
				dispatch(accountActions.updatePhoneNumber(parsePhoneVN(phone)));
				onClose();
			}

			return;
		}

		const phoneRegex = /^\+?\d{7,15}$/;

		if (!phone || !phoneRegex.test(phone) || !validatePhoneNumber(phone, ECountryCode.VN)) {
			setErrors({
				phone: t('setPhoneModal.invalidPhone')
			});
			return;
		}

		if (!count) {
			if (sendingOtpRef.current) return;
			sendingOtpRef.current = true;
			setIsSendingOtp(true);
			try {
				setOtp(Array(6).fill(''));
				let captchaToken: string | null = null;
				try {
					captchaToken = await acquireCaptchaToken('link_sms');
				} catch (error) {
					if (error instanceof CaptchaFailedError) {
						toast.error(t(error.isRateLimited ? 'captcha.rateLimited' : 'captcha.failed'));
					}
					return;
				}
				let response;
				try {
					response = await dispatch(
						accountActions.addPhoneNumber({
							data: {
								phone_number: parsePhoneVN(phone),
								...(captchaToken ? { vars: { captcha_token: captchaToken } } : {})
							}
						})
					).unwrap();
				} catch (error) {
					if (isLinkConflictError(error)) {
						toast.error(t(phoneLinkConflictKey(error)));
					} else {
						toast.error(t(isRateLimitedError(error) ? 'captcha.rateLimited' : 'setPhoneModal.updatePhoneFail'));
					}
					return;
				}
				if (response?.req_id) {
					setErrors({});
					setCount(60);
					setOpenConfirm(true);
					setValidateOTP(response.req_id);
				}
			} finally {
				sendingOtpRef.current = false;
				setIsSendingOtp(false);
			}
			return;
		}
	};
	const disabled = count > 0 || !!errors.phone || isLoading === 'loading' || !phone || isSendingOtp;
	return (
		<div data-mz-portal-modal="true" className="fixed inset-0 flex items-center justify-center bg-black bg-opacity-80 bg-modal-overlay z-50">
			<div className="mz-glass-modal w-[90%] md:w-full max-w-md bg-theme-setting-primary rounded-xl shadow-lg relative text-theme-primary-active overflow-hidden">
				<button
					onClick={onClose}
					title={t('setPhoneModal.close')}
					className="absolute top-4 right-4  focus:outline-none text-theme-primary-active hover:text-red-500"
				>
					✕
				</button>

				<div className="p-6 border-b border-gray-200 dark:border-gray-600">
					<div className="text-xl font-semibold text-theme-primary-active">{title || t('setPhoneNumber')}</div>
					<p className="mt-1 text-sm text-theme-primary">{description || t('setPhoneModal.description')}</p>
				</div>

				<form onSubmit={handleSubmit}>
					<div className="space-y-4 p-6">
						{!openConfirm ? (
							<div className="flex gap-2">
								<div className="space-y-2 flex-1 p-1">
									<label htmlFor="countryCode" className="block text-sm font-medium ">
										{t('setPhoneModal.countryCode')}
									</label>
									<VietnamCountryCode />
								</div>
								<div className="space-y-2 flex-2">
									<Input
										id="phone"
										type="text"
										value={phone}
										onChange={handleChangePhone}
										className={`bg-theme-input ${errors.phone ? 'border-red-500 dark:border-red-400' : ''}`}
										label={t('setPhoneModal.phoneNumber')}
									/>
									{errors.phone && <FormError message={errors.phone} />}
								</div>
							</div>
						) : (
							<div className="space-y-4">
								<div className="bg-theme-input p-4 rounded-lg border border-theme-primary">
									<div className="flex items-center justify-between mb-3">
										<span className="text-sm text-theme-primary">{t('setPhoneModal.country')}</span>
										<span className="text-sm font-medium text-theme-primary-active">Vietnam (+84)</span>
									</div>
									<div className="flex items-center justify-between">
										<span className="text-sm text-theme-primary">{t('setPhoneModal.phoneNumber')}</span>
										<span className="text-sm font-medium text-theme-primary-active">
											{phone.replace(/^(.+)(.{2})$/, (_, p1, p2) => `xxx-xxx${p2}`)}
										</span>
									</div>
								</div>
								<p className="text-sm text-theme-primary text-center">
									{t('setPhoneModal.otpSentMessage', {
										phone: phone.replace(/^(.+)(.{2})$/, (_, p1, p2) => `xxx-xxx${p2}`)
									})}
								</p>
								<div className="space-y-2">
									<OtpConfirm handleSetOTP={handleSetOTP} otp={otp} />
								</div>
								{count === 0 && (
									<button
										type="button"
										onClick={() => {
											setOpenConfirm(false);
											setOtp(Array(6).fill(''));
											setErrors({});
											setCount(0);
										}}
										className="flex items-center gap-2 text-sm text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300 transition-colors font-medium"
									>
										<MezonIcon icon={MzIcons16.mzArrowLeft} />
										{t('setPhoneModal.backToPhoneInput')}
									</button>
								)}
							</div>
						)}
					</div>
					<div className="p-6 pt-2">
						<Button
							type="submit"
							disabled={disabled}
							className={`w-full px-4 py-2 rounded-md font-medium focus:outline-none
										${
											disabled
												? 'bg-gray-400 text-white cursor-not-allowed dark:bg-gray-600 dark:text-gray-300'
												: 'bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer dark:bg-indigo-500 dark:hover:bg-indigo-600'
										}`}
							onClick={handleSendOTPChangePhone}
						>
							{isLoading === 'loading'
								? t('setPhoneModal.loading')
								: openConfirm
									? `${t('setPhoneModal.resendOtp')} ${count ? `(${count})` : ''}`
									: t('setPhoneModal.sendOTP')}
						</Button>
					</div>
				</form>
			</div>
			{captchaOverlay}
		</div>
	);
};

const VietnamCountryCode = () => (
	<div className="w-fit h-[42px] rounded-md flex items-center gap-2 px-3 whitespace-nowrap text-sm font-medium text-theme-primary-active bg-theme-input border-theme-primary">
		<VietNamFlag />
		Vietnam (+84)
	</div>
);

const VietNamFlag = () => {
	return (
		<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 32 32">
			<rect x="1" y="4" width="30" height="24" rx="4" ry="4" fill="#c93728"></rect>
			<path
				d="M27,4H5c-2.209,0-4,1.791-4,4V24c0,2.209,1.791,4,4,4H27c2.209,0,4-1.791,4-4V8c0-2.209-1.791-4-4-4Zm3,20c0,1.654-1.346,3-3,3H5c-1.654,0-3-1.346-3-3V8c0-1.654,1.346-3,3-3H27c1.654,0,3,1.346,3,3V24Z"
				opacity=".15"
			></path>
			<path
				d="M27,5H5c-1.657,0-3,1.343-3,3v1c0-1.657,1.343-3,3-3H27c1.657,0,3,1.343,3,3v-1c0-1.657-1.343-3-3-3Z"
				fill="#fff"
				opacity=".2"
			></path>
			<path
				fill="#ff5"
				d="M18.008 16.366L21.257 14.006 17.241 14.006 16 10.186 14.759 14.006 10.743 14.006 13.992 16.366 12.751 20.186 16 17.825 19.249 20.186 18.008 16.366z"
			></path>
		</svg>
	);
};

export default SettingPhone;
