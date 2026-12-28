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
		</>
	);
}
