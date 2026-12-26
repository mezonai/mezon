import { useAuth, useChannelMembersActions, usePermissionChecker } from '@mezon/core';
import {
	accountActions,
	categoriesActions,
	clansActions,
	defaultNotificationCategoryActions,
	emojiSuggestionSlice,
	hasGrandchildModal,
	planLimitActions,
	selectCurrentClan,
	selectCurrentClanId,
	selectCurrentClanName,
	selectCurrentClanProPlan,
	selectCurrentVoiceChannelId,
	selectInvitePeopleStatus,
	selectIsShowEmptyCategory,
	selectPlanLimitBenefitPlan,
	selectToOnboard,
	settingClanStickerActions,
	settingClanStickerSlice,
	soundEffectActions,
	toastActions,
	useAppDispatch,
	walletActions
} from '@mezon/store';
import { CLOSE_CLAN_SETTINGS_EVENT, WINDOW_EVENTS } from '@mezon/transport';
import { CLAN_PRO_PLAN_MIN_PRICE, EPermission, USER_PRO_PLAN_MIN_PRICE, USER_PRO_PLAN_PRICE, generateE2eId } from '@mezon/utils';
import type { ApiCreateCategoryDescRequest } from 'mezon-js';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate, useParams } from 'react-router-dom';
import BenefitModal, { type BenefitPlanId, type CouponValidationResult } from '../BenefitModal';
import { getCouponFailureKey } from '../BenefitModal/couponError';
import ClanSetting from '../ClanSettings';
import { ItemSetting } from '../ClanSettings/ItemObj';
import ModalInvite from '../ListMemberInvite/modalInvite';
import ModalConfirm from '../ModalConfirm';
import ModalNotificationSetting from '../NotificationSetting';
import Header from './Header';
import ModalCreateCategory from './ModalCreateCategory';
import ModalPanel from './ModalPanel';

export type ClanHeaderProps = {
	name?: string;
	type: string;
	bannerImage?: string;
};

function ClanHeader({ name, type }: ClanHeaderProps) {
	const inputRef = useRef<HTMLInputElement | null>(null);
	const modalRef = useRef<HTMLDivElement | null>(null);
	const dispatch = useAppDispatch();
	const params = useParams();
	const currentClanId = useSelector(selectCurrentClanId);
	const isClanContext = Boolean(currentClanId && currentClanId !== '0');
	const currentClan = useSelector(selectCurrentClan);
	const currentClanName = useSelector(selectCurrentClanName);
	const isClanPro = useSelector(selectCurrentClanProPlan);
	const { t, i18n } = useTranslation(['clan', 'clanMenu', 'userProfile']);
	const [isClanOwner, canManageClan, adminClan] = usePermissionChecker([EPermission.clanOwner, EPermission.manageClan, EPermission.administrator]);
	const { removeMemberClan } = useChannelMembersActions();
	const { userProfile } = useAuth();
	const isUserPro = Boolean(userProfile?.pro_plan || userProfile?.user?.pro_plan);
	const proPlanRecipientUserId = process.env.NX_PRO_PLAN_RECIPIENT_ID?.trim() ?? '';
	const parsedClanProPlanPrice = Number(process.env.NX_PRO_PLAN_CLAN_PRICE || 0);
	const clanProPlanPrice =
		Number.isSafeInteger(parsedClanProPlanPrice) && parsedClanProPlanPrice > 0
			? Math.max(parsedClanProPlanPrice, CLAN_PRO_PLAN_MIN_PRICE)
			: CLAN_PRO_PLAN_MIN_PRICE;
	const isCurrentUserClanOwner = !!currentClan?.creator_id && currentClan.creator_id === userProfile?.user?.id;
	const currentChannelId = useSelector(selectCurrentVoiceChannelId);
	const navigate = useNavigate();
	const toOnboard = useSelector(selectToOnboard);
	const [openCreateCate, setOpenCreateCate] = useState(false);
	const [isBuyingClanPro, setIsBuyingClanPro] = useState(false);
	const [isBuyingUserPro, setIsBuyingUserPro] = useState(false);
	const [isShowModalPanelClan, setIsShowModalPanelClan] = useState<boolean>(false);
	const [benefitCenterPlan, setBenefitCenterPlan] = useState<BenefitPlanId | null>(null);
	const requestedBenefitPlan = useSelector(selectPlanLimitBenefitPlan);
	const hasChildModal = useSelector(hasGrandchildModal);
	const hasChildModalRef = useRef(false);
	if (hasChildModal) {
		hasChildModalRef.current = true;
	} else {
		hasChildModalRef.current = false;
	}
	const [openNotiSettingModal, closeNotiSettingModal] = useModal(() => <ModalNotificationSetting onClose={closeNotiSettingModal} open={true} />);

	const handleShowNotificationSetting = () => {
		dispatch(defaultNotificationCategoryActions.fetchChannelCategorySetting({ clanId: currentClanId || '' }));
		openNotiSettingModal();
		setIsShowModalPanelClan(false);
	};

	const isShowEmptyCategory = useSelector(selectIsShowEmptyCategory);
	const [isShowLeaveClanPopup, setIsShowLeaveClanPopup] = useState(false);
	const toggleLeaveClanPopup = () => {
		setIsShowLeaveClanPopup(!isShowLeaveClanPopup);
		setIsShowModalPanelClan(false);
	};

	const onClose = () => {
		setOpenCreateCate(false);
	};

	const handleCreateCate = async (nameCate: string) => {
		const body: ApiCreateCategoryDescRequest = {
			clan_id: currentClanId?.toString(),
			category_name: nameCate
		};
		await dispatch(categoriesActions.createNewCategory(body));
		onClose();
	};

	const handleInputFocus = () => {
		window.dispatchEvent(new CustomEvent(WINDOW_EVENTS.openSearchModal));
		inputRef.current?.blur();
	};

	const handleShowModalClan = useCallback(() => {
		setIsShowModalPanelClan(!isShowModalPanelClan);
	}, [isShowModalPanelClan]);

	const handleShowCreateCategory = () => {
		setOpenCreateCate(true);
		setIsShowModalPanelClan(false);
	};

	const handleShowInviteClanModal = () => {
		dispatch(clansActions.toggleInvitePeople({ status: true }));
		setIsShowModalPanelClan(false);
	};

	const handleShowServerSettings = () => {
		openServerSettingsModal();
		setIsShowModalPanelClan(false);
	};

	const handleShowClanBenefits = () => {
		if (!isCurrentUserClanOwner || isClanPro) return;
		setBenefitCenterPlan(null);
		openClanBenefitModal();
		setIsShowModalPanelClan(false);
	};

	const isClanProPurchaseAvailable = Boolean(currentClanId && userProfile?.user?.id && isCurrentUserClanOwner && !isClanPro);
	const handleBuyClanProPlan = useCallback(async (): Promise<boolean> => {
		const senderUserId = userProfile?.user?.id;
		if (!isClanProPurchaseAvailable || !currentClanId || !senderUserId || isBuyingClanPro) return false;
		if (!proPlanRecipientUserId || clanProPlanPrice <= 0) {
			dispatch(toastActions.addToast({ message: t('clanMenu:proPlanConfirm.purchaseUnavailable'), type: 'error' }));
			return false;
		}

		setIsBuyingClanPro(true);
		try {
			const result = await dispatch(
				clansActions.buyClanProPlan({
					clanId: currentClanId,
					clanPrice: clanProPlanPrice,
					proPlanRecipientUserId,
					senderUserId,
					senderUsername: userProfile?.user?.username || ''
				})
			);
			if (clansActions.buyClanProPlan.fulfilled.match(result) && result.payload?.ok) {
				dispatch(toastActions.addToast({ message: t('clanMenu:proPlanConfirm.purchaseSubmitted'), type: 'success' }));
				return true;
			}
			return false;
		} finally {
			setIsBuyingClanPro(false);
		}
	}, [
		clanProPlanPrice,
		currentClanId,
		dispatch,
		isBuyingClanPro,
		isClanProPurchaseAvailable,
		proPlanRecipientUserId,
		t,
		userProfile?.user?.id,
		userProfile?.user?.username
	]);
	const handleBuyUserProPlan = useCallback(async (): Promise<boolean> => {
		const senderUserId = userProfile?.user?.id;
		if (!senderUserId || isUserPro || isBuyingUserPro) return false;
		if (!proPlanRecipientUserId || USER_PRO_PLAN_PRICE < USER_PRO_PLAN_MIN_PRICE) {
			dispatch(toastActions.addToast({ message: t('userProfile:statusProfile.userProPlan.purchaseUnavailable'), type: 'error' }));
			return false;
		}

		setIsBuyingUserPro(true);
		try {
			const result = await dispatch(
				walletActions.buyUserProPlan({
					senderUserId,
					senderUsername: userProfile?.user?.username || '',
					recipientUserId: proPlanRecipientUserId
				})
			);
			if (walletActions.buyUserProPlan.fulfilled.match(result) && result.payload?.ok) {
				dispatch(toastActions.addToast({ message: t('userProfile:statusProfile.userProPlan.purchaseSubmitted'), type: 'success' }));
				return true;
			}
			return false;
		} finally {
			setIsBuyingUserPro(false);
		}
	}, [dispatch, isBuyingUserPro, isUserPro, proPlanRecipientUserId, t, userProfile?.user?.id, userProfile?.user?.username]);
	const handleApplyBenefitCoupon = useCallback(
		async (plan: BenefitPlanId, couponCode: string): Promise<CouponValidationResult> => {
			try {
				if (plan === 'clan' && !currentClanId) {
					return {
						success: false,
						message: t('clanMenu:proPlanConfirm.couponFailed')
					};
				}

				await dispatch(
					clansActions.applyCouponPro({
						clanId: plan === 'clan' ? (currentClanId ?? undefined) : undefined,
						code: couponCode
					})
				).unwrap();

				if (plan === 'clan' && currentClanId) {
					dispatch(clansActions.setClanProPlan({ clanId: currentClanId, proPlan: true }));
				} else if (plan === 'user') {
					dispatch(accountActions.setUserProPlan(true));
				}

				return {
					success: true,
					message: t(plan === 'user' ? 'userProfile:statusProfile.userProPlan.couponApplied' : 'clanMenu:proPlanConfirm.couponApplied')
				};
			} catch (error) {
				return {
					success: false,
					message: t(
						plan === 'user'
							? `userProfile:statusProfile.userProPlan.${getCouponFailureKey(error)}`
							: `clanMenu:proPlanConfirm.${getCouponFailureKey(error)}`
					)
				};
			}
		},
		[currentClanId, dispatch, t]
	);
	const benefitPlans: BenefitPlanId[] = isClanContext && isCurrentUserClanOwner ? ['clan', 'user'] : ['user'];
	const [openClanBenefitModal, closeClanBenefitModal] = useModal(
		() => (
			<BenefitModal
				open
				onClose={closeClanBenefitModal}
				centerPlan={benefitCenterPlan ?? (isClanContext ? 'clan' : 'user')}
				availablePlans={benefitPlans}
				activePlans={{ clan: isClanPro, user: isUserPro }}
				couponPlans={benefitPlans}
				onConfirmPlan={(plan) => (plan === 'clan' ? handleBuyClanProPlan() : handleBuyUserProPlan())}
				onApplyCoupon={handleApplyBenefitCoupon}
				getConfirmation={(plan, action) => {
					if (plan === 'user') {
						const price = new Intl.NumberFormat(i18n.language).format(USER_PRO_PLAN_PRICE);
						return {
							title: t(
								action === 'coupon'
									? 'userProfile:statusProfile.userProPlan.couponTitle'
									: 'userProfile:statusProfile.userProPlan.confirmTitle'
							),
							message: t(
								action === 'coupon'
									? 'userProfile:statusProfile.userProPlan.couponMessage'
									: 'userProfile:statusProfile.userProPlan.confirmMessage',
								{
									price,
									userName: userProfile?.user?.username || t('userProfile:statusProfile.userProPlan.yourAccount')
								}
							),
							highlightTerms: action === 'purchase' ? [price] : undefined,
							buttonName: t(
								action === 'coupon'
									? 'userProfile:statusProfile.userProPlan.couponConfirmButton'
									: 'userProfile:statusProfile.userProPlan.confirmButton'
							),
							processingButtonName: t(
								action === 'coupon'
									? 'userProfile:statusProfile.userProPlan.couponProcessing'
									: 'userProfile:statusProfile.userProPlan.processing'
							),
							buttonColor: 'bg-indigo-600 hover:bg-indigo-700'
						};
					}
					const titleKey = action !== 'coupon' ? 'clanMenu:proPlanConfirm.title' : 'clanMenu:proPlanConfirm.couponTitle';
					const messageKey = action !== 'coupon' ? 'clanMenu:proPlanConfirm.message' : 'clanMenu:proPlanConfirm.couponMessage';
					const buttonKey = action !== 'coupon' ? 'clanMenu:proPlanConfirm.confirmButton' : 'clanMenu:proPlanConfirm.couponConfirmButton';
					const clanName = currentClanName || t('clanMenu:proPlanConfirm.yourClan');
					const price = new Intl.NumberFormat(i18n.language).format(clanProPlanPrice);
					return {
						title: t(titleKey),
						message: t(messageKey, {
							clanName,
							userName: userProfile?.user?.username || t('clanMenu:proPlanConfirm.yourAccount'),
							price
						}),
						highlightTerms: action === 'purchase' && plan === 'clan' ? [clanName, price] : undefined,
						buttonName: t(buttonKey),
						processingButtonName: t(
							action === 'coupon' ? 'clanMenu:proPlanConfirm.couponProcessing' : 'clanMenu:proPlanConfirm.processing'
						),
						buttonColor: 'bg-indigo-600 hover:bg-indigo-700'
					};
				}}
			/>
		),
		[
			benefitCenterPlan,
			clanProPlanPrice,
			currentClanName,
			handleApplyBenefitCoupon,
			handleBuyClanProPlan,
			handleBuyUserProPlan,
			i18n.language,
			isClanContext,
			isClanPro,
			isCurrentUserClanOwner,
			isUserPro,
			t,
			userProfile?.user?.username
		]
	);

	const closeModalClan = useCallback(() => {
		setIsShowModalPanelClan(false);
	}, []);

	const handleLeaveClan = async () => {
		await removeMemberClan({ channelId: currentChannelId, clanId: currentClanId as string, userIds: [userProfile?.user?.id as string] });
		dispatch(emojiSuggestionSlice.actions.invalidateCache());
		dispatch(settingClanStickerSlice.actions.invalidateCache());
		dispatch(soundEffectActions.invalidateCache());
		toggleLeaveClanPopup();
		navigate('/chat/direct/friends');
	};

	const toggleShowEmptyCategory = () => {
		if (isShowEmptyCategory) {
			dispatch(categoriesActions.setHideEmptyCategory(currentClanId as string));
		} else {
			dispatch(categoriesActions.setShowEmptyCategory(currentClanId as string));
		}
	};

	const closeAllModals = useCallback(() => {
		closeServerSettingsModal();
		closeClanBenefitModal();
		setOpenCreateCate(false);
		closeNotiSettingModal();
		dispatch(clansActions.toggleInvitePeople({ status: false }));
	}, [closeClanBenefitModal, closeNotiSettingModal]);

	useEffect(() => {
		if (!requestedBenefitPlan) return;
		setBenefitCenterPlan(requestedBenefitPlan);
		openClanBenefitModal();
		dispatch(planLimitActions.benefitOpened());
	}, [dispatch, openClanBenefitModal, requestedBenefitPlan]);

	useEffect(() => {
		if (params?.clanId) {
			closeAllModals();
		}
	}, [closeAllModals, params]);

	useEffect(() => {
		dispatch(settingClanStickerActions.closeModalInChild());
	}, []);

	const [openServerSettingsModal, closeServerSettingsModal] = useModal(
		() => (
			<ClanSetting
				onClose={() => {
					closeServerSettingsModal();
					if (!hasChildModalRef.current) {
						closeModalClan();
					}
				}}
				initialSetting={toOnboard ? ItemSetting.ON_BOARDING : adminClan ? ItemSetting.OVERVIEW : ItemSetting.EMOJI}
			/>
		),
		[canManageClan, hasChildModalRef, closeModalClan, toOnboard]
	);

	useEffect(() => {
		const closeClanSettings = () => {
			closeServerSettingsModal();
			closeNotiSettingModal();
		};

		window.addEventListener(CLOSE_CLAN_SETTINGS_EVENT, closeClanSettings);
		return () => window.removeEventListener(CLOSE_CLAN_SETTINGS_EVENT, closeClanSettings);
	}, [closeServerSettingsModal, closeNotiSettingModal]);

	useEffect(() => {
		if (toOnboard === null) return;
		if (toOnboard) {
			openServerSettingsModal();
		}
	}, [toOnboard]);

	return (
		<>
			{type === 'direct' ? (
				<div
					className="contain-strict px-2 font-semibold h-heightHeader flex items-center border-b-theme-primary"
					data-e2e={generateE2eId('chat.direct_message.button.search')}
				>
					<input
						ref={inputRef}
						placeholder={t('findOrStartConversation')}
						className={`font-[500] px-[16px] rounded-xl outline-none text-[14px] w-full h-[36px] bg-theme-input color-text-secondary border-theme-primary`}
						type="text"
						onFocus={handleInputFocus}
					/>
				</div>
			) : (
				<Header
					name={name}
					isPro={isClanPro}
					handleShowModalClan={handleShowModalClan}
					isShowModalPanelClan={isShowModalPanelClan}
					modalRef={modalRef}
				>
					<ModalPanel
						handleShowCreateCategory={handleShowCreateCategory}
						handleShowClanBenefits={handleShowClanBenefits}
						showClanBenefits={isCurrentUserClanOwner}
						isClanPro={isClanPro}
						handleShowInviteClanModal={handleShowInviteClanModal}
						handleShowServerSettings={handleShowServerSettings}
						toggleShowEmptyCategory={toggleShowEmptyCategory}
						toggleLeaveClanPopup={toggleLeaveClanPopup}
						handleShowNotificationSetting={handleShowNotificationSetting}
						isShowEmptyCategory={isShowEmptyCategory}
						isClanOwner={isClanOwner}
						setIsShowModalPanelClan={setIsShowModalPanelClan}
						rootRef={modalRef}
					/>
				</Header>
			)}

			{isShowLeaveClanPopup && (
				<ModalConfirm
					handleCancel={toggleLeaveClanPopup}
					handleConfirm={handleLeaveClan}
					modalName={currentClanName}
					title={t('leaveClanTitle')}
					buttonName={t('leaveClan')}
				/>
			)}
			{openCreateCate && <ModalCreateCategory onClose={onClose} onCreateCategory={handleCreateCate} />}
			<InviteClanModal />
		</>
	);
}

export default React.memo(ClanHeader, (prevProps, nextProps) => {
	return prevProps.name === nextProps.name && prevProps.type === nextProps.type;
});

const InviteClanModal: React.FC = () => {
	const dispatch = useDispatch();
	const invitePeopleStatus = useSelector(selectInvitePeopleStatus);
	const [openInviteClanModal, closeInviteClanModal] = useModal(
		() => (
			<ModalInvite
				onClose={() => {
					dispatch(clansActions.toggleInvitePeople({ status: false }));
				}}
				open={true}
			/>
		),
		[]
	);

	useEffect(() => {
		if (invitePeopleStatus) {
			openInviteClanModal();
		} else {
			closeInviteClanModal();
		}
	}, [invitePeopleStatus, openInviteClanModal, closeInviteClanModal]);

	return null;
};
