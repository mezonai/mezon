import { mezonMarkOnDark, mezonMarkOnLight } from '@mezon/assets';
import { useAuth } from '@mezon/core';
import { authActions, useAppDispatch } from '@mezon/store';
import { Image, MezonIcon, MzIcons24 } from '@mezon/ui';
import { createImgproxyUrl } from '@mezon/utils';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAppearance } from '../context/AppearanceContext';

interface IHeaderProps {
	toggleSideBar: () => void;
	isShowSideBar: boolean;
}

const Header = ({ toggleSideBar, isShowSideBar }: IHeaderProps) => {
	const { userProfile } = useAuth();
	const [showMenu, setShowMenu] = useState(false);
	const [failedAvatarUrl, setFailedAvatarUrl] = useState<string>();
	const menuRef = useRef<HTMLDivElement>(null);
	const { isDarkMode, toggleDarkMode } = useAppearance();

	const handleAvatarClick = () => {
		setShowMenu(!showMenu);
	};

	const dispatch = useAppDispatch();

	const handleLogout = () => {
		dispatch(authActions.logOut({}));
	};

	const handleClickOutside = (event: MouseEvent) => {
		if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
			setShowMenu(false);
		}
	};

	useEffect(() => {
		document.addEventListener('mousedown', handleClickOutside);
		return () => {
			document.removeEventListener('mousedown', handleClickOutside);
		};
	}, []);

	return (
		<div
			className={`sticky dark:bg-bgPrimary bg-bgLightPrimary z-20 w-full px-[10px] lg:px-[42px] py-[10px] flex flex-row items-center justify-between border-b-[1px] border-solid ${
				isDarkMode ? 'dark:border-borderDividerLight' : 'border-bgModifierHoverLight'
			}`}
		>
			<div onClick={toggleSideBar} className="w-8 h-8 items-center justify-center hidden max-lg:block flex-shrink-0">
				{isShowSideBar ? (
					<MezonIcon icon={MzIcons24.mzClose} className="mt-1 ml-1 text-[var(--mz-icon)]" />
				) : (
					<MezonIcon icon={MzIcons24.mzMenu} className="mt-1 ml-1 text-[var(--mz-icon)]" />
				)}
			</div>
			<div className="flex items-center gap-3">
				<Link to="/developers" className="flex flex-row items-center justify-center gap-2">
					<Image src={isDarkMode ? mezonMarkOnDark : mezonMarkOnLight} alt="Mezon" width={28} height={28} />
					<span className="mt-1 text-[15px] font-semibold dark:text-textPrimary text-colorTextLightMode">MEZON DEVELOPERS</span>
				</Link>
			</div>
			<div className="flex flex-row items-center justify-center relative">
				<button onClick={toggleDarkMode} className="mr-4 max-lg:hidden">
					<img
						src={isDarkMode ? 'assets/icons/IconDarkMode.png' : 'assets/icons/IconLightMode.png'}
						alt="Toggle Dark Mode"
						className="w-6 h-6 bg-white"
					/>
				</button>
				<div onClick={handleAvatarClick}>
					{userProfile?.user?.avatar_url && failedAvatarUrl !== userProfile.user.avatar_url ? (
						<img
							src={createImgproxyUrl(userProfile.user.avatar_url, { width: 100, height: 100, resizeType: 'fill-down' })}
							className="w-[40px] h-[40px] rounded-full object-cover cursor-pointer"
							alt=""
							onError={() => setFailedAvatarUrl(userProfile.user?.avatar_url)}
						/>
					) : (
						<div className="size-10 rounded-full bg-bgDisable flex items-center justify-center">
							<MezonIcon icon={MzIcons24.mzUser} className="text-[var(--mz-icon)]" />
						</div>
					)}
				</div>
				{showMenu && (
					<div
						ref={menuRef}
						className="absolute flex flex-col items-stretch gap-[12px] top-[100%] mt-[4px] right-0 p-3 bg-white dark:bg-gray-800 text-black dark:text-white text-[14px] rounded-[4px] shadow-md min-w-[180px]"
					>
						<div className="flex flex-col">
							<span>Logged in as</span>
							<span className="font-bold">{userProfile?.user?.username ?? ''}</span>
						</div>

						<button
							onClick={toggleDarkMode}
							className="flex items-center gap-2 px-2 py-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700 lg:hidden"
						>
							<img
								src={isDarkMode ? 'assets/icons/IconDarkMode.png' : 'assets/icons/IconLightMode.png'}
								alt="Toggle Dark Mode"
								className="w-5 h-5 bg-white rounded"
							/>
							<span>{isDarkMode ? 'Dark mode' : 'Light mode'}</span>
						</button>

						<button onClick={handleLogout} className="text-red-500 px-2 py-1 text-left hover:bg-gray-100 dark:hover:bg-gray-700 rounded">
							LogOut
						</button>
					</div>
				)}
			</div>
		</div>
	);
};

export default Header;
