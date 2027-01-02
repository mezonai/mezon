import { ModalSaveChanges } from '@mezon/components';
import { editApplication, selectAppDetail, uploadAppLogoAdmin, useAppDispatch } from '@mezon/store';
import { getProfileFileUrl, uploadImageToMinIO } from '@mezon/transport';
import { MezonIcon, MzIcons24 } from '@mezon/ui';
import { createImgproxyUrl, isHttpOrHttpsUrl } from '@mezon/utils';
import type { ApiApp, MezonUpdateAppBody } from 'mezon-js';
import type { ChangeEvent } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import { useParams } from 'react-router-dom';
import ShadowBotConfirmModal from '../../components/ShadowBotConfirmModal';
import ToggleItem from '../../components/ToggleItem';
import { APP_TYPES } from '../../constants/constants';
import { consumeCreatedAppToken } from '../../utils/appTokenBridge';
import DeleteAppPopup from '../applications/DeleteAppPopup';

const fieldClassName =
	'w-full rounded-sm border bg-bgLightModeThird p-[10px] outline-primary dark:rounded-md dark:border-white/10 dark:bg-bgModifierHover dark:placeholder:text-textSecondary dark:focus:border-borderDividerLight dark:focus:outline-none';

const GeneralInformation = () => {
	const { t } = useTranslation('adminApplication');
	const appId = useParams().applicationId as string;
	const appDetail = useSelector(selectAppDetail);

	const [appLogoUrl, setAppLogoUrl] = useState(appDetail.applogo);
	const appLogoRef = useRef<HTMLInputElement>(null);
	const dispatch = useAppDispatch();
	useEffect(() => {
		setAppLogoUrl(appDetail.applogo);
	}, [appId, appDetail.applogo]);

	const handleChooseFile = async (e: ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		if (!file) return;

		try {
			let filename = file.name;
			const ms = Date.now();
			filename = `${ms}_${filename}`;
			filename = filename.replace(/[^a-zA-Z0-9.]/g, '_');

			const result = await dispatch(
				uploadAppLogoAdmin({
					filename,
					filetype: file.type,
					size: file.size,
					width: 0,
					height: 0,
					part_count: 1
				})
			).unwrap();

			if (!result.url || !result.filename) {
				throw new Error('Upload URL or filename is missing.');
			}

			const response = await uploadImageToMinIO(result.url, file, file.size);
			if (!response.ok) {
				throw new Error(`Logo upload failed with status ${response.status}`);
			}

			setAppLogoUrl(getProfileFileUrl(result.type_cdn, result.filename, result.url));
		} catch (error) {
			console.error(error);
		}
	};

	const handleClearLogo = () => {
		setAppLogoUrl('');
	};

	return (
		<div className="flex flex-col gap-10">
			<div className="flex flex-col gap-4">
				<div className="text-[24px] font-semibold">{t('generalInformation.title')}</div>
				<div className="text-[20px]">{t('generalInformation.subtitle')}</div>
				<div>
					{t('generalInformation.agreement.text')}{' '}
					<span className="cursor-pointer text-blue-700 hover:text-blue-400 hover:underline">
						{t('generalInformation.agreement.adminTerms')}
					</span>{' '}
					{t('generalInformation.agreement.and')}{' '}
					<span className="cursor-pointer text-blue-700 hover:text-blue-400 hover:underline">
						{t('generalInformation.agreement.adminPolicy')}
					</span>
					.
				</div>
			</div>
			<div className="flex gap-5 max-md:flex-col">
				<div className="flex flex-col gap-2 w-fit">
					<div className="text-[12px] uppercase font-semibold">{t('generalInformation.appIcon.label')}</div>
					<div className="w-fit flex flex-col items-center p-5 gap-4 bg-[#f2f3f5] dark:bg-[#2b2d31] border dark:border-[#4d4f52] rounded-md">
						<input type="file" hidden ref={appLogoRef} onChange={handleChooseFile} />
						<div className="mz-hover relative w-[144px] cursor-pointer" onClick={() => appLogoRef.current?.click()}>
							{appLogoUrl ? (
								<img
									className="aspect-square w-full object-cover hover:grayscale-[50%]"
									style={{ borderRadius: '25px' }}
									src={createImgproxyUrl(appLogoUrl, { width: 300, height: 300, resizeType: 'fill-down' })}
									alt={appDetail.appname}
								/>
							) : (
								<div
									className="select-none aspect-square w-full flex justify-center items-center bg-bgLightModeThird hover:bg-[#c6ccd2] dark:bg-bgModifierHover dark:hover:bg-buttonSecondary"
									style={{ borderRadius: '25px' }}
								>
									{appDetail.appname && appDetail.appname.charAt(0).toUpperCase()}
								</div>
							)}
							<div className="absolute right-[-5px] top-[-5px] p-[8px] bg-[#e3e5e8] rounded-full z-10 shadow-xl border dark:bg-buttonSecondary dark:border-white/10">
								<MezonIcon icon={MzIcons24.mzImageAdd} />
							</div>
						</div>
						{appLogoUrl ? (
							<div className="text-blue-600 cursor-pointer" onClick={handleClearLogo}>
								{t('generalInformation.appIcon.remove')}
							</div>
						) : (
							<div className="text-[10px]">{t('generalInformation.appIcon.size', { size: '1024x1024' })}</div>
						)}
					</div>
				</div>
				<AppDetailRight appDetail={appDetail} appId={appId as string} appLogoUrl={appLogoUrl} setAppLogoUrl={setAppLogoUrl} />
			</div>
		</div>
	);
};

interface IAppDetailRightProps {
	appDetail: ApiApp;
	appId: string;
	appLogoUrl: string | undefined;
	setAppLogoUrl: (url: string | undefined) => void;
}

const AppDetailRight = ({ appDetail, appId, appLogoUrl, setAppLogoUrl }: IAppDetailRightProps) => {
	const { t } = useTranslation('adminApplication');
	const [changeName, setChangeName] = useState(appDetail.appname);
	const [changeUrl, setChangeUrl] = useState(appDetail.app_url);
	const [changeAboutApp, setChangeAboutApp] = useState(appDetail.about);
	const savedBotShadow = appDetail.is_shadow === true;
	const [changeBotShadow, setChangeBotShadow] = useState(savedBotShadow);
	const [showShadowConfirmModal, setShowShadowConfirmModal] = useState(false);
	const [isShowDeletePopup, setIsShowDeletePopup] = useState(false);
	const [openSaveChange, setOpenSaveChange] = useState(false);
	const [isUrlValid, setIsUrlValid] = useState(!appDetail.app_url || isHttpOrHttpsUrl(appDetail.app_url));
	const [visibleToken, setVisibleToken] = useState<{ appId: string; token: string } | null>(null);
	const [tokenCopied, setTokenCopied] = useState(false);
	const [idCopied, setIdCopied] = useState(false);
	const dispatch = useAppDispatch();
	const currentAppIdRef = useRef(appId);
	currentAppIdRef.current = appId;
	const visibleTokenValue = visibleToken?.appId === appId ? visibleToken.token : null;

	const [nameChanged, setNameChanged] = useState(false);
	const [urlChanged, setUrlChanged] = useState(false);
	const [aboutChanged, setAboutChanged] = useState(false);
	const [logoChanged, setLogoChanged] = useState(false);

	const shadowModified = changeBotShadow !== savedBotShadow;

	const updateSaveChangeState = useCallback(() => {
		if (nameChanged || urlChanged || aboutChanged || logoChanged || shadowModified) {
			setOpenSaveChange(true);
		} else {
			setOpenSaveChange(false);
		}
	}, [nameChanged, urlChanged, aboutChanged, logoChanged, shadowModified]);

	useEffect(() => {
		updateSaveChangeState();
	}, [nameChanged, urlChanged, aboutChanged, logoChanged, updateSaveChangeState]);

	useEffect(() => {
		const isLogoChanged = appLogoUrl !== appDetail.applogo;
		setLogoChanged(isLogoChanged);
	}, [appLogoUrl, appDetail.applogo]);

	useEffect(() => {
		const savedToken = consumeCreatedAppToken(appId);
		setVisibleToken((current) => (savedToken ? { appId, token: savedToken } : current?.appId === appId ? current : null));
	}, [appId]);

	useEffect(() => {
		setChangeName(appDetail.appname);
		setChangeUrl(appDetail.app_url);
		setChangeAboutApp(appDetail.about);

		setChangeBotShadow(savedBotShadow);
		setShowShadowConfirmModal(false);

		setNameChanged(false);
		setUrlChanged(false);
		setAboutChanged(false);
		setIsUrlValid(!appDetail.app_url || isHttpOrHttpsUrl(appDetail.app_url));
	}, [appDetail, savedBotShadow]);

	const toggleDeletePopup = () => {
		setIsShowDeletePopup(!isShowDeletePopup);
	};

	const handleOpenSaveChangeForName = (e: ChangeEvent<HTMLInputElement>) => {
		setChangeName(e.target.value);
		const isChanged = e.target.value !== appDetail.appname;
		setNameChanged(isChanged);
	};

	const handleToggleBotShadow = (value: string) => {
		if (value === 'true') {
			setShowShadowConfirmModal(true);
			return;
		}
		setChangeBotShadow(false);
	};

	const confirmShadowBot = () => {
		setShowShadowConfirmModal(false);
		setChangeBotShadow(true);
	};

	const handleOpenSaveChangeForUrl = (e: ChangeEvent<HTMLInputElement>) => {
		const value = e.target.value;
		setChangeUrl(value);
		setIsUrlValid(isHttpOrHttpsUrl(value));

		const isChanged = value !== appDetail.app_url;
		setUrlChanged(isChanged);
	};

	const handleOpenSaveChangeAboutApp = (e: ChangeEvent<HTMLTextAreaElement>) => {
		const newAbout = e.target.value;
		setChangeAboutApp(newAbout);

		const isChanged = newAbout !== appDetail.about;
		setAboutChanged(isChanged);
	};

	const handleResetChange = () => {
		setChangeName(appDetail.appname);
		setChangeUrl(appDetail.app_url);
		setChangeAboutApp(appDetail.about);
		setAppLogoUrl(appDetail.applogo);

		setChangeBotShadow(savedBotShadow);

		setNameChanged(false);
		setUrlChanged(false);
		setAboutChanged(false);
		setLogoChanged(false);
		setIsUrlValid(!appDetail.app_url || isHttpOrHttpsUrl(appDetail.app_url));

		setOpenSaveChange(false);
	};

	const handleEditAppOrBot = async () => {
		const updateRequest: MezonUpdateAppBody = {};

		if (appLogoUrl !== appDetail.applogo) {
			updateRequest.applogo = appLogoUrl;
		}

		if (changeName !== appDetail.appname) {
			updateRequest.appname = changeName;
		}

		if (changeUrl !== appDetail.app_url) {
			if (!isHttpOrHttpsUrl(changeUrl)) return;
			updateRequest.app_url = changeUrl.trim();
		}

		if (changeAboutApp !== appDetail.about) {
			updateRequest.about = changeAboutApp;
		}

		if (shadowModified) {
			(updateRequest as MezonUpdateAppBody & { is_shadow: string }).is_shadow = changeBotShadow ? 'true' : 'false';
		}

		if (Object.keys(updateRequest).length === 0) return;

		const response = await dispatch(editApplication({ request: updateRequest, appId })).unwrap();

		if (response?.token && currentAppIdRef.current === appId) {
			setVisibleToken({ appId, token: response.token });
		}

		setNameChanged(false);
		setUrlChanged(false);
		setAboutChanged(false);
		setLogoChanged(false);
		setOpenSaveChange(false);
	};

	const handleCopyUrl = (url: string) => {
		navigator.clipboard.writeText(url);
		if (url === visibleTokenValue) {
			setTokenCopied(true);
			setTimeout(() => setTokenCopied(false), 1000);
		}
	};

	const handleCopyID = (id: string) => {
		navigator.clipboard.writeText(id);
		setIdCopied(true);
		setTimeout(() => setIdCopied(false), 1000);
	};

	const handleResetToken = async () => {
		try {
			const updateRequest: MezonUpdateAppBody = { token: 'reset' };
			const response = await dispatch(editApplication({ request: updateRequest, appId })).unwrap();

			if (response?.token && currentAppIdRef.current === appId) {
				setVisibleToken({ appId, token: response.token });
			}
		} catch (error) {
			console.error(t('generalInformation.errors.resetTokenFailed'), error);
		}
	};

	const setAppOrBot = appDetail.app_url ? APP_TYPES.APPLICATION : APP_TYPES.BOT;

	return (
		<div className="flex-1 flex flex-col gap-7">
			<div className="w-full flex flex-col gap-2">
				<div className="text-[12px] uppercase font-semibold">{t('generalInformation.form.name')}</div>
				<input value={changeName} className={fieldClassName} type="text" onChange={handleOpenSaveChangeForName} />
			</div>

			{appDetail.app_url ? (
				<div className="w-full flex flex-col gap-2">
					<div className="text-[12px] uppercase font-semibold">{t('generalInformation.form.url')}</div>
					<input value={changeUrl} className={fieldClassName} type="text" onChange={handleOpenSaveChangeForUrl} />
					{!isUrlValid && <div className="text-red-500 text-sm">{t('generalInformation.errors.invalidUrl')}</div>}
				</div>
			) : (
				<ToggleItem
					label={t('generalInformation.form.botShadow')}
					value={changeBotShadow ? 'true' : 'false'}
					handleToggle={handleToggleBotShadow}
				/>
			)}

			{showShadowConfirmModal && (
				<ShadowBotConfirmModal
					message={t('generalInformation.form.botShadowConfirmMessage')}
					onCancel={() => setShowShadowConfirmModal(false)}
					onConfirm={confirmShadowBot}
				/>
			)}

			{openSaveChange && isUrlValid && <ModalSaveChanges onReset={handleResetChange} onSave={handleEditAppOrBot} />}

			<div className="flex flex-col gap-2">
				<div className="text-[12px] uppercase font-semibold">{t('generalInformation.form.description.label')}</div>
				<div className="text-[14px]">{t('generalInformation.form.description.subtitle', { type: setAppOrBot })}</div>
				<textarea
					className={`${fieldClassName} min-h-[120px] max-h-[120px]`}
					placeholder={t('generalInformation.form.description.placeholder', { type: setAppOrBot })}
					onChange={handleOpenSaveChangeAboutApp}
					value={changeAboutApp}
				></textarea>
			</div>

			<div className="text-[12px] font-semibold flex flex-col gap-2">
				<div className="uppercase">{t('generalInformation.form.appId', { type: setAppOrBot })}</div>
				<div>{appId}</div>
				<div
					onClick={() => handleCopyID(appId)}
					className={`py-[7px] px-[16px] rounded-xl ${
						idCopied ? 'bg-gray-500' : 'bg-indigo-600  hover:bg-indigo-700'
					} cursor-pointer w-fit text-[15px] text-white rounded-xl flex items-center justify-center`}
				>
					{idCopied ? t('generalInformation.buttons.copied') : t('generalInformation.buttons.copy')}
				</div>
			</div>

			<div className="text-[12px] font-semibold flex flex-col gap-2">
				<div className="uppercase">{t('generalInformation.form.appToken', { type: setAppOrBot })}</div>
				{visibleTokenValue ? (
					<div className="text-gray-500  rounded-sm mt-1">
						<span className="text-sm text-red-500">{t('generalInformation.token.newTokenWarning')}</span>
						<div className="mt-2 font-mono break-all">{visibleTokenValue}</div>
					</div>
				) : (
					<div className=" mt-1">
						<span className="text-sm text-gray-500">{t('generalInformation.token.securityInfo')}</span>
					</div>
				)}{' '}
				{visibleTokenValue && (
					<div
						onClick={() => handleCopyUrl(visibleTokenValue)}
						className={`mt-2 py-[7px] px-[16px] ${
							tokenCopied ? 'bg-gray-500' : 'bg-green-600 hover:bg-green-800'
						} flex items-center justify-center cursor-pointer w-fit text-[15px] text-white rounded-xl ${
							openSaveChange ? 'pointer-events-none opacity-50' : ''
						}`}
					>
						{tokenCopied ? t('generalInformation.buttons.copied') : t('generalInformation.buttons.copyToken')}
					</div>
				)}
				<div
					onClick={handleResetToken}
					className={`py-[7px] px-[16px]  flex items-center justify-center bg-indigo-600 hover:bg-indigo-700  cursor-pointer w-[130px] text-[15px] text-white rounded-xl ${
						openSaveChange ? 'pointer-events-none opacity-50' : ''
					}`}
				>
					{t('generalInformation.buttons.resetToken')}
				</div>
			</div>

			<div className="flex justify-end">
				<div
					onClick={toggleDeletePopup}
					className={`text-[15px] px-4 py-[10px] text-white bg-red-600 hover:bg-red-800 cursor-pointer rounded-xl w-fit ${
						openSaveChange ? 'pointer-events-none opacity-50' : ''
					}`}
				>
					{t('generalInformation.buttons.delete')} {setAppOrBot}
				</div>
			</div>
			{isShowDeletePopup && <DeleteAppPopup appId={appId} appName={appDetail.appname as string} togglePopup={toggleDeletePopup} />}
		</div>
	);
};
export default GeneralInformation;
