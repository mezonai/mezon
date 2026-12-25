import { useMemberContext } from '@mezon/core';
import type { RootState } from '@mezon/store';
import {
	channelsActions,
	selectClanMembersHasMore,
	selectClanMembersPaginationLoading,
	selectClanMembersTotalCount,
	selectCurrentClanId,
	useAppDispatch,
	usersClanActions
} from '@mezon/store';
import { Menu, MezonIcon, MzIcons20, Pagination } from '@mezon/ui';
import { isRealClanId } from '@mezon/utils';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import MemberTopBar from './MemberTopBar';
import TableMember from './TableMember';

const MemberClan = () => {
	const { t } = useTranslation('memberPage');
	const dispatch = useAppDispatch();
	const currentClanId = useSelector(selectCurrentClanId);
	const totalClanMembers = useSelector((state: RootState) => selectClanMembersTotalCount(state, currentClanId));
	const hasMoreClanMembers = useSelector((state: RootState) => selectClanMembersHasMore(state, currentClanId));
	const isLoadingMoreMembers = useSelector((state: RootState) => selectClanMembersPaginationLoading(state, currentClanId));
	const [currentPage, setCurrentPage] = useState(1);
	const [pageSize, setPageSize] = useState(10);
	const [isPageSizeMenuOpen, setIsPageSizeMenuOpen] = useState(false);
	const { filteredMembers, searchQuery } = useMemberContext();
	const hasSearchQuery = Boolean(searchQuery.trim());
	const displayTotal = hasSearchQuery ? filteredMembers.length : Math.max(totalClanMembers, filteredMembers.length);
	const totalPages = useMemo(() => {
		return Math.max(1, Math.ceil(displayTotal / pageSize));
	}, [displayTotal, pageSize]);

	useEffect(() => {
		setCurrentPage(1);
	}, [searchQuery]);

	useEffect(() => {
		if (isRealClanId(currentClanId)) {
			dispatch(channelsActions.removeRememberChannel({ clanId: currentClanId }));
		}
	}, []);

	useEffect(() => {
		if (hasSearchQuery || !isRealClanId(currentClanId)) return;
		if (currentPage * pageSize > filteredMembers.length && hasMoreClanMembers && !isLoadingMoreMembers) {
			dispatch(usersClanActions.fetchMoreUsersClan({ clanId: currentClanId }));
		}
	}, [currentClanId, currentPage, dispatch, filteredMembers.length, hasMoreClanMembers, hasSearchQuery, isLoadingMoreMembers, pageSize]);

	const onPageChange = (page: number) => {
		setCurrentPage(page);
		if (
			!hasSearchQuery &&
			isRealClanId(currentClanId) &&
			page * pageSize > filteredMembers.length &&
			hasMoreClanMembers &&
			!isLoadingMoreMembers
		) {
			dispatch(usersClanActions.fetchMoreUsersClan({ clanId: currentClanId }));
		}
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

				<TableMember dataMember={filteredMembers} currentPage={currentPage} pageSize={pageSize} />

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
						{t('membersOf', { count: displayTotal })}
					</div>
					<Pagination currentPage={currentPage} totalPages={totalPages} onPageChange={onPageChange} />
				</div>
			</div>
		</div>
	);
};

export default MemberClan;
