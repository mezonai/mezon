'use client';
import { authActions, useAppDispatch } from '@mezon/store';
import { Button, FormError, Input, PasswordInput } from '@mezon/ui';
import type { LoadingStatus } from '@mezon/utils';
import { validateEmail, validatePassword } from '@mezon/utils';
import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';

interface SetPasswordProps {
	onSubmit?: (data: { email: string; password: string; oldPassword?: string }) => void;
	submitButtonText?: string;
	initialEmail?: string;
	isLoading?: LoadingStatus;
	onClose?: () => void;
	hasPassword?: boolean;
}

export default function SetPassword({ onSubmit, submitButtonText, initialEmail = '', isLoading, onClose, hasPassword }: SetPasswordProps) {
	const { t } = useTranslation('accountSetting');
	const dispatch = useAppDispatch();

	const translatePasswordError = useCallback(
		(errorCode: string) => {
			if (!errorCode) return '';
			return t(`setPasswordAccount.error.${errorCode}`);
		},
		[t]
	);
	const [email, setEmail] = useState(initialEmail);
	const [password, setPassword] = useState('');
	const [oldPassword, setOldPassword] = useState('');
	const [confirmPassword, setConfirmPassword] = useState('');
	const [errors, setErrors] = useState<{
		email?: string;
		password?: string;
		confirmPassword?: string;
	}>({});

	useEffect(() => {
		dispatch(authActions.refreshStatus());
	}, [dispatch]);

	const handleEmailChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
		const value = e.target.value;
		setEmail(value);

		setErrors((prev) => ({
			...prev,
			email: validateEmail(value)
		}));
	}, []);

	const handlePasswordChange = useCallback(
		(e: React.ChangeEvent<HTMLInputElement>) => {
			const value = e.target.value;
			setPassword(value);

			setErrors((prev) => ({
				...prev,
				password: translatePasswordError(validatePassword(value)),
				confirmPassword: confirmPassword && value !== confirmPassword ? t('setPasswordAccount.error.notEqual') : ''
			}));
		},
		[confirmPassword, translatePasswordError, t]
	);

	const handleCurrentPassword = useCallback(
		(e: React.ChangeEvent<HTMLInputElement>) => {
			const value = e.target.value;
			setOldPassword(value);
		},
		[confirmPassword]
	);

	const handleConfirmPasswordChange = useCallback(
		(e: React.ChangeEvent<HTMLInputElement>) => {
			const value = e.target.value;
			setConfirmPassword(value);

			setErrors((prev) => ({
				...prev,
				confirmPassword: value !== password ? t('setPasswordAccount.error.notEqual') : ''
			}));
		},
		[password, t]
	);

	const handleSubmit = useCallback(
		(event: React.FormEvent<HTMLFormElement>) => {
			if (hasPassword && !oldPassword) {
				toast.warn(t(`setPasswordAccount.error.fillOldPass`));
				return;
			}
			event.preventDefault();
			const emailError = validateEmail(email);
			const passwordError = translatePasswordError(validatePassword(password));
			const confirmError = password !== confirmPassword ? t('setPasswordAccount.error.notEqual') : '';

			if (emailError || passwordError || confirmError || oldPassword === password) {
				setErrors({
					email: emailError,
					password: oldPassword === password ? t('setPasswordAccount.error.samePass') : passwordError,
					confirmPassword: confirmError
				});
				return;
			}

			if (onSubmit) {
				onSubmit({ email, password, oldPassword });
			}
		},
		[email, password, confirmPassword, onSubmit, translatePasswordError, t, oldPassword]
	);

	const disabled =
		!!errors.email || !!errors.password || !!errors.confirmPassword || !email || !password || !confirmPassword || isLoading === 'loading';

	return (
		<div className="fixed inset-0 flex items-center justify-center bg-black bg-opacity-80 z-50">
			<div className="w-[90%] sm:w-full max-w-md rounded-lg border-theme-primary shadow-sm relative bg-theme-setting-primary text-theme-primary overflow-hidden">
				<button
					type="button"
					onClick={onClose}
					title={t('setPasswordModal.close')}
					className="absolute top-4 right-4 text-theme-primary-active hover:text-[var(--mz-danger,#fa6863)]"
				>
					✕
				</button>

				<div className="p-6 border-b-theme-primary bg-theme-setting-nav">
					<div className="text-xl font-semibold text-theme-primary">
						{hasPassword ? t('setPasswordAccount.changePassword') : t('setPasswordModal.title')}
					</div>
					<p className="mt-1 text-sm text-theme-primary">{t('setPasswordModal.description')}</p>
				</div>

				<form onSubmit={handleSubmit}>
					<div className="space-y-4 p-6">
						<div className="space-y-2">
							<label htmlFor="email" className="block text-sm font-medium text-theme-primary">
								{t('setPasswordAccount.email')}
							</label>
							<Input
								id="email"
								type="email"
								value={email}
								onChange={handleEmailChange}
								placeholder={t('setPasswordModal.emailPlaceholder')}
								className={`bg-theme-input text-theme-primary focus-input focus:ring-2 focus:ring-[var(--focus-input,var(--mz-orbit))] ${errors.email ? '!border-[var(--mz-danger,#fa6863)]' : 'border-theme-primary'}`}
								readOnly={true}
								autoComplete="off"
							/>
							{errors.email && <FormError message={errors.email} />}
						</div>{' '}
						{hasPassword && (
							<PasswordInput
								id="current-password"
								label={t('setPasswordAccount.currentPassword')}
								value={oldPassword}
								onChange={handleCurrentPassword}
							/>
						)}
						<div className="space-y-2">
							<PasswordInput
								id="password"
								label={t('setPasswordAccount.password')}
								value={password}
								onChange={handlePasswordChange}
								error={errors.password}
							/>
							<p className="text-sm text-theme-primary mt-2">{t('setPasswordAccount.description')}</p>
						</div>
						<PasswordInput
							id="confirmPassword"
							label={t('setPasswordAccount.confirmPassword')}
							value={confirmPassword}
							onChange={handleConfirmPasswordChange}
							error={errors.confirmPassword}
						/>
					</div>
					<div className="p-6">
						<Button
							type="submit"
							disabled={disabled}
							className={`w-full px-4 py-2 rounded-md font-medium ${
								disabled
									? 'bg-theme-input text-theme-muted border-theme-primary cursor-not-allowed disabled:opacity-100'
									: 'btn-primary btn-primary-hover cursor-pointer'
							}`}
						>
							{isLoading === 'loading' ? t('setPasswordModal.loading') : submitButtonText || t('setPasswordAccount.confirm')}
						</Button>
					</div>
				</form>
			</div>
		</div>
	);
}
