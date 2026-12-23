import { useMemberContext } from '@mezon/core';
import {
	channelsActions,
	fetchUsersClanPage,
	isClanUsersPagePastRoster,
	selectClanRosterCapped,
	selectCurrentClan,
	selectCurrentClanId,
	useAppDispatch,
	useAppSelector
} from '@mezon/store';
import { Menu, MezonIcon, MzIcons20, Pagination } from '@mezon/ui';
import type { UsersClanEntity } from '@mezon/utils';
import { getNameForPrioritize, isRealClanId } from '@mezon/utils';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch, useSelector } from 'react-redux';
import MemberTopBar from './MemberTopBar';
import TableMember from './TableMember';

const MemberClan = () => {
	const { t } = useTranslation('memberPage');
	const dispatch = useDispatch();
	const appDispatch = useAppDispatch();
	const currentClanId = useSelector(selectCurrentClanId);
	const currentClan = useSelector(selectCurrentClan);
	const rosterCapped = useAppSelector((state) => selectClanRosterCapped(state, currentClanId ?? ''));
	const [currentPage, setCurrentPage] = useState(1);
	const [pageSize, setPageSize] = useState(10);
	const [isPageSizeMenuOpen, setIsPageSizeMenuOpen] = useState(false);
	const [serverPage, setServerPage] = useState<{ key: string; members: UsersClanEntity[] }>({ key: '', members: [] });
	const { filteredMembers, searchQuery } = useMemberContext();
	const pagedByServer = rosterCapped && !searchQuery;
	const totalMembers = pagedByServer ? Math.max(currentClan?.total_members ?? 0, filteredMembers.length) : filteredMembers.length;
	const totalPages = useMemo(() => {
		return Math.ceil(totalMembers / pageSize);
	}, [totalMembers, pageSize]);
	const isServerPage = pagedByServer && isRealClanId(currentClanId) && isClanUsersPagePastRoster(currentPage, pageSize);
	const serverPageKey = isServerPage ? `${currentClanId}:${currentPage}:${pageSize}` : '';
	const serverPageMembers = serverPage.key === serverPageKey ? serverPage.members : [];

	useEffect(() => {
		if (!isServerPage || !currentClanId) {
			return;
		}
		let cancelled = false;
		appDispatch(fetchUsersClanPage({ clanId: currentClanId, page: currentPage, limit: pageSize }))
			.unwrap()
			.then((users) => {
				if (cancelled) return;
				const members = users.map((member: UsersClanEntity) => ({
					...member,
					prioritizeName: getNameForPrioritize(member.clan_nick ?? '', member.user?.display_name ?? '', member.user?.username ?? '')
				}));
				setServerPage({ key: serverPageKey, members });
			})
			.catch(() => {
				if (!cancelled) setServerPage({ key: '', members: [] });
			});
		return () => {
			cancelled = true;
		};
	}, [appDispatch, currentClanId, currentPage, pageSize, isServerPage, serverPageKey, filteredMembers.length]);

	useEffect(() => {
		setCurrentPage(1);
	}, [searchQuery]);

	useEffect(() => {
		if (isRealClanId(currentClanId)) {
			dispatch(channelsActions.removeRememberChannel({ clanId: currentClanId }));
		}
	}, []);

	const onPageChange = (page: number) => {
		setCurrentPage(page);
	};

	const handleChangePageSize = (pageSize: number) => {
		setPageSize(pageSize);
		setCurrentPage(1);
		setIsPageSizeMenuOpen(false);
	};
	const menu = useMemo(() => {
		const menuItems: ReactElement[] = [
			<Menu.Item
				key="10-item"
				className={'dark:hover:bg-bgModifierHover hover:bg-bgModifierHoverLight'}
				onClick={() => handleChangePageSize(10)}
			>
				10
			</Menu.Item>,
			<Menu.Item
				key="50-item"
				className={'dark:hover:bg-bgModifierHover hover:bg-bgModifierHoverLight'}
				onClick={() => handleChangePageSize(50)}
			>
				50
			</Menu.Item>,
			<Menu.Item
				key="100-item"
				className={'dark:hover:bg-bgModifierHover hover:bg-bgModifierHoverLight'}
				onClick={() => handleChangePageSize(100)}
			>
				100
			</Menu.Item>
		];
		return <div className="flex flex-col gap-0.5 p-1">{menuItems}</div>;
	}, []);
	return (
		<div className="mz-subpage-below-topbar flex flex-col flex-1 shrink min-w-0 w-full bg-theme-chat text-theme-primary h-[100%] z-0 p-4 thread-scroll">
			<div className="flex flex-col flex-1 min-h-0 rounded-lg">
				<MemberTopBar />

				<TableMember
					dataMember={isServerPage ? serverPageMembers : filteredMembers}
					currentPage={isServerPage ? 1 : currentPage}
					pageSize={pageSize}
				/>

				<div className="flex flex-row shrink-0 justify-center lg:justify-between items-center px-4 h-[54px] my-2">
					<div className={'hidden lg:flex flex-row items-center'}>
						{t('show')}
						<Menu
							menu={menu}
							placement="topLeft"
							visible={isPageSizeMenuOpen}
							onVisibleChange={setIsPageSizeMenuOpen}
							className="border-theme-primary"
						>
							<div className="flex flex-row items-center justify-between gap-2 h-8 min-w-[72px] px-3 mx-2 rounded-lg cursor-pointer bg-theme-input border-theme-primary">
								<span>{pageSize}</span>
								<MezonIcon
									icon={MzIcons20.mzChevronDown}
									className={`text-[var(--mz-icon)] transition-transform ${isPageSizeMenuOpen ? 'rotate-180' : ''}`}
								/>
							</div>
						</Menu>
						{t('membersOf', { count: totalMembers })}
					</div>
					<Pagination currentPage={currentPage} totalPages={totalPages} onPageChange={onPageChange} />
				</div>
			</div>
		</div>
	);
};

export default MemberClan;
