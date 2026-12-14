import { MezonIcon, MzIcons20 } from '@mezon/ui';
import { generateE2eId } from '@mezon/utils';
import React from 'react';
import { ClanProBadge } from '../ProfileBadges';

type HeaderProps = {
	name?: string;
	isPro?: boolean;
	handleShowModalClan: () => void;
	isShowModalPanelClan: boolean;
	modalRef: React.RefObject<HTMLDivElement>;
	children: React.ReactNode;
};

const Header: React.FC<HeaderProps> = ({ name, isPro, handleShowModalClan, isShowModalPanelClan, modalRef, children }) => {
	return (
		<div ref={modalRef} tabIndex={-1} className="outline-none h-[50px] shrink-0 relative">
			<div className="relative h-[50px] top-0" onClick={handleShowModalClan}>
				<div
					className="group/mzi cursor-pointer w-full p-3 left-0 top-0 absolute flex h-heightHeader justify-between items-center gap-2 bg-item-hover border-b-theme-primary"
					data-e2e={generateE2eId('clan_page.header.title.clan_name')}
				>
					<div className="flex items-center gap-1.5 min-w-0">
						<p className="text-theme-primary-active text-base font-semibold select-none one-line min-w-0">{name?.toLocaleUpperCase()}</p>
						{isPro && <ClanProBadge className="shrink-0" />}
					</div>
					<button
						type="button"
						aria-expanded={isShowModalPanelClan}
						className="w-6 h-8 flex items-center justify-center text-theme-primary text-theme-primary-hover"
					>
						<MezonIcon
							icon={MzIcons20.mzChevronDown}
							className={`text-[var(--mz-icon)] group-hover/mzi:text-[var(--mz-icon-selected)] transition-transform duration-150 ${isShowModalPanelClan ? 'rotate-180' : ''}`}
						/>
					</button>
				</div>
				{isShowModalPanelClan && children}
			</div>
		</div>
	);
};

export default Header;
