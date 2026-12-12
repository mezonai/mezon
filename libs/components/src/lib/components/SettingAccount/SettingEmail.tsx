'use client';
import { CaptchaFailedError, useMezonCaptcha } from '@mezon/core';
import { accountActions, authActions, isLinkConflictError, isLinkedToAnotherAccountError, useAppDispatch } from '@mezon/store';
import { Button, ButtonLoading, Input } from '@mezon/ui';
import type { LoadingStatus } from '@mezon/utils';
import { validateEmail } from '@mezon/utils';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { OtpConfirm } from '../OtpConfirm';

interface SetEmailProps {
	submitButtonText?: string;
	isLoading?: LoadingStatus;
	onClose?: () => void;
}

export default function SetEmail({ isLoading, onClose }: SetEmailProps) {
	const { t } = useTranslation('accountSetting');
	const dispatch = useAppDispatch();
	const [otp, setOtp] = useState<string[]>(Array(6).fill(''));
	const [reqId, setReqId] = useState('');
	const [count, setCount] = useState<number | null>(null);
	const [isSubmitting, setIsSubmitting] = useState(false);
	const submittingRef = useRef(false);
	const formFieldsRef = useRef<HTMLFieldSetElement>(null);
	const { acquireCaptchaToken, captchaOverlay } = useMezonCaptcha();

	const translateEmailError = useCallback(
		(errorCode: string) => {
			if (!errorCode) return '';
			return t(`emailSetting.error.${errorCode}`);
		},
		[t]
	);
	const [email, setEmail] = useState('');
	const [errors, setErrors] = useState<{
		email?: string;
	}>({});

	useEffect(() => {
		dispatch(authActions.refreshStatus());
	}, [dispatch]);

	const handleEmailChange = useCallback(
		(e: React.ChangeEvent<HTMLInputElement>) => {
			const value = e.target.value;
			setEmail(value);

			setErrors((prev) => ({
				...prev,
				email: translateEmailError(validateEmail(value))
			}));
		},
		[translateEmailError]
	);

	const handleSendOtp = useCallback(
		async (otpCode: string) => {
			if (!reqId || otpCode.length !== 6 || submittingRef.current) return;

			submittingRef.current = true;
			setIsSubmitting(true);
			try {
				await dispatch(accountActions.confirmLinkMezonOTP({ otp_code: otpCode, req_id: reqId })).unwrap();
				dispatch(accountActions.updateEmail(email));
				toast.success(t('emailSetting.verifyEmail.success'));
				onClose?.();
			} catch {
				toast.error(t('emailSetting.updateEmail.failed'));
				setOtp(Array(6).fill(''));
			} finally {
				submittingRef.current = false;
				setIsSubmitting(false);
			}
		},
		[reqId, dispatch, email, onClose, t]
	);

	const handleSubmit = useCallback(
		async (event?: React.SyntheticEvent) => {
			event?.preventDefault();
			if (!email || errors.email || isLoading === 'loading' || submittingRef.current || (count !== null && count > 0)) return;

			submittingRef.current = true;
			setIsSubmitting(true);
			try {
				const captchaToken = await acquireCaptchaToken('link_email');
				const response = await dispatch(
					accountActions.linkEmail({
						data: {
							email,
							...(captchaToken ? { vars: { captcha_token: captchaToken } } : {})
						}
					})
				).unwrap();
				if (response?.req_id) {
					setOtp(Array(6).fill(''));
					setReqId(response.req_id);
					setCount(60);
				} else {
					toast.error(t('emailSetting.updateEmail.failed'));
				}
			} catch (error) {
				if (error instanceof CaptchaFailedError) {
					toast.error(t(error.isRateLimited ? 'captcha.rateLimited' : 'captcha.failed'));
				} else if (isLinkConflictError(error)) {
					toast.error(
						t(isLinkedToAnotherAccountError(error) ? 'emailSetting.updateEmail.alreadyLinkedToAnother' : 'emailSetting.updateEmail.failed')
					);
				}
			} finally {
				submittingRef.current = false;
				setIsSubmitting(false);
			}
		},
		[acquireCaptchaToken, count, dispatch, email, errors.email, isLoading, t]
	);
	const handleSetOTP = (e: string[]) => {
		setOtp(e);
	};

	const disabled = !!errors.email || !email || isLoading === 'loading' || isSubmitting;

	useEffect(() => {
		if (otp.join('').length === 6) {
			void handleSendOtp(otp.join(''));
		}
	}, [otp, handleSendOtp]);

	useEffect(() => {
		if (reqId && !isSubmitting && otp.every((digit) => !digit)) {
			formFieldsRef.current?.querySelector('input')?.focus();
		}
	}, [reqId, isSubmitting, otp]);

	useEffect(() => {
		if (count === null || count <= 0) return;
		const timer = setTimeout(() => setCount(count - 1), 1000);

		return () => clearTimeout(timer);
	}, [count]);

	const handleOnclose = (e: React.MouseEvent<HTMLButtonElement, MouseEvent>) => {
		e.preventDefault();
		e.stopPropagation();
		onClose?.();
	};
	const isSubmitDisabled = !reqId ? !!errors.email || errors.email === undefined || disabled : disabled || (count !== null && count > 0);
	return (
		<div className="fixed inset-0 flex items-center justify-center bg-black bg-opacity-80 z-50">
			<div className="w-full max-w-md rounded-lg border-theme-primary shadow-sm relative bg-theme-setting-primary text-theme-primary overflow-hidden">
				<button
					type="button"
					onClick={onClose}
					title={t('setPasswordModal.close')}
					className="absolute top-4 right-4 text-theme-primary-active hover:text-[var(--mz-danger,#fa6863)]"
				>
					✕
				</button>

				<div className="p-6 border-b-theme-primary bg-theme-setting-nav">
					<div className="text-xl font-semibold text-theme-primary">{reqId ? t('emailSetting.fillOTP') : t('setEmail')}</div>
					<p className="mt-1 text-sm text-theme-primary">{reqId ? t('emailSetting.otpDescription') : t('emailSetting.description')}</p>
				</div>

				<form onSubmit={handleSubmit}>
					<fieldset ref={formFieldsRef} disabled={isSubmitting} className="space-y-4 p-6">
						{reqId ? (
							<div className={`flex flex-col gap-2`}>
								<OtpConfirm otp={otp} handleSetOTP={handleSetOTP} className="pr-[5px]" />
							</div>
						) : (
							<Input
								id="new-email"
								label={t('emailSetting.updateEmail.newEmail')}
								value={email}
								onChange={handleEmailChange}
								className={`w-full px-3 py-2 rounded-md pr-10 border bg-theme-input text-theme-primary focus-input focus:ring-2 focus:ring-[var(--focus-input,var(--mz-orbit))] ${errors.email ? '!border-[var(--mz-danger,#fa6863)]' : 'border-theme-primary'}`}
								placeholder={'example@gmail.com'}
								error={errors.email}
							/>
						)}
					</fieldset>
					<div className="p-6 flex gap-2">
						<Button type="button" className="w-full h-10 rounded-md bg-theme-input border-theme-primary" onClick={handleOnclose}>
							{t('emailSetting.cancel')}
						</Button>
						<ButtonLoading
							type="submit"
							className={`w-full h-10 rounded-md font-medium ${
								isSubmitDisabled
									? 'bg-theme-input text-theme-muted border-theme-primary cursor-not-allowed disabled:opacity-100'
									: 'btn-primary btn-primary-hover cursor-pointer'
							}`}
							disabled={isSubmitDisabled}
							label={`${!reqId ? t('emailSetting.send') : t('emailSetting.resendOtp')} ${count ? `(${count})` : ''}`}
							onClick={handleSubmit}
						/>
					</div>
				</form>
			</div>
			{captchaOverlay}
		</div>
	);
}
