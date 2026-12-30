import { appDirectoryBanner, mezonLogoOnDark, mezonLogoOnLight } from '@mezon/assets';
import { AppDirectoryList } from '@mezon/components';
import { ThemeManager } from '@mezon/themes';
import { Button, Icons, Image, MezonIcon, MzIcons16, MzIcons20, MzIcons24 } from '@mezon/ui';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

interface ICategoryArr {
	icon: JSX.Element;
	title: string;
}

const AppDirectory = () => {
	const { t } = useTranslation('common');
	const categoryArr: ICategoryArr[] = [
		{
			icon: <MezonIcon icon={MzIcons20.mzGlobe} className="text-[var(--mz-icon)]" />,
			title: t('appDirectory.categories.all')
		},
		{
			icon: <MezonIcon icon={MzIcons20.mzTv} className="text-[var(--mz-icon)]" />,
			title: t('appDirectory.categories.entertainment')
		},
		{
			icon: <MezonIcon icon={MzIcons20.mzGamepad} className="text-[var(--mz-icon)]" />,
			title: t('appDirectory.categories.games')
		},
		{
			icon: <MezonIcon icon={MzIcons20.mzTools} className="text-[var(--mz-icon)]" />,
			title: t('appDirectory.categories.moderation')
		},
		{
			icon: <MezonIcon icon={MzIcons20.mzFriends} className="text-[var(--mz-icon)]" />,
			title: t('appDirectory.categories.social')
		},
		{
			icon: <MezonIcon icon={MzIcons20.mzTools} className="text-[var(--mz-icon)]" />,
			title: t('appDirectory.categories.utilities')
		}
	];
	const isLightTheme = ThemeManager.isLightTheme(ThemeManager.getCurrentTheme());
	useEffect(() => {
		document.documentElement.classList.toggle('dark', !isLightTheme);
	}, [isLightTheme]);

	const [inputValue, setInputValue] = useState('');
	const inputOnchange = (e: React.ChangeEvent<HTMLInputElement>) => {
		setInputValue(e.target.value);
	};
	return (
		<div className="dark:text-textAppDirectory text-textLightTheme flex justify-center dark:bg-[#313338] bg-bgLightMode">
			<ExitBtn />
			<div className="w-[1024px] max-lg:w-full max-xl:p-6 py-[32px] flex flex-col gap-8">
				<div className="top-part flex flex-col gap-[32px]">
					<div className="block1 flex gap-[48px] relative flex-1 max-lg:gap-0 max-sm:flex-col">
						<div className="block1-left flex-1 flex flex-col gap-[30px] max-sm:min-w-0">
							<div className="logo flex gap-[8px] items-center max-sm:flex-wrap max-sm:pr-12">
								<Image
									src={isLightTheme ? mezonLogoOnLight : mezonLogoOnDark}
									alt="Mezon"
									className="h-6 lg:h-10 w-auto object-contain"
								/>
								<div className="font-semibold">{t('appDirectory.title')}</div>
							</div>
							<div className="heading uppercase text-[44px] font-extrabold dark:text-textDarkTheme text-textLightTheme max-lg:text-center max-sm:text-[28px] max-sm:leading-tight max-sm:break-words">
								{t('appDirectory.heading')}
							</div>
							<div className="search-bar relative w-full pr-[16px] flex dark:bg-[#1e1f22] bg-bgLightModeThird items-center rounded-md shadow-[0_3px_8px_rgba(0,0,0,0.24)]">
								<input
									value={inputValue}
									onChange={inputOnchange}
									type="text"
									placeholder={t('appDirectory.searchPlaceholder')}
									className="dark:bg-[#1e1f22] bg-bgLightModeThird flex-1 max-sm:min-w-0 dark:text-textDarkTheme text-textLightTheme p-[12px] text-[16px] outline-none rounded-l-md"
								/>

								<div className="w-fit">
									{!inputValue ? (
										<MezonIcon icon={MzIcons24.mzSearch} className="text-[var(--mz-icon)] cursor-pointer" />
									) : (
										<div className="flex gap-3 items-center">
											<div className="text-[#626365] text-[12px]">{t('appDirectory.enterToSearch')}</div>
											<MezonIcon
												icon={MzIcons24.mzCloseCircle}
												onClick={() => setInputValue('')}
												className="text-[var(--mz-icon)] cursor-pointer"
											/>
										</div>
									)}
								</div>
							</div>
						</div>
						<div className="text-blue-500 hover:underline cursor-pointer absolute right-8 top-0 max-sm:static max-sm:mt-3">
							{t('appDirectory.learnMore')}
						</div>
						<div className="block1-right w-fit flex flex-col justify-end">
							<Image src={appDirectoryBanner} width={48} height={48} className="object-cover w-[310px] max-lg:hidden" />
						</div>
					</div>
					<div className="block2 flex w-full justify-between max-xl:flex-wrap gap-y-3">
						{categoryArr.map((category, index) => (
							<div
								key={index}
								className="mz-hover flex gap-[12px] py-3 px-7 dark:bg-[#2b2d31] bg-bgLightModeThird rounded-md dark:hover:bg-[#232428] hover:bg-bgLightModeButton cursor-pointer max-xl:w-[32%] max-lg:w-[49%]"
							>
								<div className="w-6">{category.icon}</div> <div className="truncate">{category.title}</div>
							</div>
						))}
					</div>
					<div className="block3 flex max-lg:flex-col-reverse">
						<div className="b3-left w-[45%] max-lg:w-full p-[32px] flex flex-col gap-[32px] justify-between dark:bg-[#232428] bg-[#ebedef] rounded-l-md max-lg:rounded-b-md">
							<div className="flex flex-col justify-between gap-[16px]">
								<div className="uppercase text-[11px] font-semibold">{t('appDirectory.featured.listenTogether')}</div>
								<div className="text-[32px]">{t('appDirectory.featured.rythm')}</div>
								<div>{t('appDirectory.featured.description')}</div>
							</div>
							<div className="py-2 px-3 text-white bg-blue-600 hover:bg-blue-800 w-fit rounded-sm font-semibold cursor-pointer">
								{t('appDirectory.viewApp')}
							</div>
						</div>
						<div className="b3-right w-[55%] max-lg:w-full">
							<Image
								src={`assets/images/example-app.png`}
								width={48}
								height={48}
								className="object-cover w-full h-full rounded-r-md max-lg:rounded-t-md"
							/>
						</div>
					</div>
				</div>
				<div className={'w-full max-w-screen-lg flex flex-col gap-8'}>
					<AppDirectoryList />
				</div>
				<div
					className={
						'w-full dark:bg-[#2b2d31] bg-bgLightModeThird flex h-[76px] overflow-hidden rounded-md max-sm:flex-col max-sm:h-auto max-sm:p-4 max-sm:gap-3'
					}
				>
					<div className="px-4 pt-3 h-16 max-sm:p-0 max-sm:h-auto">
						<Icons.AppDirectoryFooterRobot />
					</div>
					<div className="flex flex-col justify-center flex-1">
						<p className="text-base font-semibold">{t('appDirectory.footer.title')}</p>
						<p className="text-sm">{t('appDirectory.footer.description')}</p>
					</div>
					<div className="px-8 items-center flex max-sm:px-0">
						<Button>{t('appDirectory.learnMore')}</Button>
					</div>
				</div>
			</div>
		</div>
	);
};

const ExitBtn = () => {
	const navigate = useNavigate();

	const handleExit = () => {
		navigate(-1);
	};
	return (
		<div onClick={handleExit} className="mz-hover fixed top-5 right-[30px] max-xl:right-[10px] flex flex-col items-center cursor-pointer z-10">
			<div className="rounded-full p-[10px] border dark:border-bgLightMode border-black">
				<MezonIcon icon={MzIcons16.mzClose} />
			</div>
			<div>ESC</div>
		</div>
	);
};

export default AppDirectory;
