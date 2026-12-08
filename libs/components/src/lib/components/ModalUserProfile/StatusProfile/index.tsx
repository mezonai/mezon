import { useAuth, useMemberStatus } from '@mezon/core';
import type { ChannelMembersEntity } from '@mezon/store';
import {
	accountActions,
	clansActions,
	giveCoffeeActions,
	toastActions,
	useAppDispatch,
	useWallet,
	userClanProfileActions,
	walletActions
} from '@mezon/store';
import { Menu, MezonIcon, MzIcons16, MzIcons24 } from '@mezon/ui';

import {
	CURRENCY,
	EUserStatus,
	USER_PRO_PLAN_MIN_PRICE,
	USER_PRO_PLAN_PRICE,
	formatBalanceToString,
	generateE2eId,
	useAppLayout
} from '@mezon/utils';
import type { ReactElement, ReactNode } from 'react';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModal } from 'react-modal-hook';
import { ButtonCopy } from '../../../components';
import BenefitModal, { type BenefitPlanId, type CouponValidationResult } from '../../BenefitModal';
import { getCouponFailureKey } from '../../BenefitModal/couponError';
import ItemModal from '../../ClanHeader/ItemModal';
import TransactionHistory from '../../TransactionHistory';
import ItemStatus from './ItemStatus';
import ItemStatusUpdate from './ItemStatusUpdate';

type StatusProfileProps = {
	userById: ChannelMembersEntity | null;
	isDM?: boolean;
	modalRef: React.MutableRefObject<boolean>;
	onClose: () => void;
};
const StatusProfile = ({ userById, isDM: _isDM, modalRef, onClose }: StatusProfileProps) => {
	const { t, i18n } = useTranslation(['userProfile', 'message']);
	const dispatch = useAppDispatch();
	const { isMobile } = useAppLayout();
	const [statusMenuVisible, setStatusMenuVisible] = useState(false);
	const handleCustomStatus = () => {
		dispatch(userClanProfileActions.setShowModalCustomStatus(true));
	};
	const getStatus = useMemberStatus(userById?.id || '');

	const { userProfile } = useAuth();
	const proPlanRecipientUserId = process.env.NX_PRO_PLAN_RECIPIENT_ID?.trim() ?? '';
	const isUserPro = Boolean(userProfile?.pro_plan || userProfile?.user?.pro_plan);
	const [isBuyingUserPro, setIsBuyingUserPro] = useState(false);

	const status = useMemo(() => {
		if (userById?.id !== userProfile?.user?.id) {
			return getStatus;
		}
		return {
			status: userProfile?.user?.status || EUserStatus.ONLINE,
			user_status: userProfile?.user?.user_status
		};
	}, [getStatus, userById?.id, userProfile?.user?.id, userProfile?.user?.status, userProfile?.user?.user_status]);
	const [isShowModalHistory, setIsShowModalHistory] = useState<boolean>(false);

	const { walletDetail } = useWallet();
	const handleBuyUserProPlan = useCallback(async (): Promise<boolean> => {
		const senderUserId = userProfile?.user?.id;
		if (!senderUserId || isUserPro || isBuyingUserPro) return false;
		if (!proPlanRecipientUserId || USER_PRO_PLAN_PRICE < USER_PRO_PLAN_MIN_PRICE) {
			dispatch(toastActions.addToast({ message: t('statusProfile.userProPlan.purchaseUnavailable'), type: 'error' }));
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
			if (walletActions.buyUserProPlan.fulfilled.match(result)) {
				dispatch(toastActions.addToast({ message: t('statusProfile.userProPlan.purchaseSubmitted'), type: 'success' }));
				return true;
			}
			return false;
		} finally {
			setIsBuyingUserPro(false);
		}
	}, [dispatch, isBuyingUserPro, isUserPro, proPlanRecipientUserId, t, userProfile?.user?.id, userProfile?.user?.username]);
	const handleApplyUserProCoupon = useCallback(
		async (_plan: BenefitPlanId, couponCode: string): Promise<CouponValidationResult> => {
			const result = await dispatch(clansActions.applyCouponPro({ clanId: undefined, code: couponCode }));
			const success = clansActions.applyCouponPro.fulfilled.match(result);
			if (success) dispatch(accountActions.setUserProPlan(true));
			const messageKey = success ? 'couponApplied' : getCouponFailureKey(result.payload ?? result.error);
			return {
				success,
				message: t(`statusProfile.userProPlan.${messageKey}`)
			};
		},
		[dispatch, t]
	);
	const [openUserBenefitModal, closeUserBenefitModal] = useModal(
		() => (
			<BenefitModal
				open
				onClose={closeUserBenefitModal}
				availablePlans={['user']}
				activePlans={{ user: isUserPro }}
				couponPlans={['user']}
				onConfirmPlan={handleBuyUserProPlan}
				onApplyCoupon={handleApplyUserProCoupon}
				getConfirmation={(_plan, action) => {
					const price = new Intl.NumberFormat(i18n.language).format(USER_PRO_PLAN_PRICE);
					return {
						title: t(action === 'coupon' ? 'statusProfile.userProPlan.couponTitle' : 'statusProfile.userProPlan.confirmTitle'),
						message: t(action === 'coupon' ? 'statusProfile.userProPlan.couponMessage' : 'statusProfile.userProPlan.confirmMessage', {
							price,
							userName: userProfile?.user?.username || t('statusProfile.userProPlan.yourAccount')
						}),
						highlightTerms: action === 'purchase' ? [price] : undefined,
						buttonName: t(
							action === 'coupon' ? 'statusProfile.userProPlan.couponConfirmButton' : 'statusProfile.userProPlan.confirmButton'
						),
						processingButtonName: t(
							action === 'coupon' ? 'statusProfile.userProPlan.couponProcessing' : 'statusProfile.userProPlan.processing'
						),
						buttonColor: 'bg-indigo-600 hover:bg-indigo-700'
					};
				}}
			/>
		),
		[handleApplyUserProCoupon, handleBuyUserProPlan, i18n.language, isUserPro, t, userProfile?.user?.username]
	);

	const handleSendToken = () => {
		dispatch(giveCoffeeActions.setShowModalSendToken(true));
	};

	const handleOpenHistoryModal = () => {
		setIsShowModalHistory(true);
	};
	const handleCloseHistoryModal = () => {
		setIsShowModalHistory(false);
	};

	const statusIcon = (status: string): ReactNode => {
		switch (status) {
			case EUserStatus.ONLINE:
				return <MezonIcon icon={MzIcons16.mzStatusOnline} className="text-[var(--mz-online,#16A34A)]" />;
			case EUserStatus.IDLE:
				return <MezonIcon icon={MzIcons16.mzStatusIdle} className="text-[var(--mz-idle,#F0B232)]" />;
			case EUserStatus.DO_NOT_DISTURB:
				return <MezonIcon icon={MzIcons16.mzStatusDnd} className="text-[var(--mz-dnd,#F23F43)]" />;
			case EUserStatus.INVISIBLE:
				return <MezonIcon icon={MzIcons16.mzStatusOffline} className="text-[var(--mz-icon)]" />;
			default:
				return <MezonIcon icon={MzIcons16.mzStatusOffline} className="text-[var(--mz-icon)]" />;
		}
	};

	const getStatusText = (status: string): string => {
		switch (status) {
			case EUserStatus.ONLINE:
				return t('statusProfile.statusOptions.online');
			case EUserStatus.IDLE:
				return t('statusProfile.statusOptions.idle');
			case EUserStatus.DO_NOT_DISTURB:
				return t('statusProfile.statusOptions.doNotDisturb');
			case EUserStatus.INVISIBLE:
				return t('statusProfile.statusOptions.invisible');
			default:
				return t('statusProfile.statusOptions.online');
		}
	};
	const menuStatus = useMemo(() => {
		const updateUserStatus = (status: string, minutes: number, untilTurnOn: boolean) => {
			dispatch(
				accountActions.updateAccountStatus({
					status,
					minutes,
					until_turn_on: untilTurnOn
				})
			);
			dispatch(accountActions.updateUserStatus(status));
		};

		const menuItems: ReactElement[] = [
			<ItemStatus
				key="online"
				children={t('statusProfile.statusOptions.online')}
				startIcon={<MezonIcon icon={MzIcons16.mzStatusOnline} className="text-[var(--mz-online,#16A34A)]" />}
				onClick={() => {
					updateUserStatus(EUserStatus.ONLINE, 0, true);
					modalRef.current = false;
					onClose();
				}}
			/>,
			<ItemStatusUpdate
				key="idle"
				modalRef={modalRef}
				children={t('statusProfile.statusOptions.idle')}
				statusValue={EUserStatus.IDLE}
				startIcon={<MezonIcon icon={MzIcons16.mzStatusIdle} className="text-[var(--mz-idle,#F0B232)]" />}
				dropdown
				onClick={() => setStatusMenuVisible(false)}
			/>,
			<ItemStatusUpdate
				key="dnd"
				modalRef={modalRef}
				children={t('statusProfile.statusOptions.doNotDisturb')}
				description={t('statusProfile.statusOptionsDescriptions.doNotDisturb')}
				statusValue={EUserStatus.DO_NOT_DISTURB}
				startIcon={<MezonIcon icon={MzIcons16.mzStatusDnd} className="text-[var(--mz-dnd,#F23F43)]" />}
				dropdown
				onClick={() => setStatusMenuVisible(false)}
			/>,
			<ItemStatusUpdate
				key="invisible"
				modalRef={modalRef}
				children={t('statusProfile.statusOptions.invisible')}
				description={t('statusProfile.statusOptionsDescriptions.invisible')}
				statusValue={EUserStatus.INVISIBLE}
				startIcon={<MezonIcon icon={MzIcons16.mzStatusOffline} className="text-[var(--mz-icon)]" />}
				dropdown
				onClick={() => setStatusMenuVisible(false)}
			/>
		];
		return <div>{menuItems}</div>;
	}, [dispatch, modalRef, onClose, t]);
	const handleChangeVisible = useCallback(
		(visible: boolean) => {
			modalRef.current = visible;
		},
		[modalRef]
	);

	return (
		<>
			<div className="max-md:relative">
				<ItemStatus
					children={`${t('statusProfile.balance')}: ${formatBalanceToString(walletDetail?.balance ?? '0')} ${CURRENCY.SYMBOL}`}
					startIcon={<MezonIcon icon={MzIcons16.mzWallet} className="text-[var(--mz-icon)]" />}
					disabled={true}
				/>
				<ItemStatus
					onClick={handleSendToken}
					children={t('statusProfile.transferFunds')}
					startIcon={<MezonIcon icon={MzIcons16.mzSendMoney} className="text-[var(--mz-icon)]" />}
				/>
				<ItemStatus
					onClick={handleOpenHistoryModal}
					children={t('statusProfile.historyTransaction.title')}
					startIcon={<MezonIcon icon={MzIcons16.mzHistory} className="text-[var(--mz-icon)]" />}
				/>

				<ItemStatus
					onClick={handleCustomStatus}
					children={status.user_status ? t('statusProfile.editCustomStatus') : t('statusProfile.setCustomStatus')}
					startIcon={<MezonIcon icon={MzIcons16.mzEmoji} className="text-[var(--mz-icon)] hover:text-[var(--mz-icon-selected)]" />}
				/>
				<Menu
					trigger="click"
					menu={menuStatus}
					visible={statusMenuVisible}
					onVisibleChange={(v) => {
						setStatusMenuVisible(v);
						handleChangeVisible(v);
					}}
					placement={isMobile ? 'bottom' : undefined}
					align={
						isMobile
							? {
									offset: [0, 4],
									points: ['tc', 'bc']
								}
							: {
									offset: [0, 10],
									points: ['br']
								}
					}
					className=" bg-theme-contexify text-theme-primary ml-2 py-[6px] px-[8px] w-[200px] max-md:!mx-auto "
				>
					<div className="capitalize ml-[1px] text-theme-primary" data-e2e={generateE2eId('short_profile.action.button.base')}>
						<ItemStatus
							children={getStatusText(status.status)}
							dropdown
							startIcon={statusIcon(status.status)}
							isdoNotDisturb={status.status === EUserStatus.DO_NOT_DISTURB}
						/>
					</div>
				</Menu>
			</div>

			<div className="w-full border-b-theme-primary opacity-70 text-center"></div>

			<ButtonCopy
				copyText={userProfile?.user?.id || ''}
				title={t('statusProfile.copyUserId')}
				className=" px-2 py-[6px] text-theme-primary-hover bg-item-theme-hover"
			/>
			<ItemModal
				className={
					isUserPro
						? 'text-theme-secondary'
						: 'rounded-md text-white shadow-sm transition-[filter] duration-150 ease-out hover:brightness-[1.03]'
				}
				style={
					isUserPro
						? undefined
						: {
								background:
									'linear-gradient(90deg, #7C3AED 0%, #853EE2 10%, #8F41D6 20%, #9843CB 30%, #A143C0 40%, #AB42B4 50%, #B540A8 60%, #BE3D9D 70%, #C83890 80%, #D13184 90%, #DB2777 100%)',
								backgroundImage: 'linear-gradient(90deg in oklab, #7C3AED 0%, #DB2777 100%)'
							}
				}
				onClick={isUserPro ? undefined : openUserBenefitModal}
				hoverTextColor={false}
				disabled={isUserPro}
				children={isUserPro ? t('statusProfile.userProPlan.active') : t('statusProfile.userProPlan.enable')}
				endIcon={
					isUserPro ? (
						<span className="relative inline-flex items-center justify-center w-[24px] h-[16px] shrink-0 text-[var(--mz-accent)]">
							<span
								aria-hidden="true"
								className="pointer-events-none absolute inset-[3px_3px] rounded-[3px] bg-[var(--mz-on-accent,#ffffff)]"
							/>
							<MezonIcon icon={MzIcons24.mzProFill} className="relative z-10 block shrink-0" />
						</span>
					) : (
						<MezonIcon icon={MzIcons24.mzProFill} className="shrink-0 text-white" />
					)
				}
			/>
			{isShowModalHistory && <TransactionHistory onClose={handleCloseHistoryModal} />}
		</>
	);
};

export default StatusProfile;
