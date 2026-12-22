import { useState } from 'react';
import HeaderMezon from './header';
import { SideBarMezon } from './sidebar';

export default function SubpageNavigation() {
	const [sideBarIsOpen, setSideBarIsOpen] = useState(false);
	const toggleSideBar = () => setSideBarIsOpen((open) => !open);

	return (
		<>
			<HeaderMezon sideBarIsOpen={sideBarIsOpen} toggleSideBar={toggleSideBar} />
			<SideBarMezon sideBarIsOpen={sideBarIsOpen} toggleSideBar={toggleSideBar} />
			{sideBarIsOpen && <div className="fixed inset-x-0 bottom-0 top-[72px] z-30 bg-black/50 lg:hidden" onClick={toggleSideBar} />}
		</>
	);
}
